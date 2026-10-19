/**
 * Pure binary packing, unpacking, and ring-buffer shifting for 5-field multi-timeframe buffers.
 * Zero non-null assertions (!). Pure functions with zero I/O or state.
 *
 * Layout per stock: 16,000 bytes
 * - 0..9,999:     1D Daily (500 bars x 5 Float32 fields = 10,000 bytes)
 * - 10,000..13,999: 1W Weekly (200 bars x 5 Float32 fields = 4,000 bytes)
 * - 14,000..15,999: 1M Monthly (100 bars x 5 Float32 fields = 2,000 bytes)
 */

import type { OhlcvView } from "@terminal/shared";
import {
  BAR_COUNT_1D,
  BAR_COUNT_1W,
  BAR_COUNT_1M,
  BYTES_PER_STOCK,
  BYTES_PER_STOCK_1D,
  BYTES_PER_STOCK_1W,
  BYTES_PER_STOCK_1M,
  OFFSET_TIMEFRAME_1D,
  OFFSET_TIMEFRAME_1W,
  OFFSET_TIMEFRAME_1M,
  getBarCountForTimeframe,
  getTimeframeByteOffset,
  type CompactBarInput,
  type MultiTimeframeCandles,
  type SnapshotBar,
  type Timeframe,
} from "./types.js";

/**
 * Populates a single timeframe's 5-field Float32 sub-block in columnar format:
 * [Open: N*4 bytes][High: N*4 bytes][Low: N*4 bytes][Close: N*4 bytes][Volume: N*4 bytes]
 */
export function populateTimeframeBuffer(
  buffer: ArrayBuffer,
  byteOffset: number,
  barCount: number,
  candles: ReadonlyArray<CompactBarInput>,
): void {
  const fieldBytes = barCount * 4;

  const oView = new Float32Array(buffer, byteOffset, barCount);
  const hView = new Float32Array(buffer, byteOffset + fieldBytes, barCount);
  const lView = new Float32Array(buffer, byteOffset + fieldBytes * 2, barCount);
  const cView = new Float32Array(buffer, byteOffset + fieldBytes * 3, barCount);
  const vView = new Float32Array(buffer, byteOffset + fieldBytes * 4, barCount);

  oView.fill(Number.NaN);
  hView.fill(Number.NaN);
  lView.fill(Number.NaN);
  cView.fill(Number.NaN);
  vView.fill(0);

  const count = Math.min(candles.length, barCount);
  if (count === 0) return;

  const startIdx = barCount - count;
  const candleStart = candles.length - count;

  for (let i = 0; i < count; i++) {
    const bar = candles[candleStart + i];
    if (!bar) continue;
    const dest = startIdx + i;
    oView[dest] = bar.o;
    hView[dest] = bar.h;
    lView[dest] = bar.l;
    cView[dest] = bar.c;
    vView[dest] = bar.v;
  }
}

/**
 * Encodes multi-timeframe candles into a contiguous 16,000-byte ArrayBuffer.
 */
export function encodeMultiTimeframeBars(candles: MultiTimeframeCandles): ArrayBuffer {
  const buffer = new ArrayBuffer(BYTES_PER_STOCK);
  populateMultiTimeframeStock(buffer, 0, candles);
  return buffer;
}

/**
 * Populates all 3 timeframes (1D, 1W, 1M) for a stock at the given byte offset.
 */
export function populateMultiTimeframeStock(
  buffer: ArrayBuffer,
  byteOffset: number,
  candles: MultiTimeframeCandles,
): void {
  populateTimeframeBuffer(
    buffer,
    byteOffset + OFFSET_TIMEFRAME_1D,
    BAR_COUNT_1D,
    candles.daily,
  );
  populateTimeframeBuffer(
    buffer,
    byteOffset + OFFSET_TIMEFRAME_1W,
    BAR_COUNT_1W,
    candles.weekly,
  );
  populateTimeframeBuffer(
    buffer,
    byteOffset + OFFSET_TIMEFRAME_1M,
    BAR_COUNT_1M,
    candles.monthly,
  );
}

/**
 * Backward compatibility wrapper for encoding daily candles alone into 16,000-byte buffer.
 */
export function encodeBars(candles: ReadonlyArray<CompactBarInput>): ArrayBuffer {
  return encodeMultiTimeframeBars({
    daily: candles,
    weekly: [],
    monthly: [],
  });
}

/**
 * Decodes a timeframe sub-block into an array of CompactBarInput candles.
 */
