/**
 * ScannerEngine — Stateless execution worker for screener queries.
 * Compiles AST execution plans, delegates to ScanEvaluator, applies sorting/pagination,
 * and formats ScanResponse payloads.
 * Zero timers, zero networking, zero non-null assertions (!).
 */

import { compileExecutionPlan } from "./cse-compiler.js";
import type { MatrixStore } from "./matrix-store.js";
import type { ScanEvaluator } from "./scan-evaluator.js";
import { sortAndPaginate } from "./sort-paginator.js";
import type { ScanRequest, ScanResponse } from "./types.js";

export interface FilterExecutionResult {
  readonly candidates: string[] | undefined;
  readonly totalCandidates: number;
  readonly matchingSymbols: string[];
}

export interface BroadcastExecutionOptions {
  readonly req: ScanRequest;
  readonly targetSymbols: readonly string[];
  readonly totalCandidates: number;
  readonly filterCount: number;
  readonly mode: "full" | "diff";
  readonly startTime?: number;
}

export class ScannerEngine {
  constructor(
    private readonly matrix: MatrixStore,
    private readonly evaluator: ScanEvaluator,
    private readonly getSource?: () => "upstox" | "tradingview",
  ) {}

  /**
   * Resolves the universe of candidate symbols matching exchange / symbol constraints.
   */
  resolveCandidateSymbols(req: ScanRequest): string[] | undefined {
    const market = req.market ?? "india";
    let candidateSymbols = req.symbols;
    const effectiveExchanges =
      req.exchanges && req.exchanges.length > 0
        ? req.exchanges
        : market === "india"
          ? ["NSE"]
          : undefined;

    if (!candidateSymbols && effectiveExchanges && effectiveExchanges.length > 0) {
      const allowed = new Set(effectiveExchanges);
      candidateSymbols = this.matrix.getSymbols().filter((sym) => {
        const exch = sym.split(":")[0];
        return exch !== undefined && allowed.has(exch);
      });
    }

    return candidateSymbols;
  }

  /**
   * Filter Stage: Evaluates filter conditions against the candidate universe.
   * Does NOT evaluate columns or format rows.
   */
  executeFilter(req: ScanRequest): FilterExecutionResult {
    const candidates = this.resolveCandidateSymbols(req);
    const totalCandidates = candidates === undefined ? this.matrix.size : candidates.length;

    const plan = compileExecutionPlan(
      req.conditions,
      req.columns,
      req.conditionalLogic,
      candidates,
    );

    const matches = this.evaluator.filterSymbols(
      plan,
      this.matrix,
      req.conditionalLogic,
      candidates,
    );

    return {
      candidates,
      totalCandidates,
      matchingSymbols: matches,
    };
  }

  /**
   * Broadcast Stage: Computes column values for the target symbols, applies pagination
   * (for full mode), and formats the final ScanResponse DTO.
   */
  executeBroadcast(opts: BroadcastExecutionOptions): ScanResponse {
    const startTime = opts.startTime ?? performance.now();
    const candidates = this.resolveCandidateSymbols(opts.req);

    const plan = compileExecutionPlan(
      opts.req.conditions,
      opts.req.columns,
      opts.req.conditionalLogic,
      candidates,
    );
    const columnIds = plan.columns.map((c) => c.id);

    const evalStart = performance.now();
    const rows = this.evaluator.computeColumns(plan, this.matrix, opts.targetSymbols);
    const evalDurationMs = Math.round((performance.now() - evalStart) * 100) / 100;

    const paged =
      opts.mode === "full"
        ? sortAndPaginate(rows, columnIds, opts.req.sort, opts.req.page)
        : { rows, total: rows.length };

    const source = this.getSource ? this.getSource() : "upstox";

    return {
      total: opts.totalCandidates,
      filterCount: opts.filterCount,
      filteredCount: opts.filterCount,
      columns: columnIds,
      rows: paged.rows,
      cached: false,
      snapshotAgeMs: 0,
      durationMs: Math.round(performance.now() - startTime),
      evalDurationMs,
      source,
      updateType: opts.mode,
    };
  }
}
