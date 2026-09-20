/**
 * Singleton WebSocket to the Upstox V3 market-data feed. Mirrors
 * `terminal-data/src/terminal/candles/feed.py`.
 *
 * Lifecycle:
 *   1. setToken(token)              — caller hands us the user's access token.
 *   2. ensureStarted()              — opens the WS the first time it's needed.
 *   3. subscribe([keys], mode, consumerId) — JSON `sub` frame. `mode` defaults to
 *                                     `"full"` (5-level depth, up to 5,000 keys);
 *                                     `"full_d30"` requests 30-level depth.
 *                                     Re-subscribing a key with a different
 *                                     mode sends a fresh `sub` frame; Upstox
 *                                     treats this as a mode update in place.
 *   4. <protobuf FeedResponse>      — decoded; bars dispatched via onUpdate.
 *   5. unsubscribe([keys], consumerId) — JSON `unsub` frame.
 *   6. clearToken()                 — closes the WS and forgets state.
 *
 * Multi-consumer support allows QuoteHub (quotes), DOM widget (depth), and
 * chart streams to share a single WebSocket connection without colliding.
 */

import { decodeFeedResponse, type FeedUpdate } from "./feed-decoder.js";

const AUTHORIZE_URL = "https://api.upstox.com/v3/feed/market-data-feed/authorize";
const INITIAL_RECONNECT_MS = 1000;
const MAX_RECONNECT_MS = 60_000;
const RECONNECT_BACKOFF = 2;
const MAX_KEYS_PER_SUB_FRAME = 200;

/**
 * Upstox V3 stream mode.
 *
 * Both modes deliver LTPC + OHLC (multi-resolution including intraday
 * 1m) + market depth. They differ only in the depth book size:
 *   - `"full"`     → 5 bid/ask levels, available on every supported
 *                    instrument.
 *   - `"full_d30"` → 30 bid/ask levels, gated to NSE_EQ / BSE_EQ keys
 *                    and counted against a smaller subscription quota.
 *
 * Because both modes carry the bar-tick stream, a single upstream
 * subscription per instrument key is sufficient even when both the
 * chart and the DOM widget are watching it — the DOM widget just
 * upgrades the key from `full` to `full_d30` when it wants 30 levels.
 */
export type UpstoxFeedMode = "full" | "full_d30";

export interface UpstoxFeedDeps {
  /**
   * Optional default update handler.
   */
  onUpdate?: (update: FeedUpdate) => void;
  /** Optional default status handler. */
  onStatus?: (status: "connecting" | "connected" | "disconnected") => void;
}

export class UpstoxFeed {
  private accessToken: string | null = null;
  private ws: WebSocket | null = null;
  /**
   * Instrument keys currently subscribed upstream paired with the effective
   * mode currently in effect.
   */
  private readonly subscribed = new Map<string, UpstoxFeedMode>();
  /**
   * Per-instrument consumer registrations: key -> (consumerId -> requestedMode).
   * Used to calculate effective mode (highest mode wins) and ensure a key is only
   * unsubscribed upstream when all consumers have dropped it.
   */
  private readonly consumerSubs = new Map<string, Map<string, UpstoxFeedMode>>();

  private readonly updateListeners = new Set<(update: FeedUpdate) => void>();
  private readonly statusListeners = new Set<
    (status: "connecting" | "connected" | "disconnected") => void
  >();

  private reconnectMs = INITIAL_RECONNECT_MS;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private wantsConnection = false;

  constructor(private readonly deps?: UpstoxFeedDeps) {
    if (deps?.onUpdate) this.updateListeners.add(deps.onUpdate);
    if (deps?.onStatus) this.statusListeners.add(deps.onStatus);
  }

  addUpdateListener(listener: (update: FeedUpdate) => void): () => void {
    this.updateListeners.add(listener);
    return () => {
      this.updateListeners.delete(listener);
    };
  }

  addStatusListener(
    listener: (status: "connecting" | "connected" | "disconnected") => void,
  ): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  setToken(token: string): void {
    if (this.accessToken === token) return;
    this.accessToken = token;
    if (this.wantsConnection) {
      this.reconnect();
    } else if (this.subscribed.size > 0) {
      this.ensureStarted();
    }
  }

