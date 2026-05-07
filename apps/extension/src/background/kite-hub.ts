/**
 * Per-account Kite gateway.
 *
 * Order updates flow over a WebSocket to the kite-realtime worker, which
 * receives Kite's HTTP postbacks and fans them out to the connected
 * extension service workers — see `kite-orders-ws-client.ts`. This avoids
 * the Kite Connect streaming subscription that wraps `wss://ws.kite.trade`.
 *
 * Live LTPs for positions / holdings are sourced from the existing
 * tv-realtime quote stream (TradingView ticker format `EXCHANGE:SYMBOL`),
 * not from Kite. The hub itself does not handle ticks — widgets call the
 * `BusClient.subscribe(symbols, …)` surface directly.
 *
 * REST (orders / margins / GTT / portfolio / quotes) is proxied through
 * the kite-realtime worker for CORS reasons; `KiteRestClient` owns that.
 */

import type { KiteOrder, WsStatus } from "../lib/protocol.js";
import {
  getAccount,
  isTokenStale,
  updateAccount,
  type KiteAccount,
} from "../lib/kite-credentials.js";
import { KiteOrdersWsClient } from "./kite-orders-ws-client.js";
import { KiteRestClient } from "./kite-rest-client.js";

type ClientId = string;

interface AccountState {
  ws: KiteOrdersWsClient | null;
  /** Set of clients listening to order updates. */
  orderClients: Set<ClientId>;
  /**
   * Grace timer scheduled when the last client disappears. If a new
   * client subscribes within the window we cancel the timer; otherwise
   * the WS is torn down. Keeps the connection alive across rapid
   * widget unmount/remount cycles.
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
  /** Fired when an account's token has been invalidated (403 / WS auth fail). */
  onAuthRequired: (accountId: string) => void;
}

interface KiteHubOptions {
  notifyOnOrderUpdate: () => boolean;
  /** Sync getter for the kite-realtime worker base URL. */
  getWorkerUrl: () => string;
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
    const state = await this.ensureWs(accountId);
    if (state === null) return;
    state.orderClients.add(clientId);
    // A new sub during the grace window cancels a pending teardown.
    if (state.graceTimer !== null) {
      clearTimeout(state.graceTimer);
      state.graceTimer = null;
    }
  }

  unsubOrders(clientId: ClientId, accountId: string): void {
    const state = this.accounts.get(accountId);
    if (state === undefined) return;
    state.orderClients.delete(clientId);
    this.maybeReleaseWs(accountId);
  }

  /**
   * Tick subscriptions are now handled at the sidepanel layer via the
   * existing tv-realtime quote stream. The kite-* tick wire types stay
   * for backwards compatibility but are no-ops on the hub.
   */
  async subTicks(
    _clientId: ClientId,
    _accountId: string,
    _tokens: number[],
    _mode: import("../lib/protocol.js").KiteTickMode,
  ): Promise<void> {
    /* no-op — see header comment */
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
      this.maybeReleaseWs(accountId);
    }
  }

  // ─── REST passthrough ────────────────────────────────────────────

  callRest = (accountId: string, op: Parameters<KiteRestClient["call"]>[1], payload: unknown) =>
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

  /** Probe `/user/profile` to confirm the account's access_token. */
  async verify(accountId: string): Promise<{ ok: boolean; error?: string }> {
    const r = await this.callRest(accountId, "profile.get", {});
    return r.ok
      ? { ok: true }
      : { ok: false, error: r.error ?? `HTTP ${r.status}` };
  }

  /** Run a verify on every account whose token is stale (past 06:00 IST). */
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

  private async ensureWs(accountId: string): Promise<AccountState | null> {
    let state = this.accounts.get(accountId);
    if (state !== undefined) return state;
    const account = await getAccount(accountId);
    if (
      account === undefined ||
      account.accessToken === undefined ||
      account.accessToken === ""
    ) {
      this.fanout.onAuthRequired(accountId);
      return null;
    }
    state = { ws: null, orderClients: new Set(), graceTimer: null };
    this.accounts.set(accountId, state);
    state.ws = new KiteOrdersWsClient(
      {
        workerUrl: this.opts.getWorkerUrl(),
        apiKey: account.apiKey,
        accessToken: account.accessToken,
      },
      {
        onOrderUpdate: (order) => this.dispatchOrder(accountId, order),
        onStatus: (status) => this.broadcastStatus(accountId, status),
        onAuthFailed: () => {
          void updateAccount(accountId, {
            accessToken: undefined,
            expired: true,
          });
          this.fanout.onAuthRequired(accountId);
          this.shutdownAccount(accountId);
        },
      },
    );
    state.ws.connect();
    return state;
  }

  private dispatchOrder(accountId: string, order: KiteOrder): void {
    const state = this.accounts.get(accountId);
    if (state === undefined) return;
    for (const clientId of state.orderClients) {
      this.fanout.onOrderUpdate(clientId, accountId, order);
    }
    this.maybeNotify(order);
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

  private maybeReleaseWs(accountId: string): void {
    const state = this.accounts.get(accountId);
    if (state === undefined) return;
    if (state.orderClients.size > 0) return;
    if (state.graceTimer !== null) return;
    state.graceTimer = setTimeout(() => {
      const s = this.accounts.get(accountId);
      if (s === undefined) return;
      s.graceTimer = null;
      // Re-check size — a client might have re-subscribed and the timer
      // wasn't cleared in time (race between the setTimeout firing and
      // the subOrders cancel call).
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
    state.ws?.close();
    this.accounts.delete(accountId);
  }
}
