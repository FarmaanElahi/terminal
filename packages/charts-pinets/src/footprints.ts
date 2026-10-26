/**
 * Host-facing order-flow seam behind Pine's `request.footprint()`.
 *
 * Shapes are intentionally narrow so any data provider can implement them
 * without importing PineTS. A provider that cannot serve footprints simply
 * omits the source; PineTS then answers `na` for every footprint request.
 */

export interface FootprintLevel {
  /** Low edge of the price bucket. */
  price: number;
  /** Volume executed by buy aggressors. */
  buyVolume: number;
  /** Volume executed by sell aggressors. */
  sellVolume: number;
}

export interface FootprintBar {
  /** Bar open time in epoch milliseconds, matching the chart bar. */
  openTime: number;
  /** Informational source bucket size. */
  tick?: number;
  levels: FootprintLevel[];
}

export interface FootprintRange {
  from?: number;
  to?: number;
  limit?: number;
}

/** Fetch per-bar footprints for a symbol/timeframe window. */
export type FootprintSource = (
  symbol: string,
  timeframe: string,
  range: FootprintRange,
) => Promise<FootprintBar[]>;
