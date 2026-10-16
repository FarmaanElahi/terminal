/**
 * Tree-walking evaluator — AST × OHLCV → typed array.
 *
 * Port of terminal-data/src/terminal/formula/evaluator.py with a TypeScript
 * twist: the OHLCV input is a column-oriented view of Float64Arrays (rather
 * than a pandas DataFrame). Output is either a Float64Array (numeric result)
 * or a Uint8Array of 0/1 (boolean result), always length-matched to the input.
 *
 * NaN semantics follow the reference:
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

export interface AlertEvent {
  readonly title?: string;
  readonly message: string;
  readonly freq?: string;
  readonly barIndex: number;
}

/** Evaluate *node* against *ohlcv*. */
export function evaluate(node: Node, ohlcv: OhlcvView): EvalResult {
  if (node.kind === "script") {
    const { result } = evaluateScript(node, ohlcv);
    if (result !== null) return result;
    return { dtype: "float", values: new Float64Array(ohlcv.length).fill(NaN) };
  }
  const env = new Map<string, EvalResult>();
  return evalInner(node, ohlcv, env);
}

/**
 * Evaluate a script or expression, supporting series variable environments
 * and fired alert extraction on the latest bar.
 */
export function evaluateScript(
  node: Node,
  ohlcv: OhlcvView,
): { result: EvalResult | null; events: AlertEvent[] } {
  const env = new Map<string, EvalResult>();
  const events: AlertEvent[] = [];
  const n = ohlcv.length;
  const lastIdx = n - 1;

  if (node.kind === "script") {
    for (const stmt of node.statements) {
      if (stmt.kind === "assign") {
        const res = evalInner(stmt.expr, ohlcv, env);
        env.set(stmt.name, res);
      } else if (stmt.kind === "alertcondition") {
        const condRes = toBool(evalInner(stmt.condition, ohlcv, env));
        if (lastIdx >= 0 && condRes[lastIdx] === 1) {
          events.push({
            title: stmt.title,
            message: stmt.message,
            freq: stmt.freq,
            barIndex: lastIdx,
          });
        }
      } else if (stmt.kind === "alert") {
        if (lastIdx >= 0) {
          events.push({
            message: stmt.message,
            freq: stmt.freq,
            barIndex: lastIdx,
          });
        }
      } else {
        evalInner(stmt, ohlcv, env);
      }
    }

    let result: EvalResult | null = null;
    if (node.returns !== null) {
      result = evalInner(node.returns, ohlcv, env);
    }
    return { result, events };
  }

  const result = evalInner(node, ohlcv, env);
  return { result, events };
}

/**
 * Evaluate the AST at the last bar only — the hot path used by the screener.
 * Returns:
 *   - number (scalar numeric result, may be NaN)
 *   - boolean (scalar boolean result)
 *   - null when the buffer is empty or no return expression
 */
export function evaluateLast(
  node: Node,
  ohlcv: OhlcvView,
): number | boolean | null {
  if (ohlcv.length === 0) return null;
  const i = ohlcv.length - 1;

  if (node.kind === "script") {
    const { result } = evaluateScript(node, ohlcv);
    if (result === null) return null;
    if (result.dtype === "bool") return result.values[i] === 1;
    const v = result.values[i] ?? NaN;
    return Number.isNaN(v) ? NaN : v;
  }

  const env = new Map<string, EvalResult>();
  const r = evalInner(node, ohlcv, env);
  if (r.dtype === "bool") return r.values[i] === 1;
  const v = r.values[i] ?? NaN;
  return Number.isNaN(v) ? NaN : v;
}

// ---------------------------------------------------------------------------

