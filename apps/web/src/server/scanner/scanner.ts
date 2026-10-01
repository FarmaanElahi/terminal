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
  getSource?: () => "upstox" | "tradingview";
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
  private readonly getSource?: () => "upstox" | "tradingview";
  private readonly initialId?: string;

  private liveFilter: boolean;
  private matchingSymbols: string[] = [];
  private matchingSymbolsSet = new Set<string>();
  private readonly dirtySymbols = new Set<string>();
  private totalCandidateCount = 0;
  private needsFullBroadcast = true;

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
    this.getSource = opts.getSource;
    this.liveFilter = opts.req.liveFilter ?? false;

    this.filterIntervalMs = opts.filterIntervalMs ?? 5_000;
    this.broadcastIntervalMs = opts.broadcastIntervalMs ?? opts.intervalMs ?? 2_000;
    this.initialId = opts.initialId;
  }

  get isLiveFilter(): boolean {
    return this.liveFilter;
  }

  get currentMatchingCount(): number {
    return this.matchingSymbols.length;
  }

  get currentDirtyCount(): number {
    return this.dirtySymbols.size;
  }

  /**
   * Start the scanner: establishes initial membership, pushes the initial scan
   * result immediately, and arms decoupled interval timers for filtering and broadcasting.
   */
  async start(): Promise<void> {
    if (this.disposed) return;

    this.runFilterCycle();
    this.runBroadcastCycle(this.initialId, "full");
    this.isFilterDirty = false;
    this.isBroadcastDirty = false;
    this.dirtySymbols.clear();
    this.needsFullBroadcast = false;

    // Periodic filter cycle (default 5,000 ms)
    this.filterTimer = setInterval(() => {
      this.tickFilter();
    }, this.filterIntervalMs);

    // Periodic broadcast cycle (default 2,000 ms)
    this.broadcastTimer = setInterval(() => {
      this.tickBroadcast();
    }, this.broadcastIntervalMs);
  }

  /**
   * Marks that new market tick data has arrived.
   * If a specific symbol is provided, records it in dirtySymbols if it matches the current view.
   * If symbol is omitted (e.g. bulk TradingView update), flags for full broadcast.
   */
  markDirty(sym?: string): void {
    if (this.disposed) return;

    if (sym !== undefined) {
      if (this.matchingSymbolsSet.has(sym)) {
        this.dirtySymbols.add(sym);
        this.isBroadcastDirty = true;
      }
      if (this.liveFilter) {
        this.isFilterDirty = true;
      }
    } else {
      this.needsFullBroadcast = true;
      this.isBroadcastDirty = true;
      this.isFilterDirty = true;
    }
  }

  /**
   * Updates the scan request configuration (e.g. filter/sort change or liveFilter toggle):
   * Re-evaluates membership immediately and pushes fresh full results to client.
   */
  updateRequest(req: ScanRequest, id?: string): void {
    if (this.disposed) return;
    this.req = req;
    this.liveFilter = req.liveFilter ?? false;
    this.needsFullBroadcast = true;

    this.runFilterCycle();
    this.runBroadcastCycle(id, "full");

    this.isFilterDirty = false;
    this.isBroadcastDirty = false;
    this.dirtySymbols.clear();
    this.needsFullBroadcast = false;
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
    const prevSymbols = this.matchingSymbols;
    this.runFilterCycle();

    // If membership changed, flag that next broadcast must send a full table
    if (this.hasMembershipChanged(prevSymbols, this.matchingSymbols)) {
      this.needsFullBroadcast = true;
      this.isBroadcastDirty = true;
    }
  }

  private hasMembershipChanged(a: string[], b: string[]): boolean {
    if (a.length !== b.length) return true;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return true;
    }
    return false;
  }

  /**
   * Periodic broadcast tick: computes column values and sends updates over WebSocket.
   * If needsFullBroadcast: sends all matching symbols (full).
   * Else if dirtySymbols has items: sends only the ticked symbols (diff).
   * Else: skips transmission completely.
   */
  tickBroadcast(): void {
    if (this.disposed || !this.isBroadcastDirty) return;
    this.isBroadcastDirty = false;

    if (this.needsFullBroadcast) {
      this.runBroadcastCycle(undefined, "full");
      this.needsFullBroadcast = false;
      this.dirtySymbols.clear();
    } else if (this.dirtySymbols.size > 0) {
      this.runBroadcastCycle(undefined, "diff");
      this.dirtySymbols.clear();
    }
  }

  /**
   * Synchronous scan evaluation (used by tests and initial REST /scan RPC).
   */
  evaluate(): ScanResponse {
    this.runFilterCycle();
    const res = this.runBroadcastCycle(undefined, "full");
    return res ?? {
      total: this.totalCandidateCount,
      columns: [],
      rows: [],
    };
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
   * Updates `this.matchingSymbols` and `this.matchingSymbolsSet`.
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
    this.matchingSymbolsSet = new Set(matches);
  }

  /**
   * Broadcast Stage: Computes column values, formats payload, and dispatches to WebSocket client.
   * If mode is "full": evaluates all matchingSymbols, applies sort/pagination.
   * If mode is "diff": evaluates only the targetSymbols that received ticks.
   */
  private runBroadcastCycle(id?: string, forceMode?: "full" | "diff"): ScanResponse | null {
    const mode = forceMode ?? (this.needsFullBroadcast ? "full" : "diff");
    const targetSymbols = mode === "full" ? this.matchingSymbols : Array.from(this.dirtySymbols);

    if (mode === "diff" && targetSymbols.length === 0) {
      return null;
    }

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
    const rows = this.evaluator.computeColumns(plan, this.matrix, targetSymbols);
    const evalDurationMs = Math.round((performance.now() - evalStart) * 100) / 100;

    const paged = mode === "full"
      ? sortAndPaginate(rows, columnIds, this.req.sort, this.req.page)
      : { rows, total: rows.length };

    const source = this.getSource ? this.getSource() : "upstox";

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
      source,
      updateType: mode,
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
    this.dirtySymbols.clear();
    this.matchingSymbolsSet.clear();
    this.isFilterDirty = false;
    this.isBroadcastDirty = false;
  }
}
