/**
 * Singleton WebSocket client to Upstox V3 Market Data Feed.
 * Implements multi-consumer subscription ref-counting:
 * Exactly 1 upstream subscription per instrument key across all consumers.
 * Zero non-null assertions (!).
 */

import { decodeFeedResponse, type FeedUpdate } from "./feed-decoder";

const AUTHORIZE_URL = "https://api.upstox.com/v3/feed/market-data-feed/authorize";
const INITIAL_RECONNECT_MS = 1000;
const MAX_RECONNECT_MS = 30000;
const RECONNECT_BACKOFF = 1.5;

export type UpstoxFeedMode = "full" | "full_d30";
export type UpstoxFeedStatus = "connecting" | "connected" | "disconnected" | "error";

export interface UpstoxFeedDeps {
  onUpdate?: (update: FeedUpdate) => void;
  onStatus?: (status: UpstoxFeedStatus, message?: string) => void;
}

export class UpstoxFeed {
  private accessToken: string | null = null;
  private ws: WebSocket | null = null;
  private isConnecting = false;
  private currentStatus: UpstoxFeedStatus = "disconnected";
  private currentStatusMessage?: string;

  /**
   * Instrument keys currently subscribed upstream paired with their active mode.
   */
  private readonly subscribed = new Map<string, UpstoxFeedMode>();

  /**
   * Per-instrument consumer registrations:
   * instrumentKey -> Map(consumerId -> requestedMode)
   */
  private readonly consumerSubs = new Map<string, Map<string, UpstoxFeedMode>>();

  private readonly updateListeners = new Set<(update: FeedUpdate) => void>();
  private readonly statusListeners = new Set<
    (status: UpstoxFeedStatus, message?: string) => void
  >();

  private reconnectMs = INITIAL_RECONNECT_MS;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private wantsConnection = false;

  constructor(deps?: UpstoxFeedDeps) {
    if (deps?.onUpdate) this.updateListeners.add(deps.onUpdate);
    if (deps?.onStatus) this.statusListeners.add(deps.onStatus);
  }

  getStatus(): { status: UpstoxFeedStatus; message?: string } {
    return { status: this.currentStatus, message: this.currentStatusMessage };
  }

  addUpdateListener(listener: (update: FeedUpdate) => void): () => void {
    this.updateListeners.add(listener);
    return () => {
      this.updateListeners.delete(listener);
    };
  }

  addStatusListener(
    listener: (status: UpstoxFeedStatus, message?: string) => void,
  ): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  setToken(token: string | null): void {
    const clean = token?.trim() || null;
    if (this.accessToken === clean) return;
    this.accessToken = clean;

    if (this.wantsConnection) {
      this.reconnect();
    } else if (this.subscribed.size > 0 && this.accessToken) {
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
    if (!this.accessToken) return;
    this.wantsConnection = true;
    if (this.ws !== null || this.isConnecting) return;
    void this.openSocket();
  }

  /**
   * Subscribe instrument keys on behalf of a named consumer.
   * If the key is already subscribed upstream with an equal or higher mode,
   * ZERO network frames are sent.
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

      // Resolve effective mode: "full_d30" takes precedence over "full"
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
   * If other consumers still watch the key, it remains active upstream.
   * Unsubscribe frame is sent to Upstox only when the last consumer unsubs.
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
    if (!this.accessToken) return;
    this.isConnecting = true;
    this.notifyStatus("connecting");

    let url: string;
    try {
      url = await this.authorize(this.accessToken);
    } catch (err) {
      this.isConnecting = false;
      const msg = err instanceof Error ? err.message : String(err);
      console.warn("[UpstoxFeed] authorize failed:", msg);
      this.notifyStatus("error", msg);
      this.scheduleReconnect();
      return;
    }

    try {
      const ws = new WebSocket(url);
      ws.binaryType = "arraybuffer";
      this.ws = ws;

      ws.onopen = () => {
        this.isConnecting = false;
        this.reconnectMs = INITIAL_RECONNECT_MS;
        this.notifyStatus("connected");

        // Send all currently registered subscriptions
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

      ws.onmessage = (ev) => {
        this.handleMessage(ev.data);
      };

      ws.onerror = (err) => {
        console.warn("[UpstoxFeed] socket error:", err);
        this.notifyStatus("error", "Upstox WebSocket error");
      };

      ws.onclose = (ev) => {
        this.isConnecting = false;
        this.ws = null;
        const reason = ev.reason ? `Closed: ${ev.reason}` : (ev.code ? `Code ${ev.code}` : "Disconnected");
        this.notifyStatus(ev.code === 1000 ? "disconnected" : "error", reason);
        if (this.wantsConnection) {
          this.scheduleReconnect();
        }
      };
    } catch (err) {
      this.isConnecting = false;
      const msg = err instanceof Error ? err.message : String(err);
      console.warn("[UpstoxFeed] socket creation failed:", msg);
      this.notifyStatus("error", msg);
      this.scheduleReconnect();
    }
  }

  private reconnect(): void {
    this.closeSocket();
    this.ensureStarted();
  }

  private closeSocket(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.reconnectMs = Math.min(this.reconnectMs * RECONNECT_BACKOFF, MAX_RECONNECT_MS);
      void this.openSocket();
    }, this.reconnectMs);
  }

  private notifyStatus(status: UpstoxFeedStatus, message?: string): void {
    this.currentStatus = status;
    this.currentStatusMessage = message;
    for (const listener of this.statusListeners) {
      try {
        listener(status, message);
      } catch (err) {
        console.warn("[UpstoxFeed] status listener threw:", err);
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
      const text = await resp.text().catch(() => "");
      throw new Error(`Upstox authorize HTTP ${resp.status}: ${text}`);
    }

    const body = (await resp.json().catch(() => null)) as {
      status?: string;
      data?: { authorized_redirect_uri?: string };
    } | null;

    const uri = body?.data?.authorized_redirect_uri;
    if (body?.status !== "success" || typeof uri !== "string" || !uri) {
      throw new Error("Upstox authorize missing authorized_redirect_uri");
    }

    return uri;
  }

  private handleMessage(data: ArrayBuffer | string | Blob): void {
    if (!(data instanceof ArrayBuffer)) {
      return;
    }
    let updates: FeedUpdate[];
    try {
      updates = decodeFeedResponse(new Uint8Array(data));
    } catch (err) {
      console.warn("[UpstoxFeed] protobuf decode error:", err);
      return;
    }

    for (const update of updates) {
      for (const listener of this.updateListeners) {
        try {
          listener(update);
        } catch (err) {
          console.warn("[UpstoxFeed] update listener error:", err);
        }
      }
    }
  }

  private batchSendSubscription(
    method: "sub" | "unsub",
    keys: string[],
    mode: UpstoxFeedMode,
  ): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || keys.length === 0) {
      return;
    }

    // Upstox allows up to 200 keys per sub frame
    const CHUNK_SIZE = 200;
    for (let i = 0; i < keys.length; i += CHUNK_SIZE) {
      const chunk = keys.slice(i, i + CHUNK_SIZE);
      const payload = {
        guid: `terminal-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        method,
        data: {
          mode,
          instrumentKeys: chunk,
        },
      };
      try {
        this.ws.send(JSON.stringify(payload));
      } catch (err) {
        console.warn(`[UpstoxFeed] send ${method} failed:`, err);
      }
    }
  }
}
