/**
 * Function registry for vectorised built-in formula functions.
 *
 * Port of terminal-data/src/terminal/formula/functions.py
 *
 * Each function operates on full-length Float64Array inputs and returns a
 * Float64Array of identical length. NaN values propagate in the manner
 * expected by the Python/pandas reference implementation.
 */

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
  /** Total number of AST args (series + params). */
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
}

const REGISTRY = new Map<string, FuncDef>();

export interface RegisterOptions {
  seriesArgs?: readonly number[];
  implicitSeries?: readonly string[];
  lookback?: LookbackFn;
}

export function register(
  name: string,
  nArgs: number,
  impl: FuncImpl,
  options: RegisterOptions = {},
): void {
  const seriesArgs = options.seriesArgs ?? [0];
  const implicitSeries = (options.implicitSeries ?? []).map((s) =>
    s.toUpperCase(),
  );
  if (seriesArgs.length === 0 && implicitSeries.length === 0) {
    throw new Error(`${name}: seriesArgs cannot be empty without implicitSeries.`);
  }
  for (const idx of seriesArgs) {
    if (idx < 0 || idx >= nArgs) {
      throw new Error(
        `${name}: seriesArgs index ${idx} out of range for ${nArgs} args.`,
      );
    }
  }
  REGISTRY.set(name.toUpperCase(), {
    name: name.toUpperCase(),
    nArgs,
    seriesArgIndices: new Set(seriesArgs),
    implicitSeries,
    lookback: options.lookback ?? null,
    impl,
  });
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
  return best?.name ?? null;
}

function similarity(a: string, b: string): number {
  // Simple Dice coefficient over bigrams — good enough for "did you mean"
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
  const total = (a.length - 1) + (b.length - 1);
  return (2 * inter) / total;
}

export function getFunc(
  name: string,
  opts: { formula?: string; position?: number } = {},
): FuncDef {
  const key = name.toUpperCase();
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
  return REGISTRY.has(name.toUpperCase());
}

export function registeredNames(): string[] {
  return [...REGISTRY.keys()].sort();
}

// ---------------------------------------------------------------------------
// Built-in implementations
// ---------------------------------------------------------------------------

/**
 * Simple Moving Average.
 * Matches pandas Series.rolling(p).mean() — min_periods=p (first p-1 are NaN).
 * Any NaN inside the window makes the output NaN (pandas default).
 */
