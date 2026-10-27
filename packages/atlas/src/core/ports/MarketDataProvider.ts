/**
 * Market-data provider contract.
 *
 * A provider is a pure adapter for one venue. It owns no chart state and no
 * canonical bar array: it answers `getBars`, optionally enumerates symbols and
 * symbol metadata, and optionally opens a live bar stream. The data feed owns
 * routing, lifecycle, caching policy, and delivery to charts.
 *
 * The shape intentionally follows the observable reference provider contract: only `getBars` is required; `listSymbols`, `getSymbolInfo`, `subscribe`,
 * `info`, `getCalendar`, `configure`, and `resolveSymbolIcon` are progressive.
 */

import type { Bar, SessionInfo, Timeframe } from "../types.js";

/** Provider-declared timeframe grouping. */
export interface ProviderTimeframeConfig {
  supportedTimeframes: readonly Timeframe[];
  defaultTimeframe?: Timeframe;
  groups?: readonly { label: string; timeframes: readonly Timeframe[] }[];
}

/** A bounded fetch window. `from` is inclusive, `to` is exclusive, both UTC ms. */
export interface ProviderBarRange {
  from?: number;
  to?: number;
  /** Maximum bars to return. */
  limit?: number;
  /** Provider-defined trading session selector. */
  session?: string;
  /** Abort an in-flight history request. */
  signal?: AbortSignal;
  /** Optional corporate-action policy; providers may ignore it. */
  adjustments?: "raw" | "split" | "dividend";
  /** Optional requested fields; providers may ignore fields they always return. */
  fields?: readonly string[];
}

/** One symbol a provider serves. Powers the feed's symbol index and search. */
export interface SymbolDescriptor {
  /** Ticker exactly as the provider expects it. */
  ticker: string;
  /** Human-readable label, e.g. `Bitcoin / TetherUS`. */
  description?: string;
  /** Optional display name alias used by some metadata sources. */
  name?: string;
  /** Instrument class, free-form: `crypto`, `equity`, `futures`, `etf`, ... */
  type?: string;
  /**
   * Product root for grouped listings. Group rows repeat the root in `ticker`
   * and are not directly loadable; members carry the same `group`.
   */
  group?: string;
  /** Member a picker loads when the group itself is selected. */
  default?: boolean;
  /** Provider-side market/product class, for venues with different sessions. */
  market?: string;
  /**
   * Listing-venue prefix (`NASDAQ`, `NYSE`, ...). When present, `PREFIX:TICKER`
   * routes by this value; for venues where the provider is the identity (crypto,
   * fx), omit it.
   */
  prefix?: string;
  /** Owning provider name; annotated by the feed when symbols are aggregated. */
  provider?: string;
  exchange?: string;
  currency?: string;
  baseCurrency?: string;
  /** Decimal digits used by a price format, e.g. 2 for a 0.01 tick. */
  priceScale?: number;
  /** Smallest price increment. */
  minTick?: number;
  timezone?: string;
  session?: SessionInfo;
  dataStatus?: string;
  hasEmptyBars?: boolean;
  /** Provider-owned logo URL; the shell falls back to initials when absent. */
  iconUrl?: string;
  supportedTimeframes?: readonly Timeframe[];
}

/** Per-symbol metadata for chart labels and engine `syminfo`-style consumers. */
export interface ProviderSymbolInfo {
  ticker: string;
  description?: string;
  name?: string;
  type?: string;
  prefix?: string;
  exchange?: string;
  currency?: string;
  baseCurrency?: string;
  /** Smallest price increment. */
  minTick?: number;
  /** Decimal digits used by a price format. */
  priceScale?: number;
  timezone?: string;
  session?: SessionInfo;
  dataStatus?: string;
  hasEmptyBars?: boolean;
  supportedTimeframes?: readonly Timeframe[];
  [key: string]: unknown;
}

