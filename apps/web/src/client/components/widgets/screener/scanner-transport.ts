/**
 * Singleton client transport for Screener WebSocket streaming (/api/screener/ws).
 * Maintains strictly 1 persistent WebSocket connection per market across tab transitions
 * and widget lifecycle events, preventing reconnection loops and providing 0-lag caching.
 * Zero non-null assertions (!).
 */

import type {
  ScanRequest,
  ScanResponse,
} from "../../../../server/scanner/types.js";

export type ScannerConnectionStatus = "connecting" | "connected" | "disconnected";
export type ScannerListener = (data: ScanResponse) => void;

interface PendingRequest {
  resolve: (res: ScanResponse) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class ScannerTransport {
  private static readonly instances = new Map<string, ScannerTransport>();

  readonly market: string;
  private ws: WebSocket | null = null;
  private isConnecting = false;
  private connectPromise: Promise<void> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingInterval: ReturnType<typeof setInterval> | null = null;

  private activePayload: ScanRequest | null = null;
  private latestResponse: ScanResponse | null = null;

  private readonly subscribers = new Set<ScannerListener>();
  private readonly statusSubscribers = new Set<(status: ScannerConnectionStatus) => void>();
  private connectionStatus: ScannerConnectionStatus = "disconnected";

  private readonly pendingRequests = new Map<string, PendingRequest>();
  private seqCounter = 0;

  private constructor(market: string) {
    this.market = market;
  }

  /**
   * Retrieves or instantiates the singleton ScannerTransport for a given market.
   */
  static getInstance(market = "india"): ScannerTransport {
    let instance = ScannerTransport.instances.get(market);
    if (!instance) {
      instance = new ScannerTransport(market);
      ScannerTransport.instances.set(market, instance);
    }
    return instance;
  }

  /**
   * Cleans up all transport instances (used primarily in test suites).
   */
  static resetAll(): void {
    for (const inst of ScannerTransport.instances.values()) {
      inst.destroy();
    }
    ScannerTransport.instances.clear();
  }

  getStatus(): ScannerConnectionStatus {
    return this.connectionStatus;
  }

  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  getLatestResponse(): ScanResponse | null {
    return this.latestResponse;
  }

  subscribeStatus(cb: (status: ScannerConnectionStatus) => void): () => void {
    this.statusSubscribers.add(cb);
    cb(this.connectionStatus);
    return () => {
      this.statusSubscribers.delete(cb);
    };
  }

  private setStatus(status: ScannerConnectionStatus): void {
    this.connectionStatus = status;
    for (const cb of this.statusSubscribers) {
      try {
        cb(status);
      } catch (err) {
        console.warn("[ScannerTransport] status subscriber error:", err);
      }
    }
  }

  private getWsUrl(): string {
    if (typeof window === "undefined") {
      return `ws://localhost:5175/api/screener/ws?market=${encodeURIComponent(this.market)}`;
    }
    const loc = window.location;
    const proto = loc.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${loc.host}/api/screener/ws?market=${encodeURIComponent(this.market)}`;
  }

  connect(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }
    if (this.connectPromise) {
      return this.connectPromise;
    }
    if (typeof window === "undefined") {
      return Promise.resolve();
    }

    this.isConnecting = true;
    this.setStatus("connecting");

    this.connectPromise = new Promise<void>((resolve, reject) => {
      try {
        const url = this.getWsUrl();
        const ws = new WebSocket(url);
        this.ws = ws;

        ws.onopen = () => {
          this.isConnecting = false;
          this.connectPromise = null;
          this.setStatus("connected");

          // Start periodic heartbeat ping (every 25s)
          if (this.pingInterval) clearInterval(this.pingInterval);
          this.pingInterval = setInterval(() => {
            if (this.ws?.readyState === WebSocket.OPEN) {
              try {
                this.ws.send(JSON.stringify({ type: "ping" }));
              } catch {}
            }
          }, 25_000);

          // Immediately resubscribe active query if present and subscribers exist
          if (this.activePayload && this.subscribers.size > 0) {
            try {
              ws.send(
                JSON.stringify({
                  type: "subscribe",
                  req: this.activePayload,
                }),
              );
            } catch {}
          }

          resolve();
        };

        ws.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            this.handleMessage(data);
          } catch (err) {
            console.warn("[ScannerTransport] message parse error:", err);
          }
        };

        ws.onerror = (err) => {
          console.warn("[ScannerTransport] socket error:", err);
          if (this.isConnecting) {
            this.isConnecting = false;
            this.connectPromise = null;
            reject(new Error("Scanner WebSocket connection failed"));
          }
        };

        ws.onclose = () => {
          this.ws = null;
          this.isConnecting = false;
          this.connectPromise = null;
          if (this.pingInterval) {
            clearInterval(this.pingInterval);
            this.pingInterval = null;
          }
          this.setStatus("disconnected");

          // Fail any pending in-flight requests
          for (const [id, req] of this.pendingRequests) {
            clearTimeout(req.timer);
            req.reject(new Error("Scanner WebSocket closed while awaiting response"));
            this.pendingRequests.delete(id);
          }

          this.scheduleReconnect();
        };
      } catch (err) {
        this.isConnecting = false;
        this.connectPromise = null;
        this.setStatus("disconnected");
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });

    return this.connectPromise;
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect().catch(() => {});
    }, 2500);
  }

  private handleMessage(data: any): void {
    if (!data || typeof data !== "object") return;

    if (data.type === "pong" || data.type === "unsubscribed") {
      return;
    }

    if (data.type === "scan_result" || data.type === "scan_update") {
      const { type: _type, id: _id, result, ...rest } = data;
      const res = (result ?? rest) as ScanResponse;
      this.latestResponse = res;

      if (data.id != null) {
        const idKey = String(data.id);
        const req = this.pendingRequests.get(idKey);
        if (req) {
          clearTimeout(req.timer);
          this.pendingRequests.delete(idKey);
          req.resolve(res);
        }
      }

      for (const sub of this.subscribers) {
        try {
          sub(res);
        } catch (err) {
          console.warn("[ScannerTransport] subscriber callback error:", err);
        }
      }
      return;
    }

    if (data.type === "error") {
      if (data.id != null) {
        const idKey = String(data.id);
        const req = this.pendingRequests.get(idKey);
        if (req) {
          clearTimeout(req.timer);
          this.pendingRequests.delete(idKey);
          req.reject(new Error(data.message ?? "Scan error"));
        }
      }
    }
  }

  /**
   * Subscribe to scanner updates.
   * If a cached response is available, it is dispatched immediately via microtask.
   * Unsubscribing removes the callback but keeps the underlying WebSocket alive.
   */
  subscribe(cb: ScannerListener): () => void {
    const wasEmpty = this.subscribers.size === 0;
    this.subscribers.add(cb);

    // Eagerly dispatch latest cached response to avoid blank flicker on tab return
    if (this.latestResponse !== null) {
      const cached = this.latestResponse;
      queueMicrotask(() => {
        if (this.subscribers.has(cb)) {
          try {
            cb(cached);
          } catch (err) {
            console.warn("[ScannerTransport] eager subscriber error:", err);
          }
        }
      });
    }

    void this.connect().catch(() => {});

    // If transitioning from 0 subscribers to >= 1 and socket is open, restore subscription
    if (wasEmpty && this.activePayload && this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(
          JSON.stringify({
            type: "subscribe",
            req: this.activePayload,
          }),
        );
      } catch {}
    }

    return () => {
      this.subscribers.delete(cb);
      // When the last subscriber unmounts, notify the server to pause live broadcasts
      if (this.subscribers.size === 0) {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          try {
            this.ws.send(JSON.stringify({ type: "unsubscribe" }));
          } catch {}
        }
      }
    };
  }

  /**
   * Send active query subscription over WebSocket.
   */
  sendSubscription(req: ScanRequest): void {
    this.activePayload = req;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ type: "subscribe", req }));
      } catch {}
    } else {
      void this.connect();
    }
  }

  /**
   * Evaluates a scan query.
   * Prioritizes the active WebSocket connection with promise-based correlation,
   * falling back to HTTP POST /api/screener/scan if offline or timed out.
   */
  async scan(req: ScanRequest, timeoutMs = 8000): Promise<ScanResponse> {
    this.activePayload = req;

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      const id = String(++this.seqCounter);
      return new Promise<ScanResponse>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pendingRequests.delete(id);
          this.fetchScanHttp(req).then(resolve, reject);
        }, timeoutMs);

        this.pendingRequests.set(id, { resolve, reject, timer });

        try {
          this.ws?.send(
            JSON.stringify({
              type: "subscribe",
              id,
              req,
            }),
          );
        } catch {
          clearTimeout(timer);
          this.pendingRequests.delete(id);
          this.fetchScanHttp(req).then(resolve, reject);
        }
      });
    }

    // Socket not ready — connect in background and execute via HTTP
    void this.connect().catch(() => {});
    return this.fetchScanHttp(req);
  }

  private async fetchScanHttp(req: ScanRequest): Promise<ScanResponse> {
    const resp = await fetch("/api/screener/scan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req),
    });

    if (!resp.ok) {
      const text = await resp.text().catch(() => "");
      throw new Error(`Scan request failed: HTTP ${resp.status} ${text}`);
    }

    const data = (await resp.json()) as ScanResponse;
    this.latestResponse = data;

    for (const sub of this.subscribers) {
      try {
        sub(data);
      } catch (err) {
        console.warn("[ScannerTransport] subscriber error:", err);
      }
    }

    return data;
  }

  /**
   * Fully teardown connection and timers.
   */
  destroy(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
    for (const [id, req] of this.pendingRequests) {
      clearTimeout(req.timer);
      req.reject(new Error("ScannerTransport destroyed"));
      this.pendingRequests.delete(id);
    }
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.onerror = null;
      this.ws.onmessage = null;
      this.ws.onopen = null;
      this.ws.close();
      this.ws = null;
    }
    this.subscribers.clear();
    this.statusSubscribers.clear();
    this.setStatus("disconnected");
  }
}