  clearToken(): void {
    this.accessToken = null;
    this.wantsConnection = false;
    this.subscribed.clear();
    this.consumerSubs.clear();
    this.closeSocket();
  }

  ensureStarted(): void {
    if (this.accessToken === null) return;
    this.wantsConnection = true;
    if (this.ws !== null) return;
    void this.openSocket();
  }

  /**
   * Subscribe instrument keys on behalf of a named consumer.
   * Mode defaults to "full" (up to 5,000 instruments). The highest mode
   * requested by any active consumer for a given key takes precedence upstream.
   */
  subscribe(
    instrumentKeys: readonly string[],
    mode: UpstoxFeedMode = "full",
    consumerId = "default",
  ): void {
    const toSubByMode = new Map<UpstoxFeedMode, string[]>();

    for (const key of instrumentKeys) {
      let consumers = this.consumerSubs.get(key);
      if (consumers === undefined) {
        consumers = new Map();
        this.consumerSubs.set(key, consumers);
      }
      consumers.set(consumerId, mode);

      // Resolve effective mode across all consumers for this key
      let effectiveMode: UpstoxFeedMode = "full";
      for (const m of consumers.values()) {
        if (m === "full_d30") {
          effectiveMode = "full_d30";
          break;
        }
      }

      const prevMode = this.subscribed.get(key);
      if (prevMode !== effectiveMode) {
        this.subscribed.set(key, effectiveMode);
        const bucket = toSubByMode.get(effectiveMode);
        if (bucket === undefined) toSubByMode.set(effectiveMode, [key]);
        else bucket.push(key);
      }
    }

    if (toSubByMode.size > 0) {
      if (this.ws !== null && this.ws.readyState === WebSocket.OPEN) {
        for (const [m, keys] of toSubByMode) {
          this.batchSendSubscription("sub", keys, m);
        }
      } else {
        this.ensureStarted();
      }
    }
  }

  /**
   * Unsubscribe keys on behalf of a named consumer.
   * If other consumers still watch the key, the key is preserved upstream (and
   * downgraded to "full" if "full_d30" is no longer needed).
   */
  unsubscribe(
    instrumentKeys: readonly string[],
    consumerId = "default",
  ): void {
    const dropKeys: string[] = [];
    const downgradeToFull: string[] = [];

    for (const key of instrumentKeys) {
      const consumers = this.consumerSubs.get(key);
      if (consumers === undefined) continue;
      consumers.delete(consumerId);

      if (consumers.size === 0) {
        this.consumerSubs.delete(key);
        if (this.subscribed.has(key)) {
          this.subscribed.delete(key);
          dropKeys.push(key);
        }
      } else {
        // Recalculate effective mode
        let effectiveMode: UpstoxFeedMode = "full";
        for (const m of consumers.values()) {
          if (m === "full_d30") {
            effectiveMode = "full_d30";
            break;
          }
        }
        const prevMode = this.subscribed.get(key);
        if (prevMode === "full_d30" && effectiveMode === "full") {
          this.subscribed.set(key, "full");
          downgradeToFull.push(key);
        }
      }
    }

    if (this.ws !== null && this.ws.readyState === WebSocket.OPEN) {
      if (dropKeys.length > 0) {
        this.batchSendSubscription("unsub", dropKeys, "full");
      }
      if (downgradeToFull.length > 0) {
        this.batchSendSubscription("sub", downgradeToFull, "full");
      }
    }

    if (this.subscribed.size === 0) {
      this.wantsConnection = false;
      this.closeSocket();
    }
  }

