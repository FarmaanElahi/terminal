/**
 * Singleton WebSocket to the Upstox V3 market-data feed. Mirrors
 * `terminal-data/src/terminal/candles/feed.py`.
 *
 * Lifecycle:
 *   1. setToken(token)              — caller hands us the user's access token.
 *   2. ensureStarted()              — opens the WS the first time it's needed.
 *   3. subscribe([keys])            — JSON `sub` frame with mode=full.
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
  /** Instrument keys we've asked the upstream to stream us. */
  private readonly subscribed = new Set<string>();
  private reconnectMs = INITIAL_RECONNECT_MS;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private wantsConnection = false;

  constructor(private readonly deps: UpstoxFeedDeps) {}

  setToken(token: string): void {
    if (this.accessToken === token) return;
    this.accessToken = token;
    if (this.wantsConnection) {
      this.reconnect();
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

  subscribe(instrumentKeys: readonly string[]): void {
    const fresh = instrumentKeys.filter((k) => !this.subscribed.has(k));
    if (fresh.length === 0) return;
    for (const k of fresh) this.subscribed.add(k);
    if (this.ws !== null && this.ws.readyState === WebSocket.OPEN) {
      this.sendSubscription("sub", fresh);
    } else {
      this.ensureStarted();
    }
  }

  unsubscribe(instrumentKeys: readonly string[]): void {
    const drop = instrumentKeys.filter((k) => this.subscribed.has(k));
    if (drop.length === 0) return;
    for (const k of drop) this.subscribed.delete(k);
    if (this.ws !== null && this.ws.readyState === WebSocket.OPEN) {
      this.sendSubscription("unsub", drop);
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
          this.sendSubscription("sub", Array.from(this.subscribed));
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
  ): void {
    if (this.ws === null || this.ws.readyState !== WebSocket.OPEN) return;
    const msg = JSON.stringify({
      guid: crypto.randomUUID().replace(/-/g, "").slice(0, 20),
      method,
      data: { mode: "full", instrumentKeys },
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
