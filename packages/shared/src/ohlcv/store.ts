/**
 * OHLCV ring-buffer store — column-oriented Float64Arrays, keyed by
 * `(symbol, timeframe)`.
 *
 * Port of terminal-data/src/terminal/market_feed/store.py, simplified:
 *   - Pure sync (no asyncio).
 *   - Returns `OhlcvView` suitable for the formula evaluator — zero copies.
 *   - Ring buffer wraps on capacity (oldest rows are dropped).
 */

import type { OhlcvView } from "../formula/evaluator.js";

const DEFAULT_CAPACITY = 10_000;

export interface Candle {
  /** Unix seconds. */
  readonly t: number;
  readonly o: number;
  readonly h: number;
  readonly l: number;
  readonly c: number;
  readonly v: number;
}

interface Slot {
  readonly capacity: number;
  timestamps: Float64Array;
  open: Float64Array;
  high: Float64Array;
  low: Float64Array;
  close: Float64Array;
  volume: Float64Array;
  size: number;
}

function makeKey(symbol: string, timeframe: string): string {
  return `${symbol}|${timeframe}`;
}

function allocate(capacity: number): Slot {
  return {
    capacity,
    timestamps: new Float64Array(capacity),
    open: new Float64Array(capacity),
    high: new Float64Array(capacity),
    low: new Float64Array(capacity),
    close: new Float64Array(capacity),
    volume: new Float64Array(capacity),
    size: 0,
  };
}

export class OhlcvStore {
  private readonly slots = new Map<string, Slot>();

  constructor(private readonly capacity = DEFAULT_CAPACITY) {}

  private ensure(symbol: string, timeframe: string): Slot {
    const key = makeKey(symbol, timeframe);
    let slot = this.slots.get(key);
    if (slot === undefined) {
      slot = allocate(this.capacity);
      this.slots.set(key, slot);
    }
    return slot;
  }

  /**
   * Replace the buffer with a chronologically-sorted, de-duplicated history.
   * If `candles.length` exceeds capacity, only the most recent `capacity`
   * rows are kept.
   */
  loadHistory(symbol: string, timeframe: string, candles: readonly Candle[]): void {
    const slot = this.ensure(symbol, timeframe);
    if (candles.length === 0) {
      slot.size = 0;
      return;
    }
    // Sort chronologically and dedupe by timestamp (keep last).
    const byTs = new Map<number, Candle>();
    for (const c of candles) byTs.set(c.t, c);
    const sorted = [...byTs.values()].sort((a, b) => a.t - b.t);
    const n = Math.min(sorted.length, slot.capacity);
    const start = sorted.length - n;
    for (let i = 0; i < n; i++) {
      const c = sorted[start + i]!;
      slot.timestamps[i] = c.t;
      slot.open[i] = c.o;
      slot.high[i] = c.h;
      slot.low[i] = c.l;
      slot.close[i] = c.c;
      slot.volume[i] = c.v;
    }
    slot.size = n;
  }

  /**
   * Replace the buffer directly from typed-array column buffers — the fast
   * path used by the IDB cache, which now stores bars column-wise to
   * avoid the structured-clone cost of millions of `{t,o,h,l,c,v}`
   * objects on cold load.
   *
   * Buffers must be the same length, already chronologically sorted, and
   * de-duplicated. We trust the caller because the cache writer (us)
   * controls all of those invariants — re-validating per row would
   * defeat the whole reason this path exists.
   */
  loadHistoryColumns(
    symbol: string,
    timeframe: string,
    cols: {
      readonly t: ArrayLike<number>;
      readonly o: ArrayLike<number>;
      readonly h: ArrayLike<number>;
      readonly l: ArrayLike<number>;
      readonly c: ArrayLike<number>;
      readonly v: ArrayLike<number>;
    },
  ): void {
    const slot = this.ensure(symbol, timeframe);
    const len = cols.t.length;
    if (len === 0) {
      slot.size = 0;
      return;
    }
    const n = Math.min(len, slot.capacity);
    const start = len - n;
    if (
      start === 0 &&
      cols.t instanceof Float64Array &&
      cols.o instanceof Float64Array &&
      cols.h instanceof Float64Array &&
      cols.l instanceof Float64Array &&
      cols.c instanceof Float64Array &&
      cols.v instanceof Float64Array &&
      n === slot.timestamps.length
    ) {
      // Hot path: incoming buffers are full-capacity Float64Arrays. One
      // typed-array copy each instead of an N-element loop.
      slot.timestamps.set(cols.t);
      slot.open.set(cols.o);
      slot.high.set(cols.h);
      slot.low.set(cols.l);
      slot.close.set(cols.c);
      slot.volume.set(cols.v);
    } else {
      for (let i = 0; i < n; i++) {
        slot.timestamps[i] = cols.t[start + i]!;
        slot.open[i] = cols.o[start + i]!;
        slot.high[i] = cols.h[start + i]!;
        slot.low[i] = cols.l[start + i]!;
        slot.close[i] = cols.c[start + i]!;
        slot.volume[i] = cols.v[start + i]!;
      }
    }
    slot.size = n;
  }

