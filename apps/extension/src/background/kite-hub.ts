/**
 * Per-account Kite WS multiplexer + REST gateway. Mirrors the role of
 * `quote-hub.ts` for ticks and order updates, plus a thin pass-through to
 * `KiteRestClient` for REST ops.
 *
 * Per (accountId, clientId):
 *   - tick subs ref-count by `instrument_token` × `mode`. The hub keeps the
 *     WS subscribed to the union of every client's wants and emits per-tick
 *     fanout only to clients who care about that token.
 *   - order updates are a single bool — clients opt in to the account's
 *     order stream and get every `order` event.
 *
 * On `kite-order-update`, the hub also fires a Chrome notification when
 * the user's `kiteNotifyOnOrderUpdate` is true and the order status is in
 * a terminal set.
 */

import type {
  KiteOrder,
  KiteTick,
  KiteTickMode,
  WsStatus,
} from "../lib/protocol.js";
import {
  getAccount,
  isTokenStale,
  updateAccount,
  type KiteAccount,
} from "../lib/kite-credentials.js";
import { KiteRestClient } from "./kite-rest-client.js";
import { KiteWsClient } from "./kite-ws-client.js";

type ClientId = string;
type Token = number;

interface AccountState {
  ws: KiteWsClient | null;
  /** token → set of (clientId, mode) — used for fanout filter + ref-counting. */
  tickSubs: Map<Token, Map<ClientId, KiteTickMode>>;
  /** Set of clients listening to order updates. */
  orderClients: Set<ClientId>;
}

export interface KiteHubFanout {
  onTick: (clientId: ClientId, accountId: string, tick: KiteTick) => void;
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
  /** Fired when an account's token has been invalidated (403 or WS auth fail). */
  onAuthRequired: (accountId: string) => void;
}

interface KiteHubOptions {
  /** Whether to fire chrome.notifications on terminal order events. */
  notifyOnOrderUpdate: () => boolean;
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

  async subTicks(
    clientId: ClientId,
    accountId: string,
    tokens: Token[],
    mode: KiteTickMode,
  ): Promise<void> {
    if (tokens.length === 0) return;
    const state = await this.ensureWs(accountId);
    if (state === null) return;
    for (const t of tokens) {
      let perClient = state.tickSubs.get(t);
      if (perClient === undefined) {
        perClient = new Map();
        state.tickSubs.set(t, perClient);
      }
      perClient.set(clientId, mode);
    }
    state.ws?.subscribeTokens(tokens, mode);
  }

  unsubTicks(
    clientId: ClientId,
    accountId: string,
    tokens: Token[],
  ): void {
    const state = this.accounts.get(accountId);
    if (state === undefined) return;
    const fullyDropped: Token[] = [];
    for (const t of tokens) {
      const perClient = state.tickSubs.get(t);
      if (perClient === undefined) continue;
      perClient.delete(clientId);
      if (perClient.size === 0) {
        state.tickSubs.delete(t);
        fullyDropped.push(t);
      }
    }
    if (fullyDropped.length > 0) state.ws?.unsubscribeTokens(fullyDropped);
    this.maybeReleaseWs(accountId);
  }

  async subOrders(clientId: ClientId, accountId: string): Promise<void> {
    const state = await this.ensureWs(accountId);
    if (state === null) return;
    state.orderClients.add(clientId);
    state.ws?.setOrderUpdates(true);
  }

  unsubOrders(clientId: ClientId, accountId: string): void {
    const state = this.accounts.get(accountId);
    if (state === undefined) return;
    state.orderClients.delete(clientId);
    if (state.orderClients.size === 0) state.ws?.setOrderUpdates(false);
    this.maybeReleaseWs(accountId);
  }

  /** Drop every subscription owned by a client (called on port disconnect). */
  dropClient(clientId: ClientId): void {
    for (const [accountId, state] of this.accounts) {
      const droppedTokens: Token[] = [];
      for (const [t, perClient] of state.tickSubs) {
        if (perClient.delete(clientId) && perClient.size === 0) {
          state.tickSubs.delete(t);
          droppedTokens.push(t);
        }
      }
      if (droppedTokens.length > 0) state.ws?.unsubscribeTokens(droppedTokens);
      state.orderClients.delete(clientId);
      if (state.orderClients.size === 0) state.ws?.setOrderUpdates(false);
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
        // Tear down the WS — it'll need fresh credentials.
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

  /** Tear down everything — used on extension shutdown / SW restart. */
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
    state = {
      ws: null,
      tickSubs: new Map(),
      orderClients: new Set(),
    };
    this.accounts.set(accountId, state);
    state.ws = new KiteWsClient(
      {
        apiKey: account.apiKey,
        accessToken: account.accessToken,
      },
      {
        onTick: (tick) => this.dispatchTick(accountId, tick),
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

  private dispatchTick(accountId: string, tick: KiteTick): void {
    const state = this.accounts.get(accountId);
    if (state === undefined) return;
    const perClient = state.tickSubs.get(tick.instrument_token);
    if (perClient === undefined) return;
    for (const clientId of perClient.keys()) {
      this.fanout.onTick(clientId, accountId, tick);
    }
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
    const recipients = new Set<ClientId>();
    for (const perClient of state.tickSubs.values()) {
      for (const c of perClient.keys()) recipients.add(c);
    }
    for (const c of state.orderClients) recipients.add(c);
    for (const c of recipients) {
      this.fanout.onWsStatus(c, accountId, status);
    }
  }

  private maybeReleaseWs(accountId: string): void {
    const state = this.accounts.get(accountId);
    if (state === undefined) return;
    if (state.ws?.hasSubscriptions() === true) return;
    if (state.tickSubs.size > 0 || state.orderClients.size > 0) return;
    this.shutdownAccount(accountId);
  }

  private shutdownAccount(accountId: string): void {
    const state = this.accounts.get(accountId);
    if (state === undefined) return;
    state.ws?.close();
    this.accounts.delete(accountId);
  }
}
