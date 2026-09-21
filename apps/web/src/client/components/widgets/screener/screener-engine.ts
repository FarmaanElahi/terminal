/**
 * Screener Data Processing Engine.
 *
 * Provides pure functions for AST compilation of technical indicator formulas,
 * row construction from static and streaming quote data, multi-tier filtering,
 * and multi-level row sorting.
 */

import {
  computeLookback,
  evaluateLast,
  FormulaError,
  parse,
  type Node,
} from "@terminal/shared";
import {
  getLatestQuote,
  getState as getBarsState,
  getView,
  type BarsState,
  type QuoteData,
} from "./bars-cache.js";
import type {
  BuiltinField,
  ColumnValue,
  ScreenerColumn,
  ScreenerSort,
} from "./types.js";

export type StaticBag = Record<string, string | number | null | undefined>;

export interface ScreenerRow {
  symbol: string;
  name: string;
  description: string;
  quote: QuoteData;
  static: StaticBag;
  values: Record<string, ColumnValue>;
  cellStates: Record<string, BarsState | "compile-error">;
}

export interface BaseRow {
  symbol: string;
  name: string;
  description: string;
  quote: QuoteData;
  static: StaticBag;
}

export interface CompiledFormula {
  ast: Node;
  lookback: number;
  error?: string;
}

export interface CompiledColumns {
  columns: ScreenerColumn[];
  formulas: Map<string, CompiledFormula>;
}

/**
 * Compiles custom formula and condition column expressions into AST nodes.
 * Caches AST and required historical lookback for each column.
 */
export function compileColumns(columns: ScreenerColumn[]): CompiledColumns {
  const formulas = new Map<string, CompiledFormula>();
  for (const col of columns) {
    if (col.kind === "formula" || col.kind === "condition") {
      try {
        const ast = parse(col.formula);
        const lookback = computeLookback(ast);
        formulas.set(col.id, { ast, lookback });
      } catch (err) {
        formulas.set(col.id, {
          ast: { kind: "num", value: 0 },
          lookback: 0,
          error: err instanceof FormulaError ? err.message : String(err),
        });
      }
    }
  }
  return { columns, formulas };
}

/**
 * Extracts a built-in column field value (symbol, name, last, chg_pct, etc.)
 * prioritizing realtime streaming quote over static snapshot data.
 */
export function resolveBuiltinValue(base: BaseRow, field: BuiltinField): ColumnValue {
  const q = getLatestQuote(base.symbol);
  switch (field) {
    case "symbol": {
      const idx = base.symbol.indexOf(":");
      return idx === -1 ? base.symbol : base.symbol.slice(idx + 1);
    }
    case "name":
      return base.description !== "" ? base.description : (base.name || base.symbol);
    case "last":
      return (
        q?.lp ??
        base.quote.lp ??
        (typeof base.static.close === "number" ? base.static.close : null)
      );
    case "chg_pct":
      return (
        q?.chp ??
        base.quote.chp ??
        (typeof base.static.change === "number" ? base.static.change : null)
      );
    case "chg_abs":
      return (
        q?.ch ??
        base.quote.ch ??
        (typeof base.static.change_abs === "number" ? base.static.change_abs : null)
      );
    case "volume":
      return (
        q?.volume ??
        base.quote.volume ??
        (typeof base.static.volume === "number" ? base.static.volume : null)
      );
  }
}

/**
 * Evaluates compiled columns against a base row and historical OHLCV bar buffers.
 */
