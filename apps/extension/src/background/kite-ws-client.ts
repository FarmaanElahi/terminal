/**
 * One Kite WebSocket per account. Opens `wss://ws.kite.trade?api_key=…&access_token=…`,
 * tracks the user's subscribed instrument tokens (with mode), and dispatches:
 *
 *   - decoded ticks (binary frames) via `onTick`
 *   - order updates (JSON `{type:"order"}` text frames) via `onOrderUpdate`
 *
 * The KiteHub owns one `KiteWsClient` per active account and manages its
 * subscription lifecycle. Reconnect is exponential-backoff with a cap.
 */

import type { KiteOrder, KiteTick, KiteTickMode, WsStatus } from "../lib/protocol.js";
import { decodeTickFrame } from "./kite-tick-decoder.js";

export interface KiteWsHandlers {
  onTick: (tick: KiteTick) => void;
  onOrderUpdate: (order: KiteOrder) => void;
  onStatus: (status: WsStatus) => void;
  /** Fired on auth-related upstream close (≈ token expired). */
  onAuthFailed?: () => void;
}

export interface KiteWsConfig {
  apiKey: string;
  accessToken: string;
  reconnectMinMs?: number;
  reconnectMaxMs?: number;
  /** Override for tests. */
  url?: string;
}

interface SubState {
  tokens: Set<number>;
  mode: KiteTickMode;
}

export class KiteWsClient {
  private ws: WebSocket | null = null;
  private status: WsStatus = "disconnected";
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;
  /** token → mode (highest mode any caller wants). */
  private readonly subs = new Map<number, KiteTickMode>();
  private orderUpdates = false;

  private readonly url: string;
  private readonly minBackoffMs: number;
  private readonly maxBackoffMs: number;

  constructor(
    private readonly cfg: KiteWsConfig,
    private readonly handlers: KiteWsHandlers,
  ) {
    const base = cfg.url ?? "wss://ws.kite.trade";
    const u = new URL(base);
    u.searchParams.set("api_key", cfg.apiKey);
    u.searchParams.set("access_token", cfg.accessToken);
    this.url = u.toString();
    this.minBackoffMs = cfg.reconnectMinMs ?? 500;
    this.maxBackoffMs = cfg.reconnectMaxMs ?? 30_000;
  }

