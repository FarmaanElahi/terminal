/**
 * Singleton WebSocket client to Upstox V3 Market Data Feed.
 * Implements multi-consumer subscription ref-counting:
 * Exactly 1 upstream subscription per instrument key across all consumers.
 * Zero non-null assertions (!).
 */

import { decodeFeedResponse, type FeedUpdate } from "./feed-decoder";
import type {
  FeedDebugEvent,
  FeedDebugLevel,
  FeedDebugStage,
} from "../feed-protocol";

const AUTHORIZE_URL = "https://api.upstox.com/v3/feed/market-data-feed/authorize";
const INITIAL_RECONNECT_MS = 1000;
const MAX_RECONNECT_MS = 30000;
const RECONNECT_BACKOFF = 1.5;

export type UpstoxFeedMode = "full" | "full_d30";
export type UpstoxFeedStatus = "connecting" | "connected" | "disconnected" | "error";

export function explainCloseCode(code: number): string {
  switch (code) {
    case 1000:
      return "Normal closure: Connection closed intentionally by client or server.";
    case 1001:
      return "Going away: Upstox server or proxy is shutting down or navigating away.";
    case 1002:
      return "Protocol error: Upstox or client sent an invalid WebSocket frame.";
    case 1003:
      return "Unsupported data: Received unexpected frame data format.";
    case 1005:
      return "No status received: Expected Close control frame was missing.";
    case 1006:
      return "Abnormal closure: TCP socket was dropped abruptly without a WebSocket close handshake. Likely caused by network drop, Upstox server termination, Cloudflare DO timeout, or proxy disconnection.";
    case 1007:
      return "Invalid payload data: Message was not valid UTF-8 or protobuf binary.";
    case 1008:
      return "Policy violation: Connection closed by Upstox server due to authentication failure, rate limit, or invalid permissions.";
    case 1009:
      return "Message too large: Server or client sent frame exceeding maximum size.";
    case 1011:
      return "Internal server error: Upstox backend encountered an unexpected crash or exception.";
    case 1015:
      return "TLS handshake failure: Failed to establish secure TLS session to Upstox.";
    case 4001:
      return "Upstox Auth Error: Access token is expired, revoked, or unauthorized.";
    case 4002:
      return "Upstox Bad Request: Invalid subscription parameters or instrument key.";
    case 4003:
      return "Upstox Rate Limit: Too many requests or subscriptions sent too fast.";
    default:
      return `WebSocket close code ${code} (custom or unrecognized status).`;
  }
}

export function parseJwtInfo(token: string): {
  exp?: number;
  expired?: boolean;
  remainingMinutes?: number;
  subject?: string;
} | null {
  try {
    const parts = token.split(".");
    if (parts.length < 2) return null;
    const base64 = (parts[1] ?? "").replace(/-/g, "+").replace(/_/g, "/");
    const json = atob(base64);
    const payload = JSON.parse(json) as Record<string, unknown>;
    const exp = typeof payload.exp === "number" ? payload.exp : undefined;
    const nowSec = Math.floor(Date.now() / 1000);
    const expired = exp !== undefined ? nowSec >= exp : undefined;
    const remainingMinutes =
      exp !== undefined ? Math.round((exp - nowSec) / 60) : undefined;
    return {
      exp,
      expired,
      remainingMinutes,
      subject: typeof payload.sub === "string" ? payload.sub : undefined,
    };
  } catch {
    return null;
  }
}

export interface UpstoxFeedDeps {
  onUpdate?: (update: FeedUpdate) => void;
  onStatus?: (status: UpstoxFeedStatus, message?: string) => void;
  onDebug?: (event: FeedDebugEvent) => void;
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
  private readonly debugListeners = new Set<(event: FeedDebugEvent) => void>();

  private reconnectMs = INITIAL_RECONNECT_MS;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private wantsConnection = false;
  private reconnectAttempt = 0;
  private connectedAt: number | null = null;
  private messagesReceived = 0;