export function decodeTimeframeBars(
  buffer: ArrayBuffer,
  byteOffset = 0,
  timeframe: Timeframe | string = "1D",
): CompactBarInput[] {
  const barCount = getBarCountForTimeframe(timeframe);
  const subOffset = byteOffset + getTimeframeByteOffset(timeframe);
  const fieldBytes = barCount * 4;

  const oView = new Float32Array(buffer, subOffset, barCount);
  const hView = new Float32Array(buffer, subOffset + fieldBytes, barCount);
  const lView = new Float32Array(buffer, subOffset + fieldBytes * 2, barCount);
  const cView = new Float32Array(buffer, subOffset + fieldBytes * 3, barCount);
  const vView = new Float32Array(buffer, subOffset + fieldBytes * 4, barCount);

  const out: CompactBarInput[] = [];
  for (let i = 0; i < barCount; i++) {
    const c = cView[i];
    if (c === undefined || Number.isNaN(c)) continue;
    out.push({
      t: 0,
      o: oView[i] ?? 0,
      h: hView[i] ?? 0,
      l: lView[i] ?? 0,
      c,
      v: vView[i] ?? 0,
    });
  }
  return out;
}

/**
 * Backward-compatibility helper: decodes daily (1D) bars from buffer.
 */
export function decodeBars(buffer: ArrayBuffer, byteOffset = 0): CompactBarInput[] {
  return decodeTimeframeBars(buffer, byteOffset, "1D");
}

/**
 * Fast zero-allocation copy of Float32 stock buffer for a specific timeframe into
 * a Float64Array scratch view required by @terminal/shared evaluator.
 */
export function populateScratchView(
  buffer: ArrayBuffer,
  byteOffset: number,
  target: OhlcvView,
  lookback = BAR_COUNT_1D,
  timeframe: Timeframe | string = "1D",
): void {
  const barCount = getBarCountForTimeframe(timeframe);
  const subOffset = byteOffset + getTimeframeByteOffset(timeframe);
  const fieldBytes = barCount * 4;

  const lb = Math.min(Math.max(1, lookback), barCount);
  const startIdx = barCount - lb;

  const oView = new Float32Array(buffer, subOffset, barCount);
  const hView = new Float32Array(buffer, subOffset + fieldBytes, barCount);
  const lView = new Float32Array(buffer, subOffset + fieldBytes * 2, barCount);
  const cView = new Float32Array(buffer, subOffset + fieldBytes * 3, barCount);
  const vView = new Float32Array(buffer, subOffset + fieldBytes * 4, barCount);

  for (let i = 0; i < lb; i++) {
    const src = startIdx + i;
    target.open[i] = oView[src] ?? Number.NaN;
    target.high[i] = hView[src] ?? Number.NaN;
    target.low[i] = lView[src] ?? Number.NaN;
    target.close[i] = cView[src] ?? Number.NaN;
    target.volume[i] = vView[src] ?? 0;
  }
}

/**
 * Shifts a single timeframe ring buffer left by 1 and resets the latest bar.
 */
function shiftTimeframeRingBuffer(
  buffer: ArrayBuffer,
  subOffset: number,
  barCount: number,
): void {
  const fieldBytes = barCount * 4;
  const o = new Float32Array(buffer, subOffset, barCount);
  const h = new Float32Array(buffer, subOffset + fieldBytes, barCount);
  const l = new Float32Array(buffer, subOffset + fieldBytes * 2, barCount);
  const c = new Float32Array(buffer, subOffset + fieldBytes * 3, barCount);
  const v = new Float32Array(buffer, subOffset + fieldBytes * 4, barCount);

  const last = barCount - 1;
  const prevClose = c[last];

  o.copyWithin(0, 1);
  h.copyWithin(0, 1);
  l.copyWithin(0, 1);
  c.copyWithin(0, 1);
  v.copyWithin(0, 1);

  const baseline = prevClose !== undefined && !Number.isNaN(prevClose) ? prevClose : Number.NaN;
  o[last] = Number.NaN;
  h[last] = Number.NaN;
  l[last] = Number.NaN;
  c[last] = baseline;
  v[last] = 0;
}

/**
 * Rolls daily ring buffer (bar 499 -> 498).
 */
export function rollDailyBuffer(buffer: ArrayBuffer, byteOffset: number): void {
  shiftTimeframeRingBuffer(buffer, byteOffset + OFFSET_TIMEFRAME_1D, BAR_COUNT_1D);
}

/**
 * Rolls weekly ring buffer (bar 199 -> 198).
 */
export function rollWeeklyBuffer(buffer: ArrayBuffer, byteOffset: number): void {
  shiftTimeframeRingBuffer(buffer, byteOffset + OFFSET_TIMEFRAME_1W, BAR_COUNT_1W);
}

/**
 * Rolls monthly ring buffer (bar 99 -> 98).
 */
export function rollMonthlyBuffer(buffer: ArrayBuffer, byteOffset: number): void {
  shiftTimeframeRingBuffer(buffer, byteOffset + OFFSET_TIMEFRAME_1M, BAR_COUNT_1M);
}

/**
 * Backward compatibility alias for rollDailyBuffer.
 */
export function rollStockBuffer(
  buffer: ArrayBuffer,
  byteOffset: number,
  _sessionTimestamp?: number,
): void {
  rollDailyBuffer(buffer, byteOffset);
}

