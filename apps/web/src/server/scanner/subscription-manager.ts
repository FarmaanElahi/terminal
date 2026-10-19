/**
 * SubscriptionManager — Registry and lifecycle coordinator for active client WebSockets
 * and Screener subscriptions.
 * Zero non-null assertions (!).
 */

import type { MatrixStore } from "./matrix-store.js";
import type { ScanEvaluator } from "./scan-evaluator.js";
import { Scanner } from "./scanner.js";
import type { SnapshotCache } from "./snapshot-cache.js";
import type { ScanRequest, ScanResponse } from "./types.js";

export interface SubscriptionManagerOptions {
  matrix: MatrixStore;
  evaluator: ScanEvaluator;
  snapshotCache: SnapshotCache;
  getSource: () => "upstox" | "tradingview";
}

export class SubscriptionManager {
  private readonly scanners = new Map<string, Scanner>();
  private readonly matrix: MatrixStore;
  private readonly evaluator: ScanEvaluator;
  private readonly snapshotCache: SnapshotCache;
  private readonly getSource: () => "upstox" | "tradingview";

  constructor(opts: SubscriptionManagerOptions) {
    this.matrix = opts.matrix;
    this.evaluator = opts.evaluator;
    this.snapshotCache = opts.snapshotCache;
    this.getSource = opts.getSource;
  }

  get size(): number {
    return this.scanners.size;
  }

  /**
   * Marks dirty market data on every active client subscription and runs any
   * flush cycles that are due. Computes the clock once per data event.
   */
  onDataChanged(sym?: string, now = Date.now()): void {
    for (const scanner of this.scanners.values()) {
      scanner.markDirty(sym);
      scanner.flush(now);
    }
  }

  /**
   * Safety-net flush used by the ScannerDO alarm to drain trailing dirty state.
   */
  flush(now = Date.now(), force = false): void {
    for (const scanner of this.scanners.values()) {
      scanner.flush(now, force);
    }
  }

  /**
   * Handles client subscription request: creates or updates Scanner instance.
   *
   * `deferInitialEvaluation` is used when restoring hibernated sockets: the
   * scanner registers without evaluating or sending until real data arrives.
   */
  async subscribe(
    ws: WebSocket,
    req: ScanRequest,
    subId = "default",
    id?: string,
    opts?: { deferInitialEvaluation?: boolean },
  ): Promise<void> {
    const existing = this.scanners.get(subId);
    if (existing && existing.belongsTo(ws)) {
      existing.updateRequest(req, id);
      return;
    }

    if (existing) {
      existing.dispose();
    }

    const scanner = new Scanner({
      subId,
      req,
      ws,
      matrix: this.matrix,
      evaluator: this.evaluator,
      getCandleVersion: () => this.snapshotCache.version,
      getSource: this.getSource,
      initialId: id,
      ...(opts?.deferInitialEvaluation === true ? { deferInitialEvaluation: true } : {}),
    });

    this.scanners.set(subId, scanner);
    await scanner.start();
  }

  /**
   * Restores a subscription after a hibernation wake without emitting a
   * redundant update. Returns true when a subscription was registered.
   */
  async restore(ws: WebSocket, req: ScanRequest, subId: string): Promise<boolean> {
    const existing = this.scanners.get(subId);
    if (existing) return false;

    await this.subscribe(ws, req, subId, undefined, { deferInitialEvaluation: true });
    return true;
  }

  /**
   * Unsubscribes one specific subscription, or all subscriptions associated with a WebSocket.
   */
  unsubscribe(ws: WebSocket, subId?: string): void {
    if (subId) {
      const scanner = this.scanners.get(subId);
      if (scanner) {
        scanner.dispose();
        this.scanners.delete(subId);
      }
    } else {
      for (const [sId, scanner] of this.scanners) {
        if (scanner.belongsTo(ws)) {
          scanner.dispose();
          this.scanners.delete(sId);
        }
      }
    }
  }

  /**
   * Cleans up all subscriptions associated with a closing or errored WebSocket.
   */
  removeSocket(ws: WebSocket): void {
    for (const [subId, scanner] of this.scanners) {
      if (scanner.belongsTo(ws)) {
        scanner.dispose();
        this.scanners.delete(subId);
      }
    }
  }

  /**
   * Disposes and terminates all active subscriptions (used during EOD teardown).
   */
  disposeAll(): void {
    for (const [subId, scanner] of this.scanners) {
      scanner.dispose();
      this.scanners.delete(subId);
    }
  }
}
