/**
 * Per-account Kite gateway.
 *
 * Order events are produced by polling Kite's `/orders` endpoint and
 * diffing the response — `KiteOrderPoller` — instead of a Cloudflare
 * postback hop. The hub is now zero-infra: REST + OAuth go direct from
 * the SW to api.kite.trade (host_permissions bypasses CORS), and order
 * events are derived from the same REST surface.
 *
 * Live LTPs for positions / holdings continue to be sourced from the
 * existing tv-realtime quote stream, not Kite — see the position widget.
 */

import type { KiteOrder, WsStatus } from "../lib/protocol.js";
import {
  getAccount,
  isTokenStale,
  updateAccount,
  type KiteAccount,
} from "../lib/kite-credentials.js";
import { KiteOrderPoller } from "./kite-order-poller.js";
import { KiteRestClient } from "./kite-rest-client.js";

type ClientId = string;

interface AccountState {
  poller: KiteOrderPoller | null;
  /** Set of clients listening to order updates. */
  orderClients: Set<ClientId>;
  /**
   * Grace timer scheduled when the last client disappears. If a new
   * client subscribes within the window we cancel the timer; otherwise
   * the poller is stopped. Saves a poll cycle on rapid widget
   * unmount/remount.
   */
  graceTimer: ReturnType<typeof setTimeout> | null;
}

const RELEASE_GRACE_MS = 5_000;

export interface KiteHubFanout {
  onOrderUpdate: (
    clientId: ClientId,
    accountId: string,
    order: KiteOrder,
  ) => void;
  onWsStatus: (
    clientId: ClientId,
    accountId: string,
    status: WsStatus,
  ) => void;
  /** Fired when an account's token has been invalidated (403 TokenException). */
  onAuthRequired: (accountId: string) => void;
}

interface KiteHubOptions {
  notifyOnOrderUpdate: () => boolean;
  /** Sync getter for the poll interval (seconds). */
  getPollSeconds: () => number;
}

const TERMINAL_ORDER_STATUSES = new Set([
  "COMPLETE",
  "REJECTED",
  "CANCELLED",
]);

export class KiteHub {
  private readonly accounts = new Map<string, AccountState>();

  constructor(
    private readonly rest: KiteRestClient,
    private readonly fanout: KiteHubFanout,
    private readonly opts: KiteHubOptions,
  ) {}

  // ─── Subscriptions ────────────────────────────────────────────────

  async subOrders(clientId: ClientId, accountId: string): Promise<void> {
    const state = await this.ensurePoller(accountId);
    if (state === null) return;
    state.orderClients.add(clientId);
    if (state.graceTimer !== null) {
      clearTimeout(state.graceTimer);
      state.graceTimer = null;
    }
  }

  unsubOrders(clientId: ClientId, accountId: string): void {
    const state = this.accounts.get(accountId);
    if (state === undefined) return;
    state.orderClients.delete(clientId);
    this.maybeReleasePoller(accountId);
  }

  /**
   * Tick subscriptions are handled at the sidepanel layer via the
   * existing tv-realtime quote stream. Kept as no-ops on the hub for
   * back-compat with the wire protocol — the bus dispatcher still
   * passes through the kite-sub-ticks / kite-unsub-ticks messages.
   */
  async subTicks(
    _clientId: ClientId,
    _accountId: string,
    _tokens: number[],
    _mode: import("../lib/protocol.js").KiteTickMode,
  ): Promise<void> {
    /* no-op */
  }

  unsubTicks(
    _clientId: ClientId,
    _accountId: string,
    _tokens: number[],
  ): void {
    /* no-op */
  }

  /** Drop every subscription owned by a client (called on port disconnect). */
  dropClient(clientId: ClientId): void {
    for (const accountId of [...this.accounts.keys()]) {
      const state = this.accounts.get(accountId);
      if (state === undefined) continue;
      state.orderClients.delete(clientId);
      this.maybeReleasePoller(accountId);
    }
  }

  // ─── REST passthrough ────────────────────────────────────────────

  callRest = (
    accountId: string,
    op: Parameters<KiteRestClient["call"]>[1],
    payload: unknown,
  ) =>
    this.rest.call(accountId, op, payload).then(async (res) => {
      if (res.tokenInvalid === true) {
        await updateAccount(accountId, {
          accessToken: undefined,
          expired: true,
        });
        this.fanout.onAuthRequired(accountId);
        this.shutdownAccount(accountId);
      } else if (res.ok) {
        await updateAccount(accountId, { lastVerifiedAt: Date.now() });
      }
      return res;
    });

