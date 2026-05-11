/**
 * Singleton WebSocket to the Upstox V3 market-data feed. Mirrors
 * `terminal-data/src/terminal/candles/feed.py`.
 *
 * Lifecycle:
 *   1. setToken(token)              — caller hands us the user's access token.
 *   2. ensureStarted()              — opens the WS the first time it's needed.
 *   3. subscribe([keys], mode)      — JSON `sub` frame. `mode` defaults to
 *                                     `"full"` (5-level depth); pass
 *                                     `"full_d30"` to request 30-level depth
 *                                     for NSE_EQ / BSE_EQ keys. Both modes
 *                                     deliver LTPC + OHLC (1m / 1d / week /
 *                                     month / year) and differ only in depth.
 *                                     Re-subscribing a key with a different
 *                                     mode sends a fresh `sub` frame; Upstox
 *                                     treats this as a mode update in place.
 *   4. <protobuf FeedResponse>      — decoded; bars dispatched via onUpdate.
 *   5. unsubscribe([keys])          — JSON `unsub` frame.
 *   6. clearToken()                 — closes the WS and forgets state.
 *
 * No bus-coupling here — the hub is responsible for fan-out and ref-counting.
 */

import { decodeFeedResponse, type FeedUpdate } from "./feed-decoder.js";

const AUTHORIZE_URL = "https://api.upstox.com/v3/feed/market-data-feed/authorize";
const INITIAL_RECONNECT_MS = 1000;
const MAX_RECONNECT_MS = 60_000;
const RECONNECT_BACKOFF = 2;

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
   * Fired once per FeedUpdate the upstream delivers. Each update may
   * carry zero or more OHLC ticks (one per resolution Upstox is
   * computing), an optional LTPC snapshot, and a depth book (5 or 30
   * levels per the subscribed mode). Consumers route each slot
   * independently — bar-tick subscribers want `update.ohlc`, depth /
   * quote subscribers want `update.depth` + `update.ltpc`.
   */
  onUpdate: (update: FeedUpdate) => void;
  /** Fired when the connection state changes (UI badge). */
  onStatus?: (status: "connecting" | "connected" | "disconnected") => void;
}

export class UpstoxFeed {
  private accessToken: string | null = null;
  private ws: WebSocket | null = null;
  /**
   * Instrument keys we've asked the upstream to stream us, paired
   * with the depth mode currently in effect for each. On reconnect we
   * replay each (key, mode) batch so the upstream sees the same
   * state.
   */
  private readonly subscribed = new Map<string, UpstoxFeedMode>();
  private reconnectMs = INITIAL_RECONNECT_MS;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private wantsConnection = false;

  constructor(private readonly deps: UpstoxFeedDeps) {}

  setToken(token: string): void {
    if (this.accessToken === token) return;
    this.accessToken = token;
    if (this.wantsConnection) {
      // Already connected (or trying to) — refresh with the new token.
      this.reconnect();
    } else if (this.subscribed.size > 0) {
      // Subscribers arrived while we were token-less (`ensureStarted`
      // bailed because `accessToken === null`). Now that we have a
      // token, open the socket; the `onopen` handler replays the
      // accumulated subscriptions.
      this.ensureStarted();
    }
  }

  clearToken(): void {
    this.accessToken = null;
    this.wantsConnection = false;
    this.subscribed.clear();
    this.closeSocket();
  }

  ensureStarted(): void {
    if (this.accessToken === null) return;
    this.wantsConnection = true;
    if (this.ws !== null) return;
    void this.openSocket();
  }

  subscribe(
    instrumentKeys: readonly string[],
    // `full_d30` gives 30 bid/ask levels in the same frame as
    // `full` did with 5 — the DOM widget gets a deeper book for
    // free, and the chart-side decoder handles arbitrary depth
    // array lengths.
    mode: UpstoxFeedMode = "full_d30",
  ): void {
    // A key is "fresh" if either we've never asked for it, or it's
    // currently subscribed at a different mode (mode upgrade /
    // downgrade — Upstox treats a re-sub with a new mode as an
    // in-place update).
    const fresh = instrumentKeys.filter(
      (k) => this.subscribed.get(k) !== mode,
    );
    if (fresh.length === 0) return;
    for (const k of fresh) this.subscribed.set(k, mode);
    if (this.ws !== null && this.ws.readyState === WebSocket.OPEN) {
      this.sendSubscription("sub", fresh, mode);
    } else {
      this.ensureStarted();
    }
  }

  unsubscribe(instrumentKeys: readonly string[]): void {
    const dropByMode = new Map<UpstoxFeedMode, string[]>();
    for (const k of instrumentKeys) {
      const m = this.subscribed.get(k);
      if (m === undefined) continue;
      this.subscribed.delete(k);
      const bucket = dropByMode.get(m);
      if (bucket === undefined) dropByMode.set(m, [k]);
      else bucket.push(k);
    }
    if (dropByMode.size === 0) return;
    if (this.ws !== null && this.ws.readyState === WebSocket.OPEN) {
      for (const [m, keys] of dropByMode) {
        this.sendSubscription("unsub", keys, m);
      }
    }
    if (this.subscribed.size === 0) {
      // No more subscribers — drop the connection so we don't burn the
      // user's Upstox feed quota.
      this.wantsConnection = false;
      this.closeSocket();
    }
  }

  private async openSocket(): Promise<void> {
    if (this.accessToken === null) return;
    this.deps.onStatus?.("connecting");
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
        this.deps.onStatus?.("connected");
        if (this.subscribed.size > 0) {
          // Replay subscriptions grouped by mode so each batch reaches
          // the upstream with the right depth setting.
          const byMode = new Map<UpstoxFeedMode, string[]>();
          for (const [k, m] of this.subscribed) {
            const bucket = byMode.get(m);
            if (bucket === undefined) byMode.set(m, [k]);
            else bucket.push(k);
          }
          for (const [m, keys] of byMode) {
            this.sendSubscription("sub", keys, m);
          }
        }
      };
      ws.onmessage = (ev) => this.handleMessage(ev.data);
      ws.onerror = (err) => {
        console.warn("[upstox-feed] socket error:", err);
      };
      ws.onclose = () => {
        this.ws = null;
        this.deps.onStatus?.("disconnected");
        if (this.wantsConnection) this.scheduleReconnect();
      };
    } catch (err) {
      console.warn("[upstox-feed] socket open failed:", err);
      this.scheduleReconnect();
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
      throw new Error(`authorize HTTP ${resp.status}`);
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
      this.deps.onUpdate(u);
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
