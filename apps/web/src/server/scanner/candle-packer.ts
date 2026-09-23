/**
 * Pure binary packing, unpacking, and ring-buffer shifting for 500-bar columnar buffers.
 * Zero non-null assertions (!). Pure functions with zero I/O or state.
 */

import type { OhlcvView } from "@terminal/shared";
import {
  BAR_COUNT,
  BYTES_PER_STOCK,
  FIELD_BYTES,
  OFFSET_CLOSE,
  OFFSET_HIGH,
  OFFSET_LOW,
  OFFSET_OPEN,
  OFFSET_TIMESTAMP,
  OFFSET_VOLUME,
  type CompactBarInput,
  type SnapshotBar,
} from "./types.js";

/**
 * Encodes an array of candles (up to 500) into a contiguous 12,000-byte ArrayBuffer.
 * If candles.length < 500, candles are right-aligned so the latest candle is at index 499.
 * Leading unused bars contain 0 / NaN.
 */
export function encodeBars(candles: ReadonlyArray<CompactBarInput>): ArrayBuffer {
  const buffer = new ArrayBuffer(BYTES_PER_STOCK);
  populateBuffer(buffer, 0, candles);
  return buffer;
}

/**
 * Populates a slice of an ArrayBuffer starting at byteOffset with candle data.
 */
export function populateBuffer(
  buffer: ArrayBuffer,
  byteOffset: number,
  candles: ReadonlyArray<CompactBarInput>,
): void {
  const tsView = new Uint32Array(buffer, byteOffset + OFFSET_TIMESTAMP, BAR_COUNT);
  const oView = new Float32Array(buffer, byteOffset + OFFSET_OPEN, BAR_COUNT);
  const hView = new Float32Array(buffer, byteOffset + OFFSET_HIGH, BAR_COUNT);
  const lView = new Float32Array(buffer, byteOffset + OFFSET_LOW, BAR_COUNT);
  const cView = new Float32Array(buffer, byteOffset + OFFSET_CLOSE, BAR_COUNT);
  const vView = new Float32Array(buffer, byteOffset + OFFSET_VOLUME, BAR_COUNT);

  // Fill default empty space
  tsView.fill(0);
  oView.fill(Number.NaN);
  hView.fill(Number.NaN);
  lView.fill(Number.NaN);
  cView.fill(Number.NaN);
  vView.fill(0);

  const count = Math.min(candles.length, BAR_COUNT);
  if (count === 0) return;

  const startIdx = BAR_COUNT - count;
  const candleStart = candles.length - count;

  for (let i = 0; i < count; i++) {
    const bar = candles[candleStart + i];
    if (!bar) continue;
    const dest = startIdx + i;
    tsView[dest] = bar.t;
    oView[dest] = bar.o;
    hView[dest] = bar.h;
    lView[dest] = bar.l;
    cView[dest] = bar.c;
    vView[dest] = bar.v;
  }
}

/**
 * Decodes a 12,000-byte block into an array of candles, omitting leading empty/NaN bars.
 */
