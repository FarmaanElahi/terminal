/**
 * Upstox Market Data Feed V3 WebSocket Client.
 *
 * Responsibilities:
 *   1. Authorizes session via GET https://api.upstox.com/v3/feed/market-data-feed/authorize using bearer token.
 *   2. Establishes outbound WebSocket connection to the returned authorized_redirect_uri.
 *   3. Emits connection lifecycle events: connecting, connected, reconnecting, connection_error, disconnected.
 *   4. Decodes incoming binary Protobuf frames (FeedResponse) with pre-parsed MarketDataFeed schema.
 *   5. Dispatches normalized real-time price ticks to subscribed listeners.
 *   6. Handles demand-driven instrument subscription / unsubscription.
 *   7. Auto-reconnects with exponential backoff on disconnect.
 */

import protobuf from "protobufjs";
import marketDataFeedJson from "../../proto/MarketDataFeed.json";

export type MarketConnectionStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "connection_error"
  | "disconnected";

export interface MarketStatusEvent {
  type: "market_status";
  provider?: "upstox" | "tradingview";
  status: MarketConnectionStatus;
  message?: string;
  timestamp: number;
}

export interface UpstoxTick {
  instrumentKey: string;
  timestamp: number; // UTC ms
  price: number;
  volume?: number;
  closePrice?: number;
}

export interface UpstoxWsClientOptions {
  token?: string | null;
  idleTimeoutMs?: number;
  onStatusChange?: (status: MarketStatusEvent) => void;
  onTick?: (tick: UpstoxTick) => void;
}

// Pre-initialize Protobuf type from static JSON schema (zero eval, CF-worker safe)
const protoRoot = protobuf.Root.fromJSON(marketDataFeedJson as any);
const FeedResponseType = protoRoot.lookupType(
  "com.upstox.marketdatafeederv3udapi.rpc.proto.FeedResponse",
);

export class UpstoxWsClient {
  private token: string | null = null;
  private ws: WebSocket | null = null;
  private currentStatus: MarketConnectionStatus = "idle";
  private currentMessage = "";
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private isExplicitlyClosed = false;
  private readonly idleTimeoutMs: number;
  private idleDisconnectTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly subscribedKeys = new Set<string>();
  private readonly onStatusChange?: (status: MarketStatusEvent) => void;
  private readonly onTick?: (tick: UpstoxTick) => void;

  constructor(opts?: UpstoxWsClientOptions) {
    this.token = opts?.token?.trim() || null;
    this.idleTimeoutMs =
      typeof opts?.idleTimeoutMs === "number" && opts.idleTimeoutMs >= 0
        ? opts.idleTimeoutMs
        : 60000;
    this.onStatusChange = opts?.onStatusChange;
    this.onTick = opts?.onTick;
  }

  get status(): MarketConnectionStatus {
    return this.currentStatus;
  }

  get statusMessage(): string {
    return this.currentMessage;
  }

  get activeSubscribedKeys(): string[] {
    return Array.from(this.subscribedKeys);
  }

  setToken(token: string | null): void {
    const trimmed = token?.trim() || null;
    if (this.token === trimmed) return;
    this.token = trimmed;

    // Reset connection_error if a valid token is provided
    if (this.token && this.currentStatus === "connection_error") {
      this.setStatus("idle", "");
    }

    // If already connected or connecting, reconnect with new token
    if (this.ws || this.currentStatus === "connecting" || this.currentStatus === "reconnecting") {
      this.disconnect();
      if (this.token) {
        this.connect();
      }
    } else if (this.token && this.subscribedKeys.size > 0) {
      this.connect();
    }
  }

  private setStatus(status: MarketConnectionStatus, message = ""): void {
    this.currentStatus = status;
    this.currentMessage = message;
    const event: MarketStatusEvent = {
      type: "market_status",
      provider: "upstox",
      status,
      message: message || undefined,
      timestamp: Date.now(),
    };
    try {
      this.onStatusChange?.(event);
    } catch (err) {
      console.warn("[UpstoxWsClient] onStatusChange listener error:", err);
    }
  }