function evalInner(
  node: Node,
  ohlcv: OhlcvView,
  env: Map<string, EvalResult>,
): EvalResult {
  const n = ohlcv.length;

  switch (node.kind) {
    case "num":
      return { dtype: "float", values: filled(n, node.value) };

    case "str":
      return { dtype: "float", values: filled(n, NaN) };

    case "field":
      return { dtype: "float", values: readColumn(node.name, ohlcv, env) };

    case "var": {
      const res = env.get(node.name);
      if (res === undefined) {
        throw new FormulaError(
          `Variable "${node.name}" is used before being defined.`,
        );
      }
      return res;
    }

    case "shift": {
      const inner = asFloatArray(evalInner(node.expr, ohlcv, env));
      return { dtype: "float", values: shiftArray(inner, node.periods) };
    }

    case "unary": {
      const operand = evalInner(node.operand, ohlcv, env);
      if (node.op === "-") {
        const src = asFloatArray(operand);
        const out = new Float64Array(n);
        for (let i = 0; i < n; i++) out[i] = -(src[i] ?? 0);
        return { dtype: "float", values: out };
      }
      // NOT — logical negation on boolean-coerced values
      const bools = toBool(operand);
      const out = new Uint8Array(n);
      for (let i = 0; i < n; i++) out[i] = bools[i] === 1 ? 0 : 1;
      return { dtype: "bool", values: out };
    }

    case "binop":
      return evalBinOp(node, ohlcv, env);

    case "ternary": {
      const condRes = toBool(evalInner(node.cond, ohlcv, env));
      const trueRes = evalInner(node.trueExpr, ohlcv, env);
      const falseRes = evalInner(node.falseExpr, ohlcv, env);
      if (trueRes.dtype === "bool" && falseRes.dtype === "bool") {
        const out = new Uint8Array(n);
        for (let i = 0; i < n; i++) {
          out[i] =
            condRes[i] === 1
              ? (trueRes.values[i] ?? 0)
              : (falseRes.values[i] ?? 0);
        }
        return { dtype: "bool", values: out };
      }
      const trueFloats = asFloatArray(trueRes);
      const falseFloats = asFloatArray(falseRes);
      const out = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        out[i] =
          condRes[i] === 1
            ? (trueFloats[i] ?? NaN)
            : (falseFloats[i] ?? NaN);
      }
      return { dtype: "float", values: out };
    }

    case "assign": {
      const res = evalInner(node.expr, ohlcv, env);
      env.set(node.name, res);
      return res;
    }

    case "alertcondition":
    case "alert":
      return { dtype: "float", values: filled(n, 0) };

    case "script": {
      const scriptRes = evaluateScript(node, ohlcv);
      if (scriptRes.result !== null) return scriptRes.result;
      return { dtype: "float", values: filled(n, NaN) };
    }

    case "func":
      return evalFunc(node, ohlcv, env);
  }
}

function evalBinOp(
  node: Extract<Node, { kind: "binop" }>,
  ohlcv: OhlcvView,
  env: Map<string, EvalResult>,
): EvalResult {
  const n = ohlcv.length;
  const leftRes = evalInner(node.left, ohlcv, env);
  const rightRes = evalInner(node.right, ohlcv, env);

  switch (node.op) {
    case "+":
    case "-":
    case "*":
    case "/": {
      const L = asFloatArray(leftRes);
      const R = asFloatArray(rightRes);
      const out = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        const a = L[i] ?? NaN;
        const b = R[i] ?? NaN;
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
        const a = L[i] ?? NaN;
        const b = R[i] ?? NaN;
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
  env: Map<string, EvalResult>,
): EvalResult {
  const funcDef = getFunc(node.name);
  const series: Float64Array[] = [];

  for (const fieldName of funcDef.implicitSeries) {
    series.push(readColumn(fieldName, ohlcv, env));
  }

  const periods: number[] = [];
  for (let i = 0; i < node.args.length; i++) {
    const argNode = node.args[i];
    if (argNode === undefined) continue;
    const argRes = evalInner(argNode, ohlcv, env);
    if (funcDef.seriesArgIndices.has(i)) {
      series.push(asFloatArray(argRes));
    } else {
      const arr = asFloatArray(argRes);
      let v = arr[arr.length - 1] ?? NaN;
      if (Number.isNaN(v)) {
        for (let j = arr.length - 2; j >= 0; j--) {
          const cand = arr[j] ?? NaN;
          if (!Number.isNaN(cand)) {
            v = cand;
            break;
          }
        }
      }
      periods.push(v);
    }
  }

  if (series.length === 0) {
    series.push(new Float64Array(ohlcv.length));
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

function readColumn(
  name: string,
  ohlcv: OhlcvView,
  env: Map<string, EvalResult>,
): Float64Array {
  if (isDerivedField(name)) {
    const builder = getDerivedBuilder(name);
    if (builder !== undefined) {
      return asFloatArray(evalInner(builder(), ohlcv, env));
    }
  }
  if (!isColumnField(name)) {
    throw new FormulaError(`Cannot resolve field "${name}" to an OHLCV column`);
  }
  const idx = getColumnIndex(name);
  if (idx === undefined) {
    throw new FormulaError(`Cannot resolve field "${name}" index`);
  }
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
  const out = new Float64Array(res.values.length);
  for (let i = 0; i < res.values.length; i++) {
    out[i] = res.values[i] ?? 0;
  }
  return out;
}

function toBool(res: EvalResult): Uint8Array {
  if (res.dtype === "bool") return res.values;
  const out = new Uint8Array(res.values.length);
  for (let i = 0; i < res.values.length; i++) {
    const v = res.values[i] ?? NaN;
    out[i] = !Number.isNaN(v) && v !== 0 ? 1 : 0;
  }
  return out;
}

function shiftArray(arr: Float64Array, periods: number): Float64Array {
  const n = arr.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const src = i - periods;
    out[i] = src >= 0 && src < n ? (arr[src] ?? NaN) : NaN;
  }
  return out;
}