export interface ProviderCapabilities {
  /** Implements `listSymbols`, enabling a symbol index and bare-symbol routing. */
  enumerate: boolean;
  /** Implements `subscribe`, enabling true live bars instead of feed polling. */
  stream: boolean;
  /** Implements `getSymbolInfo`. */
  symbolInfo: boolean;
}

/** Provider metadata surfaced by the feed. */
export interface ProviderInfo {
  /** Stable id, normally the registration name. */
  name: string;
  displayName?: string;
  requiresApiKey?: boolean;
  /** Native timeframes the provider serves. */
  supportedTimeframes?: readonly Timeframe[];
  defaultTimeframe?: Timeframe;
  /** Optional explicit timeframe config for hosts that need custom grouping. */
  timeframeConfig?: ProviderTimeframeConfig;
  dataStatus?: string;
  capabilities: ProviderCapabilities;
}

export interface ProviderSubscriptionOptions {
  session?: string;
  signal?: AbortSignal;
}

/** A provider live-bar subscription is cancelled with the returned function. */
export type ProviderUnsubscribe = () => void;

/** Calendar windows are ascending, non-overlapping `[start, end)` UTC ms pairs. */
export type ProviderCalendarWindow = readonly [start: number, end: number];

/**
 * A market-data source for one venue. Register it with a `MarketDataFeed`;
 * the feed, not the chart, resolves the provider and calls these methods.
 */
export interface MarketDataProvider {
  /** Required. Return bars sorted by open time, de-duplicated, UTC ms. */
  getBars(
    ticker: string,
    timeframe: Timeframe,
    range: ProviderBarRange,
  ): Promise<readonly Bar[]>;

  /** Optional. Enumerate symbols for bare-symbol routing and symbol search. */
  listSymbols?(): Promise<readonly SymbolDescriptor[]>;

  /** Optional. Per-symbol metadata for labels, price formatting, and engines. */
  getSymbolInfo?(
    ticker: string,
    signal?: AbortSignal,
  ): Promise<ProviderSymbolInfo | undefined>;

  /**
   * Optional. Open a true live bar stream. Each callback delivers a complete
   * forming or closed bar. Omit it and the feed polls `getBars` for live bars.
   */
  subscribe?(
    ticker: string,
    timeframe: Timeframe,
    onBar: (bar: Bar) => void,
    options?: ProviderSubscriptionOptions,
  ): ProviderUnsubscribe;

  /** Optional. Provider metadata. The feed synthesizes one when absent. */
  info?(): ProviderInfo;

  /** Optional. Resolved market-calendar windows. Omit for continuous markets. */
  getCalendar?(
    ticker: string,
    range: { from: number; to: number; session?: string; signal?: AbortSignal },
  ): Promise<readonly ProviderCalendarWindow[]>;

  /** Optional. Apply runtime configuration such as credentials. */
  configure?(config: unknown): void;

  /** Optional. Per-symbol capability refinement. */
  capabilitiesFor?(ticker: string): ProviderCapabilities;

  /** Optional. Icon URL for a symbol; called lazily for rendered rows. */
  resolveSymbolIcon?(symbol: SymbolDescriptor): string | undefined;
}

/** Familiar alias for hosts porting a provider-registry adapter. */
export type DataProvider = MarketDataProvider;

export type ProviderErrorCode =
  | "unsupported"
  | "network"
  | "http"
  | "rate-limit"
  | "parse"
  | "aborted"
  | "unknown-provider"
  | "unknown-symbol";

/** Error raised by provider or feed data operations. */
export class ProviderError extends Error {
  readonly code: ProviderErrorCode;
  readonly provider?: string;
  readonly status?: number;

  constructor(
    message: string,
    options: {
      code: ProviderErrorCode;
      provider?: string;
      status?: number;
      cause?: unknown;
    },
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "ProviderError";
    this.code = options.code;
    if (options.provider !== undefined) this.provider = options.provider;
    if (options.status !== undefined) this.status = options.status;
  }
}
