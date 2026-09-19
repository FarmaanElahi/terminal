import { symbolCache } from "../storage/symbol-cache";
import { WsChartTransport } from "./ws-chart-transport";

export interface LibrarySymbolInfo {
  name: string;
  ticker: string;
  description: string;
  type: string;
  session: string;
  exchange: string;
  listed_exchange?: string;
  timezone: string;
  minmov: number;
  pricescale: number;
  minmove2?: number;
  fractional?: boolean;
  has_intraday: boolean;
  supported_resolutions: string[];
  intraday_multipliers?: string[];
  has_seconds?: boolean;
  seconds_multipliers?: string[];
  has_daily: boolean;
  has_weekly_and_monthly: boolean;
  has_empty_bars?: boolean;
  force_session_rebuild?: boolean;
  has_no_volume?: boolean;
  volume_precision?: number;
  data_status?: "streaming" | "endofday" | "pulsed" | "delayed_streaming";
  expired?: boolean;
  expiration_date?: number;
  sector?: string;
  industry?: string;
  currency_code?: string;
  original_currency_code?: string;
  unit_id?: string;
  original_unit_id?: string;
  unit_conversion_types?: string[];
  logo_urls?: string[];
  exchange_logo?: string;
  format?: "price" | "volume";
}

export interface PeriodParams {
  from: number;
  to: number;
  countBack?: number;
  firstDataRequest?: boolean;
}

export interface DatafeedBar {
  time: number;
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
  "1",
  "2",
  "3",
  "5",
  "10",
  "15",
  "30",
  "45",
  "60",
  "120",
  "240",
  "1D",
  "1W",
  "1M",
];
const INTRADAY_MULTIPLIERS = [
  "1",
  "2",
  "3",
  "5",
  "10",
  "15",
  "30",
  "45",
  "60",
  "120",
  "240",
];

export class WsDatafeed {
  private readonly transport = WsChartTransport.getInstance();

  constructor(public readonly chartId: string) {}

  onReady(callback: (config: any) => void): void {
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
    onResultReadyCallback: (symbols: any[]) => void,
  ): void {
    const matches = symbolCache.searchSymbols(userInput, exchange, symbolType, 50);

    const results = matches.map((item) => ({
      symbol: item.n,
      full_name: item.s,
      description: item.d,
      exchange: item.exch,
      ticker: item.s,
      type: item.type,
      logo_urls: item.logoid ? [`/logo/${item.logoid}.svg`] : undefined,
    }));

    onResultReadyCallback(results);
  }

  resolveSymbol(
    symbolName: string,
    onSymbolResolvedCallback: (symbolInfo: LibrarySymbolInfo) => void,
    onResolveErrorCallback: (reason: string) => void,
  ): void {
    const item = symbolCache.getSymbol(symbolName);
    if (!item) {
      onResolveErrorCallback(`Symbol not found in catalog: ${symbolName}`);
      return;
    }

    const exchange = symbolCache.getExchange(item.exch);
    const timezone = exchange?.timezone || "Asia/Kolkata";

    const symbolInfo: LibrarySymbolInfo = {
      name: item.n,
      ticker: item.s,
      description: item.d,
      type: item.type,
      session: item.session || "0915-1530",
      timezone,
      exchange: item.exch,
      minmov: item.minmov || 1,
      pricescale: item.pricescale || 100,
      has_intraday: true,
      supported_resolutions: SUPPORTED_RESOLUTIONS,
      intraday_multipliers: INTRADAY_MULTIPLIERS,
      has_daily: true,
      has_weekly_and_monthly: true,
      format: "price",
      data_status: "streaming",
      logo_urls: item.logoid ? [`/logo/${item.logoid}.svg`] : undefined,
    };

    setTimeout(() => onSymbolResolvedCallback(symbolInfo), 0);
  }

  /**
   * Per symbol+resolution local bar cache.
   * Key: "SYMBOL:RESOLUTION" — stores ALL bars received from the server so
   * subsequent library pagination calls and indicator requests are served from memory
   * without any WebSocket round-trip to the server.
   */
  private readonly localBarCache = new Map<
    string,
    {
      bars: Map<number, DatafeedBar>;
      noMoreOlderData: boolean;
      fetchedAt: number;
    }
  >();

  /**
   * In-flight dedup: if a request to the server is already pending for a given
   * symbol+resolution, subsequent getBars calls wait for that shared promise
   * instead of firing their own WebSocket message.
   */
  private readonly pendingRequests = new Map<string, Promise<void>>();

  /** Clear the local cache for a specific key. */
  private clearLocalCache(key: string): void {
    this.localBarCache.delete(key);
  }

