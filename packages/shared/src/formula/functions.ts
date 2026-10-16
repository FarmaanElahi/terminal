/**
 * Function registry for vectorised built-in formula functions.
 *
 * Port of terminal-data/src/terminal/formula/functions.py
 *
 * Each function operates on full-length Float64Array inputs and returns a
 * Float64Array of identical length. NaN values propagate in the manner
 * expected by the reference implementation.
 */

import { field, num, type Node } from "./ast.js";
import { FormulaError } from "./errors.js";

/** Full-length array implementation of a formula function. */
export type FuncImpl = (
  series: readonly Float64Array[],
  periods: readonly number[],
) => Float64Array;

/**
 * Compute the minimum number of rows needed at the tail for the last element
 * of the output to be numerically valid.
 */
export type LookbackFn = (sourceLookback: number, periods: number[]) => number;

export interface FuncDef {
  readonly name: string;
  readonly minArgs: number;
  readonly maxArgs: number;
  /** Total number of normalized AST args (for backwards compatibility). */
  readonly nArgs: number;
  /** AST arg indices that are series (evaluated to Float64Array before the call). */
  readonly seriesArgIndices: ReadonlySet<number>;
  /**
   * Column field names (e.g. ["H","L","C"] for RMV) that are auto-resolved from
   * the OHLCV buffer and prepended to the series list passed into `impl`.
   */
  readonly implicitSeries: readonly string[];
  readonly lookback: LookbackFn | null;
  readonly impl: FuncImpl;
  readonly normalizeArgs?: (args: readonly Node[]) => readonly Node[];
}

const REGISTRY = new Map<string, FuncDef>();

export interface RegisterOptions {
  minArgs?: number;
  maxArgs?: number;
  seriesArgs?: readonly number[];
  implicitSeries?: readonly string[];
  lookback?: LookbackFn;
  normalizeArgs?: (args: readonly Node[]) => readonly Node[];
}

export function register(
  name: string,
  nArgs: number,
  impl: FuncImpl,
  options: RegisterOptions = {},
): void {
  const minArgs = options.minArgs ?? nArgs;
  const maxArgs = options.maxArgs ?? nArgs;
  const seriesArgs = options.seriesArgs ?? (nArgs > 0 ? [0] : []);
  const implicitSeries = (options.implicitSeries ?? []).map((s) =>
    s.toUpperCase(),
  );

  for (const idx of seriesArgs) {
    if (idx < 0 || idx >= maxArgs) {
      throw new Error(
        `${name}: seriesArgs index ${idx} out of range for ${maxArgs} args.`,
      );
    }
  }

  const key = name.toUpperCase();
  REGISTRY.set(key, {
    name: key,
    minArgs,
    maxArgs,
    nArgs: maxArgs,
    seriesArgIndices: new Set(seriesArgs),
    implicitSeries,
    lookback: options.lookback ?? null,
    impl,
    normalizeArgs: options.normalizeArgs,
  });
}

export function canonicalName(rawName: string): string {
  let name = rawName.toUpperCase();
  if (name.startsWith("TA.")) {
    name = name.slice(3);
  } else if (name.startsWith("MATH.")) {
    name = name.slice(5);
  }
  return name;
}

/** "Did you mean" suggestion using simple edit distance. */
function closeMatch(target: string, candidates: string[]): string | null {
  let best: { name: string; score: number } | null = null;
  for (const cand of candidates) {
    const score = similarity(target, cand);
    if (score >= 0.5 && (best === null || score > best.score)) {
      best = { name: cand, score };
    }
  }
  return best ? best.name : null;
}

function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const bigrams = (s: string): Map<string, number> => {
    const m = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i++) {
      const g = s.slice(i, i + 2);
      m.set(g, (m.get(g) ?? 0) + 1);
    }
    return m;
  };
  const ab = bigrams(a);
  const bb = bigrams(b);
  let inter = 0;
  for (const [g, count] of ab) {
    const other = bb.get(g);
    if (other !== undefined) inter += Math.min(count, other);
  }
  const total = a.length - 1 + (b.length - 1);
  return (2 * inter) / total;
}

export function getFunc(
  name: string,
  opts: { formula?: string; position?: number } = {},
): FuncDef {
  const key = canonicalName(name);
  const fn = REGISTRY.get(key);
  if (fn !== undefined) return fn;
  const names = registeredNames();
  const hint = closeMatch(key, names);
  throw new FormulaError(
    `"${name}" is not a registered function. Registered functions: ${names.join(", ") || "(none)"}`,
    {
      formula: opts.formula ?? "",
      position: opts.position,
      hint: hint ? `Did you mean ${hint}?` : undefined,
    },
  );
}

export function hasFunc(name: string): boolean {
  return REGISTRY.has(canonicalName(name));
}

export function registeredNames(): string[] {
  return [...REGISTRY.keys()].sort();
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function rolling(
  src: Float64Array,
  p: number,
  reducer: (window: Float64Array) => number,
): Float64Array {
  const n = src.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    if (i < p - 1) {
      out[i] = NaN;
    } else {
      out[i] = reducer(src.subarray(i - p + 1, i + 1));
    }
  }
  return out;
}

function minOf(w: Float64Array): number {
  let m = Infinity;
  for (let i = 0; i < w.length; i++) {
    const v = w[i];
    if (v === undefined || Number.isNaN(v)) return NaN;
    if (v < m) m = v;
  }
  return m;
}

function maxOf(w: Float64Array): number {
  let m = -Infinity;
  for (let i = 0; i < w.length; i++) {
    const v = w[i];
    if (v === undefined || Number.isNaN(v)) return NaN;
    if (v > m) m = v;
  }
  return m;
}

// ---------------------------------------------------------------------------
// Moving Averages implementations
// ---------------------------------------------------------------------------

