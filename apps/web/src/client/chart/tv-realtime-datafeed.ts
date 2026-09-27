/**
 * TvRealtimeDatafeed — TradingView IDatafeedChartApi backed by tv-realtime worker.
 *
 * Pagination design:
 *   - First getBars call (firstDataRequest=true)  → createSession() — gets initial bars,
 *     keeps the chart session OPEN on the server.
 *   - Subsequent getBars calls (firstDataRequest=false, user scrolls left) →
 *     loadMoreBars() on the SAME session — fetches older history correctly.
 *   - subscribeBars → attaches onBarUpdate() listener to the open session.
 *   - unsubscribeBars / symbol change → closeSession() to release server resources.
 *
 * Bar timestamps from tv-realtime are in SECONDS.
 * TradingView Charting Library expects MILLISECONDS → multiply by 1000.
 */
import { TvRealtimeTransport } from "./tv-realtime-transport.js";
import { useSymbolStore } from "../stores/symbol-store.js";

export interface LibrarySymbolInfo {
  name: string;
  ticker: string;
  description: string;
  type: string;
  session: string;
  exchange: string;
  timezone: string;
  minmov: number;
  pricescale: number;
  has_intraday: boolean;
  supported_resolutions: string[];
  intraday_multipliers?: string[];
  has_daily: boolean;
  has_weekly_and_monthly: boolean;
  format?: "price" | "volume";
  logo_urls?: string[];
}

export interface PeriodParams {
  from: number;
  to: number;
  countBack?: number;
  firstDataRequest?: boolean;
}

export interface DatafeedBar {
  time: number; // milliseconds for TV Charting Library
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type HistoryCallback = (
  bars: DatafeedBar[],
  meta: { noData?: boolean; nextTime?: number },
) => void;

export type ErrorCallback = (reason: string) => void;

const SUPPORTED_RESOLUTIONS = [
  "1", "2", "3", "5", "10", "15", "30", "45",
  "60", "120", "240", "1D", "1W", "1M",
];

const INTRADAY_MULTIPLIERS = [
  "1", "2", "3", "5", "10", "15", "30", "45", "60", "120", "240",
];

/** Minimum bars to request per page. TV sometimes passes a very small countBack. */
const MIN_COUNT_BACK = 300;

interface ActiveSession {
  chartId: string;
}

export class TvRealtimeDatafeed {
  private readonly transport = TvRealtimeTransport.getInstance();

  /**
   * Tracks the active chart session per "ticker:resolution".
   * Created on firstDataRequest=true, reused for loadMoreBars, closed on symbol change.
   */
  private readonly sessions = new Map<string, ActiveSession>();

  /**
   * Active bar_update unsubscribe functions keyed by TV's subscriberUID.
   */
  private readonly barSubscriptions = new Map<string, () => void>();

  // ---------------------------------------------------------------------------
  // IDatafeedChartApi
  // ---------------------------------------------------------------------------

  onReady(callback: (config: unknown) => void): void {
    setTimeout(() => {
      callback({
        supported_resolutions: SUPPORTED_RESOLUTIONS,
        supports_marks: false,
        supports_timescale_marks: false,
        supports_time: true,
        exchanges: [
          { value: "", name: "All Exchanges", desc: "" },
          { value: "NSE", name: "NSE", desc: "National Stock Exchange" },
          { value: "BSE", name: "BSE", desc: "Bombay Stock Exchange" },
        ],
        symbols_types: [
          { name: "All Types", value: "" },
          { name: "Stock", value: "stock" },
          { name: "Index", value: "index" },
        ],
      });
    }, 0);
  }

  searchSymbols(
    userInput: string,
    exchange: string,
    symbolType: string,
    onResultReadyCallback: (symbols: unknown[]) => void,
  ): void {
    const localMatches = useSymbolStore
      .getState()
      .search(userInput, exchange, symbolType, 50);
    const results = localMatches.map((item) => ({
      symbol: item.n,
      full_name: item.s,
      description: item.d,
      exchange: item.exch,
      ticker: item.s,
      type: item.type,
      logo_urls: item.logoid ? [`/proxy/tv/logo/${item.logoid}.svg`] : undefined,
    }));
    onResultReadyCallback(results);
  }

