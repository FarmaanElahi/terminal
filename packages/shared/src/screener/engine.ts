/**
 * Screener engine — evaluate conditions + columns against a set of symbols.
 *
 * Port of terminal-data/src/terminal/scan/engine.py, restructured around the
 * scalar-last evaluator. For each symbol:
 *   1. Evaluate each condition at the tail, respecting `trueWhen` / `barAgo`
 *      offsets. Conditions are ANDed or ORed per `conditionalLogic`.
 *   2. If the symbol passes, evaluate each column formula at the tail
 *      (possibly shifted by `barAgo`) and collect the scalar value.
 *
 * The caller provides a `getOhlcv(symbol, timeframe)` accessor — this module
 * does NOT own the candle store (so it can be fed by the ring buffer, by a
 * mock fixture, or by a future lazy-loader).
 */

import type { Node } from "../formula/ast.js";
import { FormulaError } from "../formula/errors.js";
import {
  evaluate,
  evaluateLast,
  type OhlcvView,
} from "../formula/evaluator.js";
import { computeLookback } from "../formula/lookback.js";
import { parse, type UserFuncDef } from "../formula/parser.js";
import { preprocess } from "../formula/params.js";

export type TrueWhen = "now" | "x_bar_ago" | "within_last";
export type ConditionalLogic = "and" | "or";

export interface ScanCondition {
  readonly formula: string;
  readonly trueWhen?: TrueWhen;
  readonly trueWhenParam?: number;
}

export interface ScanColumn {
  readonly id: string;
  readonly type?: "value" | "condition";
  readonly formula?: string;
  readonly timeframe?: string;
  readonly barAgo?: number;
}

export interface ScanRequest {
  readonly conditions?: readonly ScanCondition[];
  readonly conditionalLogic?: ConditionalLogic;
  readonly columns?: readonly ScanColumn[];
  readonly conditionTimeframe?: string;
  readonly userFunctions?: Readonly<Record<string, UserFuncDef>>;
}

export interface ScanResult {
  readonly total: number;
  readonly columns: readonly string[];
  readonly tickers: readonly string[];
  /** Same length as tickers × columns. Values may be null when missing. */
  readonly values: ReadonlyArray<ReadonlyArray<number | boolean | null>>;
}

export type OhlcvGetter = (symbol: string, timeframe: string) => OhlcvView | null;

interface ParsedCondition {
  readonly cond: ScanCondition;
  readonly ast: Node | null;
  readonly lookback: number;
}

interface ParsedColumn {
  readonly col: ScanColumn;
  readonly ast: Node | null;
  readonly lookback: number;
}

export function runScan(
  scan: ScanRequest,
  symbols: readonly string[],
  getOhlcv: OhlcvGetter,
): ScanResult {
  const conditionTf = scan.conditionTimeframe ?? "1D";
  const userFunctions = scan.userFunctions;

  const parsedConditions: ParsedCondition[] = (scan.conditions ?? []).map(
    (cond) => parseCondition(cond, userFunctions),
  );
  const parsedColumns: ParsedColumn[] = (scan.columns ?? []).map((col) =>
    parseColumn(col, userFunctions),
  );
  const columnIds = parsedColumns.map((p) => p.col.id);

  const tickers: string[] = [];
  const values: Array<Array<number | boolean | null>> = [];

  for (const symbol of symbols) {
    const view = getOhlcv(symbol, conditionTf);
    if (view === null || view.length === 0) continue;

    if (parsedConditions.length > 0) {
      const logic: ConditionalLogic = scan.conditionalLogic ?? "and";
      const passes = logic === "and"
        ? parsedConditions.every((p) => checkCondition(p, view))
        : parsedConditions.some((p) => checkCondition(p, view));
      if (!passes) continue;
    }

    const row: Array<number | boolean | null> = [];
    for (const p of parsedColumns) {
      row.push(computeColumnValue(p, symbol, getOhlcv, view, conditionTf));
    }
    tickers.push(symbol);
    values.push(row);
  }

  return {
    total: tickers.length,
    columns: columnIds,
    tickers,
    values,
  };
}

// ---------------------------------------------------------------------------