function sma(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const src = series[0] ?? new Float64Array(0);
  const p = Math.max(1, Math.floor(periods[0] ?? 1));
  const n = src.length;
  const out = new Float64Array(n);
  let sum = 0;
  let nanCount = 0;
  for (let i = 0; i < n; i++) {
    const v = src[i] ?? NaN;
    if (Number.isNaN(v)) {
      nanCount++;
    } else {
      sum += v;
    }
    if (i >= p) {
      const leaving = src[i - p] ?? NaN;
      if (Number.isNaN(leaving)) {
        nanCount--;
      } else {
        sum -= leaving;
      }
    }
    if (i < p - 1 || nanCount > 0) {
      out[i] = NaN;
    } else {
      out[i] = sum / p;
    }
  }
  return out;
}

function ema(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const src = series[0] ?? new Float64Array(0);
  const p = Math.max(1, Math.floor(periods[0] ?? 1));
  const alpha = 2 / (p + 1);
  const n = src.length;
  const out = new Float64Array(n);
  if (n === 0) return out;

  let seeded = false;
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const v = src[i] ?? NaN;
    if (!seeded) {
      if (Number.isNaN(v)) {
        out[i] = NaN;
      } else {
        prev = v;
        out[i] = v;
        seeded = true;
      }
    } else if (Number.isNaN(v)) {
      out[i] = NaN;
    } else {
      prev = alpha * v + (1 - alpha) * prev;
      out[i] = prev;
    }
  }
  return out;
}

function rma(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const src = series[0] ?? new Float64Array(0);
  const p = Math.max(1, Math.floor(periods[0] ?? 14));
  const alpha = 1 / p;
  const n = src.length;
  const out = new Float64Array(n).fill(NaN);
  if (p <= 0 || n < p) return out;

  let sum = 0;
  let hasNan = false;
  for (let i = 0; i < p; i++) {
    const v = src[i] ?? NaN;
    if (Number.isNaN(v)) {
      hasNan = true;
      break;
    }
    sum += v;
  }
  if (!hasNan) {
    let prev = sum / p;
    out[p - 1] = prev;
    for (let i = p; i < n; i++) {
      const v = src[i] ?? NaN;
      if (Number.isNaN(v)) {
        out[i] = NaN;
      } else {
        prev = alpha * v + (1 - alpha) * prev;
        out[i] = prev;
      }
    }
  }
  return out;
}

function wma(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const src = series[0] ?? new Float64Array(0);
  const p = Math.max(1, Math.floor(periods[0] ?? 1));
  const n = src.length;
  const out = new Float64Array(n);
  const denom = (p * (p + 1)) / 2;

  for (let i = 0; i < n; i++) {
    if (i < p - 1) {
      out[i] = NaN;
      continue;
    }
    let sum = 0;
    let hasNan = false;
    for (let k = 0; k < p; k++) {
      const v = src[i - p + 1 + k] ?? NaN;
      if (Number.isNaN(v)) {
        hasNan = true;
        break;
      }
      sum += v * (k + 1);
    }
    out[i] = hasNan ? NaN : sum / denom;
  }
  return out;
}

function vwma(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const src = series[0] ?? new Float64Array(0);
  const vol = series[1] ?? new Float64Array(0);
  const p = Math.max(1, Math.floor(periods[0] ?? 1));
  const n = src.length;

  const srcVol = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const s = src[i] ?? NaN;
    const v = vol[i] ?? NaN;
    srcVol[i] = s * v;
  }
  const numSma = sma([srcVol], [p]);
  const denSma = sma([vol], [p]);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const den = denSma[i] ?? NaN;
    out[i] = den === 0 || Number.isNaN(den) ? NaN : (numSma[i] ?? NaN) / den;
  }
  return out;
}

function hma(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const src = series[0] ?? new Float64Array(0);
  const p = Math.max(1, Math.floor(periods[0] ?? 1));
  const n = src.length;
  const halfP = Math.max(1, Math.floor(p / 2));
  const sqrtP = Math.max(1, Math.round(Math.sqrt(p)));

  const wmaHalf = wma([src], [halfP]);
  const wmaFull = wma([src], [p]);
  const diff = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const h = wmaHalf[i] ?? NaN;
    const f = wmaFull[i] ?? NaN;
    diff[i] = 2 * h - f;
  }
  return wma([diff], [sqrtP]);
}

function dema(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const src = series[0] ?? new Float64Array(0);
  const p = Math.max(1, Math.floor(periods[0] ?? 1));
  const n = src.length;
  const ema1 = ema([src], [p]);
  const ema2 = ema([ema1], [p]);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const e1 = ema1[i] ?? NaN;
    const e2 = ema2[i] ?? NaN;
    out[i] = 2 * e1 - e2;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Standard Deviation & Variance & Bands
// ---------------------------------------------------------------------------

function variance(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const src = series[0] ?? new Float64Array(0);
  const p = Math.max(1, Math.floor(periods[0] ?? 1));
  const n = src.length;
  const mean = sma([src], [p]);
  const out = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    if (i < p - 1) {
      out[i] = NaN;
      continue;
    }
    const m = mean[i] ?? NaN;
    if (Number.isNaN(m)) {
      out[i] = NaN;
      continue;
    }
    let sumSq = 0;
    let hasNan = false;
    for (let j = i - p + 1; j <= i; j++) {
      const v = src[j] ?? NaN;
      if (Number.isNaN(v)) {
        hasNan = true;
        break;
      }
      const d = v - m;
      sumSq += d * d;
    }
    out[i] = hasNan ? NaN : sumSq / p;
  }
  return out;
}

function stdev(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const v = variance(series, periods);
  const n = v.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const val = v[i] ?? NaN;
    out[i] = Number.isNaN(val) || val < 0 ? NaN : Math.sqrt(val);
  }
  return out;
}

function trImpl(series: readonly Float64Array[]): Float64Array {
  const high = series[0] ?? new Float64Array(0);
  const low = series[1] ?? new Float64Array(0);
  const close = series[2] ?? new Float64Array(0);
  const n = high.length;
  const out = new Float64Array(n);
  if (n === 0) return out;

  out[0] = (high[0] ?? 0) - (low[0] ?? 0);
  for (let i = 1; i < n; i++) {
    const h = high[i] ?? NaN;
    const l = low[i] ?? NaN;
    const pc = close[i - 1] ?? NaN;
    out[i] = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
  }
  return out;
}