  constructor(deps?: UpstoxFeedDeps) {
    if (deps?.onUpdate) this.updateListeners.add(deps.onUpdate);
    if (deps?.onStatus) this.statusListeners.add(deps.onStatus);
    if (deps?.onDebug) this.debugListeners.add(deps.onDebug);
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

  addDebugListener(listener: (event: FeedDebugEvent) => void): () => void {
    this.debugListeners.add(listener);
    return () => {
      this.debugListeners.delete(listener);
    };
  }

  private emitDebug(
    level: FeedDebugLevel,
    stage: FeedDebugStage,
    summary: string,
    detail?: string,
    diagnosis?: string,
    data?: Record<string, unknown>,
  ): void {
    const event: FeedDebugEvent = {
      id: `dbg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ts: Date.now(),
      level,
      stage,
      summary,
      detail,
      diagnosis,
      data,
    };
    for (const listener of this.debugListeners) {
      try {
        listener(event);
      } catch (err) {
        console.warn("[UpstoxFeed] debug listener threw:", err);
      }
    }
  }

  setToken(token: string | null): void {
    const clean = token?.trim() || null;
    if (this.accessToken === clean) return;
    this.accessToken = clean;

    if (clean) {
      const jwt = parseJwtInfo(clean);
      if (jwt?.expired) {
        this.emitDebug(
          "error",
          "token",
          "Upstox access token is EXPIRED",
          `Token expired at ${jwt.exp ? new Date(jwt.exp * 1000).toISOString() : "unknown"} (${Math.abs(jwt.remainingMinutes ?? 0)}m ago). Length: ${clean.length}.`,
          "Upstox API will reject authorization with 401. Re-authenticate or generate a new access token in Upstox Developer Console.",
          { length: clean.length, exp: jwt.exp, expired: true },
        );
      } else if (jwt) {
        this.emitDebug(
          "info",
          "token",
          "Upstox access token loaded",
          `Valid token loaded (length: ${clean.length}). Expires in ~${jwt.remainingMinutes ?? "?"} minutes (${jwt.exp ? new Date(jwt.exp * 1000).toLocaleTimeString() : "unknown"}).`,
          "Token appears active and unexpired.",
          { length: clean.length, exp: jwt.exp, remainingMinutes: jwt.remainingMinutes, expired: false },
        );
      } else {
        this.emitDebug(
          "info",
          "token",
          "Upstox token loaded (opaque format)",
          `Token loaded with length ${clean.length}.`,
          undefined,
          { length: clean.length },
        );
      }
    } else {
      this.emitDebug(
        "warn",
        "token",
        "Upstox access token cleared or empty",
        "No token currently available. Feed cannot connect until a token is provided.",
        "Ensure UPSTOX_READ_TOKEN or UPSTOX_SECRET is configured.",
      );
      this.closeSocket();
      this.notifyStatus("disconnected", "No access token configured");
    }

    if (this.accessToken) {
      if (this.ws !== null || this.isConnecting) {
        this.reconnect();
      } else {
        this.ensureStarted();
      }
    }
  }

  clearToken(): void {
    this.accessToken = null;
    this.wantsConnection = false;
    this.subscribed.clear();
    this.consumerSubs.clear();
    this.emitDebug(
      "info",
      "token",
      "Upstox token cleared and subscriptions reset",
      "Closing WebSocket socket and resetting state.",
    );
    this.closeSocket();
    this.notifyStatus("disconnected", "No access token configured");
  }

  disconnect(reason = "No active clients"): void {
    this.wantsConnection = false;
    this.closeSocket(1000, reason);
    this.notifyStatus("disconnected", reason);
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
      this.emitDebug(
        "info",
        "subscription",
        "All instrument subscriptions cleared",
        "Zero active instruments currently watched upstream. WebSocket connection remains standing by.",
        undefined,
        { activeSubscriptionsCount: 0 },
      );
    }
  }

  private async openSocket(): Promise<void> {
    if (!this.accessToken) {
      this.emitDebug(
        "warn",
        "connection",
        "Cannot open Upstox WebSocket: Missing token",
        "openSocket called with no access token present.",
        "Token is required before opening connection.",
      );
      return;
    }
    this.isConnecting = true;
    this.notifyStatus("connecting");
    this.emitDebug(
      "info",
      "auth",
      "Requesting authorized WebSocket redirect URI from Upstox",
      `Calling GET ${AUTHORIZE_URL}`,
    );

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
      const maskedUrl = url.replace(/token=[^&]+/gi, "token=***");
      this.emitDebug(
        "info",
        "connection",
        "Opening WebSocket connection to Upstox",
        `Target URL: ${maskedUrl}`,
        undefined,
        { target: maskedUrl },
      );

      const ws = new WebSocket(url);
      ws.binaryType = "arraybuffer";
      this.ws = ws;

      ws.onopen = () => {
        this.isConnecting = false;
        this.reconnectMs = INITIAL_RECONNECT_MS;
        this.reconnectAttempt = 0;
        this.connectedAt = Date.now();
        this.messagesReceived = 0;
        this.notifyStatus("connected");

        this.emitDebug(
          "success",
          "connection",
          "Upstox WebSocket connected successfully",
          `Handshake successful. Active subscriptions queued to push: ${this.subscribed.size}`,
          "Upstream link established. Streaming market data feed.",
          { activeSubscriptionsCount: this.subscribed.size },
        );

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
        this.emitDebug(
          "error",
          "connection",
          "Upstox WebSocket error event",
          "Socket experienced an error before or during transmission.",
          "Possible network route failure, TLS error, or abrupt server termination.",
        );
      };

      ws.onclose = (ev) => {
        this.isConnecting = false;
        this.ws = null;
        const durationSec = this.connectedAt ? Math.round((Date.now() - this.connectedAt) / 1000) : 0;
        this.connectedAt = null;
        const reason = ev.reason ? `Closed: ${ev.reason}` : (ev.code ? `Code ${ev.code}` : "Disconnected");
        const isCleanShutdown = !this.wantsConnection || ev.code === 1000 || (ev.code === 1005 && ev.wasClean);
        this.notifyStatus(isCleanShutdown ? "disconnected" : "error", reason);

        const diagnosis = isCleanShutdown
          ? (ev.wasClean ? "Clean connection shutdown." : "Connection closed normally without remaining active clients.")
          : explainCloseCode(ev.code);
        const level: FeedDebugLevel = isCleanShutdown ? "info" : "error";

        this.emitDebug(
          level,
          "close",
          `Upstox WebSocket disconnected (Code ${ev.code})`,
          `Reason: "${ev.reason || "None"}". Clean close: ${ev.wasClean}. Active duration: ${durationSec}s. Messages received: ${this.messagesReceived}.`,
          diagnosis,
          {
            code: ev.code,
            reason: ev.reason,
            wasClean: ev.wasClean,
            durationSec,
            messagesReceived: this.messagesReceived,
            willReconnect: this.wantsConnection,
          },
        );

        if (this.wantsConnection) {
          this.scheduleReconnect();
        }
      };
    } catch (err) {
      this.isConnecting = false;
      const msg = err instanceof Error ? err.message : String(err);
      console.warn("[UpstoxFeed] socket creation failed:", msg);
      this.notifyStatus("error", msg);
      this.emitDebug(
        "error",
        "connection",
        "Upstox WebSocket instantiation failed",
        msg,
        "Failed to construct WebSocket object with authorized URI.",
      );
      this.scheduleReconnect();
    }
  }

  reconnect(): void {
    this.closeSocket();
    this.ensureStarted();
  }

  private closeSocket(code = 1000, reason = "Normal closure"): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(code, reason);
      } catch {}
      this.ws = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    this.reconnectAttempt++;
    this.emitDebug(
      "warn",
      "connection",
      `Scheduling Upstox reconnect (attempt #${this.reconnectAttempt})`,
      `Next attempt in ${this.reconnectMs}ms. Backoff factor: ${RECONNECT_BACKOFF}x.`,
      "Automatic reconnection in progress.",
      { attempt: this.reconnectAttempt, delayMs: this.reconnectMs },
    );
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
    const start = Date.now();
    let resp: Response;
    try {
      resp = await fetch(AUTHORIZE_URL, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
        },
      });
    } catch (fetchErr) {
      const durationMs = Date.now() - start;
      const errMsg = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
      this.emitDebug(
        "error",
        "auth",
        "Upstox authorization network fetch failed",
        `Network error after ${durationMs}ms: ${errMsg}`,
        "Cannot reach api.upstox.com. Check internet connectivity or DNS resolution from Cloudflare.",
        { durationMs, error: errMsg },
      );
      throw fetchErr;
    }

    const durationMs = Date.now() - start;

    if (!resp.ok) {
      const text = await resp.text().catch(() => "");
      this.emitDebug(
        "error",
        "auth",
        `Upstox authorization rejected (HTTP ${resp.status})`,
        `Status: ${resp.status} ${resp.statusText} (${durationMs}ms). Response: ${text}`,
        resp.status === 401
          ? "HTTP 401 Unauthorized: Access token is invalid or expired. Generate a fresh token."
          : resp.status === 403
            ? "HTTP 403 Forbidden: App does not have permissions for market data feed."
            : resp.status === 429
              ? "HTTP 429 Rate Limit: Too many authorization requests sent to Upstox."
              : `Upstox API returned HTTP ${resp.status}.`,
        { status: resp.status, statusText: resp.statusText, durationMs, responseText: text },
      );
      throw new Error(`Upstox authorize HTTP ${resp.status}: ${text}`);
    }

    const body = (await resp.json().catch(() => null)) as {
      status?: string;
      data?: {
        authorized_redirect_uri?: string;
        authorizedRedirectUri?: string;
      };
    } | null;

    const uri =
      body?.data?.authorizedRedirectUri ??
      body?.data?.authorized_redirect_uri;
    if (body?.status !== "success" || typeof uri !== "string" || !uri) {
      this.emitDebug(
        "error",
        "auth",
        "Invalid authorization response from Upstox",
        `Response status: ${body?.status}, redirect URI missing or malformed.`,
        "Upstox API returned 200 OK but body payload was missing authorized_redirect_uri.",
        { body },
      );
      throw new Error("Upstox authorize missing authorized_redirect_uri");
    }

    this.emitDebug(
      "success",
      "auth",
      "Upstox authorization succeeded",
      `Redirect URI obtained in ${durationMs}ms.`,
      "Session authenticated with Upstox market data feed.",
      { durationMs },
    );

    return uri;
  }