  private async openSocket(): Promise<void> {
    if (this.accessToken === null) return;
    this.notifyStatus("connecting");
    let url: string;
    try {
      url = await this.authorize(this.accessToken);
    } catch (err) {
      console.warn("[upstox-feed] authorize failed:", err);
      this.scheduleReconnect();
      return;
    }
    try {
      const ws = new WebSocket(url);
      ws.binaryType = "arraybuffer";
      this.ws = ws;
      ws.onopen = () => {
        this.reconnectMs = INITIAL_RECONNECT_MS;
        this.notifyStatus("connected");
        if (this.subscribed.size > 0) {
          const byMode = new Map<UpstoxFeedMode, string[]>();
          for (const [k, m] of this.subscribed) {
            const bucket = byMode.get(m);
            if (bucket === undefined) byMode.set(m, [k]);
            else bucket.push(k);
          }
          for (const [m, keys] of byMode) {
            this.batchSendSubscription("sub", keys, m);
          }
        }
      };
      ws.onmessage = (ev) => this.handleMessage(ev.data);
      ws.onerror = (err) => {
        console.warn("[upstox-feed] socket error:", err);
      };
      ws.onclose = () => {
        this.ws = null;
        this.notifyStatus("disconnected");
        if (this.wantsConnection) this.scheduleReconnect();
      };
    } catch (err) {
      console.warn("[upstox-feed] socket open failed:", err);
      this.scheduleReconnect();
    }
  }

  private notifyStatus(status: "connecting" | "connected" | "disconnected"): void {
    for (const listener of this.statusListeners) {
      try {
        listener(status);
      } catch (err) {
        console.warn("[upstox-feed] status listener threw:", err);
      }
    }
  }

  private async authorize(token: string): Promise<string> {
    const resp = await fetch(AUTHORIZE_URL, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    });
    if (!resp.ok) {
      let detail = "";
      try {
        detail = await resp.text();
      } catch {
        // ignore
      }
      throw new Error(`authorize HTTP ${resp.status}${detail ? `: ${detail}` : ""}`);
    }
    const body = (await resp.json()) as {
      status?: string;
      data?: { authorized_redirect_uri?: string };
    };
    const url = body.data?.authorized_redirect_uri;
    if (body.status !== "success" || typeof url !== "string" || url === "") {
      throw new Error("authorize: missing authorized_redirect_uri");
    }
    return url;
  }

  private handleMessage(data: ArrayBuffer | string | Blob): void {
    if (!(data instanceof ArrayBuffer)) {
      // Upstox sends only binary protobuf frames; ignore anything else.
      return;
    }
    let updates;
    try {
      updates = decodeFeedResponse(new Uint8Array(data));
    } catch (err) {
      console.warn("[upstox-feed] decode failed:", err);
      return;
    }
    for (const u of updates) {
      if (!this.subscribed.has(u.instrumentKey)) continue;
      for (const listener of this.updateListeners) {
        try {
          listener(u);
        } catch (err) {
          console.warn("[upstox-feed] update listener threw:", err);
        }
      }
    }
  }

  private batchSendSubscription(
    method: "sub" | "unsub",
    instrumentKeys: readonly string[],
    mode: UpstoxFeedMode,
  ): void {
    for (let i = 0; i < instrumentKeys.length; i += MAX_KEYS_PER_SUB_FRAME) {
      const chunk = instrumentKeys.slice(i, i + MAX_KEYS_PER_SUB_FRAME);
      this.sendSubscription(method, chunk, mode);
    }
  }

  private sendSubscription(
    method: "sub" | "unsub",
    instrumentKeys: readonly string[],
    mode: UpstoxFeedMode,
  ): void {
    if (this.ws === null || this.ws.readyState !== WebSocket.OPEN) return;
    const msg = JSON.stringify({
      guid: crypto.randomUUID().replace(/-/g, "").slice(0, 20),
      method,
      data: { mode, instrumentKeys },
    });
    this.ws.send(new TextEncoder().encode(msg));
  }

  private scheduleReconnect(): void {
    if (!this.wantsConnection) return;
    if (this.reconnectTimer !== null) return;
    const delay = this.reconnectMs;
    this.reconnectMs = Math.min(
      this.reconnectMs * RECONNECT_BACKOFF,
      MAX_RECONNECT_MS,
    );
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.openSocket();
    }, delay);
  }

  private closeSocket(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws !== null) {
      try {
        this.ws.close();
      } catch {
        /* ignore */
      }
      this.ws = null;
    }
  }

  private reconnect(): void {
    this.closeSocket();
    if (this.wantsConnection) void this.openSocket();
  }
}
