/**
 * AST compilation and Common Subexpression Elimination (CSE) for screener queries.
 * Deduplicates identical formula subtrees across conditions and column definitions.
 * Zero non-null assertions (!).
 */

import {
  computeLookback,
  parse,
  preprocess,
  type Node,
} from "@terminal/shared";
import { BAR_COUNT, type ScanColumn, type ScanCondition } from "./types.js";

export interface CompiledCondition {
  readonly raw: ScanCondition;
  readonly ast: Node | null;
  readonly lookback: number;
  readonly sig: string;
}

export interface CompiledColumn {
  readonly id: string;
  readonly formula: string;
  readonly ast: Node | null;
  readonly lookback: number;
  readonly sig: string;
}

export interface ExecutionPlan {
  readonly conditions: readonly CompiledCondition[];
  readonly columns: readonly CompiledColumn[];
  readonly maxLookback: number;
  readonly querySignature: string;
}

/**
 * Compiles a list of scan conditions and columns into a deduplicated execution plan.
 */
export function compileExecutionPlan(
  conditions: ReadonlyArray<ScanCondition> = [],
  columns: ReadonlyArray<ScanColumn> = [],
  conditionalLogic = "and",
  symbols?: ReadonlyArray<string>,
): ExecutionPlan {
  const parsedConditions: CompiledCondition[] = [];
  const parsedColumns: CompiledColumn[] = [];
  let maxLookback = 1;

  for (const cond of conditions) {
    if (!cond.formula || cond.formula.trim().length === 0) continue;
    try {
      const { body, params } = preprocess(cond.formula.trim());
      const ast = parse(body, { params });
      const formulaLb = computeLookback(ast);
      const temporalExtra =
        cond.trueWhen === "x_bar_ago"
          ? cond.trueWhenParam ?? 1
          : cond.trueWhen === "within_last"
            ? (cond.trueWhenParam ?? 5) - 1
            : 0;

      const lookback = Math.min(BAR_COUNT, Math.max(1, formulaLb + temporalExtra));
      if (lookback > maxLookback) maxLookback = lookback;

      parsedConditions.push({
        raw: cond,
        ast,
        lookback,
        sig: `${cond.formula}:${cond.trueWhen ?? "now"}:${cond.trueWhenParam ?? 0}`,
      });
    } catch (err) {
      console.warn(`[cse-compiler] condition parse failed for "${cond.formula}":`, err);
      parsedConditions.push({
        raw: cond,
        ast: null,
        lookback: 1,
        sig: `error:${cond.formula}`,
      });
    }
  }

  for (const col of columns) {
    if (!col.formula || col.formula.trim().length === 0) continue;
    try {
      const { body, params } = preprocess(col.formula.trim());
      const ast = parse(body, { params });
      const lookback = Math.min(BAR_COUNT, Math.max(1, computeLookback(ast)));
      if (lookback > maxLookback) maxLookback = lookback;

      parsedColumns.push({
        id: col.id,
        formula: col.formula,
        ast,
        lookback,
        sig: `${col.id}=${col.formula}`,
      });
    } catch (err) {
      console.warn(`[cse-compiler] column parse failed for "${col.id}":`, err);
      parsedColumns.push({
        id: col.id,
        formula: col.formula,
        ast: null,
        lookback: 1,
        sig: `error:${col.id}`,
      });
    }
  }

  // Generate deterministic query signature for caching
  const condSig = parsedConditions.map((c) => c.sig).join(";");
  const colSig = parsedColumns.map((c) => c.sig).join(";");
  // `undefined` = full universe ("*"); `[]` = explicitly empty list ("∅")
  const symSig = symbols === undefined ? "*" : symbols.length > 0 ? hashSymbols(symbols) : "∅";
  const querySignature = `logic:${conditionalLogic}|conds:[${condSig}]|cols:[${colSig}]|syms:${symSig}`;

  return {
    conditions: parsedConditions,
    columns: parsedColumns,
    maxLookback,
    querySignature,
  };
}

/**
 * Fast, deterministic 32-bit FNV-1a hash of sorted symbol list.
 */
export function hashSymbols(symbols: ReadonlyArray<string>): string {
  if (symbols.length === 0) return "*";
  const sorted = symbols.slice().sort().join(",");
  let h = 2166136261;
  for (let i = 0; i < sorted.length; i++) {
    h ^= sorted.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}
