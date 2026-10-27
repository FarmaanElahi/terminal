/** Port: market data comes from the host, never from the engine. */

import type { Bar, Timeframe } from "../types.js";

export interface MarketDataRequest {
  symbol: string;
  timeframe: Timeframe;
  /** Inclusive start, UTC milliseconds. */
  from?: number;
  /** Exclusive end, UTC milliseconds. */
  to?: number;
  count?: number;
  requestId?: string;
}

export interface BarPage {
  bars: readonly Bar[];
  requestId?: string;
}

export interface MarketDataFeed {
  /** Load a bounded history window. */
  loadBars(request: MarketDataRequest): Promise<BarPage>;
  /** Optional live updates; returning the unsubscribe keeps the port host-owned. */
  subscribe?(request: MarketDataRequest, onBar: (bar: Bar) => void): () => void;
}
