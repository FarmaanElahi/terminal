/**
 * Core type definitions, buffer layouts, and DTO contracts for ScannerDO.
 * Zero non-null assertions (!).
 */

import type { OhlcvView } from "@terminal/shared";

// ─── Buffer Layout Constants ──────────────────────────────────────────────────
export const BAR_COUNT = 500;
export const BYTES_PER_FIELD = 4; // Uint32 / Float32
export const FIELD_COUNT = 6;     // timestamp, open, high, low, close, volume
export const BYTES_PER_BAR = FIELD_COUNT * BYTES_PER_FIELD; // 24 bytes
export const BYTES_PER_STOCK = BAR_COUNT * BYTES_PER_BAR;   // 12,000 bytes

export const DEFAULT_MATRIX_CAPACITY = 500;

// Columnar field byte offsets within each 12,000-byte stock block
export const FIELD_BYTES = BAR_COUNT * BYTES_PER_FIELD; // 2,000 bytes
export const OFFSET_TIMESTAMP = 0;
export const OFFSET_OPEN = FIELD_BYTES;                 // 2,000
export const OFFSET_HIGH = FIELD_BYTES * 2;             // 4,000
export const OFFSET_LOW = FIELD_BYTES * 3;              // 6,000
export const OFFSET_CLOSE = FIELD_BYTES * 4;            // 8,000
export const OFFSET_VOLUME = FIELD_BYTES * 5;           // 10,000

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

// ─── Screener Query Contracts ─────────────────────────────────────────────────

export type TrueWhen = "now" | "x_bar_ago" | "within_last";
export type ConditionalLogic = "and" | "or";

export interface ScanCondition {
  formula: string;
  trueWhen?: TrueWhen;
  trueWhenParam?: number;
}

export interface ScanColumn {
  id: string;
  formula: string;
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
