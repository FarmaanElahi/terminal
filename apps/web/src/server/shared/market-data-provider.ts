/**
 * Shared types for market data providers in apps/web.
 * CompactBar represents [time, open, high, low, close, volume] as an array
 * to minimize payload size over WebSocket.
 */

export type CompactBar = [
  time: number,   // UTC timestamp in ms
  open: number,
  high: number,
  low: number,
  close: number,
  volume: number,
];

export interface BackendSymbolItem {
  s: string; // "NSE:RELIANCE"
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
  external_kite_symbol?: string; // "<EXCHANGE>:<TRADING_SYMBOL>:<TOKEN>"
}

export interface FetchBarsParams {
  symbol: string;
  tf: string;
  toSec: number;
  count?: number;
}

export interface MarketDataProvider {
  readonly id: string;

  /** Fetch bars as compact arrays [time, open, high, low, close, volume] */
  fetchBars(
    params: FetchBarsParams,
    symbolItem?: BackendSymbolItem,
  ): Promise<CompactBar[]>;
}