function atrImpl(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const p = Math.max(1, Math.floor(periods[0] ?? 14));
  const trSeries = trImpl(series);
  return rma([trSeries], [p]);
}

function bbUpper(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const src = series[0] ?? new Float64Array(0);
  const p = Math.max(1, Math.floor(periods[0] ?? 20));
  const mult = periods[1] ?? 2.0;
  const m = sma([src], [p]);
  const s = stdev([src], [p]);
  const out = new Float64Array(src.length);
  for (let i = 0; i < src.length; i++) {
    out[i] = (m[i] ?? NaN) + mult * (s[i] ?? NaN);
  }
  return out;
}

function bbLower(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const src = series[0] ?? new Float64Array(0);
  const p = Math.max(1, Math.floor(periods[0] ?? 20));
  const mult = periods[1] ?? 2.0;
  const m = sma([src], [p]);
  const s = stdev([src], [p]);
  const out = new Float64Array(src.length);
  for (let i = 0; i < src.length; i++) {
    out[i] = (m[i] ?? NaN) - mult * (s[i] ?? NaN);
  }
  return out;
}

function bbwImpl(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const src = series[0] ?? new Float64Array(0);
  const p = Math.max(1, Math.floor(periods[0] ?? 20));
  const mult = periods[1] ?? 2.0;
  const m = sma([src], [p]);
  const s = stdev([src], [p]);
  const out = new Float64Array(src.length);
  for (let i = 0; i < src.length; i++) {
    const basis = m[i] ?? NaN;
    if (basis === 0 || Number.isNaN(basis)) {
      out[i] = NaN;
    } else {
      const u = basis + mult * (s[i] ?? NaN);
      const l = basis - mult * (s[i] ?? NaN);
      out[i] = ((u - l) / basis) * 100;
    }
  }
  return out;
}

function kcUpper(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const src = series[0] ?? new Float64Array(0);
  const high = series[1] ?? new Float64Array(0);
  const low = series[2] ?? new Float64Array(0);
  const close = series[3] ?? new Float64Array(0);
  const p = Math.max(1, Math.floor(periods[0] ?? 20));
  const mult = periods[1] ?? 1.5;
  const basis = ema([src], [p]);
  const range = atrImpl([high, low, close], [p]);
  const out = new Float64Array(src.length);
  for (let i = 0; i < src.length; i++) {
    out[i] = (basis[i] ?? NaN) + mult * (range[i] ?? NaN);
  }
  return out;
}

function kcLower(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const src = series[0] ?? new Float64Array(0);
  const high = series[1] ?? new Float64Array(0);
  const low = series[2] ?? new Float64Array(0);
  const close = series[3] ?? new Float64Array(0);
  const p = Math.max(1, Math.floor(periods[0] ?? 20));
  const mult = periods[1] ?? 1.5;
  const basis = ema([src], [p]);
  const range = atrImpl([high, low, close], [p]);
  const out = new Float64Array(src.length);
  for (let i = 0; i < src.length; i++) {
    out[i] = (basis[i] ?? NaN) - mult * (range[i] ?? NaN);
  }
  return out;
}

