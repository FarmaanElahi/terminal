/**
 * TradingView IDatafeedChartApi implementation for apps/web.
 *
 * Direct library handoff:
 * - Fetches compact bar tuples [time, open, high, low, close, volume] from /feed
 * - Transforms to TradingView bar objects { time, open, high, low, close, volume }
 * - Passes directly to onHistoryCallback — TradingView's internal time series engine
 *   ingests and manages all data natively.
 */
import { WsChartTransport } from "./ws-chart-transport";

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

import { symbolCache } from "./storage/symbol-cache";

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

  async searchSymbols(
    userInput: string,
    exchange: string,
    symbolType: string,
    onResultReadyCallback: (symbols: any[]) => void,
  ): Promise<void> {
    const localMatches = symbolCache.searchSymbols(userInput, exchange, symbolType, 50);
    if (localMatches.length > 0) {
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
      return;
    }

    try {
      const resp = await fetch(`/api/search?q=${encodeURIComponent(userInput)}`);
      if (!resp.ok) {
        onResultReadyCallback([]);
        return;
      }
      const data = (await resp.json()) as any;
      const list = Array.isArray(data) ? data : data?.symbols || [];
      const results = list.map((item: any) => ({
        symbol: item.symbol?.replace(/<[^>]*>/g, "") || item.symbol,
        full_name: item.full_name || `${item.exchange}:${item.symbol}`,
        description: item.description?.replace(/<[^>]*>/g, "") || item.description,
        exchange: item.exchange,
        ticker: item.full_name || `${item.exchange}:${item.symbol}`,
        type: item.type,
        logo_urls: item.logoid ? [`/proxy/tv/logo/${item.logoid}.svg`] : undefined,
      }));
      onResultReadyCallback(results);
    } catch {
      onResultReadyCallback([]);
    }
  }

  resolveSymbol(
    symbolName: string,
    onSymbolResolvedCallback: (symbolInfo: LibrarySymbolInfo) => void,
    _onResolveErrorCallback: (reason: string) => void,
  ): void {
    const item = symbolCache.getSymbol(symbolName);
    if (item) {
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
        logo_urls: item.logoid ? [`/proxy/tv/logo/${item.logoid}.svg`] : undefined,
      };

      setTimeout(() => onSymbolResolvedCallback(symbolInfo), 0);
      return;
    }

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
    try {
      const { to, countBack } = periodParams;

      const resp = await this.transport.getBars(
        symbolInfo.ticker,
        resolution,
        to,
        countBack,
      );

      // Convert compact tuples [time, open, high, low, close, volume] to Bar objects
      const bars: DatafeedBar[] = resp.bars.map(([time, open, high, low, close, volume]) => ({
        time,
        open,
        high,
        low,
        close,
        volume,
      }));

      // Direct handoff to TradingView
      onHistoryCallback(bars, { noData: resp.noData || bars.length === 0 });
    } catch (err) {
      onErrorCallback(err instanceof Error ? err.message : String(err));
    }
  }

  subscribeBars(
    _symbolInfo: LibrarySymbolInfo,
    _resolution: string,
    _onRealtimeCallback: (bar: DatafeedBar) => void,
    _subscriberUID: string,
    _onResetCacheNeededCallback: () => void,
  ): void {
    // Historical candle proxy only as planned; live streaming will be added later
  }

  unsubscribeBars(_subscriberUID: string): void {
    // No-op for now
  }
}
