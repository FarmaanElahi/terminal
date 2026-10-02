/**
 * Core type definitions, buffer layouts, and DTO contracts for ScannerDO.
 * Zero non-null assertions (!).
 */

import type { OhlcvView } from "@terminal/shared";

// ─── Buffer Layout Constants ──────────────────────────────────────────────────
export const BAR_COUNT_1D = 500;
export const BAR_COUNT_1W = 200;
export const BAR_COUNT_1M = 100;
export const TOTAL_BAR_COUNT = BAR_COUNT_1D + BAR_COUNT_1W + BAR_COUNT_1M; // 800 bars
export const BAR_COUNT = BAR_COUNT_1D; // Default daily alias

export const BYTES_PER_FIELD = 4; // Float32
export const FIELD_COUNT = 5;     // Open, High, Low, Close, Volume (No per-stock timestamp)
export const BYTES_PER_BAR = FIELD_COUNT * BYTES_PER_FIELD; // 20 bytes

export const BYTES_PER_STOCK_1D = BAR_COUNT_1D * BYTES_PER_BAR; // 10,000 bytes
export const BYTES_PER_STOCK_1W = BAR_COUNT_1W * BYTES_PER_BAR; //  4,000 bytes
export const BYTES_PER_STOCK_1M = BAR_COUNT_1M * BYTES_PER_BAR; //  2,000 bytes
export const BYTES_PER_STOCK = BYTES_PER_STOCK_1D + BYTES_PER_STOCK_1W + BYTES_PER_STOCK_1M; // 16,000 bytes

export const DEFAULT_MATRIX_CAPACITY = 500;

// Columnar field byte offsets within 1D sub-block (10,000 bytes)
export const FIELD_BYTES_1D = BAR_COUNT_1D * BYTES_PER_FIELD; // 2,000 bytes
export const FIELD_BYTES = FIELD_BYTES_1D;
export const OFFSET_OPEN = 0;
export const OFFSET_HIGH = FIELD_BYTES_1D;       // 2,000
export const OFFSET_LOW = FIELD_BYTES_1D * 2;    // 4,000
export const OFFSET_CLOSE = FIELD_BYTES_1D * 3;  // 6,000
export const OFFSET_VOLUME = FIELD_BYTES_1D * 4; // 8,000

// Sub-block offsets within each 16,000-byte stock block
export const OFFSET_TIMEFRAME_1D = 0;
export const OFFSET_TIMEFRAME_1W = BYTES_PER_STOCK_1D; // 10,000
export const OFFSET_TIMEFRAME_1M = BYTES_PER_STOCK_1D + BYTES_PER_STOCK_1W; // 14,000

export type Timeframe = "1D" | "1W" | "1M";

export function getBarCountForTimeframe(tf: Timeframe | string = "1D"): number {
  switch (tf) {
    case "1W":
      return BAR_COUNT_1W;
    case "1M":
      return BAR_COUNT_1M;
    case "1D":
    default:
      return BAR_COUNT_1D;
  }
}

export function getTimeframeByteOffset(tf: Timeframe | string = "1D"): number {
  switch (tf) {
    case "1W":
      return OFFSET_TIMEFRAME_1W;
    case "1M":
      return OFFSET_TIMEFRAME_1M;
    case "1D":
    default:
      return OFFSET_TIMEFRAME_1D;
  }
}

// ─── Domain Models ────────────────────────────────────────────────────────────

export interface StockCandleRow {
  symbol: string;
  stockIndex: number;
  updatedAt: number;
  bars: ArrayBuffer;
}

export interface StockMemoryView {
  symbol: string;
  stockIndex: number;
  view: OhlcvView;
  buffer: ArrayBuffer;
  byteOffset: number;
}

export interface SnapshotBar {
  symbol: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  prevClose?: number;
  timestamp?: number;
  lastBarUpdateTime?: number;
}

export interface TradingViewSnapshotResult {
  bars: Map<string, SnapshotBar>;
  maxUpdateTs: number | null;
}

export interface CompactBarInput {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export interface MultiTimeframeCandles {
  readonly daily: ReadonlyArray<CompactBarInput>;
  readonly weekly: ReadonlyArray<CompactBarInput>;
  readonly monthly: ReadonlyArray<CompactBarInput>;
}

// ─── Screener Query Contracts ─────────────────────────────────────────────────

export type TrueWhen = "now" | "x_bar_ago" | "within_last";
export type ConditionalLogic = "and" | "or";

export interface ScanCondition {
  formula: string;
  timeframe?: Timeframe | string;
  trueWhen?: TrueWhen;
  trueWhenParam?: number;
}

export interface ScanColumn {
  id: string;
  formula: string;
  timeframe?: Timeframe | string;
}

export interface ScanRequest {
  market?: string;
  exchanges?: string[];
  symbols?: string[];
  conditions?: ScanCondition[];
  conditionalLogic?: ConditionalLogic;
  columns?: ScanColumn[];
  sort?: {
    by: string;
    order?: "asc" | "desc";
  };
  page?: {
    offset: number;
    limit: number;
  };
  liveFilter?: boolean;
}

export interface ScanResultRow {
  symbol: string;
  name?: string;
  values: Array<number | boolean | null>;
}

export interface ScanResponse {
  total: number;
  filterCount?: number;
  filteredCount?: number;
  columns: string[];
  rows: ScanResultRow[];
  cached?: boolean;
  snapshotAgeMs?: number;
  durationMs?: number;
  evalDurationMs?: number;
  source?: "upstox" | "tradingview";
  updateType?: "full" | "diff";
}

export interface FeedTelemetryStatus {
  totalTicks: number;
  windowTicks: number;
  ticksPerSec: number;
  activeSymbols1m: number;
  activeSymbolsToday: number;
  totalSubscribed: number;
  silentSymbolsCount: number;
  silentSample?: string[];
}

export interface ScannerStatus {
  ready: boolean;
  stockCount: number;
  maxStocks: number;
  ramBytes: number;
  lastSnapshotTs: number | null;
  snapshotAgeSec: number | null;
  candleVersion: number;
  watermarkTs?: number | null;
  source?: "upstox" | "tradingview";
  circuitBreakerOpen?: boolean;
  circuitBreakerUntil?: number | null;
  feedTelemetry?: FeedTelemetryStatus;
}