function kcwImpl(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const src = series[0] ?? new Float64Array(0);
  const high = series[1] ?? new Float64Array(0);
  const low = series[2] ?? new Float64Array(0);
  const close = series[3] ?? new Float64Array(0);
  const p = Math.max(1, Math.floor(periods[0] ?? 20));
  const mult = periods[1] ?? 1.5;
  const basis = ema([src], [p]);
  const range = atrImpl([high, low, close], [p]);
  const out = new Float64Array(src.length);
  for (let i = 0; i < src.length; i++) {
    const b = basis[i] ?? NaN;
    if (b === 0 || Number.isNaN(b)) {
      out[i] = NaN;
    } else {
      const u = b + mult * (range[i] ?? NaN);
      const l = b - mult * (range[i] ?? NaN);
      out[i] = ((u - l) / b) * 100;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Pivots & Bar-count functions
// ---------------------------------------------------------------------------

function pivothighImpl(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const src = series[0] ?? new Float64Array(0);
  const leftBars = Math.max(1, Math.floor(periods[0] ?? 5));
  const rightBars = Math.max(1, Math.floor(periods[1] ?? 5));
  const n = src.length;
  const out = new Float64Array(n).fill(NaN);

  for (let i = 0; i < n; i++) {
    const p = i - rightBars;
    if (p - leftBars < 0) continue;
    const val = src[p] ?? NaN;
    if (Number.isNaN(val)) continue;

    let isPivot = true;
    for (let k = 1; k <= leftBars; k++) {
      const lv = src[p - k] ?? NaN;
      if (Number.isNaN(lv) || lv >= val) {
        isPivot = false;
        break;
      }
    }
    if (!isPivot) continue;
    for (let k = 1; k <= rightBars; k++) {
      const rv = src[p + k] ?? NaN;
      if (Number.isNaN(rv) || rv >= val) {
        isPivot = false;
        break;
      }
    }
    if (isPivot) {
      out[i] = val;
    }
  }
  return out;
}

function pivotlowImpl(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const src = series[0] ?? new Float64Array(0);
  const leftBars = Math.max(1, Math.floor(periods[0] ?? 5));
  const rightBars = Math.max(1, Math.floor(periods[1] ?? 5));
  const n = src.length;
  const out = new Float64Array(n).fill(NaN);

  for (let i = 0; i < n; i++) {
    const p = i - rightBars;
    if (p - leftBars < 0) continue;
    const val = src[p] ?? NaN;
    if (Number.isNaN(val)) continue;

    let isPivot = true;
    for (let k = 1; k <= leftBars; k++) {
      const lv = src[p - k] ?? NaN;
      if (Number.isNaN(lv) || lv <= val) {
        isPivot = false;
        break;
      }
    }
    if (!isPivot) continue;
    for (let k = 1; k <= rightBars; k++) {
      const rv = src[p + k] ?? NaN;
      if (Number.isNaN(rv) || rv <= val) {
        isPivot = false;
        break;
      }
    }
    if (isPivot) {
      out[i] = val;
    }
  }
  return out;
}

function valuewhenImpl(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const cond = series[0] ?? new Float64Array(0);
  const src = series[1] ?? new Float64Array(0);
  const occ = Math.max(0, Math.floor(periods[0] ?? 0));
  const n = src.length;
  const out = new Float64Array(n).fill(NaN);

  const trueIndices: number[] = [];
  for (let i = 0; i < n; i++) {
    const c = cond[i] ?? NaN;
    if (!Number.isNaN(c) && c !== 0) {
      trueIndices.push(i);
    }
    if (trueIndices.length > occ) {
      const target = trueIndices[trueIndices.length - 1 - occ];
      if (target !== undefined) {
        out[i] = src[target] ?? NaN;
      }
    }
  }
  return out;
}

function barssinceImpl(series: readonly Float64Array[]): Float64Array {
  const cond = series[0] ?? new Float64Array(0);
  const n = cond.length;
  const out = new Float64Array(n).fill(NaN);
  let lastSeen = -1;

  for (let i = 0; i < n; i++) {
    const c = cond[i] ?? NaN;
    if (!Number.isNaN(c) && c !== 0) {
      lastSeen = i;
      out[i] = 0;
    } else if (lastSeen >= 0) {
      out[i] = i - lastSeen;
    }
  }
  return out;
}

function highestbarsImpl(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const src = series[0] ?? new Float64Array(0);
  const p = Math.max(1, Math.floor(periods[0] ?? 1));
  const n = src.length;
  const out = new Float64Array(n).fill(NaN);

  for (let i = p - 1; i < n; i++) {
    let maxVal = -Infinity;
    let maxIdx = i;
    let hasNan = false;
    for (let j = i - p + 1; j <= i; j++) {
      const v = src[j] ?? NaN;
      if (Number.isNaN(v)) {
        hasNan = true;
        break;
      }
      if (v >= maxVal) {
        maxVal = v;
        maxIdx = j;
      }
    }
    out[i] = hasNan ? NaN : -(i - maxIdx);
  }
  return out;
}

function lowestbarsImpl(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const src = series[0] ?? new Float64Array(0);
  const p = Math.max(1, Math.floor(periods[0] ?? 1));
  const n = src.length;
  const out = new Float64Array(n).fill(NaN);

  for (let i = p - 1; i < n; i++) {
    let minVal = Infinity;
    let minIdx = i;
    let hasNan = false;
    for (let j = i - p + 1; j <= i; j++) {
      const v = src[j] ?? NaN;
      if (Number.isNaN(v)) {
        hasNan = true;
        break;
      }
      if (v <= minVal) {
        minVal = v;
        minIdx = j;
      }
    }
    out[i] = hasNan ? NaN : -(i - minIdx);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Oscillators & Indicators
// ---------------------------------------------------------------------------

function stochImpl(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const close = series[0] ?? new Float64Array(0);
  const high = series[1] ?? new Float64Array(0);
  const low = series[2] ?? new Float64Array(0);
  const p = Math.max(1, Math.floor(periods[0] ?? 14));
  const n = close.length;

  const hh = rolling(high, p, maxOf);
  const ll = rolling(low, p, minOf);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const c = close[i] ?? NaN;
    const h = hh[i] ?? NaN;
    const l = ll[i] ?? NaN;
    const range = h - l;
    out[i] = range === 0 || Number.isNaN(range) ? NaN : ((c - l) / range) * 100;
  }
  return out;
}

function cciImpl(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const tp = series[0] ?? new Float64Array(0);
  const p = Math.max(1, Math.floor(periods[0] ?? 20));
  const n = tp.length;
  const smaTp = sma([tp], [p]);
  const out = new Float64Array(n).fill(NaN);

  for (let i = p - 1; i < n; i++) {
    const m = smaTp[i] ?? NaN;
    if (Number.isNaN(m)) continue;
    let sumDev = 0;
    let hasNan = false;
    for (let j = i - p + 1; j <= i; j++) {
      const v = tp[j] ?? NaN;
      if (Number.isNaN(v)) {
        hasNan = true;
        break;
      }
      sumDev += Math.abs(v - m);
    }
    if (!hasNan) {
      const md = sumDev / p;
      out[i] = md === 0 ? 0 : ((tp[i] ?? 0) - m) / (0.015 * md);
    }
  }
  return out;
}

function cmoImpl(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const src = series[0] ?? new Float64Array(0);
  const p = Math.max(1, Math.floor(periods[0] ?? 14));
  const n = src.length;
  const out = new Float64Array(n).fill(NaN);
  if (n < p + 1) return out;

  const gain = new Float64Array(n);
  const loss = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const d = (src[i] ?? NaN) - (src[i - 1] ?? NaN);
    if (!Number.isNaN(d)) {
      gain[i] = d > 0 ? d : 0;
      loss[i] = d < 0 ? -d : 0;
    }
  }

  for (let i = p; i < n; i++) {
    let sumG = 0;
    let sumL = 0;
    for (let j = i - p + 1; j <= i; j++) {
      sumG += gain[j] ?? 0;
      sumL += loss[j] ?? 0;
    }
    const total = sumG + sumL;
    out[i] = total === 0 ? 0 : ((sumG - sumL) / total) * 100;
  }
  return out;
}

// ---------------------------------------------------------------------------
// MACD
// ---------------------------------------------------------------------------

function macdLineImpl(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const src = series[0] ?? new Float64Array(0);
  const fast = Math.max(1, Math.floor(periods[0] ?? 12));
  const slow = Math.max(1, Math.floor(periods[1] ?? 26));
  const fastEma = ema([src], [fast]);
  const slowEma = ema([src], [slow]);
  const out = new Float64Array(src.length);
  for (let i = 0; i < src.length; i++) {
    out[i] = (fastEma[i] ?? NaN) - (slowEma[i] ?? NaN);
  }
  return out;
}

function macdSignalImpl(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const line = macdLineImpl(series, periods);
  const sig = Math.max(1, Math.floor(periods[2] ?? 9));
  return ema([line], [sig]);
}

function macdHistImpl(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const line = macdLineImpl(series, periods);
  const sig = Math.max(1, Math.floor(periods[2] ?? 9));
  const signalLine = ema([line], [sig]);
  const out = new Float64Array(line.length);
  for (let i = 0; i < line.length; i++) {
    out[i] = (line[i] ?? NaN) - (signalLine[i] ?? NaN);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Math & Utility Functions
// ---------------------------------------------------------------------------

function cumImpl(series: readonly Float64Array[]): Float64Array {
  const src = series[0] ?? new Float64Array(0);
  const n = src.length;
  const out = new Float64Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const v = src[i] ?? NaN;
    if (!Number.isNaN(v)) {
      sum += v;
    }
    out[i] = sum;
  }
  return out;
}

function absImpl(series: readonly Float64Array[]): Float64Array {
  const src = series[0] ?? new Float64Array(0);
  const n = src.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const v = src[i] ?? NaN;
    out[i] = Number.isNaN(v) ? NaN : Math.abs(v);
  }
  return out;
}

function sqrtImpl(series: readonly Float64Array[]): Float64Array {
  const src = series[0] ?? new Float64Array(0);
  const n = src.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const v = src[i] ?? NaN;
    out[i] = Number.isNaN(v) || v < 0 ? NaN : Math.sqrt(v);
  }
  return out;
}

function roundImpl(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const src = series[0] ?? new Float64Array(0);
  const dec = Math.max(0, Math.floor(periods[0] ?? 0));
  const factor = 10 ** dec;
  const n = src.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const v = src[i] ?? NaN;
    out[i] = Number.isNaN(v) ? NaN : Math.round(v * factor) / factor;
  }
  return out;
}

function nzImpl(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const src = series[0] ?? new Float64Array(0);
  const rep = periods[0] ?? 0;
  const n = src.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const v = src[i] ?? NaN;
    out[i] = Number.isNaN(v) ? rep : v;
  }
  return out;
}

