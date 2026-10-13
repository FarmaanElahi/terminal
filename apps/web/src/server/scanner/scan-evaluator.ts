/**
 * High-performance vector evaluation loop over MatrixStore with condition short-circuiting.
 * Uses zero-allocation scratch views and @terminal/shared AST evaluators.
 * Zero non-null assertions (!).
 */

import {
  computeLookback,
  evaluate,
  evaluateLast,
  parse,
  preprocess,
  tailSlice,
  type Node,
  type OhlcvView,
} from "@terminal/shared";
import { populateScratchView } from "./candle-packer.js";
import type { CompiledCondition, ExecutionPlan } from "./cse-compiler.js";
import type { MatrixStore } from "./matrix-store.js";
import {
  BAR_COUNT_1D,
  BAR_COUNT_1W,
  BAR_COUNT_1M,
  getBarCountForTimeframe,
  type ConditionalLogic,
  type ScanResultRow,
  type Timeframe,
} from "./types.js";

export interface SingleFormulaResult {
  result: number | boolean | null;
  ltp: number | null;
  error?: string;
}

interface CachedFormula {
  ast: Node;
  lookback: number;
}

export class ScanEvaluator {
  /** Parsed-formula cache for ad-hoc evaluations (alerts). Bounded. */
  private readonly formulaCache = new Map<string, CachedFormula | string>();
  // Pre-allocated static scratch arrays across all 3 timeframes (32 KB total RAM)
  private readonly scratch1DOpen = new Float64Array(BAR_COUNT_1D);
  private readonly scratch1DHigh = new Float64Array(BAR_COUNT_1D);
  private readonly scratch1DLow = new Float64Array(BAR_COUNT_1D);
  private readonly scratch1DClose = new Float64Array(BAR_COUNT_1D);
  private readonly scratch1DVolume = new Float64Array(BAR_COUNT_1D);

  private readonly scratch1WOpen = new Float64Array(BAR_COUNT_1W);
  private readonly scratch1WHigh = new Float64Array(BAR_COUNT_1W);
  private readonly scratch1WLow = new Float64Array(BAR_COUNT_1W);
  private readonly scratch1WClose = new Float64Array(BAR_COUNT_1W);
  private readonly scratch1WVolume = new Float64Array(BAR_COUNT_1W);

  private readonly scratch1MOpen = new Float64Array(BAR_COUNT_1M);
  private readonly scratch1MHigh = new Float64Array(BAR_COUNT_1M);
  private readonly scratch1MLow = new Float64Array(BAR_COUNT_1M);
  private readonly scratch1MClose = new Float64Array(BAR_COUNT_1M);
  private readonly scratch1MVolume = new Float64Array(BAR_COUNT_1M);

  private readonly view1D: OhlcvView = {
    length: BAR_COUNT_1D,
    open: this.scratch1DOpen,
    high: this.scratch1DHigh,
    low: this.scratch1DLow,
    close: this.scratch1DClose,
    volume: this.scratch1DVolume,
  };

  private readonly view1W: OhlcvView = {
    length: BAR_COUNT_1W,
    open: this.scratch1WOpen,
    high: this.scratch1WHigh,
    low: this.scratch1WLow,
    close: this.scratch1WClose,
    volume: this.scratch1WVolume,
  };

  private readonly view1M: OhlcvView = {
    length: BAR_COUNT_1M,
    open: this.scratch1MOpen,
    high: this.scratch1MHigh,
    low: this.scratch1MLow,
    close: this.scratch1MClose,
    volume: this.scratch1MVolume,
  };