  async getBars(
    symbolInfo: LibrarySymbolInfo,
    resolution: string,
    periodParams: PeriodParams,
    onHistoryCallback: HistoryCallback,
    onErrorCallback: ErrorCallback,
  ): Promise<void> {
    try {
      console.log(`[ws-datafeed:getBars] called for ${symbolInfo.ticker}:${resolution}`, periodParams);
      const { to, countBack = 300, firstDataRequest } = periodParams;
      const cacheKey = `${symbolInfo.ticker}:${resolution}`;
      const maxAllowedTime = firstDataRequest ? to * 1000 : to * 1000 - 1;

      // On fresh chart load: only clear if cache is empty or older than 15 seconds.
      // This prevents multiple indicators / subseries that load at the same time
      // from wiping out each other's fresh cache!
      const existingEntry = this.localBarCache.get(cacheKey);
      if (
        firstDataRequest &&
        existingEntry &&
        Date.now() - existingEntry.fetchedAt > 15000
      ) {
        this.clearLocalCache(cacheKey);
      }

      // Pure helper: get available bars up to maxAllowedTime from local cache
      const getAvailable = (): DatafeedBar[] => {
        const entry = this.localBarCache.get(cacheKey);
        if (!entry || entry.bars.size === 0) return [];
        return Array.from(entry.bars.values())
          .filter((b) => b.time <= maxAllowedTime)
          .sort((a, b) => a.time - b.time);
      };

      // Fast path: cache hit → serve immediately from memory
      const cachedBars = getAvailable();
      if (cachedBars.length > 0) {
        console.log(`[ws-datafeed:getBars] cache hit (${cachedBars.length} bars)`);
        onHistoryCallback(cachedBars, { noData: false });
        return;
      }

      const existing = this.localBarCache.get(cacheKey);
      if (existing?.noMoreOlderData) {
        console.log(`[ws-datafeed:getBars] noMoreOlderData=true`);
        onHistoryCallback([], { noData: true });
        return;
      }

      // Cache miss: either fire a new request or piggyback on an existing one
      let pending = this.pendingRequests.get(cacheKey);
      if (!pending) {
        pending = (async () => {
          console.log(`[ws-datafeed:getBars] sending transport.getBars...`);
          const resp = await this.transport.getBars(this.chartId, {
            symbol: symbolInfo.ticker,
            resolution,
            toSec: to,
            countBack,
            firstDataRequest: Boolean(firstDataRequest),
          });
          console.log(`[ws-datafeed:getBars] received resp: ${resp.bars.length} bars, noData=${resp.noData}`);

          let cacheEntry = this.localBarCache.get(cacheKey);
          if (!cacheEntry) {
            cacheEntry = {
              bars: new Map(),
              noMoreOlderData: false,
              fetchedAt: Date.now(),
            };
            this.localBarCache.set(cacheKey, cacheEntry);
          } else {
            cacheEntry.fetchedAt = Date.now();
          }

          let newBarsCount = 0;
          for (const bar of resp.bars) {
            if (!cacheEntry.bars.has(bar.time)) {
              newBarsCount++;
            }
            cacheEntry.bars.set(bar.time, bar);
          }

          if (resp.noData || resp.bars.length === 0 || newBarsCount === 0) {
            cacheEntry.noMoreOlderData = true;
          }
        })().finally(() => {
          this.pendingRequests.delete(cacheKey);
        });

        this.pendingRequests.set(cacheKey, pending);
      }

      // Wait for the (shared) request to finish
      await pending;

      const freshBars = getAvailable();
      if (freshBars.length > 0) {
        onHistoryCallback(freshBars, { noData: false });
      } else {
        onHistoryCallback([], { noData: true });
      }
    } catch (err) {
      console.error(`[WsDatafeed:${this.chartId}] getBars error:`, err);
      onErrorCallback(err instanceof Error ? err.message : String(err));
    }
  }

  subscribeBars(
    symbolInfo: LibrarySymbolInfo,
    resolution: string,
    onRealtimeCallback: (bar: DatafeedBar) => void,
    _subscriberUID: string,
  ): void {
    this.transport.subscribeBars(
      this.chartId,
      symbolInfo.ticker,
      resolution,
      (bar) => {
        // Update localBarCache with developing/closed realtime bars
        const cacheKey = `${symbolInfo.ticker}:${resolution}`;
        const entry = this.localBarCache.get(cacheKey);
        if (entry) {
          entry.bars.set(bar.time, bar);
        }
        onRealtimeCallback(bar);
      },
    );
  }

  unsubscribeBars(_subscriberUID: string): void {
    this.transport.unsubscribeBars(this.chartId);
  }

  dispose(): void {
    this.transport.closeChart(this.chartId);
  }
}