function naImpl(series: readonly Float64Array[]): Float64Array {
  const len = series[0]?.length ?? 0;
  return new Float64Array(len).fill(NaN);
}

function fixnanImpl(series: readonly Float64Array[]): Float64Array {
  const src = series[0] ?? new Float64Array(0);
  const n = src.length;
  const out = new Float64Array(n);
  let lastVal = NaN;
  for (let i = 0; i < n; i++) {
    const v = src[i] ?? NaN;
    if (!Number.isNaN(v)) {
      lastVal = v;
    }
    out[i] = lastVal;
  }
  return out;
}

function iffImpl(series: readonly Float64Array[]): Float64Array {
  const cond = series[0] ?? new Float64Array(0);
  const thenVal = series[1] ?? new Float64Array(0);
  const elseVal = series[2] ?? new Float64Array(0);
  const n = cond.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const c = cond[i] ?? NaN;
    const isTrue = !Number.isNaN(c) && c !== 0;
    out[i] = isTrue ? (thenVal[i] ?? NaN) : (elseVal[i] ?? NaN);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Existing crossover / momentum primitives
// ---------------------------------------------------------------------------

type CrossMode = "over" | "under" | "both";

function crossImpl(
  series: readonly Float64Array[],
  mode: CrossMode,
): Float64Array {
  const a = series[0] ?? new Float64Array(0);
  const b = series[1] ?? new Float64Array(0);
  const n = a.length;
  const out = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const pa = a[i - 1] ?? NaN;
    const ca = a[i] ?? NaN;
    const pb = b[i - 1] ?? NaN;
    const cb = b[i] ?? NaN;
    if (
      Number.isNaN(pa) ||
      Number.isNaN(ca) ||
      Number.isNaN(pb) ||
      Number.isNaN(cb)
    ) {
      continue;
    }
    const over = pa <= pb && ca > cb;
    const under = pa >= pb && ca < cb;
    const hit = mode === "over" ? over : mode === "under" ? under : over || under;
    if (hit) out[i] = 1;
  }
  return out;
}

const crossover: FuncImpl = (series) => crossImpl(series, "over");
const crossunder: FuncImpl = (series) => crossImpl(series, "under");
const cross: FuncImpl = (series) => crossImpl(series, "both");

const change: FuncImpl = (series, periods) => {
  const src = series[0] ?? new Float64Array(0);
  const p = Math.floor(periods[0] ?? 1);
  const n = src.length;
  const out = new Float64Array(n);
  if (p <= 0) {
    out.fill(NaN);
    return out;
  }
  for (let i = 0; i < n; i++) {
    out[i] = i < p ? NaN : (src[i] ?? NaN) - (src[i - p] ?? NaN);
  }
  return out;
};

const roc: FuncImpl = (series, periods) => {
  const src = series[0] ?? new Float64Array(0);
  const p = Math.floor(periods[0] ?? 1);
  const n = src.length;
  const out = new Float64Array(n);
  if (p <= 0) {
    out.fill(NaN);
    return out;
  }
  for (let i = 0; i < n; i++) {
    if (i < p) {
      out[i] = NaN;
      continue;
    }
    const prev = src[i - p] ?? NaN;
    const curr = src[i] ?? NaN;
    out[i] =
      prev === 0 || Number.isNaN(prev) || Number.isNaN(curr)
        ? NaN
        : ((curr - prev) / prev) * 100;
  }
  return out;
};

