/**
 * Scanner — Modular container managing the evaluation and broadcast lifecycle
 * for an individual client screener subscription.
 *
 * Each Scanner holds its own ScanRequest config, tracks whether data has updated
 * via `isDirty`, and re-evaluates the full universe on a 5-second backpressure
 * cadence, pushing updates directly to its client WebSocket.
 * Zero non-null assertions (!).
 */

import { compileExecutionPlan } from "./cse-compiler.js";
import type { MatrixStore } from "./matrix-store.js";
import type { ScanEvaluator } from "./scan-evaluator.js";
import { sortAndPaginate } from "./sort-paginator.js";
import type { ScanRequest, ScanResponse } from "./types.js";

export interface ScannerOptions {
  subId: string;
  req: ScanRequest;
  ws: WebSocket;
  matrix: MatrixStore;
  evaluator: ScanEvaluator;
  getCandleVersion: () => number;
  intervalMs?: number;
  initialId?: string;
}

export class Scanner {
  readonly subId: string;
  private req: ScanRequest;
  private readonly ws: WebSocket;
  private readonly matrix: MatrixStore;
  private readonly evaluator: ScanEvaluator;
  private readonly getCandleVersion: () => number;
  private readonly intervalMs: number;
  private readonly initialId?: string;

  private isDirty = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private disposed = false;

  constructor(opts: ScannerOptions) {
    this.subId = opts.subId;
    this.req = opts.req;
    this.ws = opts.ws;
    this.matrix = opts.matrix;
    this.evaluator = opts.evaluator;
    this.getCandleVersion = opts.getCandleVersion;
    this.intervalMs = opts.intervalMs ?? 5_000;
    this.initialId = opts.initialId;
  }

  /**
   * Start the scanner: sends the initial scan result immediately and arms the
   * interval timer for backpressure updates.
   */
  async start(): Promise<void> {
    if (this.disposed) return;
    const result = this.evaluate();
    this.send(result, this.initialId);

    this.timer = setInterval(() => {
      this.tick();
    }, this.intervalMs);
  }

  /**
   * Marks that new market tick data has arrived.
   * Gated so that periodic evaluation only executes when data changed.
   * Full source list is always evaluated when dirty since ticks can filter symbols IN or OUT.
   */
  markDirty(): void {
    this.isDirty = true;
  }

  /**
   * Updates the scan request configuration and immediately pushes fresh results.
   */
  updateRequest(req: ScanRequest): void {
    if (this.disposed) return;
    this.req = req;
    this.isDirty = false;
    const result = this.evaluate();
    this.send(result);
  }

  /**
   * Checks if this scanner belongs to the specified client WebSocket.
   */
  belongsTo(ws: WebSocket): boolean {
    return this.ws === ws;
  }

  /**
   * Periodic evaluation tick: runs only if data is dirty.
   */
  tick(): void {
    if (this.disposed || !this.isDirty) return;
    this.isDirty = false;
    const result = this.evaluate();
    this.send(result);
  }

  /**
   * Evaluates the current ScanRequest against the MatrixStore.
   */
  evaluate(): ScanResponse {
    const startTime = performance.now();
    const market = this.req.market ?? "india";

    // 1. Resolve candidate symbols (from explicit symbols array, or exchange filter)
    let candidateSymbols = this.req.symbols;
    const effectiveExchanges =
      this.req.exchanges && this.req.exchanges.length > 0
        ? this.req.exchanges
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

    const totalSearchCount =
      candidateSymbols === undefined ? this.matrix.size : candidateSymbols.length;

    // 2. Compile AST and extract Common Subexpressions
    const plan = compileExecutionPlan(
      this.req.conditions,
      this.req.columns,
      this.req.conditionalLogic,
      candidateSymbols,
    );
    const columnIds = plan.columns.map((c) => c.id);

    // 3. Evaluate execution plan across MatrixStore
    const evalStart = performance.now();
    const allMatches = this.evaluator.evaluatePlan(
      plan,
      this.matrix,
      this.req.conditionalLogic,
      candidateSymbols,
    );
    const evalDurationMs = Math.round((performance.now() - evalStart) * 100) / 100;

    // 4. Sort and paginate for the active viewport
    const paged = sortAndPaginate(allMatches, columnIds, this.req.sort, this.req.page);

    return {
      total: totalSearchCount,
      filterCount: allMatches.length,
      filteredCount: allMatches.length,
      columns: columnIds,
      rows: paged.rows,
      cached: false,
      snapshotAgeMs: 0,
      durationMs: Math.round(performance.now() - startTime),
      evalDurationMs,
      source: "upstox",
    };
  }

  private send(result: ScanResponse, id?: string): void {
    if (this.disposed) return;
    try {
      const payload: Record<string, unknown> = {
        type: "scan_update",
        subId: this.subId,
        ...result,
      };
      if (id !== undefined) {
        payload.id = id;
      }
      this.ws.send(JSON.stringify(payload));
    } catch {
      // WebSocket may have closed or errored
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.isDirty = false;
  }
}
