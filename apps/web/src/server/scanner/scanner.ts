/**
 * Scanner — Modular coordinator managing the decoupled evaluation and broadcast
 * lifecycle for an individual client screener subscription.
 *
 * Composes:
 * - ScannerState: Pure state machine for symbol membership and dirty tracking.
 * - ScannerEngine: Stateless worker for AST compilation and vector evaluation.
 * - Timestamp-gated flush: 5s filter and 2s broadcast, driven by data changes.
 *
 * Zero timers. Zero non-null assertions (!).
 */

import type { MatrixStore } from "./matrix-store.js";
import type { ScanEvaluator } from "./scan-evaluator.js";
import { ScannerEngine } from "./scanner-engine.js";
import { ScannerState } from "./scanner-state.js";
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
  /** Optional clock injection for deterministic tests. Defaults to Date.now. */
  now?: () => number;
  /**
   * Skip the initial evaluation/send in start(). Used when restoring a
   * hibernated socket, where the client already holds a cached view and the
   * first genuine data flush will send a full update.
   */
  deferInitialEvaluation?: boolean;
}

export class Scanner {
  readonly subId: string;
  private req: ScanRequest;
  private readonly ws: WebSocket;
  private readonly initialId?: string;

  private readonly state: ScannerState;
  private readonly engine: ScannerEngine;

  private readonly filterIntervalMs: number;
  private readonly broadcastIntervalMs: number;
  private readonly now: () => number;
  private readonly deferInitialEvaluation: boolean;
  private pendingInitialEvaluation: boolean;
  private lastFilterTs = 0;
  private lastBroadcastTs = 0;

  private totalCandidateCount = 0;
  private disposed = false;

  constructor(opts: ScannerOptions) {
    this.subId = opts.subId;
    this.req = opts.req;
    this.ws = opts.ws;
    this.initialId = opts.initialId;

    this.state = new ScannerState(opts.req.liveFilter ?? false);
    this.engine = new ScannerEngine(opts.matrix, opts.evaluator, opts.getSource);
    this.filterIntervalMs = opts.filterIntervalMs ?? 5_000;
    this.broadcastIntervalMs = opts.broadcastIntervalMs ?? opts.intervalMs ?? 2_000;
    this.now = opts.now ?? Date.now;
    this.deferInitialEvaluation = opts.deferInitialEvaluation === true;
    this.pendingInitialEvaluation = this.deferInitialEvaluation;
  }

  get isLiveFilter(): boolean {
    return this.state.isLiveFilter;
  }

  get currentMatchingCount(): number {
    return this.state.matchingCount;
  }

  get currentDirtyCount(): number {
    return this.state.dirtyCount;
  }

  /**
   * Start the scanner: establishes initial membership, pushes the initial scan
   * result immediately, and seeds the filter/broadcast cadence timestamps.
   */
  async start(): Promise<void> {
    if (this.disposed) return;

    const now = this.now();
    this.lastFilterTs = now;
    this.lastBroadcastTs = now;

    if (this.deferInitialEvaluation) {
      // Restored socket: leave the initial evaluation pending until real data arrives.
      return;
    }

    this.runFilterCycle();
    this.runBroadcastCycle(this.initialId, "full");
    this.state.commitBroadcast();
  }

  /**
   * Marks that new market tick data has arrived.
   * If a specific symbol is provided, records it if it matches the current view.
   * If symbol is omitted (e.g. bulk TradingView update), flags for full broadcast.
   */
  markDirty(sym?: string): void {
    if (this.disposed) return;

    if (sym !== undefined) {
      this.state.markTick(sym);
    } else {
      this.state.markBulkDirty();
    }
  }

  /**
   * Updates the scan request configuration (e.g. filter/sort change or liveFilter toggle):
   * Re-evaluates membership immediately and pushes fresh full results to client.
   */
  updateRequest(req: ScanRequest, id?: string): void {
    if (this.disposed) return;
    this.req = req;
    this.state.reset(req.liveFilter ?? false);
    this.pendingInitialEvaluation = false;

    this.runFilterCycle();
    this.runBroadcastCycle(id, "full");
    this.state.commitBroadcast();

    const now = this.now();
    this.lastFilterTs = now;
    this.lastBroadcastTs = now;
  }

  /**
   * Runs any due filter/broadcast cycles. Called on every data change and by the
   * ScannerDO alarm as a safety net. Never schedules a timer.
   *
   * Timestamps only advance when a cycle actually ran, so a "not dirty" flush
   * does not delay the next real update.
   */
  flush(now = this.now(), force = false): void {
    if (this.disposed) return;

    if (this.pendingInitialEvaluation) {
      this.pendingInitialEvaluation = false;
      this.runFilterCycle();
      this.runBroadcastCycle(undefined, "full");
      this.state.commitBroadcast();
      this.lastFilterTs = now;
      this.lastBroadcastTs = now;
      return;
    }

    const filterDue = force || now - this.lastFilterTs >= this.filterIntervalMs;
    if (filterDue && this.state.shouldRunFilter()) {
      this.tickFilter();
      this.lastFilterTs = now;
    }

    const broadcastDue = force || now - this.lastBroadcastTs >= this.broadcastIntervalMs;
    if (broadcastDue && this.state.shouldRunBroadcast()) {
      this.tickBroadcast();
      this.lastBroadcastTs = now;
    }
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
    if (this.disposed || !this.state.shouldRunFilter()) return;

    const filterResult = this.engine.executeFilter(this.req);
    this.totalCandidateCount = filterResult.totalCandidates;
    this.state.updateMembership(filterResult.matchingSymbols);
  }

  /**
   * Periodic broadcast tick: computes column values and sends updates over WebSocket.
   * If needsFullBroadcast: sends all matching symbols (full).
   * Else if dirtySymbols has items: sends only the ticked symbols (diff).
   * Else: skips transmission completely.
   */
  tickBroadcast(): void {
    if (this.disposed || !this.state.shouldRunBroadcast()) return;

    const plan = this.state.prepareBroadcastTargets();
    if (!plan) return;

    this.runBroadcastCycle(undefined, plan.mode);
    this.state.commitBroadcast();
  }

  /**
   * Synchronous scan evaluation (used by tests and initial REST /scan RPC).
   */
  evaluate(): ScanResponse {
    this.runFilterCycle();
    const res = this.runBroadcastCycle(undefined, "full");
    return (
      res ?? {
        total: this.totalCandidateCount,
        columns: [],
        rows: [],
      }
    );
  }

  /**
   * Filter Stage: Evaluates filter conditions against the candidate universe.
   */
  private runFilterCycle(): void {
    const filterResult = this.engine.executeFilter(this.req);
    this.totalCandidateCount = filterResult.totalCandidates;
    this.state.updateMembership(filterResult.matchingSymbols);
  }

  /**
   * Broadcast Stage: Computes column values, formats payload, and dispatches to WebSocket client.
   */
  private runBroadcastCycle(id?: string, forceMode?: "full" | "diff"): ScanResponse | null {
    const plan = this.state.prepareBroadcastTargets();
    const mode = forceMode ?? plan?.mode ?? "full";
    const targetSymbols = mode === "full" ? this.state.currentMatches : (plan?.symbols ?? []);

    if (mode === "diff" && targetSymbols.length === 0) {
      return null;
    }

    const result = this.engine.executeBroadcast({
      req: this.req,
      targetSymbols,
      totalCandidates: this.totalCandidateCount,
      filterCount: this.state.matchingCount,
      mode,
    });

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
    this.state.reset();
  }
}
