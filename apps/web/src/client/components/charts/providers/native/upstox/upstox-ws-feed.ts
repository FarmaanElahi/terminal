/**
 * Upstox V3 Market Data WebSocket Feed Client.
 * Connects to Upstox market feed via authorized redirect URI, subscribes to
 * instruments in LTPC mode using binary JSON frames, and decodes incoming
 * protobuf FeedResponse frames into LtpcTick events.
 * Zero non-null assertions (!).
 */

import { decodeLtpcResponse, type LtpcTick } from "./feed-decoder.js";

const AUTHORIZE_URL = "https://api.upstox.com/v3/feed/market-data-feed/authorize";
const INITIAL_RECONNECT_MS = 1000;
const MAX_RECONNECT_MS = 60_000;
const RECONNECT_BACKOFF = 2;
const MAX_KEYS_PER_SUB_FRAME = 200;

export type UpstoxFeedStatus = "connecting" | "connected" | "disconnected";

export interface UpstoxWsFeedOptions {
  onTick: (tick: LtpcTick) => void;
  onStatus?: (status: UpstoxFeedStatus) => void;
}

export class UpstoxWsFeed {
  private accessToken: string | null = null;
  private ws: WebSocket | null = null;
  private instrumentKeys: string[] = [];
  private wantsConnection = false;
  private reconnectMs = INITIAL_RECONNECT_MS;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly opts: UpstoxWsFeedOptions) {}

  get isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  setToken(token: string): void {
    if (this.accessToken === token) return;
    this.accessToken = token;
    if (this.wantsConnection) {
      this.reconnect();
    } else if (this.instrumentKeys.length > 0) {
      this.ensureStarted();
    }
  }

  clearToken(): void {
    this.accessToken = null;
    this.wantsConnection = false;
    this.instrumentKeys = [];
    this.closeSocket();
  }

  ensureStarted(): void {
    if (this.accessToken === null) return;
    this.wantsConnection = true;
    if (this.ws !== null) return;
    void this.openSocket();
  }

  subscribe(instrumentKeys: readonly string[]): void {
    this.instrumentKeys = Array.from(instrumentKeys);
    if (this.instrumentKeys.length === 0) {
      // Last instrument released: tear the socket down instead of holding an
      // idle connection. An accepted socket pins the owning Durable Object in
      // memory and bills its 128 MB floor for as long as it stays open, which
      // is exactly how ChartDO/ScannerDO were kept resident after every client
      // had gone away.
      this.dispose();
      return;
    }

    if (this.ws !== null && this.ws.readyState === WebSocket.OPEN) {
      this.batchSendSubscription(this.instrumentKeys);
    } else {
      this.ensureStarted();
    }
  }

  dispose(): void {
    this.wantsConnection = false;
    this.closeSocket();
  }

  private notifyStatus(status: UpstoxFeedStatus): void {
    try {
      this.opts.onStatus?.(status);
    } catch (err) {
      console.warn("[UpstoxWsFeed] onStatus callback error:", err);
    }
  }

  private async openSocket(): Promise<void> {
    if (this.accessToken === null) return;
    this.notifyStatus("connecting");

    let url: string;
    try {
      url = await this.authorize(this.accessToken);
    } catch (err) {
      console.warn("[UpstoxWsFeed] authorize failed:", err);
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
        if (this.instrumentKeys.length > 0) {
          this.batchSendSubscription(this.instrumentKeys);
        }
      };

      ws.onmessage = (ev: MessageEvent) => {
        this.handleMessage(ev.data);
      };

      ws.onerror = (err) => {
        console.warn("[UpstoxWsFeed] WebSocket error:", err);
      };

      ws.onclose = () => {
        this.ws = null;
        this.notifyStatus("disconnected");
        if (this.wantsConnection) {
          this.scheduleReconnect();
        }
      };
    } catch (err) {
      console.warn("[UpstoxWsFeed] WebSocket open failed:", err);
      this.scheduleReconnect();
    }
  }

  private handleMessage(data: unknown): void {
    if (data instanceof ArrayBuffer) {
      this.processBinaryData(new Uint8Array(data));
      return;
    }

    if (ArrayBuffer.isView(data)) {
      this.processBinaryData(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
      return;
    }

    if (typeof Blob !== "undefined" && data instanceof Blob) {
      data.arrayBuffer().then((buf) => {
        this.processBinaryData(new Uint8Array(buf));
      }).catch((err) => {
        console.warn("[UpstoxWsFeed] Blob to ArrayBuffer error:", err);
      });
    }
  }

  private processBinaryData(bytes: Uint8Array): void {
    try {
      const updates = decodeLtpcResponse(bytes);
      for (const update of updates) {
        this.opts.onTick(update);
      }
    } catch (err) {
      console.warn("[UpstoxWsFeed] decode error:", err);
    }
  }

  private batchSendSubscription(keys: readonly string[]): void {
    for (let i = 0; i < keys.length; i += MAX_KEYS_PER_SUB_FRAME) {
      const chunk = keys.slice(i, i + MAX_KEYS_PER_SUB_FRAME);
      this.sendSubscription(chunk);
    }
  }

  private sendSubscription(instrumentKeys: readonly string[]): void {
    if (this.ws === null || this.ws.readyState !== WebSocket.OPEN) return;
    const msg = JSON.stringify({
      guid: crypto.randomUUID().replace(/-/g, "").slice(0, 20),
      method: "sub",
      data: {
        mode: "ltpc",
        instrumentKeys,
      },
    });
    // Critical: send as binary frame (Uint8Array) not string
    this.ws.send(new TextEncoder().encode(msg));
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
    if (body.status !== "success" || typeof url !== "string" || !url) {
      throw new Error("authorize: missing authorized_redirect_uri");
    }

    return url;
  }

  private scheduleReconnect(): void {
    if (!this.wantsConnection) return;
    if (this.reconnectTimer !== null) return;

    const delay = this.reconnectMs;
    this.reconnectMs = Math.min(this.reconnectMs * RECONNECT_BACKOFF, MAX_RECONNECT_MS);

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
        // ignore
      }
      this.ws = null;
    }
  }

  private reconnect(): void {
    this.closeSocket();
    if (this.wantsConnection) {
      void this.openSocket();
    }
  }
}
