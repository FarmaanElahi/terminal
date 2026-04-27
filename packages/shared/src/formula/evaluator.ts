/**
 * Tree-walking evaluator — AST × OHLCV → typed array.
 *
 * Port of terminal-data/src/terminal/formula/evaluator.py with a TypeScript
 * twist: the OHLCV input is a column-oriented view of Float64Arrays (rather
 * than a pandas DataFrame). Output is either a Float64Array (numeric result)
 * or a Uint8Array of 0/1 (boolean result), always length-matched to the input.
 *
 * NaN semantics follow the pandas reference:
 *   - Arithmetic with NaN yields NaN.
 *   - Division by zero yields Infinity / NaN (no throw).
 *   - Comparisons involving NaN yield false (0).
 *   - Boolean ops (AND, OR, NOT) treat NaN as false.
 */

import type { Node } from "./ast.js";
import { FormulaError } from "./errors.js";
import {
  getColumnIndex,
  getDerivedBuilder,
  isColumnField,
  isDerivedField,
  OHLCV_INDEX,
} from "./fields.js";
import { getFunc } from "./functions.js";

/** Column-oriented OHLCV view. All arrays must be the same length. */
export interface OhlcvView {
  readonly length: number;
  readonly open: Float64Array;
  readonly high: Float64Array;
  readonly low: Float64Array;
  readonly close: Float64Array;
  readonly volume: Float64Array;
  /** Optional — only needed if formula references T/TIMESTAMP. */
  readonly timestamp?: Float64Array;
}

export type EvalResult =
  | { readonly dtype: "float"; readonly values: Float64Array }
  | { readonly dtype: "bool"; readonly values: Uint8Array };

/** Evaluate *node* against *ohlcv*. */
export function evaluate(node: Node, ohlcv: OhlcvView): EvalResult {
  const r = evalInner(node, ohlcv);
  return r;
}

/**
 * Evaluate the AST at the last bar only — the hot path used by the screener.
 * Returns:
 *   - number (scalar numeric result, may be NaN)
 *   - boolean (scalar boolean result)
 *   - null when the buffer is empty
 */
export function evaluateLast(
  node: Node,
  ohlcv: OhlcvView,
): number | boolean | null {
  if (ohlcv.length === 0) return null;
  const r = evalInner(node, ohlcv);
  const i = ohlcv.length - 1;
  if (r.dtype === "bool") return r.values[i] === 1;
  const v = r.values[i]!;
  return Number.isNaN(v) ? NaN : v;
}

// ---------------------------------------------------------------------------

function evalInner(node: Node, ohlcv: OhlcvView): EvalResult {
  const n = ohlcv.length;

  switch (node.kind) {
    case "num":
      return { dtype: "float", values: filled(n, node.value) };

    case "field":
      return { dtype: "float", values: readColumn(node.name, ohlcv) };

    case "shift": {
      const inner = asFloatArray(evalInner(node.expr, ohlcv));
      return { dtype: "float", values: shiftArray(inner, node.periods) };
    }

    case "unary": {
      const operand = evalInner(node.operand, ohlcv);
      if (node.op === "-") {
        const src = asFloatArray(operand);
        const out = new Float64Array(n);
        for (let i = 0; i < n; i++) out[i] = -src[i]!;
        return { dtype: "float", values: out };
      }
      // NOT — logical negation on boolean-coerced values
      const bools = toBool(operand);
      const out = new Uint8Array(n);
      for (let i = 0; i < n; i++) out[i] = bools[i] === 1 ? 0 : 1;
      return { dtype: "bool", values: out };
    }

    case "binop":
      return evalBinOp(node, ohlcv);

    case "func":
      return evalFunc(node, ohlcv);
  }
}

function evalBinOp(
  node: Extract<Node, { kind: "binop" }>,
  ohlcv: OhlcvView,
): EvalResult {
  const n = ohlcv.length;
  const leftRes = evalInner(node.left, ohlcv);
  const rightRes = evalInner(node.right, ohlcv);

  switch (node.op) {
    case "+":
    case "-":
    case "*":
    case "/": {
      const L = asFloatArray(leftRes);
      const R = asFloatArray(rightRes);
      const out = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        const a = L[i]!;
        const b = R[i]!;
        switch (node.op) {
          case "+":
            out[i] = a + b;
            break;
          case "-":
            out[i] = a - b;
            break;
          case "*":
            out[i] = a * b;
            break;
          case "/":
            // JS: finite / 0 = ±Infinity; 0/0 = NaN; NaN propagates. Matches numpy.
            out[i] = a / b;
            break;
        }
      }
      return { dtype: "float", values: out };
    }

    case ">":
    case "<":
    case ">=":
    case "<=":
    case "==":
    case "!=": {
      const L = asFloatArray(leftRes);
      const R = asFloatArray(rightRes);
      const out = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        const a = L[i]!;
        const b = R[i]!;
        if (Number.isNaN(a) || Number.isNaN(b)) {
          out[i] = 0;
          continue;
        }
        switch (node.op) {
          case ">":
            out[i] = a > b ? 1 : 0;
            break;
          case "<":
            out[i] = a < b ? 1 : 0;
            break;
          case ">=":
            out[i] = a >= b ? 1 : 0;
            break;
          case "<=":
            out[i] = a <= b ? 1 : 0;
            break;
          case "==":
            out[i] = a === b ? 1 : 0;
            break;
          case "!=":
            out[i] = a !== b ? 1 : 0;
            break;
        }
      }
      return { dtype: "bool", values: out };
    }

    case "AND":
    case "OR": {
      const L = toBool(leftRes);
      const R = toBool(rightRes);
      const out = new Uint8Array(n);
      if (node.op === "AND") {
        for (let i = 0; i < n; i++) out[i] = L[i] === 1 && R[i] === 1 ? 1 : 0;
      } else {
        for (let i = 0; i < n; i++) out[i] = L[i] === 1 || R[i] === 1 ? 1 : 0;
      }
      return { dtype: "bool", values: out };
    }
  }
}