export function buildRow(
  base: BaseRow,
  compiled: CompiledColumns,
  serverValues?: Record<string, ColumnValue>,
): ScreenerRow {
  const values: Record<string, ColumnValue> = {};
  const cellStates: Record<string, BarsState | "compile-error"> = {};

  for (const col of compiled.columns) {
    if (col.kind === "builtin") {
      values[col.id] = resolveBuiltinValue(base, col.field);
    } else if (col.kind === "scan") {
      values[col.id] = base.static[col.field] ?? null;
    } else if (col.kind === "formula" || col.kind === "condition") {
      // 1. If server-side evaluation returned a pre-computed value, use it directly
      if (serverValues && serverValues[col.id] !== undefined) {
        values[col.id] = serverValues[col.id] ?? null;
        cellStates[col.id] = "loaded";
        continue;
      }

      const comp = compiled.formulas.get(col.id);
      if (!comp || comp.error) {
        cellStates[col.id] = "compile-error";
        values[col.id] = null;
        continue;
      }
      const st = getBarsState(base.symbol, col.timeframe);
      cellStates[col.id] = st;
      if (st !== "loaded") {
        values[col.id] = null;
        continue;
      }
      const view = getView(base.symbol, col.timeframe);
      if (!view || view.length === 0) {
        values[col.id] = null;
        continue;
      }
      try {
        let effectiveView = view;
        if (col.trueWhen === "x_bar_ago") {
          const ago = Math.max(1, col.trueWhenParam ?? 1);
          const end = view.length - ago;
          if (end > 0) {
            effectiveView = {
              length: end,
              open: view.open.subarray(0, end),
              high: view.high.subarray(0, end),
              low: view.low.subarray(0, end),
              close: view.close.subarray(0, end),
              volume: view.volume.subarray(0, end),
            };
          } else {
            effectiveView = {
              length: 0,
              open: new Float64Array(0),
              high: new Float64Array(0),
              low: new Float64Array(0),
              close: new Float64Array(0),
              volume: new Float64Array(0),
            };
          }
        }
        const res = evaluateLast(comp.ast, effectiveView);
        let n: number | null = null;
        if (typeof res === "number" && Number.isFinite(res)) {
          n = res;
        } else if (typeof res === "boolean") {
          n = res ? 1 : 0;
        }

        if (col.kind === "condition") {
          if (typeof res === "boolean") {
            values[col.id] = res;
          } else {
            values[col.id] = n !== null ? n > 0 : false;
          }
        } else {
          values[col.id] = n;
        }
      } catch {
        values[col.id] = null;
      }
    }
  }

  return {
    ...base,
    values,
    cellStates,
  };
}

/**
 * Evaluates all active column filters against rows, returning matching rows and match count.
 */
export function filterRows(
  rows: ScreenerRow[],
  columns: ScreenerColumn[],
): { rows: ScreenerRow[]; filteredCount: number } {
  const activeFilters = columns.filter(
    (c) => c.filter && c.filter.state !== "off",
  );
  if (activeFilters.length === 0) {
    return { rows, filteredCount: rows.length };
  }

  const passed: ScreenerRow[] = [];
  for (const row of rows) {
    let match = true;
    for (const col of activeFilters) {
      const flt = col.filter;
      if (!flt || flt.state === "off") continue;
      const val = row.values[col.id];

      if (col.kind === "condition") {
        const isTrue = val === true;
        if (flt.state === "active" && !isTrue) {
          match = false;
          break;
        }
        if (flt.state === "inactive" && isTrue) {
          match = false;
          break;
        }
      } else {
        if (typeof val !== "number" || !Number.isFinite(val)) {
          match = false;
          break;
        }
        const threshold = flt.params?.[0] ?? 0;
        const op = flt.op ?? "gt";
        const passes = op === "gt" ? val > threshold : val < threshold;
        if (flt.state === "active" && !passes) {
          match = false;
          break;
        }
        if (flt.state === "inactive" && passes) {
          match = false;
          break;
        }
      }
    }
    if (match) passed.push(row);
  }

  return { rows: passed, filteredCount: passed.length };
}

/**
 * Sorts screener rows with support for:
 * 1. Tier 1: Flagged / Color partition (flagged symbols grouped first or last)
 * 2. Tier 2: Column sort (asc / desc, handling numeric, boolean, and string values, with nulls last)
 */
export function sortRows(
  rows: ScreenerRow[],
  sort: ScreenerSort,
  flaggedSymbols?: ReadonlySet<string>,
): ScreenerRow[] {
  if (rows.length <= 1) return rows;
  const colSort = sort.column;
  const colId = colSort?.columnId;
  const dir = colSort?.direction ?? "asc";
  const flagDir = sort.flagged;

  const out = [...rows];

  out.sort((a, b) => {
    // 1. Flagged partition tier
    if (flagDir !== null && flaggedSymbols !== undefined) {
      const aFlag = flaggedSymbols.has(a.symbol);
      const bFlag = flaggedSymbols.has(b.symbol);
      if (aFlag !== bFlag) {
        if (flagDir === "asc") {
          return aFlag ? -1 : 1;
        }
        return aFlag ? 1 : -1;
      }
    }

    // 2. Column tier
    if (!colId) return 0;
    const vA = a.values[colId];
    const vB = b.values[colId];

    if (vA === vB) return 0;
    if (vA === null || vA === undefined) return 1;
    if (vB === null || vB === undefined) return -1;

    let cmp = 0;
    if (typeof vA === "number" && typeof vB === "number") {
      cmp = vA - vB;
    } else if (typeof vA === "boolean" && typeof vB === "boolean") {
      cmp = vA === vB ? 0 : vA ? 1 : -1;
    } else {
      cmp = String(vA).localeCompare(String(vB));
    }

    return dir === "asc" ? cmp : -cmp;
  });

  return out;
}