  resolveSymbol(
    symbolName: string,
    onSymbolResolvedCallback: (symbolInfo: LibrarySymbolInfo) => void,
    _onResolveErrorCallback: (reason: string) => void,
  ): void {
    const store = useSymbolStore.getState();
    const item = store.getSymbol(symbolName);
    if (item) {
      const exchange = store.getExchange(item.exch);
      const timezone = exchange?.timezone ?? "Asia/Kolkata";
      const symbolInfo: LibrarySymbolInfo = {
        name: item.n,
        ticker: item.s,
        description: item.d,
        type: item.type,
        session: item.session ?? "0915-1530",
        timezone,
        exchange: item.exch,
        minmov: item.minmov ?? 1,
        pricescale: item.pricescale ?? 100,
        has_intraday: true,
        supported_resolutions: SUPPORTED_RESOLUTIONS,
        intraday_multipliers: INTRADAY_MULTIPLIERS,
        has_daily: true,
        has_weekly_and_monthly: true,
        format: "price",
        logo_urls: item.logoid ? [`/proxy/tv/logo/${item.logoid}.svg`] : undefined,
      };
      setTimeout(() => onSymbolResolvedCallback(symbolInfo), 0);
      return;
    }

    // Fallback for symbols not in the local cache
    const parts = symbolName.split(":");
    const exch = (parts.length > 1 ? parts[0] : "NSE") ?? "NSE";
    const name = (parts.length > 1 ? parts[1] : parts[0]) ?? symbolName;
    const symbolInfo: LibrarySymbolInfo = {
      name,
      ticker: symbolName,
      description: name,
      type: "stock",
      session: "0915-1530",
      timezone: "Asia/Kolkata",
      exchange: exch,
      minmov: 1,
      pricescale: 100,
      has_intraday: true,
      supported_resolutions: SUPPORTED_RESOLUTIONS,
      intraday_multipliers: INTRADAY_MULTIPLIERS,
      has_daily: true,
      has_weekly_and_monthly: true,
      format: "price",
    };
    setTimeout(() => onSymbolResolvedCallback(symbolInfo), 0);
  }

  async getBars(
    symbolInfo: LibrarySymbolInfo,
    resolution: string,
    periodParams: PeriodParams,
    onHistoryCallback: HistoryCallback,
    onErrorCallback: ErrorCallback,
  ): Promise<void> {
    const { firstDataRequest, countBack } = periodParams;
    const count = Math.max(MIN_COUNT_BACK, countBack ?? MIN_COUNT_BACK);
    const sessionKey = `${symbolInfo.ticker}:${resolution}`;

    try {
      if (firstDataRequest) {
        // ── Initial load ────────────────────────────────────────────────────
        // Close any stale session for this symbol:resolution first
        const stale = this.sessions.get(sessionKey);
        if (stale) {
          this.transport.closeSession(stale.chartId);
          this.sessions.delete(sessionKey);
        }

        const { chartId, bars } = await this.transport.createSession(
          symbolInfo.ticker,
          resolution,
          count,
        );

        this.sessions.set(sessionKey, { chartId });

        const tvBars = toTvBars(bars);
        onHistoryCallback(tvBars, { noData: tvBars.length === 0 });
      } else {
        // ── Pagination (user scrolled left) ─────────────────────────────────
        const session = this.sessions.get(sessionKey);
        if (!session) {
          // Session gone (e.g. after reconnect) — report no data so TV stops asking
          console.warn(
            `[TvRealtimeDatafeed] loadMoreBars: no session for ${sessionKey}`,
          );
          onHistoryCallback([], { noData: true });
          return;
        }

        const bars = await this.transport.loadMoreBars(session.chartId, count);
        const tvBars = toTvBars(bars);
        // noData=true tells TV there's nothing older to fetch
        onHistoryCallback(tvBars, { noData: tvBars.length === 0 });
      }
    } catch (err) {
      onErrorCallback(err instanceof Error ? err.message : String(err));
    }
  }

  subscribeBars(
    symbolInfo: LibrarySymbolInfo,
    resolution: string,
    onRealtimeCallback: (bar: DatafeedBar) => void,
    subscriberUID: string,
    _onResetCacheNeededCallback: () => void,
  ): void {
    // Clean up any existing subscription for this UID
    const existing = this.barSubscriptions.get(subscriberUID);
    if (existing) existing();

    const sessionKey = `${symbolInfo.ticker}:${resolution}`;
    const session = this.sessions.get(sessionKey);

    if (!session) {
      // Defensive: session not yet created (shouldn't normally happen since
      // subscribeBars is called after getBars resolves)
      console.warn(
        `[TvRealtimeDatafeed] subscribeBars: no session for ${sessionKey} yet`,
      );
      return;
    }

    const unsub = this.transport.onBarUpdate(session.chartId, (bar) => {
      onRealtimeCallback(toTvBar(bar));
    });

    this.barSubscriptions.set(subscriberUID, unsub);
  }

  unsubscribeBars(subscriberUID: string): void {
    const unsub = this.barSubscriptions.get(subscriberUID);
    if (unsub) {
      unsub();
      this.barSubscriptions.delete(subscriberUID);
    }
  }

  /**
   * Close all open sessions — called when the chart widget unmounts.
   */
  dispose(): void {
    for (const [, session] of this.sessions) {
      this.transport.closeSession(session.chartId);
    }
    this.sessions.clear();
    for (const unsub of this.barSubscriptions.values()) {
      unsub();
    }
    this.barSubscriptions.clear();
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** tv-realtime bar timestamps are seconds; TV Charting Library needs milliseconds. */
function toTvBar([t, o, h, l, c, v]: [number, number, number, number, number, number]): DatafeedBar {
  return { time: t * 1000, open: o, high: h, low: l, close: c, volume: v };
}

function toTvBars(
  bars: [number, number, number, number, number, number][],
): DatafeedBar[] {
  return bars.map(toTvBar);
}