function evalFunc(
  node: Extract<Node, { kind: "func" }>,
  ohlcv: OhlcvView,
): EvalResult {
  const funcDef = getFunc(node.name);
  const series: Float64Array[] = [];

  // Implicit series first (e.g. H, L, C for RMV; C for RSI).
  for (const fieldName of funcDef.implicitSeries) {
    series.push(readColumn(fieldName, ohlcv));
  }

  const periods: number[] = [];
  for (let i = 0; i < node.args.length; i++) {
    const argRes = evalInner(node.args[i]!, ohlcv);
    if (funcDef.seriesArgIndices.has(i)) {
      series.push(asFloatArray(argRes));
    } else {
      // Non-series param: take last finite value (pandas pattern).
      const arr = asFloatArray(argRes);
      // Prefer last element; if NaN walk back to find a concrete value.
      let v = arr[arr.length - 1]!;
      if (Number.isNaN(v)) {
        for (let j = arr.length - 2; j >= 0; j--) {
          if (!Number.isNaN(arr[j]!)) {
            v = arr[j]!;
            break;
          }
        }
      }
      periods.push(v);
    }
  }

  const values = funcDef.impl(series, periods);
  if (values.length !== ohlcv.length) {
    throw new FormulaError(
      `Function ${funcDef.name} returned ${values.length} values for ${ohlcv.length}-row input`,
    );
  }
  return { dtype: "float", values };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function readColumn(name: string, ohlcv: OhlcvView): Float64Array {
  // Derived fields expand to AST at parse time — if we see one here, the parser
  // should have rewritten it. Still, resolve gracefully as a safety net.
  if (isDerivedField(name)) {
    const builder = getDerivedBuilder(name)!;
    return asFloatArray(evalInner(builder(), ohlcv));
  }
  if (!isColumnField(name)) {
    throw new FormulaError(
      `Cannot resolve field "${name}" to an OHLCV column`,
    );
  }
  const idx = getColumnIndex(name)!;
  switch (idx) {
    case OHLCV_INDEX.OPEN:
      return ohlcv.open;
    case OHLCV_INDEX.HIGH:
      return ohlcv.high;
    case OHLCV_INDEX.LOW:
      return ohlcv.low;
    case OHLCV_INDEX.CLOSE:
      return ohlcv.close;
    case OHLCV_INDEX.VOLUME:
      return ohlcv.volume;
    case OHLCV_INDEX.TIMESTAMP:
      if (ohlcv.timestamp === undefined) {
        throw new FormulaError(
          `Field "T/TIMESTAMP" referenced but OHLCV view has no timestamp array`,
        );
      }
      return ohlcv.timestamp;
  }
}

function filled(n: number, value: number): Float64Array {
  const a = new Float64Array(n);
  a.fill(value);
  return a;
}

function asFloatArray(res: EvalResult): Float64Array {
  if (res.dtype === "float") return res.values;
  // Promote Uint8Array (0/1) → Float64Array.
  const out = new Float64Array(res.values.length);
  for (let i = 0; i < res.values.length; i++) out[i] = res.values[i]!;
  return out;
}

function toBool(res: EvalResult): Uint8Array {
  if (res.dtype === "bool") return res.values;
  const out = new Uint8Array(res.values.length);
  for (let i = 0; i < res.values.length; i++) {
    const v = res.values[i]!;
    out[i] = !Number.isNaN(v) && v !== 0 ? 1 : 0;
  }
  return out;
}

/**
 * Shift array to the right by `periods` positions — result[i] = arr[i-periods].
 * Positions without a source become NaN. Mirrors pandas Series.shift(periods).
 */
function shiftArray(arr: Float64Array, periods: number): Float64Array {
  const n = arr.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const src = i - periods;
    out[i] = src >= 0 && src < n ? arr[src]! : NaN;
  }
  return out;
}