function parseCondition(
  cond: ScanCondition,
  userFunctions: Readonly<Record<string, UserFuncDef>> | undefined,
): ParsedCondition {
  try {
    const { body, params } = preprocess(cond.formula);
    const ast = parse(body, { params, userFunctions });
    const formulaLb = computeLookback(ast);
    const temporalExtra = cond.trueWhen === "x_bar_ago"
      ? (cond.trueWhenParam ?? 1)
      : cond.trueWhen === "within_last"
        ? (cond.trueWhenParam ?? 5) - 1
        : 0;
    return { cond, ast, lookback: formulaLb + temporalExtra };
  } catch (e) {
    if (e instanceof FormulaError) return { cond, ast: null, lookback: 500 };
    throw e;
  }
}

function parseColumn(
  col: ScanColumn,
  userFunctions: Readonly<Record<string, UserFuncDef>> | undefined,
): ParsedColumn {
  if (col.type === "value" && typeof col.formula === "string" && col.formula.length > 0) {
    try {
      const { body, params } = preprocess(col.formula);
      const ast = parse(body, { params, userFunctions });
      const lb = computeLookback(ast) + (col.barAgo ?? 0);
      return { col, ast, lookback: lb };
    } catch (e) {
      if (e instanceof FormulaError) return { col, ast: null, lookback: 500 };
      throw e;
    }
  }
  return { col, ast: null, lookback: 1 };
}

function checkCondition(p: ParsedCondition, view: OhlcvView): boolean {
  if (p.ast === null) return false;
  const slice = tailSlice(view, p.lookback);
  try {
    const trueWhen: TrueWhen = p.cond.trueWhen ?? "now";
    if (trueWhen === "now") {
      const v = evaluateLast(p.ast, slice);
      return coerceBool(v);
    }
    if (trueWhen === "x_bar_ago") {
      const offset = p.cond.trueWhenParam ?? 1;
      if (slice.length <= offset) return false;
      const r = evaluate(p.ast, slice);
      const i = slice.length - 1 - offset;
      const v = r.dtype === "bool" ? r.values[i] === 1 : r.values[i]!;
      return coerceBool(v);
    }
    // within_last
    const n = p.cond.trueWhenParam ?? 5;
    const r = evaluate(p.ast, slice);
    const start = Math.max(0, r.values.length - n);
    if (r.dtype === "bool") {
      for (let i = start; i < r.values.length; i++) if (r.values[i] === 1) return true;
    } else {
      for (let i = start; i < r.values.length; i++) {
        const v = r.values[i]!;
        if (!Number.isNaN(v) && v !== 0) return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

function computeColumnValue(
  p: ParsedColumn,
  symbol: string,
  getOhlcv: OhlcvGetter,
  conditionView: OhlcvView,
  conditionTf: string,
): number | boolean | null {
  if (p.ast === null) return null;
  const colTf = p.col.timeframe ?? conditionTf;
  const view = colTf === conditionTf
    ? conditionView
    : getOhlcv(symbol, colTf);
  if (view === null || view.length === 0) return null;

  const slice = tailSlice(view, p.lookback);
  try {
    const barAgo = p.col.barAgo ?? 0;
    if (barAgo === 0) {
      const v = evaluateLast(p.ast, slice);
      return v === null || (typeof v === "number" && Number.isNaN(v)) ? null : v;
    }
    if (slice.length <= barAgo) return null;
    const r = evaluate(p.ast, slice);
    const i = slice.length - 1 - barAgo;
    if (r.dtype === "bool") return r.values[i] === 1;
    const v = r.values[i]!;
    return Number.isNaN(v) ? null : v;
  } catch {
    return null;
  }
}

function coerceBool(v: number | boolean | null): boolean {
  if (v === null) return false;
  if (typeof v === "boolean") return v;
  return !Number.isNaN(v) && v !== 0;
}

export function tailSlice(view: OhlcvView, lookback: number): OhlcvView {
  const n = Math.min(lookback, view.length);
  if (n === view.length) return view;
  const start = view.length - n;
  const end = view.length;
  return {
    length: n,
    open: view.open.subarray(start, end),
    high: view.high.subarray(start, end),
    low: view.low.subarray(start, end),
    close: view.close.subarray(start, end),
    volume: view.volume.subarray(start, end),
    timestamp: view.timestamp?.subarray(start, end),
  };
}
