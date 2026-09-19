import type {
  BackendSymbolItem,
  MarketDataProvider,
  RawBar,
} from "../market-data-provider";
import type { TradingViewClient } from "./tradingview-client";

export class TradingViewProvider implements MarketDataProvider {
  readonly id = "tradingview";

  constructor(private readonly client: TradingViewClient) {}

  /** TradingView acts as universal provider for any exchange. */
  supportsExchange(_exchange: string): boolean {
    return true;
  }

  resolveInstrumentKey(symbol: BackendSymbolItem): string | null {
    // Return standard TradingView symbol format (e.g. "NSE:NIFTY", "NASDAQ:AAPL")
    if (symbol.s) return symbol.s;
    if (symbol.exch && symbol.n) return `${symbol.exch}:${symbol.n}`;
    return null;
  }

  async fetchHistoricalCandles(
    instrumentKey: string,
    unit: string,
    interval: number,
    _toDate: string,
    _isDailyOrAbove: boolean,
    countBack?: number,
    firstDataRequest?: boolean,
  ): Promise<RawBar[]> {
    let resolution = "15";
    if (unit === "days") {
      resolution = interval > 1 ? `${interval}D` : "1D";
    } else if (unit === "weeks") {
      resolution = interval > 1 ? `${interval}W` : "1W";
    } else if (unit === "months") {
      resolution = interval > 1 ? `${interval}M` : "1M";
    } else {
      resolution = String(interval || 1);
    }

    try {
      const count = countBack && countBack > 0 ? countBack : 300;
      return await this.client.fetchBars(instrumentKey, resolution, count, firstDataRequest);
    } catch (err) {
      console.warn(
        `[TradingViewProvider] fetchHistoricalCandles failed for ${instrumentKey}:`,
        err,
      );
      return [];
    }
  }
}
