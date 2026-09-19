// Shared types for the market data provider interface in apps/web.
// Mirrors apps/market-data/src/providers/market-data-provider.ts

export interface RawBar {
  time: number; // UTC timestamp in ms
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface BackendSymbolItem {
  s: string; // "NSE:RELIANCE" — TradingView symbol naming
  n: string; // "RELIANCE"
  d: string; // "Reliance Industries Limited"
  type: string; // "stock" | "index"
  exch: string; // "NSE" | "BSE"
  isin?: string; // "INE002A01018"
  logoid?: string;
  session?: string;
  pricescale?: number;
  minmov?: number;
  providers?: Record<string, string>;
}

export interface MarketDataProvider {
  readonly id: string;

  /** Check if this provider handles symbols for the given exchange (e.g. NSE, BSE). */
  supportsExchange(exchange: string): boolean;

  /** Resolve the provider's specific instrument key (e.g. Upstox 'NSE_EQ|INE002A01018'). */
  resolveInstrumentKey(symbol: BackendSymbolItem): string | null;

  /**
   * Fetch historical completed candles up to `toDate` (YYYY-MM-DD).
   * Omitting from_date gets the maximum allowable batch (1 month / 3 months / 10 years).
   */
  fetchHistoricalCandles(
    instrumentKey: string,
    unit: string,
    interval: number,
    toDate: string,
    isDailyOrAbove: boolean,
    countBack?: number,
    firstDataRequest?: boolean,
  ): Promise<RawBar[]>;

  /** Fetch current intraday completed candles for minute resolutions. */
  fetchIntradayCandles?(
    instrumentKey: string,
    unit: string,
    interval: number,
    isDailyOrAbove: boolean,
  ): Promise<RawBar[]>;
}
