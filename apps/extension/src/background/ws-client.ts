/**
 * Reconnecting WebSocket client to trading-ws-proxy.
 *
 * Responsibilities:
 *   - Maintain a single WS connection; auto-reconnect with exponential backoff.
 *   - Expose a typed send() for the proxy's JSON client protocol.
 *   - Surface incoming proxy messages via a single `onMessage` handler.
 *   - Expose a status observable ("connecting" / "connected" / "disconnected").
 *   - Heartbeat ping every 25s so Cloudflare Workers don't time the socket out.
 *
 * Not responsible for: subscription bookkeeping (quote-hub), chart state
 * (chart-hub), or any port/client routing (bus). This is the transport layer.
 */

import type { Bar, QuoteData, WsStatus } from "../lib/protocol.js";

/** Proxy server-facing messages (subset mirrored from the proxy's protocol). */
export type ProxyClientMsg =
  | { type: "subscribe"; symbols: string[]; fields?: string[] }
  | { type: "unsubscribe"; symbols: string[] }
  | {
      type: "create_chart";
      req_id: string;
      symbol: string;
      resolution: string;
      initial_count?: number;
    }
  | { type: "load_more_bars"; req_id: string; chart_id: string; count: number }
  | { type: "close_chart"; chart_id: string }
  | { type: "ping" };

/** Proxy server-to-client messages. */
export type ProxyServerMsg =
  | { type: "welcome"; client_id: string; default_fields: string[] }
  | { type: "subscribed"; symbols: string[] }
  | { type: "unsubscribed"; symbols: string[] }
  | { type: "quote"; symbol: string; data: QuoteData }
  | {
      type: "chart_created";
      req_id: string;
      chart_id: string;
      symbol: string;
      resolution: string;
      bars: Bar[];
    }
  | { type: "more_bars"; req_id: string; chart_id: string; bars: Bar[] }
  /**
   * Streaming bar update — proxy pushes the *current (forming) bar*
   * whenever its OHLCV changes, on **every timeframe** (1m / 5m / 1h / 1D
   * / etc.). Sent only after `chart_created` resolves and only to the
   * WebSocket client that owns the chart (not HTTP-owned charts).
   *
   * Wire shape changed (proxy ≥ 2026-04 update): a single `bar` tuple
   * per message rather than a `bars[]` array. Downstream we wrap into
   * a one-element array so existing consumers keep their batch-style
   * signatures unchanged.
   */
  | { type: "bar_update"; chart_id: string; bar: Bar }
  | { type: "chart_closed"; chart_id: string; reason?: string }
  | { type: "error"; req_id?: string; code: string; message: string }
  | { type: "pong" };

const PING_INTERVAL_MS = 25_000;
const RECONNECT_MIN_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;

export interface WsClientOptions {
  url: string;
  onMessage: (msg: ProxyServerMsg) => void;
  onStatus: (status: WsStatus) => void;
  /** Called after a successful (re)connect — lets callers rehydrate subscriptions. */
  onOpen: () => void;
}

export class WsClient {
  private ws: WebSocket | null = null;
  private status: WsStatus = "disconnected";
  private reconnectAttempts = 0;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private closedByUser = false;
  private pendingOutbox: string[] = [];

  constructor(private options: WsClientOptions) {}

  getStatus(): WsStatus {
    return this.status;
  }

  getUrl(): string {
    return this.options.url;
  }

  /** Initial connect — idempotent. */
  connect(): void {
    if (
      this.ws !== null &&
      (this.ws.readyState === WebSocket.OPEN ||
        this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }
    this.closedByUser = false;
    this.openSocket();
  }

  /** Change the proxy URL — closes the current socket and reconnects. */
  setUrl(url: string): void {
    if (this.options.url === url) return;
    this.options.url = url;
    this.hardReset();
    this.connect();
  }

  /** Send one proxy-format message. Queued if currently disconnected. */
  send(msg: ProxyClientMsg): void {
    const payload = JSON.stringify(msg);
    if (this.ws !== null && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(payload);
    } else {
      // Don't queue pings — they're meaningless after a reconnect.
      if (msg.type !== "ping") this.pendingOutbox.push(payload);
    }
  }

  close(): void {
    this.closedByUser = true;
    this.hardReset();
    this.setStatus("disconnected");
  }

  // --- internal ---

  private openSocket(): void {
    this.setStatus("connecting");
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.options.url);
    } catch (err) {
      console.error("[terminal:ws] failed to construct WebSocket:", err);
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;

    ws.addEventListener("open", () => {
      this.reconnectAttempts = 0;
      this.setStatus("connected");
      // Flush anything queued while disconnected.
      for (const payload of this.pendingOutbox) ws.send(payload);
      this.pendingOutbox = [];
      this.startHeartbeat();
      try {
        this.options.onOpen();
      } catch (err) {
        console.error("[terminal:ws] onOpen handler threw:", err);
      }
    });

    ws.addEventListener("message", (ev) => {
      let msg: ProxyServerMsg;
      try {
        msg = JSON.parse(String(ev.data)) as ProxyServerMsg;
      } catch (err) {
        console.warn("[terminal:ws] non-JSON message:", ev.data, err);
        return;
      }
      try {
        this.options.onMessage(msg);
      } catch (err) {
        console.error("[terminal:ws] onMessage handler threw:", err);
      }
    });

    ws.addEventListener("close", (ev) => {
      this.stopHeartbeat();
      this.ws = null;
      this.setStatus("disconnected");
      if (!this.closedByUser) {
        console.warn(
          `[terminal:ws] closed (code=${ev.code}, reason=${ev.reason}) — reconnecting`,
        );
        this.scheduleReconnect();
      }
    });

    ws.addEventListener("error", (ev) => {
      // "error" fires before "close" — let close drive the reconnect.
      console.warn("[terminal:ws] error:", ev);
    });
  }

  private scheduleReconnect(): void {
    if (this.closedByUser) return;
    if (this.reconnectTimer !== null) return;
    const delay = Math.min(
      RECONNECT_MAX_MS,
      RECONNECT_MIN_MS * Math.pow(2, this.reconnectAttempts),
    );
    this.reconnectAttempts++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, delay);
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.pingTimer = setInterval(() => {
      this.send({ type: "ping" });
    }, PING_INTERVAL_MS);
  }

  private stopHeartbeat(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private hardReset(): void {
    this.stopHeartbeat();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws !== null) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.reconnectAttempts = 0;
    this.pendingOutbox = [];
  }

  private setStatus(status: WsStatus): void {
    if (this.status === status) return;
    this.status = status;
    try {
      this.options.onStatus(status);
    } catch (err) {
      console.error("[terminal:ws] onStatus handler threw:", err);
    }
  }
}