  /**
   * Evaluates a single formula against one symbol's latest bars.
   * Used by the alert subsystem via ScannerDO.evaluateFormulas.
   * Never throws: parse / evaluation failures are reported in `error`.
   */
  evaluateFormula(
    matrix: MatrixStore,
    symbol: string,
    formula: string,
    timeframe: Timeframe | string = "1D",
  ): SingleFormulaResult {
    const byteOffset = matrix.getByteOffsetForSymbol(symbol);
    if (byteOffset === undefined) {
      return { result: null, ltp: null, error: "Symbol not found in market matrix" };
    }

    const compiled = this.compileFormula(formula, timeframe);
    if (typeof compiled === "string") {
      return { result: null, ltp: null, error: compiled };
    }

    const tf: Timeframe = timeframe === "1W" || timeframe === "1M" ? timeframe : "1D";
    const lb = compiled.lookback;
    const view =
      tf === "1W" ? this.view1W : tf === "1M" ? this.view1M : this.view1D;

    populateScratchView(matrix.buffer, byteOffset, view, lb, tf);
    const active = this.getActiveViewForTimeframe(tf, lb);
    const lastClose = active.close[lb - 1];
    const ltp =
      lastClose === undefined || Number.isNaN(lastClose) ? null : lastClose;
    if (ltp === null) {
      return { result: null, ltp: null, error: "No price data for symbol" };
    }

    try {
      const v = evaluateLast(compiled.ast, tailSlice(active, lb));
      const result = typeof v === "number" && Number.isNaN(v) ? null : v;
      return { result, ltp };
    } catch (err) {
      return {
        result: null,
        ltp,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  private compileFormula(
    formula: string,
    timeframe: Timeframe | string,
  ): CachedFormula | string {
    const tf: Timeframe = timeframe === "1W" || timeframe === "1M" ? timeframe : "1D";
    const key = `${tf}\u0000${formula}`;
    const hit = this.formulaCache.get(key);
    if (hit !== undefined) return hit;

    let entry: CachedFormula | string;
    try {
      const { body, params } = preprocess(formula.trim());
      const ast = parse(body, { params });
      const lookback = Math.min(
        getBarCountForTimeframe(tf),
        Math.max(1, computeLookback(ast)),
      );
      entry = { ast, lookback };
    } catch (err) {
      entry = err instanceof Error ? err.message : String(err);
    }
    if (this.formulaCache.size >= 2000) this.formulaCache.clear();
    this.formulaCache.set(key, entry);
    return entry;
  }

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

    const lb1D = plan.maxLookbacks?.["1D"] ?? plan.maxLookback;
    const lb1W = plan.maxLookbacks?.["1W"] ?? 0;
    const lb1M = plan.maxLookbacks?.["1M"] ?? 0;

    for (const symbol of symbols) {
      const byteOffset = matrix.getByteOffsetForSymbol(symbol);
      if (byteOffset === undefined) continue;

      if (lb1D > 0) {
        populateScratchView(rawBuffer, byteOffset, this.view1D, lb1D, "1D");
        const lastClose = this.scratch1DClose[lb1D - 1];
        if (lastClose === undefined || Number.isNaN(lastClose)) {
          continue;
        }
      }

      if (lb1W > 0) {
        populateScratchView(rawBuffer, byteOffset, this.view1W, lb1W, "1W");
        if (lb1D === 0) {
          const lastClose = this.scratch1WClose[lb1W - 1];
          if (lastClose === undefined || Number.isNaN(lastClose)) {
            continue;
          }
        }
      }

      if (lb1M > 0) {
        populateScratchView(rawBuffer, byteOffset, this.view1M, lb1M, "1M");
        if (lb1D === 0 && lb1W === 0) {
          const lastClose = this.scratch1MClose[lb1M - 1];
          if (lastClose === undefined || Number.isNaN(lastClose)) {
            continue;
          }
        }
      }

      if (!hasConditions) {
        matchedSymbols.push(symbol);
        continue;
      }

      let passes = isAnd;
      for (const cond of plan.conditions) {
        const tf = cond.timeframe ?? "1D";
        const maxLb = tf === "1W" ? lb1W : tf === "1M" ? lb1M : lb1D;
        const activeView = this.getActiveViewForTimeframe(tf, maxLb);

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

    const lb1D = plan.maxLookbacks?.["1D"] ?? plan.maxLookback;
    const lb1W = plan.maxLookbacks?.["1W"] ?? 0;
    const lb1M = plan.maxLookbacks?.["1M"] ?? 0;

    for (const symbol of symbols) {
      const byteOffset = matrix.getByteOffsetForSymbol(symbol);
      if (byteOffset === undefined) continue;

      if (lb1D > 0) {
        populateScratchView(rawBuffer, byteOffset, this.view1D, lb1D, "1D");
        const lastClose = this.scratch1DClose[lb1D - 1];
        if (lastClose === undefined || Number.isNaN(lastClose)) {
          continue;
        }
      }

      if (lb1W > 0) {
        populateScratchView(rawBuffer, byteOffset, this.view1W, lb1W, "1W");
        if (lb1D === 0) {
          const lastClose = this.scratch1WClose[lb1W - 1];
          if (lastClose === undefined || Number.isNaN(lastClose)) {
            continue;
          }
        }
      }

      if (lb1M > 0) {
        populateScratchView(rawBuffer, byteOffset, this.view1M, lb1M, "1M");
        if (lb1D === 0 && lb1W === 0) {
          const lastClose = this.scratch1MClose[lb1M - 1];
          if (lastClose === undefined || Number.isNaN(lastClose)) {
            continue;
          }
        }
      }

      const values: Array<number | boolean | null> = new Array(plan.columns.length);
      for (let i = 0; i < plan.columns.length; i++) {
        const col = plan.columns[i];
        if (!col || col.ast === null) {
          values[i] = null;
          continue;
        }

        const tf = col.timeframe ?? "1D";
        const maxLb = tf === "1W" ? lb1W : tf === "1M" ? lb1M : lb1D;
        const activeView = this.getActiveViewForTimeframe(tf, maxLb);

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

  private getActiveViewForTimeframe(timeframe: Timeframe, maxLb: number): OhlcvView {
    if (timeframe === "1W") {
      return {
        length: maxLb,
        open: this.scratch1WOpen.subarray(0, maxLb),
        high: this.scratch1WHigh.subarray(0, maxLb),
        low: this.scratch1WLow.subarray(0, maxLb),
        close: this.scratch1WClose.subarray(0, maxLb),
        volume: this.scratch1WVolume.subarray(0, maxLb),
      };
    }
    if (timeframe === "1M") {
      return {
        length: maxLb,
        open: this.scratch1MOpen.subarray(0, maxLb),
        high: this.scratch1MHigh.subarray(0, maxLb),
        low: this.scratch1MLow.subarray(0, maxLb),
        close: this.scratch1MClose.subarray(0, maxLb),
        volume: this.scratch1MVolume.subarray(0, maxLb),
      };
    }
    return {
      length: maxLb,
      open: this.scratch1DOpen.subarray(0, maxLb),
      high: this.scratch1DHigh.subarray(0, maxLb),
      low: this.scratch1DLow.subarray(0, maxLb),
      close: this.scratch1DClose.subarray(0, maxLb),
      volume: this.scratch1DVolume.subarray(0, maxLb),
    };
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