  /**
   * Subscribes to one or more instrument keys (e.g. "NSE_INDEX|Nifty 50", "NSE_EQ|INE002A01018").
   */
  subscribe(keys: string[]): void {
    this.cancelIdleDisconnect();
    const toAdd = keys.filter((k) => k && !this.subscribedKeys.has(k));
    if (toAdd.length === 0) return;

    for (const k of toAdd) {
      this.subscribedKeys.add(k);
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.sendSubscription("sub", toAdd);
      if (this.currentStatus !== "connected") {
        this.setStatus("connected", "Live market feed connected");
      }
    } else if (!this.ws && this.currentStatus !== "connecting" && this.currentStatus !== "reconnecting") {
      this.connect();
    }
  }

  /**
   * Unsubscribes from instrument keys.
   */
  unsubscribe(keys: string[]): void {
    const toRemove = keys.filter((k) => k && this.subscribedKeys.has(k));
    if (toRemove.length === 0) return;

    for (const k of toRemove) {
      this.subscribedKeys.delete(k);
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.sendSubscription("unsub", toRemove);
    }

    // If no active subscriptions remain, do NOT immediately tear down the socket.
    // Use an idle grace period (default 60s) so switching symbols or quick reloads
    // reuse the existing authorized connection without flapping or re-auth latency.
    if (this.subscribedKeys.size === 0 && this.ws) {
      this.scheduleIdleDisconnect();
    }
  }

  private scheduleIdleDisconnect(): void {
    if (this.idleDisconnectTimer) return;
    if (this.idleTimeoutMs <= 0) {
      this.disconnect("idle");
      return;
    }
    this.idleDisconnectTimer = setTimeout(() => {
      this.idleDisconnectTimer = null;
      if (this.subscribedKeys.size === 0 && this.ws) {
        this.disconnect("idle");
      }
    }, this.idleTimeoutMs);
  }

  private cancelIdleDisconnect(): void {
    if (this.idleDisconnectTimer) {
      clearTimeout(this.idleDisconnectTimer);
      this.idleDisconnectTimer = null;
    }
  }

  connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.isExplicitlyClosed = false;

