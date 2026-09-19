/**
 * Client WebSocket transport for /feed.
 * Handles auto-reconnect, message queueing, and promise-based getBars requests.
 */
import type { CompactBar } from "../../server/shared/market-data-provider";

export interface BarsResponse {
  bars: CompactBar[];
  noData: boolean;
}

interface PendingRequest {
  resolve: (res: BarsResponse) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class WsChartTransport {
  private static instance: WsChartTransport | null = null;

  private ws: WebSocket | null = null;
  private isConnecting = false;
  private connectPromise: Promise<void> | null = null;
  private reqCounter = 0;
  private readonly pending = new Map<string, PendingRequest>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  static getInstance(): WsChartTransport {
    if (!WsChartTransport.instance) {
      WsChartTransport.instance = new WsChartTransport();
    }
    return WsChartTransport.instance;
  }

  private getWsUrl(): string {
    if (typeof window === "undefined") return "ws://localhost:5175/feed";
    const loc = window.location;
    const proto = loc.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${loc.host}/feed`;
  }

  connect(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }
    if (this.connectPromise) {
      return this.connectPromise;
    }

    this.isConnecting = true;
    this.connectPromise = new Promise<void>((resolve, reject) => {
      try {
        const url = this.getWsUrl();
        const ws = new WebSocket(url);
        this.ws = ws;

        ws.onopen = () => {
          this.isConnecting = false;
          this.connectPromise = null;
          resolve();
        };

        ws.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            this.handleMessage(data);
          } catch (err) {
            console.warn("[WsChartTransport] failed to parse message:", err);
          }
        };

        ws.onerror = (err) => {
          console.warn("[WsChartTransport] socket error:", err);
          if (this.isConnecting) {
            this.isConnecting = false;
            this.connectPromise = null;
            reject(new Error("WebSocket connection failed"));
          }
        };

        ws.onclose = () => {
          this.ws = null;
          this.isConnecting = false;
          this.connectPromise = null;

          for (const [key, req] of this.pending) {
            clearTimeout(req.timer);
            req.reject(new Error("WebSocket closed while awaiting response"));
            this.pending.delete(key);
          }

          this.scheduleReconnect();
        };
      } catch (err) {
        this.isConnecting = false;
        this.connectPromise = null;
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
    }, 2000);
  }

  async getBars(
    symbol: string,
    tf: string,
    toSec: number,
    count?: number,
  ): Promise<BarsResponse> {
    await this.connect();

    // Key pending request by symbol + tf
    const key = `${symbol}:${tf}`;

    return new Promise<BarsResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(key);
        reject(new Error(`Timeout awaiting bars for ${key}`));
      }, 10000);

      this.pending.set(key, { resolve, reject, timer });

      const msg = {
        type: "get_bars",
        symbol,
        tf,
        to: toSec,
        count,
      };

      try {
        this.ws?.send(JSON.stringify(msg));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(key);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  private handleMessage(data: any): void {
    if (!data || typeof data !== "object") return;

    if (data.type === "bars" && data.symbol && data.tf) {
      const key = `${data.symbol}:${data.tf}`;
      const req = this.pending.get(key);
      if (req) {
        clearTimeout(req.timer);
        this.pending.delete(key);
        req.resolve({
          bars: Array.isArray(data.bars) ? data.bars : [],
          noData: Boolean(data.noData),
        });
      }
    }
  }
}
