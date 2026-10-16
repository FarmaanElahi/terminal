/**
 * Test helpers: deterministic OHLCV fixtures + reference
 * implementations (SMA, EMA, rolling min/max, shift). Used only by *.test.ts.
 */

import type { OhlcvView } from "./evaluator.js";

/** Seeded pseudo-random number generator (Mulberry32) for deterministic fixtures. */
export function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let x = t;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** Box-Muller transform for a standard-normal sample. */
export function randn(rng: () => number): number {
  const u1 = Math.max(rng(), 1e-12);
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/** Build a sample OHLCV view (100 bars) — analogous to sample_df in pytest. */
export function sampleOhlcv(n = 100, seed = 42): OhlcvView {
  const rng = mulberry32(seed);
  const close = new Float64Array(n);
  const high = new Float64Array(n);
  const low = new Float64Array(n);
  const open = new Float64Array(n);
  const volume = new Float64Array(n);

  let running = 100;
  for (let i = 0; i < n; i++) {
    running += randn(rng) * 0.5;
    close[i] = running;
    high[i] = running + Math.abs(randn(rng)) * 0.5;
    low[i] = running - Math.abs(randn(rng)) * 0.5;
    open[i] = running + randn(rng) * 0.2;
    volume[i] = Math.abs(randn(rng) * 1000) + 500;
  }
  return { length: n, open, high, low, close, volume };
}

/** Tiny 4-bar fixture — mirrors small_df in pytest. */
export function smallOhlcv(): OhlcvView {
  return {
    length: 4,
    open: new Float64Array([100, 105, 110, 108]),
    high: new Float64Array([105, 112, 115, 120]),
    low: new Float64Array([95, 100, 105, 105]),
    close: new Float64Array([103, 108, 112, 115]),
    volume: new Float64Array([1000, 1100, 1200, 1500]),
  };
}

// ---------------------------------------------------------------------------
// Reference implementations (used only for test assertions).
// ---------------------------------------------------------------------------

/** rolling(period).mean() — first period-1 values are NaN. */
export function refSMA(src: Float64Array, period: number): Float64Array {
  const n = src.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    if (i < period - 1) {
      out[i] = NaN;
      continue;
    }
    let sum = 0;
    let nan = false;
    for (let j = i - period + 1; j <= i; j++) {
      const v = src[j] ?? NaN;
      if (Number.isNaN(v)) {
        nan = true;
        break;
      }
      sum += v;
    }
    out[i] = nan ? NaN : sum / period;
  }
  return out;
}

/** ewm(span=p, adjust=False).mean() — no NaN for clean input. */
export function refEMA(src: Float64Array, period: number): Float64Array {
  const alpha = 2 / (period + 1);
  const n = src.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  out[0] = src[0] ?? NaN;
  for (let i = 1; i < n; i++) {
    const s = src[i] ?? NaN;
    const prev = out[i - 1] ?? NaN;
    out[i] = alpha * s + (1 - alpha) * prev;
  }
  return out;
}

/** Series.shift(N) — first N values become NaN. */
export function refShift(src: Float64Array, periods: number): Float64Array {
  const n = src.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const src_i = i - periods;
    out[i] = src_i >= 0 && src_i < n ? (src[src_i] ?? NaN) : NaN;
  }
  return out;
}

/** rolling(p).min() / rolling(p).max() */
export function refRolling(
  src: Float64Array,
  period: number,
  kind: "min" | "max",
): Float64Array {
  const n = src.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    if (i < period - 1) {
      out[i] = NaN;
      continue;
    }
    let best = kind === "min" ? Infinity : -Infinity;
    let nan = false;
    for (let j = i - period + 1; j <= i; j++) {
      const v = src[j] ?? NaN;
      if (Number.isNaN(v)) {
        nan = true;
        break;
      }
      if (kind === "min" ? v < best : v > best) best = v;
    }
    out[i] = nan ? NaN : best;
  }
  return out;
}

// ---------------------------------------------------------------------------
// assertion helpers
// ---------------------------------------------------------------------------

export function approxEqual(
  a: Float64Array,
  b: Float64Array,
  rtol = 1e-7,
  atol = 1e-10,
): { ok: true } | { ok: false; index: number; a: number; b: number } {
  if (a.length !== b.length) {
    return { ok: false, index: -1, a: a.length, b: b.length };
  }
  for (let i = 0; i < a.length; i++) {
    const x = a[i] ?? NaN;
    const y = b[i] ?? NaN;
    const bothNaN = Number.isNaN(x) && Number.isNaN(y);
    if (bothNaN) continue;
    if (Number.isNaN(x) || Number.isNaN(y)) {
      return { ok: false, index: i, a: x, b: y };
    }
    const diff = Math.abs(x - y);
    const tol = atol + rtol * Math.abs(y);
    if (diff > tol) {
      return { ok: false, index: i, a: x, b: y };
    }
  }
  return { ok: true };
}

export function boolsMatchFloats(
  bools: Uint8Array,
  expected: Float64Array,
): { ok: true } | { ok: false; index: number } {
  if (bools.length !== expected.length) {
    return { ok: false, index: -1 };
  }
  for (let i = 0; i < bools.length; i++) {
    const b = bools[i] === 1;
    const expVal = expected[i] ?? NaN;
    const e = Number.isNaN(expVal) ? false : expVal !== 0;
    if (b !== e) return { ok: false, index: i };
  }
  return { ok: true };
}

/** Build expected bool array from two float arrays via a comparator. */
export function cmpArray(
  a: Float64Array,
  b: Float64Array,
  op: (x: number, y: number) => boolean,
): Float64Array {
  const n = a.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const x = a[i] ?? NaN;
    const y = b[i] ?? NaN;
    if (Number.isNaN(x) || Number.isNaN(y)) {
      out[i] = 0;
    } else {
      out[i] = op(x, y) ? 1 : 0;
    }
  }
  return out;
}