export function decodeBars(
  buffer: ArrayBuffer,
  byteOffset = 0,
): CompactBarInput[] {
  const tsView = new Uint32Array(buffer, byteOffset + OFFSET_TIMESTAMP, BAR_COUNT);
  const oView = new Float32Array(buffer, byteOffset + OFFSET_OPEN, BAR_COUNT);
  const hView = new Float32Array(buffer, byteOffset + OFFSET_HIGH, BAR_COUNT);
  const lView = new Float32Array(buffer, byteOffset + OFFSET_LOW, BAR_COUNT);
  const cView = new Float32Array(buffer, byteOffset + OFFSET_CLOSE, BAR_COUNT);
  const vView = new Float32Array(buffer, byteOffset + OFFSET_VOLUME, BAR_COUNT);

  const out: CompactBarInput[] = [];
  for (let i = 0; i < BAR_COUNT; i++) {
    const c = cView[i];
    if (c === undefined || Number.isNaN(c)) continue;
    out.push({
      t: tsView[i] ?? 0,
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
 * Shifts the ring buffer left by 1 (drops bar 0) and commits newBar at index 499.
 * Executed during daily EOD rolls.
 */
export function shiftRingBuffer(
  buffer: ArrayBuffer,
  byteOffset: number,
  newBar: CompactBarInput,
): void {
  const ts = new Uint32Array(buffer, byteOffset + OFFSET_TIMESTAMP, BAR_COUNT);
  const o = new Float32Array(buffer, byteOffset + OFFSET_OPEN, BAR_COUNT);
  const h = new Float32Array(buffer, byteOffset + OFFSET_HIGH, BAR_COUNT);
  const l = new Float32Array(buffer, byteOffset + OFFSET_LOW, BAR_COUNT);
  const c = new Float32Array(buffer, byteOffset + OFFSET_CLOSE, BAR_COUNT);
  const v = new Float32Array(buffer, byteOffset + OFFSET_VOLUME, BAR_COUNT);

  ts.copyWithin(0, 1);
  o.copyWithin(0, 1);
  h.copyWithin(0, 1);
  l.copyWithin(0, 1);
  c.copyWithin(0, 1);
  v.copyWithin(0, 1);

  const last = BAR_COUNT - 1;
  ts[last] = newBar.t;
  o[last] = newBar.o;
  h[last] = newBar.h;
  l[last] = newBar.l;
  c[last] = newBar.c;
  v[last] = newBar.v;
}

/**
 * Rolls a stock's 500-bar ring buffer forward by 1 trading session:
 * - Drops bar 0
 * - Shifts bars 1..499 to 0..498 (copyWithin(0, 1))
 * - Bar 499 (yesterday's finalized candle) becomes bar 498 (C.1 / O.1 / H.1 / L.1 / V.1)
 * - Bar 499 is initialized with sessionTimestamp, NaN for O/H/L, prevClose for C, 0 for V
 */
export function rollStockBuffer(
  buffer: ArrayBuffer,
  byteOffset: number,
  sessionTimestamp: number,
): void {
  const ts = new Uint32Array(buffer, byteOffset + OFFSET_TIMESTAMP, BAR_COUNT);
  const o = new Float32Array(buffer, byteOffset + OFFSET_OPEN, BAR_COUNT);
  const h = new Float32Array(buffer, byteOffset + OFFSET_HIGH, BAR_COUNT);
  const l = new Float32Array(buffer, byteOffset + OFFSET_LOW, BAR_COUNT);
  const c = new Float32Array(buffer, byteOffset + OFFSET_CLOSE, BAR_COUNT);
  const v = new Float32Array(buffer, byteOffset + OFFSET_VOLUME, BAR_COUNT);

  const last = BAR_COUNT - 1;
  const prevClose = c[last];

  ts.copyWithin(0, 1);
  o.copyWithin(0, 1);
  h.copyWithin(0, 1);
  l.copyWithin(0, 1);
  c.copyWithin(0, 1);
  v.copyWithin(0, 1);

  const baseline = prevClose !== undefined && !Number.isNaN(prevClose) ? prevClose : Number.NaN;
  ts[last] = sessionTimestamp;
  o[last] = baseline;
  h[last] = baseline;
  l[last] = baseline;
  c[last] = baseline;
  v[last] = 0;
}

/**
 * Patches bar index 499 in-place with today's live snapshot data.
 * Zero allocations, zero disk writes.
 */
export function patchLiveBar(
  buffer: ArrayBuffer,
  byteOffset: number,
  snapshot: SnapshotBar,
): void {
  const o = new Float32Array(buffer, byteOffset + OFFSET_OPEN, BAR_COUNT);
  const h = new Float32Array(buffer, byteOffset + OFFSET_HIGH, BAR_COUNT);
  const l = new Float32Array(buffer, byteOffset + OFFSET_LOW, BAR_COUNT);
  const c = new Float32Array(buffer, byteOffset + OFFSET_CLOSE, BAR_COUNT);
  const v = new Float32Array(buffer, byteOffset + OFFSET_VOLUME, BAR_COUNT);

  const last = BAR_COUNT - 1;
  if (!Number.isNaN(snapshot.open)) o[last] = snapshot.open;
  if (!Number.isNaN(snapshot.high)) h[last] = snapshot.high;
  if (!Number.isNaN(snapshot.low)) l[last] = snapshot.low;
  if (!Number.isNaN(snapshot.close)) c[last] = snapshot.close;
  if (!Number.isNaN(snapshot.volume)) v[last] = snapshot.volume;

  // Align previous close on bar 498 (C.1) if official exchange previous close is provided
  if (snapshot.prevClose !== undefined && snapshot.prevClose > 0) {
    c[last - 1] = snapshot.prevClose;
  }

  if (snapshot.timestamp !== undefined && snapshot.timestamp > 0) {
    const ts = new Uint32Array(buffer, byteOffset + OFFSET_TIMESTAMP, BAR_COUNT);
    ts[last] = snapshot.timestamp;
  }
}

/**
 * Fast zero-allocation copy of Float32 stock buffer into a Float64Array scratch view
 * required by @terminal/shared evaluator.
 */
export function populateScratchView(
  buffer: ArrayBuffer,
  byteOffset: number,
  target: OhlcvView,
  lookback = BAR_COUNT,
): void {
  const lb = Math.min(Math.max(1, lookback), BAR_COUNT);
  const startIdx = BAR_COUNT - lb;

  const oView = new Float32Array(buffer, byteOffset + OFFSET_OPEN, BAR_COUNT);
  const hView = new Float32Array(buffer, byteOffset + OFFSET_HIGH, BAR_COUNT);
  const lView = new Float32Array(buffer, byteOffset + OFFSET_LOW, BAR_COUNT);
  const cView = new Float32Array(buffer, byteOffset + OFFSET_CLOSE, BAR_COUNT);
  const vView = new Float32Array(buffer, byteOffset + OFFSET_VOLUME, BAR_COUNT);

  for (let i = 0; i < lb; i++) {
    const src = startIdx + i;
    target.open[i] = oView[src] ?? Number.NaN;
    target.high[i] = hView[src] ?? Number.NaN;
    target.low[i] = lView[src] ?? Number.NaN;
    target.close[i] = cView[src] ?? Number.NaN;
    target.volume[i] = vView[src] ?? 0;
  }
}
