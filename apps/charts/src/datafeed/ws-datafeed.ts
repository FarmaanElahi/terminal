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
    const all = symbolCache.getAllSymbols();
    const query = (userInput || "").toUpperCase().trim();
    const exchFilter = (exchange || "").toUpperCase().trim();
    const typeFilter = (symbolType || "").toLowerCase().trim();

    const matches = all.filter((item) => {
      if (exchFilter && item.exch.toUpperCase() !== exchFilter) return false;
      if (typeFilter && item.type.toLowerCase() !== typeFilter) return false;
      if (!query) return true;
      return (
        item.s.toUpperCase().includes(query) ||
        item.n.toUpperCase().includes(query) ||
        item.d.toUpperCase().includes(query)
      );
    });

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

  async getBars(
    symbolInfo: LibrarySymbolInfo,
    resolution: string,
    periodParams: PeriodParams,
    onHistoryCallback: HistoryCallback,
    onErrorCallback: ErrorCallback,
  ): Promise<void> {
    try {
      const resp = await this.transport.getBars(this.chartId, {
        symbol: symbolInfo.ticker,
        resolution,
        toSec: periodParams.to,
        countBack: periodParams.countBack || 300,
        firstDataRequest: Boolean(periodParams.firstDataRequest),
      });

      onHistoryCallback(resp.bars, { noData: resp.noData });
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
      onRealtimeCallback,
    );
  }

  unsubscribeBars(_subscriberUID: string): void {
    this.transport.unsubscribeBars(this.chartId);
  }

  dispose(): void {
    this.transport.closeChart(this.chartId);
  }
}
