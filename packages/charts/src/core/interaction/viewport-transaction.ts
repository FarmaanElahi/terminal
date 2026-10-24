/**
 * Viewport transaction adapter over the shared HistoryPort.
 *
 * Captures the time scale and the price scales a gesture actually mutates,
 * commits exactly one undo entry when something changed, and aborts back to the
 * pre-gesture snapshot. AtlasChart supplies capture/restore callbacks; this
 * module knows nothing about scale internals.
 */

import type { HistoryPort, HistoryRunOptions } from "../history.js";
import type {
  InteractionViewportSnapshot,
  PriceScaleSnapshot,
  TimeViewportSnapshot,
} from "./types.js";

export interface ViewportTransactionHost {
  captureTime(): TimeViewportSnapshot;
  restoreTime(snapshot: TimeViewportSnapshot): void;
  captureScale(paneId: string, scaleId: string): PriceScaleSnapshot | null;
  restoreScale(snapshot: PriceScaleSnapshot): void;
}

export interface ViewportGestureScope {
  /** Capture/restore the shared time scale. */
  time: boolean;
  /** Capture/restore one price scale. */
  paneId?: string;
  scaleId?: string;
}

export class ViewportTransactions {
  private readonly history: HistoryPort;
  private readonly host: ViewportTransactionHost;
  private _active = false;

  constructor(history: HistoryPort, host: ViewportTransactionHost) {
    this.history = history;
    this.host = host;
  }

  get isActive(): boolean {
    return this._active;
  }

  begin(label: string, scope: ViewportGestureScope, options: HistoryRunOptions = {}): boolean {
    if (this._active) return false;
    const snapshot = (): InteractionViewportSnapshot => ({
      time: scope.time ? this.host.captureTime() : null,
      scales:
        scope.paneId && scope.scaleId
          ? (() => {
              const scale = this.host.captureScale(scope.paneId, scope.scaleId);
              return scale ? [scale] : [];
            })()
          : [],
    });
    try {
      this.history.beginTransaction<InteractionViewportSnapshot>({
        owner: "viewport",
        label,
        capture: snapshot,
        restore: (value) => {
          if (value.time) this.host.restoreTime(value.time);
          for (const scale of value.scales) this.host.restoreScale(scale);
        },
        mergeKey: options.mergeKey,
        mergeWindow: options.mergeWindow,
        byteSize: options.byteSize,
      });
    } catch {
      return false;
    }
    this._active = true;
    return true;
  }

  /** Returns true when a command was pushed (the viewport changed). */
  commit(): boolean {
    if (!this._active) return false;
    this._active = false;
    return this.history.commitTransaction() !== null;
  }

  /** Restore the pre-gesture snapshot; returns true when one was active. */
  abort(): boolean {
    if (!this._active) return false;
    this._active = false;
    this.history.abortTransaction();
    return true;
  }
}
