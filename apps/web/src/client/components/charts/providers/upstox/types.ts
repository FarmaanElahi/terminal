/** Internal value types for the Upstox adapter. */

export interface Bar {
  /** Bar open time, UTC milliseconds. */
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export type TimeframeUnit = "s" | "m" | "h" | "D" | "W" | "M";

export type Timeframe = `${number}${TimeframeUnit}`;

export interface SessionInfo {
  timezone: string;
  open: string;
  close: string;
  weekdays: readonly number[];
}

export interface UpstoxSymbolDescriptor {
  ticker: string;
  description?: string;
  name?: string;
  type?: string;
  group?: string;
  default?: boolean;
  market?: string;
  prefix?: string;
  provider?: string;
  exchange?: string;
  currency?: string;
  baseCurrency?: string;
  priceScale?: number;
  minTick?: number;
  timezone?: string;
  session?: SessionInfo;
  dataStatus?: string;
  hasEmptyBars?: boolean;
  iconUrl?: string;
  supportedTimeframes?: readonly Timeframe[];
}

export interface UpstoxBarRange {
  from?: number;
  to?: number;
  limit?: number;
  session?: string;
  signal?: AbortSignal;
  adjustments?: "raw" | "split" | "dividend";
  fields?: readonly string[];
}

export type UpstoxCalendarWindow = readonly [number, number];