  private handleMessage(data: ArrayBuffer | string | Blob): void {
    if (!(data instanceof ArrayBuffer)) {
      if (typeof data === "string") {
        this.emitDebug(
          "info",
          "data",
          "Received text frame from Upstox",
          data.slice(0, 300),
          "Upstox sent a text control/status frame.",
          { textPreview: data.slice(0, 300) },
        );
      }
      return;
    }

    this.messagesReceived++;
    if (this.messagesReceived === 1) {
      this.emitDebug(
        "success",
        "data",
        "First market data feed response received",
        `Received first binary frame (${data.byteLength} bytes). Protobuf decoding active.`,
        "Data feed is alive and receiving live ticks from Upstox.",
        { byteLength: data.byteLength },
      );
    }

    let updates: FeedUpdate[];
    try {
      updates = decodeFeedResponse(new Uint8Array(data));
    } catch (err) {
      console.warn("[UpstoxFeed] protobuf decode error:", err);
      this.emitDebug(
        "error",
        "data",
        "Upstox Protobuf decoding error",
        err instanceof Error ? err.message : String(err),
        "Failed to decode binary message from Upstox feed into FeedResponse.",
        { byteLength: data.byteLength },
      );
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
      const guid = `terminal-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const payload = {
        guid,
        method,
        data: {
          mode,
          instrumentKeys: chunk,
        },
      };

      this.emitDebug(
        "info",
        "subscription",
        `Sending Upstox ${method.toUpperCase()} frame`,
        `Method: ${method}, Mode: ${mode}, Keys: ${chunk.length}, GUID: ${guid}.`,
        undefined,
        {
          method,
          mode,
          keysCount: chunk.length,
          sampleKeys: chunk.slice(0, 5),
          guid,
        },
      );

      try {
        this.ws.send(JSON.stringify(payload));
      } catch (err) {
        console.warn(`[UpstoxFeed] send ${method} failed:`, err);
        this.emitDebug(
          "error",
          "subscription",
          `Failed to send ${method.toUpperCase()} frame to Upstox`,
          err instanceof Error ? err.message : String(err),
          "WebSocket write failed. Socket may be closing or disconnected.",
          { method, mode, count: chunk.length },
        );
      }
    }
  }
}