  connect(): void {
    if (this.closed) return;
    this.setStatus("connecting");
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url);
    } catch (err) {
      console.warn("[kite-ws] construct failed:", err);
      this.scheduleReconnect();
      return;
    }
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    ws.addEventListener("open", () => {
      this.reconnectAttempt = 0;
      this.setStatus("connected");
      // Re-subscribe everything on (re)connect.
      this.flushSubs();
    });
    ws.addEventListener("message", (ev) => this.onMessage(ev));
    ws.addEventListener("error", () => {
      // Errors are noisy and immediately followed by `close`. Log only at debug level.
    });
    ws.addEventListener("close", (ev) => {
      this.ws = null;
      this.setStatus("disconnected");
      // Kite returns 1006/4xxx codes on auth failure. The exact code set is
      // not documented; surface the auth-failed signal on common variants
      // and let the hub decide whether to clear the access token.
      if (ev.code === 1008 || ev.code === 4001 || ev.code === 4002) {
        this.handlers.onAuthFailed?.();
        // Don't reconnect on auth failure — the hub will rebuild us with a
        // fresh token.
        this.closed = true;
        return;
      }
      if (!this.closed) this.scheduleReconnect();
    });
  }

  /** Stop and prevent any further reconnect. */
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
        // ignore
      }
      this.ws = null;
    }
  }

  getStatus(): WsStatus {
    return this.status;
  }

  /**
   * Add tokens to the upstream subscription. Mode upgrades (ltp → quote → full)
   * win — if the same token is requested in `quote` after `ltp`, we send a
   * mode upgrade.
   */
  subscribeTokens(tokens: number[], mode: KiteTickMode): void {
    const newlyAdded: number[] = [];
    const upgraded: Map<KiteTickMode, number[]> = new Map();
    for (const t of tokens) {
      const cur = this.subs.get(t);
      if (cur === undefined) {
        this.subs.set(t, mode);
        newlyAdded.push(t);
      } else if (modeRank(mode) > modeRank(cur)) {
        this.subs.set(t, mode);
        const list = upgraded.get(mode) ?? [];
        list.push(t);
        upgraded.set(mode, list);
      }
    }
    if (this.ws !== null && this.ws.readyState === WebSocket.OPEN) {
      if (newlyAdded.length > 0) {
        this.send({ a: "subscribe", v: newlyAdded });
        this.send({ a: "mode", v: [mode, newlyAdded] });
      }
      for (const [m, ts] of upgraded) {
        if (ts.length > 0) this.send({ a: "mode", v: [m, ts] });
      }
    }
  }

  /** Drop tokens from the upstream subscription. */
  unsubscribeTokens(tokens: number[]): void {
    const dropped: number[] = [];
    for (const t of tokens) {
      if (this.subs.delete(t)) dropped.push(t);
    }
    if (
      dropped.length > 0 &&
      this.ws !== null &&
      this.ws.readyState === WebSocket.OPEN
    ) {
      this.send({ a: "unsubscribe", v: dropped });
    }
  }

  /** Toggle whether the hub wants order updates from this WS. (Always on at
   *  the protocol level; this just controls whether we forward them.) */
  setOrderUpdates(enabled: boolean): void {
    this.orderUpdates = enabled;
  }

  /** True when the hub still has at least one subscription on this account. */
  hasSubscriptions(): boolean {
    return this.subs.size > 0 || this.orderUpdates;
  }

  // ─── private ──────────────────────────────────────────────────────

  private setStatus(s: WsStatus): void {
    if (s === this.status) return;
    this.status = s;
    this.handlers.onStatus(s);
  }

  private flushSubs(): void {
    if (this.subs.size === 0) return;
    // Group by mode for compact frames.
    const byMode = new Map<KiteTickMode, number[]>();
    for (const [t, m] of this.subs) {
      const list = byMode.get(m) ?? [];
      list.push(t);
      byMode.set(m, list);
    }
    const all = [...this.subs.keys()];
    this.send({ a: "subscribe", v: all });
    for (const [m, ts] of byMode) {
      this.send({ a: "mode", v: [m, ts] });
    }
  }

  private send(obj: unknown): void {
    if (this.ws === null) return;
    try {
      this.ws.send(JSON.stringify(obj));
    } catch (err) {
      console.warn("[kite-ws] send failed:", err);
    }
  }

  private onMessage(ev: MessageEvent): void {
    const data = ev.data;
    if (data instanceof ArrayBuffer) {
      // 1-byte heartbeat ping when idle.
      if (data.byteLength <= 1) return;
      let ticks: KiteTick[];
      try {
        ticks = decodeTickFrame(data);
      } catch (err) {
        console.warn("[kite-ws] tick decode failed:", err);
        return;
      }
      for (const t of ticks) this.handlers.onTick(t);
      return;
    }
    if (typeof data === "string") {
      // JSON text frames — order updates and similar.
      try {
        const parsed = JSON.parse(data) as { type?: string; data?: unknown };
        if (parsed.type === "order" && this.orderUpdates) {
          this.handlers.onOrderUpdate(parsed.data as KiteOrder);
        }
        // Other types ("message", "instruments_meta") are ignored for now.
      } catch (err) {
        console.warn("[kite-ws] json parse failed:", err);
      }
    }
  }

  private scheduleReconnect(): void {
    if (this.closed) return;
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

function modeRank(m: KiteTickMode): number {
  return m === "ltp" ? 1 : m === "quote" ? 2 : 3;
}
