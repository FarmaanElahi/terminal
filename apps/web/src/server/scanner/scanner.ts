/**
 * Scanner — Modular container managing the decoupled evaluation and broadcast
 * lifecycle for an individual client screener subscription.
 *
 * Supports two distinct modes:
 * 1. Live Filtering Disabled (liveFilter: false, default):
 *    Condition filters are evaluated ONCE on startup/config change to determine
 *    symbol membership. Membership is then frozen — subsequent ticks do not re-run
 *    filters across 3,000+ stocks, but column values update live every 5s.
 * 2. Live Filtering Enabled (liveFilter: true):
 *    Condition filters are re-evaluated continuously every 5s to dynamically
 *    admit/remove matching symbols.
 *
 * The filtering cycle and value broadcast cycle run on decoupled 5-second intervals.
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
  filterIntervalMs?: number;
  broadcastIntervalMs?: number;
  initialId?: string;
}

export class Scanner {
  readonly subId: string;
  private req: ScanRequest;
  private readonly ws: WebSocket;
  private readonly matrix: MatrixStore;
  private readonly evaluator: ScanEvaluator;
  private readonly getCandleVersion: () => number;
  private readonly initialId?: string;

  private liveFilter: boolean;
  private matchingSymbols: string[] = [];
  private totalCandidateCount = 0;

  private isFilterDirty = false;
  private isBroadcastDirty = false;

  private filterTimer: ReturnType<typeof setInterval> | null = null;
  private broadcastTimer: ReturnType<typeof setInterval> | null = null;
  private readonly filterIntervalMs: number;
  private readonly broadcastIntervalMs: number;
  private disposed = false;

  constructor(opts: ScannerOptions) {
    this.subId = opts.subId;
    this.req = opts.req;
    this.ws = opts.ws;
    this.matrix = opts.matrix;
    this.evaluator = opts.evaluator;
    this.getCandleVersion = opts.getCandleVersion;
    this.liveFilter = opts.req.liveFilter ?? false;

    const baseInterval = opts.intervalMs ?? 5_000;
    this.filterIntervalMs = opts.filterIntervalMs ?? baseInterval;
    this.broadcastIntervalMs = opts.broadcastIntervalMs ?? baseInterval;
    this.initialId = opts.initialId;
  }

  get isLiveFilter(): boolean {
    return this.liveFilter;
  }

  get currentMatchingCount(): number {
    return this.matchingSymbols.length;
  }

  /**
   * Start the scanner: establishes initial membership, pushes the initial scan
   * result immediately, and arms decoupled interval timers for filtering and broadcasting.
   */
  async start(): Promise<void> {
    if (this.disposed) return;

    this.runFilterCycle();
    this.runBroadcastCycle(this.initialId);
    this.isFilterDirty = false;
    this.isBroadcastDirty = false;

    // Decoupled 5-second interval timers
    this.filterTimer = setInterval(() => {
      this.tickFilter();
    }, this.filterIntervalMs);

    this.broadcastTimer = setInterval(() => {
      this.tickBroadcast();
    }, this.broadcastIntervalMs);
  }

  /**
   * Marks that new market tick data has arrived.
   * Both filter cycle (if liveFilter active) and broadcast cycle are marked dirty.
   */
  markDirty(): void {
    this.isFilterDirty = true;
    this.isBroadcastDirty = true;
  }

  /**
   * Updates the scan request configuration (e.g. filter/sort change or liveFilter toggle):
   * Re-evaluates membership immediately and pushes fresh results to client.
   */
  updateRequest(req: ScanRequest, id?: string): void {
    if (this.disposed) return;
    this.req = req;
    this.liveFilter = req.liveFilter ?? false;

    this.runFilterCycle();
    this.runBroadcastCycle(id);

    this.isFilterDirty = false;
    this.isBroadcastDirty = false;
  }

  /**
   * Checks if this scanner belongs to the specified client WebSocket.
   */
  belongsTo(ws: WebSocket): boolean {
    return this.ws === ws;
  }

  /**
   * Periodic filter tick: re-evaluates condition membership across universe.
   * Only runs when data is dirty AND liveFilter mode is enabled.
   */
  tickFilter(): void {
    if (this.disposed || !this.isFilterDirty || !this.liveFilter) return;
    this.isFilterDirty = false;
    this.runFilterCycle();
  }

  /**
   * Periodic broadcast tick: computes column values for current matchingSymbols,
   * sorts/paginates, and sends updates over WebSocket.
   */
  tickBroadcast(): void {
    if (this.disposed || !this.isBroadcastDirty) return;
    this.isBroadcastDirty = false;
    this.runBroadcastCycle();
  }

  /**
   * Synchronous scan evaluation (used by tests and initial REST /scan RPC).
   */
  evaluate(): ScanResponse {
    this.runFilterCycle();
    return this.runBroadcastCycle();
  }

  /**
   * Resolves the universe of candidate symbols matching exchange / symbol constraints.
   */
  private resolveCandidateSymbols(): string[] | undefined {
    const market = this.req.market ?? "india";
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

    return candidateSymbols;
  }

  /**
   * Filter Stage: Evaluates filter conditions against the candidate universe.
   * Updates `this.matchingSymbols` and flags `isBroadcastDirty = true`.
   */
  private runFilterCycle(): void {
    const candidates = this.resolveCandidateSymbols();
    this.totalCandidateCount = candidates === undefined ? this.matrix.size : candidates.length;

    const plan = compileExecutionPlan(
      this.req.conditions,
      this.req.columns,
      this.req.conditionalLogic,
      candidates,
    );

    const matches = this.evaluator.filterSymbols(
      plan,
      this.matrix,
      this.req.conditionalLogic,
      candidates,
    );

    this.matchingSymbols = matches;
    this.isBroadcastDirty = true;
  }

  /**
   * Broadcast Stage: Computes column values for the current `this.matchingSymbols`,
   * sorts, paginates, and dispatches the payload to the WebSocket client.
   */
  private runBroadcastCycle(id?: string): ScanResponse {
    const startTime = performance.now();
    const candidates = this.resolveCandidateSymbols();
    const plan = compileExecutionPlan(
      this.req.conditions,
      this.req.columns,
      this.req.conditionalLogic,
      candidates,
    );
    const columnIds = plan.columns.map((c) => c.id);

    const evalStart = performance.now();
    const rows = this.evaluator.computeColumns(plan, this.matrix, this.matchingSymbols);
    const evalDurationMs = Math.round((performance.now() - evalStart) * 100) / 100;

    const paged = sortAndPaginate(rows, columnIds, this.req.sort, this.req.page);

    const result: ScanResponse = {
      total: this.totalCandidateCount,
      filterCount: this.matchingSymbols.length,
      filteredCount: this.matchingSymbols.length,
      columns: columnIds,
      rows: paged.rows,
      cached: false,
      snapshotAgeMs: 0,
      durationMs: Math.round(performance.now() - startTime),
      evalDurationMs,
      source: "upstox",
    };

    this.send(result, id);
    return result;
  }

  private send(result: ScanResponse, id?: string): void {
    if (this.disposed) return;
    try {
      const payload: Record<string, unknown> = {
        type: id !== undefined ? "scan_result" : "scan_update",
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
    if (this.filterTimer !== null) {
      clearInterval(this.filterTimer);
      this.filterTimer = null;
    }
    if (this.broadcastTimer !== null) {
      clearInterval(this.broadcastTimer);
      this.broadcastTimer = null;
    }
    this.isFilterDirty = false;
    this.isBroadcastDirty = false;
  }
}
