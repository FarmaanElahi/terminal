/**
 * TerminalDatafeed — TradingView IDatafeedChartApi backed by ChartDO via TerminalDataProvider.
 * Connects to the global singleton TerminalDataProvider over WebSocket (/ws/chart).
 *
 * Guarantees:
 * - A single shared WebSocket connection across all charts and widgets.
 * - Passes firstDataRequest to the server so intraday API is only queried on initial viewport load.
 * - Prioritizes requested bar limit (countBack) over timestamp hints.
 * - Millisecond timestamps conform to TradingView Charting Library expectations.
 * - Zero broker naming leaks.
 * - Zero non-null assertions (!).
 */

import {
  type TerminalDataProvider,
  getSharedTerminalDataProvider,
} from "./terminal-provider.js";
import { useSymbolStore } from "../stores/symbol-store.js";
import type { OHLCV } from "../../server/chart/providers/types.js";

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
  from: number; // Unix timestamp in seconds
  to: number;   // Unix timestamp in seconds
  countBack?: number;
  firstDataRequest?: boolean;
}

export interface DatafeedBar {
  time: number; // Milliseconds for TradingView Charting Library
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

export class TerminalDatafeed {
  private readonly provider: TerminalDataProvider;
  private readonly barSubscriptions = new Map<string, () => void>();

  constructor(provider?: TerminalDataProvider) {
    this.provider = provider ?? getSharedTerminalDataProvider();
  }

  // ─── IDatafeedChartApi ─────────────────────────────────────────────────────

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

    // Fallback for symbols not in the local catalog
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
    const { from, to, countBack, firstDataRequest } = periodParams;
    const fromMs = from * 1000;
    const toMs = to * 1000;
    // Prioritize requested countBack over arbitrary min limits
    const targetLimit = countBack && countBack > 0 ? countBack : 300;

    try {
      const rawBars = await this.provider.getBars(
        symbolInfo.ticker,
        resolution,
        {
          from: fromMs,
          to: toMs,
          limit: targetLimit,
          firstDataRequest: firstDataRequest ?? false,
        },
      );

      if (rawBars.length === 0) {
        onHistoryCallback([], { noData: true });
        return;
      }

      const tvBars: DatafeedBar[] = rawBars.map((b) => ({
        time: b.time,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
      }));

      onHistoryCallback(tvBars, { noData: false });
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
    // Clean up any existing subscription for this subscriberUID
    const existing = this.barSubscriptions.get(subscriberUID);
    if (existing) existing();

    const unsub = this.provider.subscribe(
      symbolInfo.ticker,
      resolution,
      (bar: OHLCV) => {
        onRealtimeCallback({
          time: bar.time,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume,
        });
      },
    );

    this.barSubscriptions.set(subscriberUID, unsub);
  }

  unsubscribeBars(subscriberUID: string): void {
    const unsub = this.barSubscriptions.get(subscriberUID);
    if (unsub) {
      unsub();
      this.barSubscriptions.delete(subscriberUID);
    }
  }

  dispose(): void {
    for (const unsub of this.barSubscriptions.values()) {
      try {
        unsub();
      } catch {}
    }
    this.barSubscriptions.clear();
  }
}

let sharedTerminalDatafeed: TerminalDatafeed | null = null;

/**
 * Returns the global shared TerminalDatafeed instance.
 */
export function getSharedTerminalDatafeed(): TerminalDatafeed {
  if (!sharedTerminalDatafeed) {
    sharedTerminalDatafeed = new TerminalDatafeed();
  }
  return sharedTerminalDatafeed;
}

/**
 * Resets the shared TerminalDatafeed (primarily for testing).
 */
export function resetSharedTerminalDatafeed(): void {
  if (sharedTerminalDatafeed) {
    sharedTerminalDatafeed.dispose();
    sharedTerminalDatafeed = null;
  }
}
