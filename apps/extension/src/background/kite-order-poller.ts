/**
 * Per-account `/orders` poller. Replaces the previous postback WebSocket
 * once we moved off the kite-realtime worker.
 *
 * Each interval we re-fetch the order book for the account, diff against
 * the previously-seen snapshot (keyed by `order_id`), and emit
 * synthetic "order update" events for any orders that are new or whose
 * meaningful fields changed (status / filled_quantity / pending_quantity
 * / average_price). Terminal status transitions
 * (OPEN→COMPLETE/REJECTED/CANCELLED) are flagged separately so the hub
 * can fire `chrome.notifications` on the right edge only.
 *
 * The poller is lazy — `start()` is a no-op once running; `stop()` halts
 * the timer. Failures are surfaced through `onStatus` so the hub can
 * fan a "disconnected → connecting → connected" cycle out to the UI,
 * matching the visual contract the old WS client provided.
 */

import type { KiteOrder, WsStatus } from "../lib/protocol.js";
import type { KiteRestClient } from "./kite-rest-client.js";

export interface KiteOrderPollerHandlers {
  /** New or changed orders; the third arg flags terminal-status edges. */
  onOrderUpdate: (order: KiteOrder, terminalEdge: boolean) => void;
  /** Loosely emulates the WS client's `connecting / connected / disconnected`. */
  onStatus: (status: WsStatus) => void;
  /** 403 TokenException; hub clears the access_token and prompts re-login. */
  onAuthRequired?: () => void;
}

export interface KiteOrderPollerConfig {
  accountId: string;
  intervalMs: number;
}

const TERMINAL_STATUSES = new Set(["COMPLETE", "REJECTED", "CANCELLED"]);

export class KiteOrderPoller {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inflight = false;
  private stopped = false;
  /** Last-seen snapshot keyed by order_id. */
  private snapshot = new Map<string, KiteOrder>();
  private status: WsStatus = "disconnected";
  private failureStreak = 0;

  constructor(
    private readonly cfg: KiteOrderPollerConfig,
    private readonly rest: KiteRestClient,
    private readonly handlers: KiteOrderPollerHandlers,
  ) {}

  /** Start polling. Idempotent. */
  start(): void {
    if (this.stopped) return;
    if (this.timer !== null) return;
    this.setStatus("connecting");
    void this.tick();
  }

  /** Halt the poller; safe to call multiple times. */
  stop(): void {
    this.stopped = true;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.setStatus("disconnected");
  }

  /**
   * Adjust the interval at runtime. Picks up on the next scheduled tick;
   * doesn't interrupt the in-flight one.
   */
  setIntervalMs(intervalMs: number): void {
    this.cfg.intervalMs = intervalMs;
  }

  // ─── private ──────────────────────────────────────────────────────

  private setStatus(s: WsStatus): void {
    if (s === this.status) return;
    this.status = s;
    this.handlers.onStatus(s);
  }

  private schedule(): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.tick();
    }, this.cfg.intervalMs);
  }

  private async tick(): Promise<void> {
    if (this.inflight) return;
    this.inflight = true;
    try {
      const res = await this.rest.call(this.cfg.accountId, "orders.list", {});
      if (this.stopped) return;
      if (res.tokenInvalid === true) {
        this.handlers.onAuthRequired?.();
        this.stop();
        return;
      }
      if (!res.ok) {
        this.failureStreak++;
        // Two consecutive failures → mark disconnected. Single blips stay quiet.
        if (this.failureStreak >= 2) this.setStatus("disconnected");
        this.schedule();
        return;
      }
      this.failureStreak = 0;
      this.setStatus("connected");
      // 304 path returns `data: undefined` from the REST client — the
      // server vouches for our cached snapshot, so don't disturb it.
      if (res.data === undefined) {
        // schedule the next tick (the finally block in tick() handles
        // it for the normal path; we still want it here on early-out).
        return;
      }
      const orders = Array.isArray(res.data) ? (res.data as KiteOrder[]) : [];
      this.diffAndEmit(orders);
    } catch (err) {
      this.failureStreak++;
      if (this.failureStreak >= 2) this.setStatus("disconnected");
      console.warn("[kite-order-poller] tick failed:", err);
    } finally {
      this.inflight = false;
      this.schedule();
    }
  }

  private diffAndEmit(orders: KiteOrder[]): void {
    const isFirst = this.snapshot.size === 0;
    const next = new Map<string, KiteOrder>();
    for (const o of orders) {
      if (typeof o.order_id !== "string" || o.order_id === "") continue;
      next.set(o.order_id, o);
    }

    // First snapshot ever — don't fan out a flood of "new" events for
    // every historical order; just seed the cache. Subsequent ticks
    // produce real diffs.
    if (isFirst) {
      this.snapshot = next;
      return;
    }

    for (const [id, order] of next) {
      const prev = this.snapshot.get(id);
      if (prev === undefined) {
        // Orders placed via Kite Web while we were running — surface them.
        this.handlers.onOrderUpdate(
          order,
          TERMINAL_STATUSES.has(order.status as string),
        );
        continue;
      }
      if (orderChanged(prev, order)) {
        const wasTerminal = TERMINAL_STATUSES.has(prev.status as string);
        const isTerminal = TERMINAL_STATUSES.has(order.status as string);
        this.handlers.onOrderUpdate(order, !wasTerminal && isTerminal);
      }
    }
    this.snapshot = next;
  }
}

function orderChanged(prev: KiteOrder, next: KiteOrder): boolean {
  if (prev.status !== next.status) return true;
  if (prev.filled_quantity !== next.filled_quantity) return true;
  if (prev.pending_quantity !== next.pending_quantity) return true;
  if (prev.average_price !== next.average_price) return true;
  if (prev.price !== next.price) return true;
  if (prev.trigger_price !== next.trigger_price) return true;
  if (prev.quantity !== next.quantity) return true;
  return false;
}
