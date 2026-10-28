/**
 * Local chart-engine types.
 *
 * The engine is broker-agnostic: adapters fetch normalized bars/ticks, while
 * the engine owns timeframe bucketing, merge, aggregation and live rollover.
 * No Vela, React or Cloudflare imports belong here.
 */

export const NATIVE_TIMEFRAMES = [
  "1m",
  "2m",
  "3m",
  "5m",
  "10m",
  "15m",
  "30m",
  "45m",
  "1h",
  "2h",
  "3h",
  "4h",
  "5h",
  "1D",
  "1W",
  "2W",
  "1M",
  "3M",
] as const;

/** Normalized OHLCV bar. `time` is the bar's open time in UTC milliseconds. */
export interface Bar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/** A normalized trade tick. `lastQty` is the last traded quantity, not cumulative volume. */
export interface Tick {
  symbol: string;
  time: number;
  price: number;
  lastQty?: number;
  cumulativeVolume?: number;
}

export interface BarRange {
  from?: number;
  to?: number;
  limit?: number;
}

export type SourceUnit = "minutes" | "hours" | "days";

export type Aggregation =
  | "none"
  | "intraday"
  | "daily-to-week"
  | "daily-to-month";

export type TimeframeKind = "intraday" | "daily" | "weekly" | "monthly";

/**
 * How one chart timeframe is built.
 *
 * `sourceUnit`/`sourceInterval` are what the broker adapter should fetch.
 * `aggregation` is applied to those source bars to produce the target bars.
 */
export interface TimeframePlan {
  /** Canonical id, e.g. `5m`, `1h`, `1D`, `2W`, `3M`. */
  id: string;
  kind: TimeframeKind;
  sourceUnit: SourceUnit;
  sourceInterval: number;
  /** Target duration for intraday aggregation; 0 when no time aggregation is needed. */
  targetMs: number;
  aggregation: Aggregation;
  /** Number of source periods per target period (e.g. 2W -> 2). */
  multiplier: number;
}

export interface LoadedBars {
  plan: TimeframePlan;
  /** Source bars (daily for weekly/monthly, source interval otherwise). */
  sourceBars: Bar[];
  /** Aggregated target bars, newest last. */
  bars: Bar[];
}

/** Minimal symbol identity needed by the engine and broker adapters. */
export interface NativeSymbol {
  /** Universal symbol, e.g. `NSE:RELIANCE`. */
  symbol: string;
  /** Bare ticker, e.g. `RELIANCE`. */
  ticker: string;
  /** Listing exchange, e.g. `NSE`. */
  exchange: string;
  /** Broker-native instrument key, e.g. `NSE_EQ|INE002A01018`. */
  instrumentKey: string;
}

/**
 * A broker adapter. The engine never sees broker-specific URLs or tokens.
 */
export interface BrokerAdapter {
  /** Completed bars strictly before the current session (or the current day for daily+). */
  fetchHistorical(
    symbol: NativeSymbol,
    plan: TimeframePlan,
    range: BarRange,
  ): Promise<Bar[]>;

  /** Current-session bars for the source interval (today's daily bar for daily+). */
  fetchIntraday(
    symbol: NativeSymbol,
    plan: TimeframePlan,
  ): Promise<Bar[]>;

  /** Latest source bar, used for periodic OHLCV reconciliation. Optional. */
  fetchLiveBar?(
    symbol: NativeSymbol,
    plan: TimeframePlan,
  ): Promise<Bar | null>;

  /** Subscribe to normalized ticks. Optional; the engine can work from polling alone. */
  subscribeTicks?(
    symbols: readonly NativeSymbol[],
    onTick: (tick: Tick) => void,
  ): () => void;
}
