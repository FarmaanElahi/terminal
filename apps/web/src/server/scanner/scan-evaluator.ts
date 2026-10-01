/**
 * High-performance vector evaluation loop over MatrixStore with condition short-circuiting.
 * Uses zero-allocation scratch views and @terminal/shared AST evaluators.
 * Zero non-null assertions (!).
 */

import {
  evaluate,
  evaluateLast,
  tailSlice,
  type OhlcvView,
} from "@terminal/shared";
import { populateScratchView } from "./candle-packer.js";
import type { CompiledCondition, ExecutionPlan } from "./cse-compiler.js";
import type { MatrixStore } from "./matrix-store.js";
import { BAR_COUNT, type ConditionalLogic, type ScanResultRow } from "./types.js";

export class ScanEvaluator {
  // Pre-allocated static scratch arrays to avoid GC allocations in the 3,500-stock loop
  private readonly scratchOpen = new Float64Array(BAR_COUNT);
  private readonly scratchHigh = new Float64Array(BAR_COUNT);
  private readonly scratchLow = new Float64Array(BAR_COUNT);
  private readonly scratchClose = new Float64Array(BAR_COUNT);
  private readonly scratchVolume = new Float64Array(BAR_COUNT);

  private readonly scratchView: OhlcvView = {
    length: BAR_COUNT,
    open: this.scratchOpen,
    high: this.scratchHigh,
    low: this.scratchLow,
    close: this.scratchClose,
    volume: this.scratchVolume,
  };

  /**
   * Evaluates ONLY the conditions of the plan to determine matching symbols.
   * Zero computation of column ASTs.
   */
  filterSymbols(
    plan: ExecutionPlan,
    matrix: MatrixStore,
    logic: ConditionalLogic = "and",
    targetSymbols?: ReadonlyArray<string>,
  ): string[] {
    const symbols =
      targetSymbols === undefined ? matrix.getSymbols()
      : targetSymbols.length > 0  ? targetSymbols
      : [];
    const rawBuffer = matrix.buffer;
    const matchedSymbols: string[] = [];

    const hasConditions = plan.conditions.length > 0;
    const isAnd = logic === "and";

    for (const symbol of symbols) {
      const byteOffset = matrix.getByteOffsetForSymbol(symbol);
      if (byteOffset === undefined) continue;

      populateScratchView(rawBuffer, byteOffset, this.scratchView, plan.maxLookback);

      const lastClose = this.scratchClose[plan.maxLookback - 1];
      if (lastClose === undefined || Number.isNaN(lastClose)) {
        continue;
      }

      if (!hasConditions) {
        matchedSymbols.push(symbol);
        continue;
      }

      const activeView: OhlcvView = {
        length: plan.maxLookback,
        open: this.scratchOpen.subarray(0, plan.maxLookback),
        high: this.scratchHigh.subarray(0, plan.maxLookback),
        low: this.scratchLow.subarray(0, plan.maxLookback),
        close: this.scratchClose.subarray(0, plan.maxLookback),
        volume: this.scratchVolume.subarray(0, plan.maxLookback),
      };

      let passes = isAnd;
      for (const cond of plan.conditions) {
        const result = this.evalCondition(cond, activeView);
        if (isAnd) {
          if (!result) {
            passes = false;
            break;
          }
        } else {
          if (result) {
            passes = true;
            break;
          }
        }
      }

      if (passes) {
        matchedSymbols.push(symbol);
      }
    }

    return matchedSymbols;
  }

  /**
   * Computes requested column values for an already-filtered list of symbols.
   * Zero condition evaluations.
   */
  computeColumns(
    plan: ExecutionPlan,
    matrix: MatrixStore,
    symbols: ReadonlyArray<string>,
  ): ScanResultRow[] {
    const rawBuffer = matrix.buffer;
    const rows: ScanResultRow[] = [];

    for (const symbol of symbols) {
      const byteOffset = matrix.getByteOffsetForSymbol(symbol);
      if (byteOffset === undefined) continue;

      populateScratchView(rawBuffer, byteOffset, this.scratchView, plan.maxLookback);

      const lastClose = this.scratchClose[plan.maxLookback - 1];
      if (lastClose === undefined || Number.isNaN(lastClose)) {
        continue;
      }

      const activeView: OhlcvView = {
        length: plan.maxLookback,
        open: this.scratchOpen.subarray(0, plan.maxLookback),
        high: this.scratchHigh.subarray(0, plan.maxLookback),
        low: this.scratchLow.subarray(0, plan.maxLookback),
        close: this.scratchClose.subarray(0, plan.maxLookback),
        volume: this.scratchVolume.subarray(0, plan.maxLookback),
      };

      const values: Array<number | boolean | null> = new Array(plan.columns.length);
      for (let i = 0; i < plan.columns.length; i++) {
        const col = plan.columns[i];
        if (!col || col.ast === null) {
          values[i] = null;
          continue;
        }

        const slice = tailSlice(activeView, col.lookback);
        try {
          const val = evaluateLast(col.ast, slice);
          values[i] = val === null || (typeof val === "number" && Number.isNaN(val)) ? null : val;
        } catch {
          values[i] = null;
        }
      }

      rows.push({ symbol, values });
    }

    return rows;
  }

  /**
   * Evaluates the execution plan across all candidate stocks:
   * Filters matching symbols then computes column values.
   */
  evaluatePlan(
    plan: ExecutionPlan,
    matrix: MatrixStore,
    logic: ConditionalLogic = "and",
    targetSymbols?: ReadonlyArray<string>,
  ): ScanResultRow[] {
    const matching = this.filterSymbols(plan, matrix, logic, targetSymbols);
    return this.computeColumns(plan, matrix, matching);
  }

  private evalCondition(cond: CompiledCondition, view: OhlcvView): boolean {
    if (cond.ast === null) return false;
    const slice = tailSlice(view, cond.lookback);

    try {
      const trueWhen = cond.raw.trueWhen ?? "now";
      if (trueWhen === "now") {
        const v = evaluateLast(cond.ast, slice);
        return this.coerceBool(v);
      }

      if (trueWhen === "x_bar_ago") {
        const offset = cond.raw.trueWhenParam ?? 1;
        if (slice.length <= offset) return false;
        const r = evaluate(cond.ast, slice);
        const i = slice.length - 1 - offset;
        const v = r.dtype === "bool" ? r.values[i] === 1 : r.values[i];
        return this.coerceBool(v ?? null);
      }

      // within_last
      const n = cond.raw.trueWhenParam ?? 5;
      const r = evaluate(cond.ast, slice);
      const start = Math.max(0, r.values.length - n);
      if (r.dtype === "bool") {
        for (let i = start; i < r.values.length; i++) {
          if (r.values[i] === 1) return true;
        }
      } else {
        for (let i = start; i < r.values.length; i++) {
          const v = r.values[i];
          if (v !== undefined && !Number.isNaN(v) && v !== 0) return true;
        }
      }
      return false;
    } catch {
      return false;
    }
  }

  private coerceBool(v: number | boolean | null): boolean {
    if (v === null) return false;
    if (typeof v === "boolean") return v;
    return !Number.isNaN(v) && v !== 0;
  }
}