function rsiImpl(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const close = series[0] ?? new Float64Array(0);
  const p = Math.max(1, Math.floor(periods[0] ?? 14));
  const alpha = 1 / p;
  const n = close.length;
  const out = new Float64Array(n);
  if (n === 0) return out;

  let gainEma = NaN;
  let lossEma = NaN;
  out[0] = NaN;
  for (let i = 1; i < n; i++) {
    const d = (close[i] ?? NaN) - (close[i - 1] ?? NaN);
    if (Number.isNaN(d)) {
      out[i] = NaN;
      continue;
    }
    const g = d > 0 ? d : 0;
    const l = d < 0 ? -d : 0;
    if (Number.isNaN(gainEma)) {
      gainEma = g;
      lossEma = l;
    } else {
      gainEma = alpha * g + (1 - alpha) * gainEma;
      lossEma = alpha * l + (1 - alpha) * lossEma;
    }
    if (lossEma === 0) {
      out[i] = gainEma === 0 ? NaN : 100;
    } else {
      const rs = gainEma / lossEma;
      out[i] = 100 - 100 / (1 + rs);
    }
  }
  return out;
}

function rmvImpl(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const high = series[0] ?? new Float64Array(0);
  const low = series[1] ?? new Float64Array(0);
  const close = series[2] ?? new Float64Array(0);
  const lb = Math.floor(periods[0] ?? 14);
  const n = close.length;
  const out = new Float64Array(n);
  if (lb <= 0 || n === 0) {
    out.fill(NaN);
    return out;
  }

  const high2 = rolling(high, 2, maxOf);
  const lowOfHigh2 = rolling(high, 2, minOf);
  const close2 = rolling(close, 2, maxOf);
  const lowClose2 = rolling(close, 2, minOf);
  const highOfLow2 = rolling(low, 2, maxOf);
  const low2 = rolling(low, 2, minOf);

  const term1_2p = new Float64Array(n);
  const term2_2p = new Float64Array(n);
  const term3_2p = new Float64Array(n);
  const avg2p = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const lc2 = lowClose2[i] ?? NaN;
    const l2 = low2[i] ?? NaN;
    term1_2p[i] = lc2 > 0 ? (((high2[i] ?? NaN) - (lowOfHigh2[i] ?? NaN)) / lc2) * 100 : 0;
    term2_2p[i] = lc2 > 0 ? (((close2[i] ?? NaN) - lc2) / lc2) * 100 : 0;
    term3_2p[i] = l2 > 0 ? (((highOfLow2[i] ?? NaN) - l2) / l2) * 100 : 0;
    avg2p[i] =
      ((term1_2p[i] ?? 0) + 1.5 * (term2_2p[i] ?? 0) + (term3_2p[i] ?? 0)) / 3;
  }

  const high3 = rolling(high, 3, maxOf);
  const lowOfHigh3 = rolling(high, 3, minOf);
  const close3 = rolling(close, 3, maxOf);
  const lowClose3 = rolling(close, 3, minOf);

  const avg3p = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const lc3 = lowClose3[i] ?? NaN;
    const term1_3p = lc3 > 0 ? (((high3[i] ?? NaN) - (lowOfHigh3[i] ?? NaN)) / lc3) * 100 : 0;
    const term2_3p = lc3 > 0 ? 1.5 * (((close3[i] ?? NaN) - lc3) / lc3) * 100 : 0;
    avg3p[i] = (term1_3p + term2_3p) / 2;
  }

  const combined = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    combined[i] = (3 * (avg2p[i] ?? 0) + (avg3p[i] ?? 0)) / 4;
  }

  const hiCombined = rolling(combined, lb, maxOf);
  const loCombined = rolling(combined, lb, minOf);
  for (let i = 0; i < n; i++) {
    const range = (hiCombined[i] ?? NaN) - (loCombined[i] ?? NaN);
    out[i] =
      range === 0
        ? NaN
        : (((combined[i] ?? NaN) - (loCombined[i] ?? NaN)) / range) * 100;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Normalization helpers for flexible argument counts
// ---------------------------------------------------------------------------

function singleArgWithSource(
  args: readonly Node[],
  source: string,
): readonly Node[] {
  const first = args[0];
  if (args.length === 1 && first !== undefined) {
    return [field(source), first];
  }
  return args;
}

function twoArgsWithSource(
  args: readonly Node[],
  source: string,
): readonly Node[] {
  const first = args[0];
  const second = args[1];
  if (args.length === 2 && first !== undefined && second !== undefined) {
    return [field(source), first, second];
  }
  return args;
}

function threeArgsWithSource(
  args: readonly Node[],
  source: string,
): readonly Node[] {
  const first = args[0];
  const second = args[1];
  const third = args[2];
  if (
    args.length === 3 &&
    first !== undefined &&
    second !== undefined &&
    third !== undefined
  ) {
    return [field(source), first, second, third];
  }
  return args;
}

function appendDefaultNumber(
  args: readonly Node[],
  defaultNum: number,
): readonly Node[] {
  const first = args[0];
  if (args.length === 1 && first !== undefined) {
    return [first, num(defaultNum)];
  }
  return args;
}

function normalizeValuewhen(args: readonly Node[]): readonly Node[] {
  const first = args[0];
  const second = args[1];
  if (args.length === 2 && first !== undefined && second !== undefined) {
    return [first, second, num(0)];
  }
  return args;
}

function normalizeAtr(args: readonly Node[]): readonly Node[] {
  if (args.length === 0) return [num(14)];
  if (args.length === 1) return args;
  const second = args[1];
  if (second !== undefined) return [second];
  return args;
}

function normalizeStoch(args: readonly Node[]): readonly Node[] {
  const first = args[0];
  if (args.length === 1 && first !== undefined) {
    return [field("C"), field("H"), field("L"), first];
  }
  return args;
}

function normalizeMom(args: readonly Node[]): readonly Node[] {
  const first = args[0];
  if (args.length === 1 && first !== undefined) {
    return first.kind === "num" ? [field("C"), first] : [first, num(10)];
  }
  return args;
}

// ---------------------------------------------------------------------------
// Registrations
// ---------------------------------------------------------------------------

register("SMA", 2, sma, {
  lookback: (src, [p]) => src + (p ?? 1) - 1,
});

register("EMA", 2, ema, {
  lookback: (src, [p]) => src + (p ?? 1) * 3,
});

register("RMA", 2, rma, {
  minArgs: 1,
  maxArgs: 2,
  normalizeArgs: (args) => singleArgWithSource(args, "C"),
  lookback: (src, [p]) => src + (p ?? 14) * 3,
});

register("WMA", 2, wma, {
  minArgs: 1,
  maxArgs: 2,
  normalizeArgs: (args) => singleArgWithSource(args, "C"),
  lookback: (src, [p]) => src + (p ?? 1) - 1,
});

register("VWMA", 2, vwma, {
  minArgs: 1,
  maxArgs: 2,
  seriesArgs: [0],
  implicitSeries: ["V"],
  normalizeArgs: (args) => singleArgWithSource(args, "C"),
  lookback: (src, [p]) => src + (p ?? 1) - 1,
});

register("HMA", 2, hma, {
  minArgs: 1,
  maxArgs: 2,
  normalizeArgs: (args) => singleArgWithSource(args, "C"),
  lookback: (src, [p]) => src + (p ?? 1) * 2,
});

register("DEMA", 2, dema, {
  minArgs: 1,
  maxArgs: 2,
  normalizeArgs: (args) => singleArgWithSource(args, "C"),
  lookback: (src, [p]) => src + (p ?? 1) * 3,
});

register("VARIANCE", 2, variance, {
  minArgs: 1,
  maxArgs: 2,
  normalizeArgs: (args) => singleArgWithSource(args, "C"),
  lookback: (src, [p]) => src + (p ?? 1) - 1,
});

register("STDEV", 2, stdev, {
  minArgs: 1,
  maxArgs: 2,
  normalizeArgs: (args) => singleArgWithSource(args, "C"),
  lookback: (src, [p]) => src + (p ?? 1) - 1,
});

register("TR", 0, trImpl, {
  minArgs: 0,
  maxArgs: 3,
  seriesArgs: [],
  implicitSeries: ["H", "L", "C"],
  normalizeArgs: () => [],
  lookback: () => 2,
});

register("ATR", 1, atrImpl, {
  minArgs: 0,
  maxArgs: 2,
  seriesArgs: [],
  implicitSeries: ["H", "L", "C"],
  normalizeArgs: normalizeAtr,
  lookback: (_src, [p]) => (p ?? 14) * 3,
});

register("BB_UPPER", 3, bbUpper, {
  minArgs: 2,
  maxArgs: 3,
  seriesArgs: [0],
  normalizeArgs: (args) => twoArgsWithSource(args, "C"),
  lookback: (src, [p]) => src + (p ?? 20) - 1,
});

register("BB_LOWER", 3, bbLower, {
  minArgs: 2,
  maxArgs: 3,
  seriesArgs: [0],
  normalizeArgs: (args) => twoArgsWithSource(args, "C"),
  lookback: (src, [p]) => src + (p ?? 20) - 1,
});

register("BBW", 3, bbwImpl, {
  minArgs: 2,
  maxArgs: 3,
  seriesArgs: [0],
  normalizeArgs: (args) => twoArgsWithSource(args, "C"),
  lookback: (src, [p]) => src + (p ?? 20) - 1,
});

register("KC_UPPER", 3, kcUpper, {
  minArgs: 2,
  maxArgs: 3,
  seriesArgs: [0],
  implicitSeries: ["H", "L", "C"],
  normalizeArgs: (args) => twoArgsWithSource(args, "C"),
  lookback: (src, [p]) => src + (p ?? 20) * 3,
});

register("KC_LOWER", 3, kcLower, {
  minArgs: 2,
  maxArgs: 3,
  seriesArgs: [0],
  implicitSeries: ["H", "L", "C"],
  normalizeArgs: (args) => twoArgsWithSource(args, "C"),
  lookback: (src, [p]) => src + (p ?? 20) * 3,
});

register("KCW", 3, kcwImpl, {
  minArgs: 2,
  maxArgs: 3,
  seriesArgs: [0],
  implicitSeries: ["H", "L", "C"],
  normalizeArgs: (args) => twoArgsWithSource(args, "C"),
  lookback: (src, [p]) => src + (p ?? 20) * 3,
});

register("PIVOTHIGH", 3, pivothighImpl, {
  minArgs: 2,
  maxArgs: 3,
  seriesArgs: [0],
  normalizeArgs: (args) => twoArgsWithSource(args, "H"),
  lookback: (src, [l, r]) => src + (l ?? 5) + (r ?? 5),
});

register("PIVOTLOW", 3, pivotlowImpl, {
  minArgs: 2,
  maxArgs: 3,
  seriesArgs: [0],
  normalizeArgs: (args) => twoArgsWithSource(args, "L"),
  lookback: (src, [l, r]) => src + (l ?? 5) + (r ?? 5),
});

register("VALUEWHEN", 3, valuewhenImpl, {
  minArgs: 2,
  maxArgs: 3,
  seriesArgs: [0, 1],
  normalizeArgs: normalizeValuewhen,
  lookback: (src) => src + 50,
});

register("BARSSINCE", 1, barssinceImpl, {
  minArgs: 1,
  maxArgs: 1,
  seriesArgs: [0],
  lookback: () => 50,
});

register(
  "MIN",
  2,
  (series, periods) => {
    const p = Math.max(1, Math.floor(periods[0] ?? 1));
    return rolling(series[0] ?? new Float64Array(0), p, minOf);
  },
  {
    lookback: (src, [p]) => src + (p ?? 1) - 1,
  },
);

register(
  "MAX",
  2,
  (series, periods) => {
    const p = Math.max(1, Math.floor(periods[0] ?? 1));
    return rolling(series[0] ?? new Float64Array(0), p, maxOf);
  },
  {
    lookback: (src, [p]) => src + (p ?? 1) - 1,
  },
);

register(
  "HIGHEST",
  2,
  (series, periods) => {
    const p = Math.max(1, Math.floor(periods[0] ?? 1));
    return rolling(series[0] ?? new Float64Array(0), p, maxOf);
  },
  {
    minArgs: 1,
    maxArgs: 2,
    normalizeArgs: (args) => singleArgWithSource(args, "H"),
    lookback: (src, [p]) => src + (p ?? 1) - 1,
  },
);

register(
  "LOWEST",
  2,
  (series, periods) => {
    const p = Math.max(1, Math.floor(periods[0] ?? 1));
    return rolling(series[0] ?? new Float64Array(0), p, minOf);
  },
  {
    minArgs: 1,
    maxArgs: 2,
    normalizeArgs: (args) => singleArgWithSource(args, "L"),
    lookback: (src, [p]) => src + (p ?? 1) - 1,
  },
);

register("HIGHESTBARS", 2, highestbarsImpl, {
  minArgs: 1,
  maxArgs: 2,
  normalizeArgs: (args) => singleArgWithSource(args, "H"),
  lookback: (src, [p]) => src + (p ?? 1) - 1,
});

register("LOWESTBARS", 2, lowestbarsImpl, {
  minArgs: 1,
  maxArgs: 2,
  normalizeArgs: (args) => singleArgWithSource(args, "L"),
  lookback: (src, [p]) => src + (p ?? 1) - 1,
});

register("CROSSOVER", 2, crossover, {
  seriesArgs: [0, 1],
  lookback: (src) => src + 1,
});

register("CROSSUNDER", 2, crossunder, {
  seriesArgs: [0, 1],
  lookback: (src) => src + 1,
});

register("CROSS", 2, cross, {
  seriesArgs: [0, 1],
  lookback: (src) => src + 1,
});

register("CHANGE", 2, change, {
  minArgs: 1,
  maxArgs: 2,
  normalizeArgs: (args) => appendDefaultNumber(args, 1),
  lookback: (src, [p]) => src + (p ?? 1),
});

register("ROC", 2, roc, {
  minArgs: 1,
  maxArgs: 2,
  normalizeArgs: (args) => appendDefaultNumber(args, 1),
  lookback: (src, [p]) => src + (p ?? 1),
});

register("RSI", 2, rsiImpl, {
  minArgs: 1,
  maxArgs: 2,
  seriesArgs: [0],
  normalizeArgs: (args) => singleArgWithSource(args, "C"),
  lookback: (_src, [p]) => (p ?? 14) * 3,
});

register("RMV", 1, rmvImpl, {
  seriesArgs: [],
  implicitSeries: ["H", "L", "C"],
  lookback: (_src, [lb]) => (lb ?? 1) + 3,
});

register("STOCH", 4, stochImpl, {
  minArgs: 1,
  maxArgs: 4,
  seriesArgs: [0, 1, 2],
  normalizeArgs: normalizeStoch,
  lookback: (_src, [p]) => (p ?? 14) * 2,
});

register("CCI", 2, cciImpl, {
  minArgs: 1,
  maxArgs: 2,
  seriesArgs: [0],
  normalizeArgs: (args) => singleArgWithSource(args, "HLC3"),
  lookback: (_src, [p]) => (p ?? 20) * 2,
});

register("MOM", 2, change, {
  minArgs: 1,
  maxArgs: 2,
  normalizeArgs: normalizeMom,
  lookback: (src, [p]) => src + (p ?? 10),
});

register("CMO", 2, cmoImpl, {
  minArgs: 1,
  maxArgs: 2,
  seriesArgs: [0],
  normalizeArgs: (args) => singleArgWithSource(args, "C"),
  lookback: (_src, [p]) => (p ?? 14) * 2,
});

register("MACD_LINE", 3, macdLineImpl, {
  minArgs: 2,
  maxArgs: 3,
  seriesArgs: [0],
  normalizeArgs: (args) => twoArgsWithSource(args, "C"),
  lookback: (src, [fast, slow]) => src + Math.max(fast ?? 12, slow ?? 26) * 3,
});

register("MACD_SIGNAL", 4, macdSignalImpl, {
  minArgs: 3,
  maxArgs: 4,
  seriesArgs: [0],
  normalizeArgs: (args) => threeArgsWithSource(args, "C"),
  lookback: (src, [fast, slow, sig]) =>
    src + Math.max(fast ?? 12, slow ?? 26) * 3 + (sig ?? 9) * 3,
});

register("MACD_HIST", 4, macdHistImpl, {
  minArgs: 3,
  maxArgs: 4,
  seriesArgs: [0],
  normalizeArgs: (args) => threeArgsWithSource(args, "C"),
  lookback: (src, [fast, slow, sig]) =>
    src + Math.max(fast ?? 12, slow ?? 26) * 3 + (sig ?? 9) * 3,
});

register("CUM", 1, cumImpl, {
  minArgs: 1,
  maxArgs: 1,
  seriesArgs: [0],
  lookback: (src) => src,
});

register("ABS", 1, absImpl, {
  minArgs: 1,
  maxArgs: 1,
  seriesArgs: [0],
  lookback: (src) => src,
});

register("SQRT", 1, sqrtImpl, {
  minArgs: 1,
  maxArgs: 1,
  seriesArgs: [0],
  lookback: (src) => src,
});

register("ROUND", 2, roundImpl, {
  minArgs: 1,
  maxArgs: 2,
  seriesArgs: [0],
  normalizeArgs: (args) => appendDefaultNumber(args, 0),
  lookback: (src) => src,
});

register("NZ", 2, nzImpl, {
  minArgs: 1,
  maxArgs: 2,
  seriesArgs: [0],
  normalizeArgs: (args) => appendDefaultNumber(args, 0),
  lookback: (src) => src,
});

register("NA", 0, naImpl, {
  minArgs: 0,
  maxArgs: 0,
  seriesArgs: [],
  lookback: () => 1,
});

register("FIXNAN", 1, fixnanImpl, {
  minArgs: 1,
  maxArgs: 1,
  seriesArgs: [0],
  lookback: (src) => src,
});

register("IFF", 3, iffImpl, {
  minArgs: 3,
  maxArgs: 3,
  seriesArgs: [0, 1, 2],
  lookback: (src) => src,
});
