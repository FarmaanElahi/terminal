/**
 * Replacement for the direct `wss://ws.kite.trade` order-update channel.
 *
 * The Kite streaming WebSocket requires the paid Kite Connect streaming
 * subscription (the same gate as ticker streaming). Order updates are also
 * delivered as Kite postbacks — HTTP POSTs to a registered URL — and those
 * work for any account with REST access.
 *
 * The kite-realtime worker:
 *   1. Hosts the public postback URL (`/postback`).
 *   2. Hosts a WebSocket (`/ws/orders?api_key=…&access_token=…`) that
 *      auths via Kite's `/user/profile` and registers the connection
 *      against the resolved `user_id`.
 *   3. Fans every postback out to the WebSockets whose `user_id` matches.
 *
 * Frame shape (from worker → extension):
 *   `{ type: "welcome", user_id }`
 *   `{ type: "order_update", order: <kite postback payload> }`
 *
 * Reconnects with exponential backoff up to 30s. The hub manages one
 * client per logged-in account.
 */

import type { KiteOrder, WsStatus } from "../lib/protocol.js";

export interface KiteOrdersWsHandlers {
  onOrderUpdate: (order: KiteOrder) => void;
  onStatus: (status: WsStatus) => void;
  /** 401 from the worker means the access_token failed Kite's /user/profile. */
  onAuthFailed?: () => void;
}

export interface KiteOrdersWsConfig {
  workerUrl: string;
  apiKey: string;
  accessToken: string;
  reconnectMinMs?: number;
  reconnectMaxMs?: number;
}

export class KiteOrdersWsClient {
  private ws: WebSocket | null = null;
  private status: WsStatus = "disconnected";
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;
  /**
   * Worker rejected our credentials with 401 — don't keep retrying with the
   * same token (it'll just keep failing). The hub teardown clears this.
   */
  private authFailed = false;

  private readonly url: string;
  private readonly minBackoffMs: number;
  private readonly maxBackoffMs: number;

  constructor(
    private readonly cfg: KiteOrdersWsConfig,
    private readonly handlers: KiteOrdersWsHandlers,
  ) {
    const base = cfg.workerUrl.replace(/^http/, "ws").replace(/\/$/, "");
    const u = new URL(`${base}/ws/orders`);
    u.searchParams.set("api_key", cfg.apiKey);
    u.searchParams.set("access_token", cfg.accessToken);
    this.url = u.toString();
    this.minBackoffMs = cfg.reconnectMinMs ?? 500;
    this.maxBackoffMs = cfg.reconnectMaxMs ?? 30_000;
  }

  connect(): void {
    if (this.closed || this.authFailed) return;
    this.setStatus("connecting");
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url);
    } catch (err) {
      console.warn("[kite-orders-ws] construct failed:", err);
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    ws.addEventListener("open", () => {
      this.reconnectAttempt = 0;
      this.setStatus("connected");
    });
    ws.addEventListener("message", (ev) => this.onMessage(ev));
    ws.addEventListener("close", (ev) => {
      this.ws = null;
      this.setStatus("disconnected");
      // Worker rejects with policy 1008 / 4401 on bad credentials; HTTP 401
      // is rejected at handshake time, surfacing as code 1006 here. We can't
      // perfectly distinguish, so on the *first* failure, give up
      // immediately and let the hub re-arm us if/when the token rotates.
      if (ev.code === 1008 || ev.code === 4001 || ev.code === 4002) {
        this.authFailed = true;
        this.handlers.onAuthFailed?.();
        this.closed = true;
        return;
      }
      if (!this.closed) this.scheduleReconnect();
    });
    ws.addEventListener("error", () => {
      // Errors are followed by close; nothing actionable here.
    });
  }

  close(): void {
    this.closed = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws !== null) {
      try {
        this.ws.close();
      } catch {
        // already closed
      }
      this.ws = null;
    }
  }

  getStatus(): WsStatus {
    return this.status;
  }

  // ─── private ──────────────────────────────────────────────────────

  private setStatus(s: WsStatus): void {
    if (s === this.status) return;
    this.status = s;
    this.handlers.onStatus(s);
  }

  private onMessage(ev: MessageEvent): void {
    if (typeof ev.data !== "string") return;
    let parsed: { type?: string; order?: KiteOrder; user_id?: string };
    try {
      parsed = JSON.parse(ev.data) as typeof parsed;
    } catch (err) {
      console.warn("[kite-orders-ws] parse failed:", err);
      return;
    }
    if (parsed.type === "order_update" && parsed.order !== undefined) {
      this.handlers.onOrderUpdate(parsed.order);
    }
    // `welcome` is informational; nothing to do.
  }

  private scheduleReconnect(): void {
    if (this.closed || this.authFailed) return;
    const exp = Math.min(
      this.maxBackoffMs,
      this.minBackoffMs * Math.pow(2, this.reconnectAttempt++),
    );
    const jitter = exp * (0.5 + Math.random() * 0.5);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, jitter);
  }
}