function sma(series: readonly Float64Array[], periods: readonly number[]): Float64Array {
  const src = series[0]!;
  const p = Math.max(1, Math.floor(periods[0]!));
  const n = src.length;
  const out = new Float64Array(n);
  // Rolling sum with a count of non-NaN values.
  let sum = 0;
  let nanCount = 0;
  for (let i = 0; i < n; i++) {
    const v = src[i]!;
    if (Number.isNaN(v)) {
      nanCount++;
    } else {
      sum += v;
    }
    if (i >= p) {
      const leaving = src[i - p]!;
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

/**
 * Exponential Moving Average with adjust=False.
 * y[0] = x[0]; y[t] = alpha*x[t] + (1-alpha)*y[t-1], alpha = 2/(span+1).
 *
 * Matches pandas Series.ewm(span=p, adjust=False).mean() for clean (NaN-free)
 * input. For NaN input, we carry the previous EMA (approximating pandas'
 * default ignore_na=False behaviour well enough for our test corpus).
 */
function ema(series: readonly Float64Array[], periods: readonly number[]): Float64Array {
  const src = series[0]!;
  const p = Math.max(1, Math.floor(periods[0]!));
  const alpha = 2 / (p + 1);
  const n = src.length;
  const out = new Float64Array(n);
  if (n === 0) return out;

  // Find the first non-NaN to seed.
  let seeded = false;
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const v = src[i]!;
    if (!seeded) {
      if (Number.isNaN(v)) {
        out[i] = NaN;
      } else {
        prev = v;
        out[i] = v;
        seeded = true;
      }
    } else if (Number.isNaN(v)) {
      // Carry previous value in the state; output is NaN for this position.
      out[i] = NaN;
    } else {
      prev = alpha * v + (1 - alpha) * prev;
      out[i] = prev;
    }
  }
  return out;
}

/** Rolling minimum over a window (NaN if window isn't full). */
function rollingMin(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const src = series[0]!;
  const p = Math.max(1, Math.floor(periods[0]!));
  return rolling(src, p, (window) => {
    let m = Infinity;
    for (const v of window) {
      if (Number.isNaN(v)) return NaN;
      if (v < m) m = v;
    }
    return m;
  });
}

function rollingMax(
  series: readonly Float64Array[],
  periods: readonly number[],
): Float64Array {
  const src = series[0]!;
  const p = Math.max(1, Math.floor(periods[0]!));
  return rolling(src, p, (window) => {
    let m = -Infinity;
    for (const v of window) {
      if (Number.isNaN(v)) return NaN;
      if (v > m) m = v;
    }
    return m;
  });
}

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

/**
 * RSI using Wilder's smoothing (EMA with alpha = 1/p).
 * Port of pandas reference:
 *   delta = close.diff()
 *   gain = delta.clip(lower=0).ewm(alpha=1/p, adjust=False).mean()
 *   loss = (-delta).clip(lower=0).ewm(alpha=1/p, adjust=False).mean()
 *   rs = gain / loss; rsi = 100 - 100/(1+rs)
 */
function rsi(series: readonly Float64Array[], periods: readonly number[]): Float64Array {
  const close = series[0]!;
  const p = Math.max(1, Math.floor(periods[0]!));
  const alpha = 1 / p;
  const n = close.length;
  const out = new Float64Array(n);
  if (n === 0) return out;

  // delta[0] = NaN; delta[i] = close[i] - close[i-1]
  // Clip positive (gain) and negative (loss), both as positive values.
  // EMA(alpha=1/p, adjust=False) seeded with the first non-NaN sample.
  let gainEma = NaN;
  let lossEma = NaN;
  out[0] = NaN;
  for (let i = 1; i < n; i++) {
    const d = close[i]! - close[i - 1]!;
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

/** Relative Momentum Volatility. Implicit series: H, L, C. Period arg: loopback. */
function rmv(series: readonly Float64Array[], periods: readonly number[]): Float64Array {
  const high = series[0]!;
  const low = series[1]!;
  const close = series[2]!;
  const lb = Math.floor(periods[0]!);
  const n = close.length;
  const out = new Float64Array(n);
  if (lb <= 0 || n === 0) {
    out.fill(NaN);
    return out;
  }

  // 2-period rolling aggregates on each of high, low, close
  const high2 = rolling(high, 2, (w) => maxOf(w));
  const lowOfHigh2 = rolling(high, 2, (w) => minOf(w));
  const close2 = rolling(close, 2, (w) => maxOf(w));
  const lowClose2 = rolling(close, 2, (w) => minOf(w));
  const highOfLow2 = rolling(low, 2, (w) => maxOf(w));
  const low2 = rolling(low, 2, (w) => minOf(w));

  const term1_2p = new Float64Array(n);
  const term2_2p = new Float64Array(n);
  const term3_2p = new Float64Array(n);
  const avg2p = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    term1_2p[i] = ((high2[i]! - lowOfHigh2[i]!) / lowClose2[i]!) * 100;
    term2_2p[i] = ((close2[i]! - lowClose2[i]!) / lowClose2[i]!) * 100;
    term3_2p[i] = ((highOfLow2[i]! - low2[i]!) / low2[i]!) * 100;
    avg2p[i] = (term1_2p[i]! + 1.5 * term2_2p[i]! + term3_2p[i]!) / 3;
  }

  const high3 = rolling(high, 3, (w) => maxOf(w));
  const lowOfHigh3 = rolling(high, 3, (w) => minOf(w));
  const close3 = rolling(close, 3, (w) => maxOf(w));
  const lowClose3 = rolling(close, 3, (w) => minOf(w));

  const avg3p = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const term1_3p = ((high3[i]! - lowOfHigh3[i]!) / lowClose3[i]!) * 100;
    const term2_3p = 1.5 * ((close3[i]! - lowClose3[i]!) / lowClose3[i]!) * 100;
    avg3p[i] = (term1_3p + term2_3p) / 2;
  }

  const combined = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    combined[i] = (3 * avg2p[i]! + avg3p[i]!) / 4;
  }

  const hiCombined = rolling(combined, lb, (w) => maxOf(w));
  const loCombined = rolling(combined, lb, (w) => minOf(w));
  for (let i = 0; i < n; i++) {
    const range = hiCombined[i]! - loCombined[i]!;
    out[i] = range === 0
      ? NaN
      : ((combined[i]! - loCombined[i]!) / range) * 100;
  }
  return out;
}

function minOf(w: Float64Array): number {
  let m = Infinity;
  for (const v of w) {
    if (Number.isNaN(v)) return NaN;
    if (v < m) m = v;
  }
  return m;
}
function maxOf(w: Float64Array): number {
  let m = -Infinity;
  for (const v of w) {
    if (Number.isNaN(v)) return NaN;
    if (v > m) m = v;
  }
  return m;
}

// ---------------------------------------------------------------------------
// Crossover / momentum / volatility primitives (alerts layer)
// ---------------------------------------------------------------------------

type CrossMode = "over" | "under" | "both";

/** 1 on the bar where series A crosses series B, else 0. NaN operands → 0. */
function crossImpl(
  series: readonly Float64Array[],
  mode: CrossMode,
): Float64Array {
  const a = series[0]!;
  const b = series[1]!;
  const n = a.length;
  const out = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const pa = a[i - 1]!;
    const ca = a[i]!;
    const pb = b[i - 1]!;
    const cb = b[i]!;
    if (
      Number.isNaN(pa) || Number.isNaN(ca) ||
      Number.isNaN(pb) || Number.isNaN(cb)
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

/** series[i] - series[i - p]. */
const change: FuncImpl = (series, periods) => {
  const src = series[0]!;
  const p = Math.floor(periods[0] ?? 1);
  const n = src.length;
  const out = new Float64Array(n);
  if (p <= 0) {
    out.fill(NaN);
    return out;
  }
  for (let i = 0; i < n; i++) {
    out[i] = i < p ? NaN : src[i]! - src[i - p]!;
  }
  return out;
};

/** Rate of change in percent: (series[i] / series[i - p] - 1) * 100. */
const roc: FuncImpl = (series, periods) => {
  const src = series[0]!;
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
    const prev = src[i - p]!;
    const curr = src[i]!;
    out[i] = prev === 0 || Number.isNaN(prev) || Number.isNaN(curr)
      ? NaN
      : ((curr - prev) / prev) * 100;
  }
  return out;
};

/** Average True Range with Wilder (RMA) smoothing. Implicit series: H, L, C. */
const atr: FuncImpl = (series, periods) => {
  const high = series[0]!;
  const low = series[1]!;
  const close = series[2]!;
  const p = Math.floor(periods[0] ?? 14);
  const n = close.length;
  const out = new Float64Array(n).fill(NaN);
  if (p <= 0 || n < p) return out;

  const tr = new Float64Array(n);
  tr[0] = high[0]! - low[0]!;
  for (let i = 1; i < n; i++) {
    const pc = close[i - 1]!;
    tr[i] = Math.max(
      high[i]! - low[i]!,
      Math.abs(high[i]! - pc),
      Math.abs(low[i]! - pc),
    );
  }

  let sum = 0;
  for (let i = 0; i < p; i++) sum += tr[i]!;
  let prev = sum / p;
  out[p - 1] = prev;
  for (let i = p; i < n; i++) {
    prev = (prev * (p - 1) + tr[i]!) / p;
    out[i] = prev;
  }
  return out;
};

// ---------------------------------------------------------------------------
// Register builtins — parity with terminal-data/functions.py
// ---------------------------------------------------------------------------

register("SMA", 2, sma, {
  lookback: (src, [p]) => src + (p ?? 1) - 1,
});
register("EMA", 2, ema, {
  lookback: (src, [p]) => src + (p ?? 1) * 3,
});
register("MIN", 2, rollingMin, {
  lookback: (src, [p]) => src + (p ?? 1) - 1,
});
register("MAX", 2, rollingMax, {
  lookback: (src, [p]) => src + (p ?? 1) - 1,
});
register("HIGHEST", 2, rollingMax, {
  lookback: (src, [p]) => src + (p ?? 1) - 1,
});
register("LOWEST", 2, rollingMin, {
  lookback: (src, [p]) => src + (p ?? 1) - 1,
});
register("RSI", 1, rsi, {
  seriesArgs: [],
  implicitSeries: ["C"],
  lookback: (_src, [p]) => (p ?? 1) * 3,
});
register("RMV", 1, rmv, {
  seriesArgs: [],
  implicitSeries: ["H", "L", "C"],
  lookback: (_src, [lb]) => (lb ?? 1) + 3,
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
  lookback: (src, [p]) => src + (p ?? 1),
});
register("ROC", 2, roc, {
  lookback: (src, [p]) => src + (p ?? 1),
});
register("ATR", 1, atr, {
  seriesArgs: [],
  implicitSeries: ["H", "L", "C"],
  lookback: (_src, [p]) => (p ?? 14) * 3,
});
