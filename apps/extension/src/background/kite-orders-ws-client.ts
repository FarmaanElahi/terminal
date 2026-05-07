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
    this.url = `${base}/ws/orders`;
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
      // The DO accepts the upgrade unconditionally and waits for an `auth`
      // envelope as the first frame. Sending it before declaring ourselves
      // "connected" — that flag flips after the worker's `welcome`.
      try {
        ws.send(
          JSON.stringify({
            type: "auth",
            api_key: this.cfg.apiKey,
            access_token: this.cfg.accessToken,
          }),
        );
      } catch (err) {
        console.warn("[kite-orders-ws] auth send failed:", err);
      }
    });
    ws.addEventListener("message", (ev) => this.onMessage(ev));
    ws.addEventListener("close", (ev) => {
      this.ws = null;
      this.setStatus("disconnected");
      // Private 4xxx codes from the worker DO mean the credentials are
      // bad — don't reconnect with the same token, the hub will re-arm us
      // after a fresh OAuth login. 1008 is the standardised "policy
      // violation" close; same treatment.
      //
      // 1013 ("Try Again Later") is what the worker uses when Kite's
      // /user/profile probe came back transiently broken (429 / 5xx /
      // network) — keep the client in retry mode so we reconnect once
      // the upstream recovers.
      const terminal =
        ev.code === 1008 ||
        ev.code === 4001 ||
        ev.code === 4002 ||
        ev.code === 4003;
      if (terminal) {
        console.warn(
          `[kite-orders-ws] auth failed (close ${ev.code}: ${ev.reason || "no reason"})`,
        );
        this.authFailed = true;
        this.handlers.onAuthFailed?.();
        this.closed = true;
        return;
      }
      if (ev.code === 1013) {
        console.warn(
          `[kite-orders-ws] try-again-later from worker (${ev.reason || "no reason"}) — backing off`,
        );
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
    if (parsed.type === "welcome") {
      // Worker confirmed the auth — only now are we really "connected"
      // from the application's point of view.
      this.reconnectAttempt = 0;
      this.setStatus("connected");
      return;
    }
    if (parsed.type === "order_update" && parsed.order !== undefined) {
      this.handlers.onOrderUpdate(parsed.order);
    }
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