  /** Append or in-place-update the latest candle. */
  addRealtime(symbol: string, timeframe: string, candle: Candle): void {
    const slot = this.ensure(symbol, timeframe);
    const { size, capacity } = slot;

    if (size > 0 && slot.timestamps[size - 1] === candle.t) {
      const j = size - 1;
      slot.open[j] = candle.o;
      slot.high[j] = candle.h;
      slot.low[j] = candle.l;
      slot.close[j] = candle.c;
      slot.volume[j] = candle.v;
      return;
    }

    let idx: number;
    if (size >= capacity) {
      // Shift left by one — ring-buffer semantics.
      slot.timestamps.copyWithin(0, 1);
      slot.open.copyWithin(0, 1);
      slot.high.copyWithin(0, 1);
      slot.low.copyWithin(0, 1);
      slot.close.copyWithin(0, 1);
      slot.volume.copyWithin(0, 1);
      idx = capacity - 1;
    } else {
      idx = size;
      slot.size = size + 1;
    }
    slot.timestamps[idx] = candle.t;
    slot.open[idx] = candle.o;
    slot.high[idx] = candle.h;
    slot.low[idx] = candle.l;
    slot.close[idx] = candle.c;
    slot.volume[idx] = candle.v;
  }

  /** Number of rows currently stored for this (symbol, timeframe). */
  size(symbol: string, timeframe: string): number {
    return this.slots.get(makeKey(symbol, timeframe))?.size ?? 0;
  }

  /** Full view (may include trailing capacity — always slice by size). */
  private rawSlot(symbol: string, timeframe: string): Slot | undefined {
    return this.slots.get(makeKey(symbol, timeframe));
  }

  /**
   * Return a zero-copy view sized to `size`. Ideal for the evaluator.
   * Returns null when the buffer is empty / not loaded.
   */
  getView(symbol: string, timeframe: string): OhlcvView | null {
    const slot = this.rawSlot(symbol, timeframe);
    if (slot === undefined || slot.size === 0) return null;
    const n = slot.size;
    return {
      length: n,
      open: slot.open.subarray(0, n),
      high: slot.high.subarray(0, n),
      low: slot.low.subarray(0, n),
      close: slot.close.subarray(0, n),
      volume: slot.volume.subarray(0, n),
      timestamp: slot.timestamps.subarray(0, n),
    };
  }

  /**
   * Return a tail view of the last `lookback` rows — this is the slice the
   * screener actually needs when the formula's lookback is small.
   */
  getTailView(
    symbol: string,
    timeframe: string,
    lookback: number,
  ): OhlcvView | null {
    const slot = this.rawSlot(symbol, timeframe);
    if (slot === undefined || slot.size === 0) return null;
    const n = Math.min(lookback, slot.size);
    const start = slot.size - n;
    const end = slot.size;
    return {
      length: n,
      open: slot.open.subarray(start, end),
      high: slot.high.subarray(start, end),
      low: slot.low.subarray(start, end),
      close: slot.close.subarray(start, end),
      volume: slot.volume.subarray(start, end),
      timestamp: slot.timestamps.subarray(start, end),
    };
  }

  /** Iterate all (symbol, timeframe) pairs currently loaded. */
  *keys(): Iterable<{ symbol: string; timeframe: string }> {
    for (const key of this.slots.keys()) {
      const idx = key.indexOf("|");
      yield { symbol: key.slice(0, idx), timeframe: key.slice(idx + 1) };
    }
  }

  clear(): void {
    this.slots.clear();
  }
}
