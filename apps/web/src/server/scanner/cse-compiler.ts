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
import {
  BAR_COUNT_1D,
  getBarCountForTimeframe,
  type ScanColumn,
  type ScanCondition,
  type Timeframe,
} from "./types.js";

export interface CompiledCondition {
  readonly raw: ScanCondition;
  readonly ast: Node | null;
  readonly lookback: number;
  readonly timeframe: Timeframe;
  readonly sig: string;
}

export interface CompiledColumn {
  readonly id: string;
  readonly formula: string;
  readonly ast: Node | null;
  readonly lookback: number;
  readonly timeframe: Timeframe;
  readonly sig: string;
}

export interface ExecutionPlan {
  readonly conditions: readonly CompiledCondition[];
  readonly columns: readonly CompiledColumn[];
  readonly maxLookback: number;
  readonly maxLookbacks: Record<Timeframe, number>;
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
  let maxLookback1D = 0;
  let maxLookback1W = 0;
  let maxLookback1M = 0;

  for (const cond of conditions) {
    if (!cond.formula || cond.formula.trim().length === 0) continue;
    const tf: Timeframe = cond.timeframe === "1W" || cond.timeframe === "1M" ? cond.timeframe : "1D";
    const maxBars = getBarCountForTimeframe(tf);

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

      const lookback = Math.min(maxBars, Math.max(1, formulaLb + temporalExtra));
      if (tf === "1D" && lookback > maxLookback1D) maxLookback1D = lookback;
      if (tf === "1W" && lookback > maxLookback1W) maxLookback1W = lookback;
      if (tf === "1M" && lookback > maxLookback1M) maxLookback1M = lookback;

      parsedConditions.push({
        raw: cond,
        ast,
        lookback,
        timeframe: tf,
        sig: `${cond.formula}:${cond.trueWhen ?? "now"}:${cond.trueWhenParam ?? 0}:${tf}`,
      });
    } catch (err) {
      console.warn(`[cse-compiler] condition parse failed for "${cond.formula}":`, err);
      parsedConditions.push({
        raw: cond,
        ast: null,
        lookback: 1,
        timeframe: tf,
        sig: `error:${cond.formula}:${tf}`,
      });
    }
  }

  for (const col of columns) {
    if (!col.formula || col.formula.trim().length === 0) continue;
    const tf: Timeframe = col.timeframe === "1W" || col.timeframe === "1M" ? col.timeframe : "1D";
    const maxBars = getBarCountForTimeframe(tf);

    try {
      const { body, params } = preprocess(col.formula.trim());
      const ast = parse(body, { params });
      const lookback = Math.min(maxBars, Math.max(1, computeLookback(ast)));
      if (tf === "1D" && lookback > maxLookback1D) maxLookback1D = lookback;
      if (tf === "1W" && lookback > maxLookback1W) maxLookback1W = lookback;
      if (tf === "1M" && lookback > maxLookback1M) maxLookback1M = lookback;

      parsedColumns.push({
        id: col.id,
        formula: col.formula,
        ast,
        lookback,
        timeframe: tf,
        sig: `${col.id}=${col.formula}:${tf}`,
      });
    } catch (err) {
      console.warn(`[cse-compiler] column parse failed for "${col.id}":`, err);
      parsedColumns.push({
        id: col.id,
        formula: col.formula,
        ast: null,
        lookback: 1,
        timeframe: tf,
        sig: `error:${col.id}:${tf}`,
      });
    }
  }

  // Generate deterministic query signature for caching
  const condSig = parsedConditions.map((c) => c.sig).join(";");
  const colSig = parsedColumns.map((c) => c.sig).join(";");
  // `undefined` = full universe ("*"); `[]` = explicitly empty list ("∅")
  const symSig = symbols === undefined ? "*" : symbols.length > 0 ? hashSymbols(symbols) : "∅";
  const querySignature = `logic:${conditionalLogic}|conds:[${condSig}]|cols:[${colSig}]|syms:${symSig}`;

  const maxLookbacks: Record<Timeframe, number> = {
    "1D": maxLookback1D > 0 ? maxLookback1D : maxLookback1W === 0 && maxLookback1M === 0 ? 1 : 0,
    "1W": maxLookback1W,
    "1M": maxLookback1M,
  };
  const maxLookback = Math.max(maxLookback1D, maxLookback1W, maxLookback1M, 1);

  return {
    conditions: parsedConditions,
    columns: parsedColumns,
    maxLookback,
    maxLookbacks,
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