/**
 * Patches today's live price across Daily (499), Weekly (199), and Monthly (99) candles in-place.
 * Reconciles volume using delta calculation to avoid compounding addition bugs across higher timeframes.
 */
export function patchLiveMultiTimeframeBar(
  buffer: ArrayBuffer,
  byteOffset: number,
  snapshot: SnapshotBar,
): void {
  const subOffset1D = byteOffset + OFFSET_TIMEFRAME_1D;
  const fieldBytes1D = BAR_COUNT_1D * 4;
  const v1D = new Float32Array(buffer, subOffset1D + fieldBytes1D * 4, BAR_COUNT_1D);
  const last1D = BAR_COUNT_1D - 1;
  const curDailyV = v1D[last1D];
  const oldV = curDailyV === undefined || Number.isNaN(curDailyV) ? 0 : curDailyV;

  let deltaV = 0;
  if (!Number.isNaN(snapshot.volume) && snapshot.volume >= 0) {
    const targetV = Math.max(oldV, snapshot.volume);
    deltaV = targetV - oldV;
    v1D[last1D] = targetV;
  }

  // 1. Patch Daily bar (bar 499)
  patchTimeframeBar(buffer, subOffset1D, BAR_COUNT_1D, snapshot, false, 0);

  // 2. Patch Weekly bar (bar 199) with deltaV
  patchTimeframeBar(
    buffer,
    byteOffset + OFFSET_TIMEFRAME_1W,
    BAR_COUNT_1W,
    snapshot,
    true,
    deltaV,
  );

  // 3. Patch Monthly bar (bar 99) with deltaV
  patchTimeframeBar(
    buffer,
    byteOffset + OFFSET_TIMEFRAME_1M,
    BAR_COUNT_1M,
    snapshot,
    true,
    deltaV,
  );
}

/**
 * Backward compatibility alias.
 */
export function patchLiveBar(
  buffer: ArrayBuffer,
  byteOffset: number,
  snapshot: SnapshotBar,
): void {
  patchLiveMultiTimeframeBar(buffer, byteOffset, snapshot);
}

function patchTimeframeBar(
  buffer: ArrayBuffer,
  subOffset: number,
  barCount: number,
  snapshot: SnapshotBar,
  isHigherTf: boolean,
  deltaV: number,
): void {
  const fieldBytes = barCount * 4;
  const o = new Float32Array(buffer, subOffset, barCount);
  const h = new Float32Array(buffer, subOffset + fieldBytes, barCount);
  const l = new Float32Array(buffer, subOffset + fieldBytes * 2, barCount);
  const c = new Float32Array(buffer, subOffset + fieldBytes * 3, barCount);
  const v = new Float32Array(buffer, subOffset + fieldBytes * 4, barCount);

  const last = barCount - 1;

  if (!Number.isNaN(snapshot.close)) {
    c[last] = snapshot.close;
  }

  if (!isHigherTf) {
    if (!Number.isNaN(snapshot.open)) {
      o[last] = snapshot.open;
    } else if (Number.isNaN(o[last]) && !Number.isNaN(snapshot.close)) {
      o[last] = snapshot.close;
    }

    if (!Number.isNaN(snapshot.high)) {
      h[last] = snapshot.high;
    } else if (!Number.isNaN(snapshot.close)) {
      const curH = h[last];
      if (curH === undefined || Number.isNaN(curH) || snapshot.close > curH) {
        h[last] = snapshot.close;
      }
    }

    if (!Number.isNaN(snapshot.low)) {
      l[last] = snapshot.low;
    } else if (!Number.isNaN(snapshot.close)) {
      const curL = l[last];
      if (curL === undefined || curL === 0 || Number.isNaN(curL) || snapshot.close < curL) {
        l[last] = snapshot.close;
      }
    }

    if (snapshot.prevClose !== undefined && snapshot.prevClose > 0) {
      c[last - 1] = snapshot.prevClose;
    }
  } else {
    // For Weekly and Monthly: expand High and Low, update Close, accumulate Volume delta
    if (!Number.isNaN(snapshot.open)) {
      if (Number.isNaN(o[last])) o[last] = snapshot.open;
    } else if (Number.isNaN(o[last]) && !Number.isNaN(snapshot.close)) {
      o[last] = snapshot.close;
    }

    const targetH = !Number.isNaN(snapshot.high) ? snapshot.high : snapshot.close;
    if (!Number.isNaN(targetH)) {
      const curH = h[last];
      h[last] = curH === undefined || Number.isNaN(curH) ? targetH : Math.max(curH, targetH);
    }

    const targetL = !Number.isNaN(snapshot.low) ? snapshot.low : snapshot.close;
    if (!Number.isNaN(targetL) && targetL > 0) {
      const curL = l[last];
      l[last] = curL === undefined || Number.isNaN(curL) || curL === 0 ? targetL : Math.min(curL, targetL);
    }

    if (deltaV > 0) {
      const curV = v[last];
      v[last] = (curV === undefined || Number.isNaN(curV) ? 0 : curV) + deltaV;
    }
  }
}
