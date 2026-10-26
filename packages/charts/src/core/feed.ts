/**
 * Datafeed v1 contract. It is intentionally host-implemented: the chart never
 * fetches vendor data itself. Initial and ranged history both use `loadBars`.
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
  currency?: string;
  type?: string;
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
  /** Optional provider routing selected by a study data request. */
  provider?: string;
  /** Optional session selector; the provider resolves its meaning. */
  session?: string;
  /** Optional corporate-action policy. */
  adjustments?: "raw" | "split" | "dividend";
  /** Optional requested fields; a feed may ignore fields it always returns. */
  fields?: readonly string[];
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
  /** Resolve symbol metadata and declared capabilities. */
  resolveSymbol?(
    symbol: string,
    signal?: AbortSignal,
  ): Promise<ResolvedSymbolInfo> | ResolvedSymbolInfo;
  /** Ranged history. */
  loadBars(request: BarRequest): Promise<BarPage>;
  /** Live bars. Returns an unsubscribe function. */
  subscribeBars?(subscription: BarSubscription): () => void;
  /** Cancel an in-flight history request. */
  cancelBars?(requestId: number): void;
  /** Timeframes this feed can serve. Omit to use the conservative single-timeframe default. */
  timeframeConfig?: FeedTimeframeConfigInput;
  /** Optional per-symbol capabilities, e.g. a symbol routed to another venue. */
  timeframeConfigForSymbol?: (symbol: string) => FeedTimeframeConfigInput | undefined;
}
