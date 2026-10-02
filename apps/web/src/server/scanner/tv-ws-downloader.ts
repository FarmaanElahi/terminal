/**
 * Server-side WebSocket client connecting apps/web to tv-realtime.
 * Streams historical daily bars using the TradingView proxy protocol.
 * Zero non-null assertions (!).
 */

import type { CompactBarInput } from "./types.js";

export const DEFAULT_TV_REALTIME_WS = "wss://tv-realtime.devfarmaan.workers.dev/ws";

interface PendingReq {
  resolve: (bars: CompactBarInput[]) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout> | null;
}

export class TvWsDownloader {
  private ws: WebSocket | null = null;
  private isConnecting = false;
  private connectPromise: Promise<void> | null = null;
  private reqCounter = 0;
  private readonly pending = new Map<string, PendingReq>();

  constructor(private readonly wsUrl: string = DEFAULT_TV_REALTIME_WS) {}

  async connect(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return;
    }

    if (this.connectPromise) {
      return this.connectPromise;
    }

    this.isConnecting = true;

    this.connectPromise = new Promise<void>((resolve, reject) => {
      try {
        const socket = new WebSocket(this.wsUrl);
        this.ws = socket;

        socket.onopen = () => {
          this.isConnecting = false;
          this.connectPromise = null;
          resolve();
        };

        socket.onmessage = (event: MessageEvent) => {
          const raw = typeof event.data === "string" ? event.data : "";
          if (!raw) return;

          try {
            const msg = JSON.parse(raw) as {
              type?: string;
              req_id?: string;
              chart_id?: string;
              bars?: Array<[number, number, number, number, number, number]>;
              message?: string;
            };

            this.handleMessage(msg);
          } catch (err) {
            console.warn("[tv-ws-downloader] message parse error:", err);
          }
        };

        socket.onerror = (err) => {
          this.isConnecting = false;
          this.connectPromise = null;
          console.warn("[tv-ws-downloader] socket error:", err);
          reject(new Error("tv-realtime WebSocket connection failed"));
        };

        socket.onclose = () => {
          this.ws = null;
          this.isConnecting = false;
          this.connectPromise = null;

          for (const [reqId, p] of this.pending) {
            if (p.timer) clearTimeout(p.timer);
            p.reject(new Error("WebSocket closed while awaiting response"));
            this.pending.delete(reqId);
          }
        };
      } catch (err) {
        this.isConnecting = false;
        this.connectPromise = null;
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });

    return this.connectPromise;
  }

  private handleMessage(msg: {
    type?: string;
    req_id?: string;
    chart_id?: string;
    bars?: Array<[number, number, number, number, number, number]>;
    message?: string;
  }): void {
    if (!msg || !msg.req_id) return;
    const req = this.pending.get(msg.req_id);
    if (!req) return;

    if (req.timer) clearTimeout(req.timer);
    this.pending.delete(msg.req_id);

    if (msg.type === "chart_created") {
      const bars: CompactBarInput[] = [];
      if (Array.isArray(msg.bars)) {
        for (const b of msg.bars) {
          if (Array.isArray(b) && b.length >= 6) {
            bars.push({
              t: b[0] ?? 0,
              o: b[1] ?? 0,
              h: b[2] ?? 0,
              l: b[3] ?? 0,
              c: b[4] ?? 0,
              v: b[5] ?? 0,
            });
          }
        }
      }

      // Close chart session upstream to free resources
      if (msg.chart_id) {
        this.send({ type: "close_chart", chart_id: msg.chart_id });
      }

      req.resolve(bars);
    } else if (msg.type === "error") {
      req.reject(new Error(msg.message || "TradingView chart error"));
    }
  }

  async fetchBars(
    symbol: string,
    count = 2200,
    timeoutMs = 20_000,
  ): Promise<CompactBarInput[]> {
    await this.connect();

    const reqId = `scanner-${++this.reqCounter}-${Date.now()}`;

    return new Promise<CompactBarInput[]>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          this.pending.delete(reqId);
          reject(new Error(`Timeout after ${timeoutMs}ms fetching bars for ${symbol}`));
        }, timeoutMs);
      }

      this.pending.set(reqId, { resolve, reject, timer });

      this.send({
        type: "create_chart",
        req_id: reqId,
        symbol,
        resolution: "1D",
        initial_count: count,
      });
    });
  }

  private send(data: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(data));
      } catch (err) {
        console.warn("[tv-ws-downloader] send error:", err);
      }
    }
  }

  close(): void {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}