    if (!this.token) {
      this.setStatus(
        "connection_error",
        "Missing Upstox read token in Cloudflare secret store (upstock_read_token)",
      );
      return;
    }

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.setStatus("connecting", "Authorizing Upstox Market Data Feed...");
    void this.performAuthorizeAndConnect();
  }

  private async performAuthorizeAndConnect(): Promise<void> {
    try {
      const authUrl = "https://api.upstox.com/v3/feed/market-data-feed/authorize";
      const resp = await fetch(authUrl, {
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: "application/json",
        },
      });

      if (!resp.ok) {
        const errorText = await resp.text().catch(() => "");
        let errMsg = `Upstox auth failed (${resp.status} ${resp.statusText})`;
        try {
          const parsed = JSON.parse(errorText);
          if (parsed?.errors?.[0]?.message) {
            errMsg += `: ${parsed.errors[0].message}`;
          } else if (parsed?.message) {
            errMsg += `: ${parsed.message}`;
          }
        } catch {}

        this.setStatus("connection_error", errMsg);
        this.scheduleReconnect();
        return;
      }

      const json = (await resp.json()) as any;
      const redirectUri = json?.data?.authorized_redirect_uri;
      if (!redirectUri || typeof redirectUri !== "string") {
        this.setStatus(
          "connection_error",
          "Invalid Upstox response: missing authorized_redirect_uri",
        );
        this.scheduleReconnect();
        return;
      }

      // Establish WebSocket connection
      this.setStatus("connecting", "Connecting to authorized WebSocket endpoint...");
      const ws = new WebSocket(redirectUri);
      try {
        (ws as any).binaryType = "arraybuffer";
      } catch {}
      this.ws = ws;

      ws.addEventListener("open", () => {
        if (this.ws !== ws) return;
        this.reconnectAttempts = 0;
        this.setStatus("connected", "Live market feed connected");

        // Subscribe to all currently pending keys
        if (this.subscribedKeys.size > 0) {
          this.sendSubscription("sub", Array.from(this.subscribedKeys));
        }
      });

      ws.addEventListener("message", (event: any) => {
        if (this.ws !== ws) return;
        this.handleRawMessage(event.data);
      });

      ws.addEventListener("error", (err: any) => {
        if (this.ws !== ws) return;
        console.warn("[UpstoxWsClient] WebSocket error event:", err);
      });

      ws.addEventListener("close", () => {
        if (this.ws !== ws) return;
        this.ws = null;
        if (!this.isExplicitlyClosed) {
          this.setStatus("reconnecting", "Market feed disconnected, reconnecting...");
          this.scheduleReconnect();
        } else {
          this.setStatus("disconnected", "Market feed disconnected");
        }
      });
    } catch (err) {
      console.error("[UpstoxWsClient] performAuthorizeAndConnect error:", err);
      this.setStatus("connection_error", `Connection failed: ${String(err)}`);
      this.scheduleReconnect();
    }
  }

  private handleRawMessage(data: any): void {
    if (!data) return;

    try {
      let uint8: Uint8Array;
      if (data instanceof ArrayBuffer) {
        uint8 = new Uint8Array(data);
      } else if (ArrayBuffer.isView(data)) {
        uint8 = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      } else if (typeof data === "string") {
        // Ping or control string
        return;
      } else {
        return;
      }

      if (uint8.length === 0) return;

      const decoded = FeedResponseType.decode(uint8) as any;
      if (!decoded || !decoded.feeds) return;

      for (const [instrumentKey, feed] of Object.entries(decoded.feeds as Record<string, any>)) {
        if (!feed) continue;

        // Resolve LTPC across possible structures (ltpc, fullFeed, firstLevelWithGreeks)
        let ltpc = feed.ltpc;
        if (!ltpc && feed.fullFeed) {
          ltpc = feed.fullFeed.marketFF?.ltpc || feed.fullFeed.indexFF?.ltpc;
        }
        if (!ltpc && feed.firstLevelWithGreeks) {
          ltpc = feed.firstLevelWithGreeks.ltpc;
        }

        if (ltpc && typeof ltpc.ltp === "number" && !isNaN(ltpc.ltp)) {
          const tick: UpstoxTick = {
            instrumentKey,
            timestamp: Number(ltpc.ltt) || Date.now(),
            price: Number(ltpc.ltp),
            volume: Number(ltpc.ltq) || 0,
            closePrice: typeof ltpc.cp === "number" ? ltpc.cp : undefined,
          };

          this.onTick?.(tick);
        }
      }
    } catch (err) {
      console.warn("[UpstoxWsClient] failed to decode protobuf frame:", err);
    }
  }

  private sendSubscription(method: "sub" | "unsub", instrumentKeys: string[]): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || instrumentKeys.length === 0) {
      return;
    }

    const payload = {
      guid: `g_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      method,
      data: {
        mode: "ltpc",
        instrumentKeys,
      },
    };

    try {
      this.ws.send(JSON.stringify(payload));
    } catch (err) {
      console.warn(`[UpstoxWsClient] sendSubscription (${method}) failed:`, err);
    }
  }

  private scheduleReconnect(): void {
    if (this.isExplicitlyClosed || this.reconnectTimer) return;

    this.reconnectAttempts++;
    // Exponential backoff: 2s, 3s, 4.5s, 6.75s, up to max 30s
    const delay = Math.min(2000 * Math.pow(1.5, this.reconnectAttempts - 1), 30000);

    this.setStatus("reconnecting", `Reconnecting in ${(delay / 1000).toFixed(1)}s (attempt ${this.reconnectAttempts})...`);

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.performAuthorizeAndConnect();
    }, delay);
  }

  disconnect(reason: "idle" | "explicit" = "explicit"): void {
    this.cancelIdleDisconnect();
    this.isExplicitlyClosed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, "Normal Closure");
      } catch {}
      this.ws = null;
    }
    if (reason === "idle") {
      this.setStatus("idle", "Market feed idle (no active symbols)");
    } else {
      this.setStatus("disconnected", "Market feed disconnected");
    }
  }
}