  async verify(accountId: string): Promise<{ ok: boolean; error?: string }> {
    const r = await this.callRest(accountId, "profile.get", {});
    return r.ok
      ? { ok: true }
      : { ok: false, error: r.error ?? `HTTP ${r.status}` };
  }

  async verifyStaleAccounts(accounts: KiteAccount[]): Promise<void> {
    for (const a of accounts) {
      if (a.accessToken === undefined || a.accessToken === "") continue;
      if (!isTokenStale(a)) continue;
      await this.verify(a.id);
    }
  }

  shutdownAll(): void {
    for (const id of [...this.accounts.keys()]) this.shutdownAccount(id);
  }

  // ─── Internals ────────────────────────────────────────────────────

  private async ensurePoller(accountId: string): Promise<AccountState | null> {
    let state = this.accounts.get(accountId);
    if (state !== undefined) {
      // Apply any setting change since the poller was created.
      state.poller?.setIntervalMs(this.pollIntervalMs());
      return state;
    }
    const account = await getAccount(accountId);
    if (
      account === undefined ||
      account.accessToken === undefined ||
      account.accessToken === ""
    ) {
      this.fanout.onAuthRequired(accountId);
      return null;
    }
    state = { poller: null, orderClients: new Set(), graceTimer: null };
    this.accounts.set(accountId, state);
    state.poller = new KiteOrderPoller(
      { accountId, intervalMs: this.pollIntervalMs() },
      this.rest,
      {
        onOrderUpdate: (order, terminalEdge) =>
          this.dispatchOrder(accountId, order, terminalEdge),
        onStatus: (status) => this.broadcastStatus(accountId, status),
        onAuthRequired: () => {
          void updateAccount(accountId, {
            accessToken: undefined,
            expired: true,
          });
          this.fanout.onAuthRequired(accountId);
          this.shutdownAccount(accountId);
        },
      },
    );
    state.poller.start();
    return state;
  }

  private dispatchOrder(
    accountId: string,
    order: KiteOrder,
    terminalEdge: boolean,
  ): void {
    const state = this.accounts.get(accountId);
    if (state === undefined) return;
    for (const clientId of state.orderClients) {
      this.fanout.onOrderUpdate(clientId, accountId, order);
    }
    if (terminalEdge) this.maybeNotify(order);
  }

  private maybeNotify(order: KiteOrder): void {
    if (!this.opts.notifyOnOrderUpdate()) return;
    if (!TERMINAL_ORDER_STATUSES.has(order.status as string)) return;
    try {
      const title = `Order ${order.status}`;
      const avg = order.average_price > 0 ? order.average_price : order.price;
      const message = `${order.transaction_type} ${order.quantity} ${order.tradingsymbol}${
        avg > 0 ? ` @ ${avg.toFixed(2)}` : ""
      }`;
      void chrome.notifications.create({
        type: "basic",
        iconUrl: chrome.runtime.getURL("icons/icon-128.png"),
        title,
        message,
        priority: order.status === "REJECTED" ? 2 : 1,
      });
    } catch (err) {
      console.warn("[kite-hub] notification failed:", err);
    }
  }

  private broadcastStatus(accountId: string, status: WsStatus): void {
    const state = this.accounts.get(accountId);
    if (state === undefined) return;
    for (const c of state.orderClients) {
      this.fanout.onWsStatus(c, accountId, status);
    }
  }

  private maybeReleasePoller(accountId: string): void {
    const state = this.accounts.get(accountId);
    if (state === undefined) return;
    if (state.orderClients.size > 0) return;
    if (state.graceTimer !== null) return;
    state.graceTimer = setTimeout(() => {
      const s = this.accounts.get(accountId);
      if (s === undefined) return;
      s.graceTimer = null;
      if (s.orderClients.size > 0) return;
      this.shutdownAccount(accountId);
    }, RELEASE_GRACE_MS);
  }

  private shutdownAccount(accountId: string): void {
    const state = this.accounts.get(accountId);
    if (state === undefined) return;
    if (state.graceTimer !== null) {
      clearTimeout(state.graceTimer);
      state.graceTimer = null;
    }
    state.poller?.stop();
    this.accounts.delete(accountId);
  }

  private pollIntervalMs(): number {
    const sec = this.opts.getPollSeconds();
    const clamped = Math.max(1, Math.min(10, Number.isFinite(sec) ? sec : 2));
    return clamped * 1000;
  }
}
