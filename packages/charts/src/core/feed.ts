/**
 * Datafeed v1 contract. It is intentionally host-implemented: the chart never
 * fetches vendor data itself. `load`/`snapshot` remain for legacy fixtures.
 */

import type { Bar, SessionInfo, Timeframe } from "./types.js";
import type { FeedTimeframeConfigInput } from "./feed-config.js";

export interface PriceFormatInfo {
  type?: "price" | "volume" | "percent";
  minmov?: number;
  pricescale?: number;
  minmove2?: number;
  fractional?: boolean;
  variableMinTick?: string;
}

export interface ResolvedSymbolInfo {
  symbol: string;
  ticker?: string;
  name?: string;
  exchange?: string;
  timezone?: string;
  session?: SessionInfo;
  priceFormat?: PriceFormatInfo;
  supportedTimeframes?: readonly Timeframe[];
  dataStatus?: string;
  hasEmptyBars?: boolean;
}

export interface BarRequest {
  symbol: string;
  timeframe: Timeframe;
  /** Inclusive start in milliseconds. */
  from?: number;
  /** Exclusive end in milliseconds. */
  to?: number;
  countBack?: number;
  firstDataRequest: boolean;
  requestId: number;
  signal?: AbortSignal;
}

export interface HistoryMetadata {
  /** No older bars exist on the server. */
  noData?: boolean;
  /** Closest older bar timestamp in milliseconds. */
  nextTime?: number;
}

export interface BarPage {
  bars: readonly Bar[];
  metadata?: HistoryMetadata;
  requestId?: number;
}

export interface BarSubscription {
  symbol: string;
  timeframe: Timeframe;
  onBar: (bar: Bar) => void;
  onResetCacheNeeded?: () => void;
}

export interface ChartFeed {
  /** Legacy synchronous snapshot for deterministic tests/demos. */
  snapshot?(symbol: string, timeframe: Timeframe): Bar[];
  /** Legacy one-shot load. */
  load?(symbol: string, timeframe: Timeframe): Promise<Bar[]>;
  /** Resolve symbol metadata and declared capabilities. */
  resolveSymbol?(
    symbol: string,
    signal?: AbortSignal,
  ): Promise<ResolvedSymbolInfo> | ResolvedSymbolInfo;
  /** Ranged history. Preferred over `load` when present. */
  loadBars?(request: BarRequest): Promise<BarPage>;
  /** Live bars. Returns an unsubscribe function. */
  subscribeBars?(subscription: BarSubscription): () => void;
  /** Cancel an in-flight history request. */
  cancelBars?(requestId: number): void;
  /** Timeframes this feed can serve. Omit only for legacy single-timeframe feeds. */
  timeframeConfig?: FeedTimeframeConfigInput;
  /** Optional per-symbol capabilities, e.g. a symbol routed to another venue. */
  timeframeConfigForSymbol?: (symbol: string) => FeedTimeframeConfigInput | undefined;
}
