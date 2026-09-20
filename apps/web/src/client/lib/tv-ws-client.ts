/**
 * TradingView WebSocket Client for apps/web.
 * Connects to the TradingView proxy WebSocket (wss://tv-realtime.devfarmaan.workers.dev/ws)
 * to stream and download historical bars (up to 5,000 candles).
 * Zero non-null assertions (!).
 */

export type Bar = [
  time: number,
  open: number,
  high: number,
  low: number,
  close: number,
  volume: number,
];

export const DEFAULT_TV_WS_URL = "wss://tv-realtime.devfarmaan.workers.dev/ws";
const PING_INTERVAL_MS = 25_000;
const RECONNECT_MIN_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;

export interface GetBarsOptions {
  timeoutMs?: number;
}

interface PendingChart {
  resolve: (res: { chartId: string; bars: Bar[] }) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout> | null;
}

export class TvWsClient {
  private static instance: TvWsClient | null = null;

  private ws: WebSocket | null = null;
  private isConnecting = false;
  private connectPromise: Promise<void> | null = null;
  private reqCounter = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pendingCharts = new Map<string, PendingChart>();
  private closedExplicitly = false;

  private constructor(private url: string = DEFAULT_TV_WS_URL) {}

  static getInstance(): TvWsClient {
    if (!TvWsClient.instance) {
      TvWsClient.instance = new TvWsClient();
    }
    return TvWsClient.instance;
  }

  setUrl(newUrl: string): void {
    if (this.url === newUrl) return;
    this.url = newUrl;
    this.reconnect();
  }

  reconnect(): void {
    this.cleanupSocket();
    void this.connect().catch(() => {});
  }

  connect(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }

    if (this.connectPromise) {
      return this.connectPromise;
    }

    this.isConnecting = true;
    this.closedExplicitly = false;

    this.connectPromise = new Promise<void>((resolve, reject) => {
      try {
        const socket = new WebSocket(this.url);
        this.ws = socket;

        socket.onopen = () => {
          this.isConnecting = false;
          this.connectPromise = null;
          this.reconnectAttempts = 0;
          this.startHeartbeat();
          resolve();
        };

        socket.onmessage = (event: MessageEvent) => {
          try {
            const raw = typeof event.data === "string" ? event.data : "";
            if (!raw) return;
            const msg = JSON.parse(raw) as {
              type?: string;
              req_id?: string;
              chart_id?: string;
              bars?: Bar[];
              message?: string;
            };
            this.handleMessage(msg);
          } catch (err) {
            console.warn("[TvWsClient] failed to parse message:", err);
          }
        };

        socket.onerror = (err) => {
          console.warn("[TvWsClient] socket error:", err);
          if (this.isConnecting) {
            this.isConnecting = false;
            this.connectPromise = null;
            reject(new Error("TradingView WebSocket connection failed"));
          }
        };

        socket.onclose = () => {
          this.stopHeartbeat();
          this.ws = null;
          this.isConnecting = false;
          this.connectPromise = null;

          // Reject any pending requests if socket died
          for (const [reqId, pending] of this.pendingCharts) {
            if (pending.timer) clearTimeout(pending.timer);
            pending.reject(new Error("WebSocket closed while awaiting response"));
            this.pendingCharts.delete(reqId);
          }

          if (!this.closedExplicitly) {
            this.scheduleReconnect();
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
    bars?: Bar[];
    message?: string;
  }): void {
    if (!msg || !msg.type) return;

    if (msg.type === "chart_created" && msg.req_id) {
      const pending = this.pendingCharts.get(msg.req_id);
      if (pending) {
        if (pending.timer) clearTimeout(pending.timer);
        this.pendingCharts.delete(msg.req_id);
        const chartId = msg.chart_id ?? "";
        const bars = Array.isArray(msg.bars) ? msg.bars : [];
        pending.resolve({ chartId, bars });
      }
    } else if (msg.type === "error" && msg.req_id) {
      const pending = this.pendingCharts.get(msg.req_id);
      if (pending) {
        if (pending.timer) clearTimeout(pending.timer);
        this.pendingCharts.delete(msg.req_id);
        pending.reject(new Error(msg.message || "TradingView chart error"));
      }
    }
  }

  async getBars(
    symbol: string,
    resolution: string = "1D",
    count: number = 5_000,
    opts: GetBarsOptions = {},
  ): Promise<{ chartId: string; bars: Bar[] }> {
    await this.connect();

    const reqId = `bars-${++this.reqCounter}-${Date.now()}`;
    const timeoutMs = opts.timeoutMs ?? 30_000;

    return new Promise<{ chartId: string; bars: Bar[] }>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          this.pendingCharts.delete(reqId);
          reject(new Error(`Timeout after ${timeoutMs}ms fetching bars for ${symbol}`));
        }, timeoutMs);
      }

      this.pendingCharts.set(reqId, { resolve, reject, timer });

      this.send({
        type: "create_chart",
        req_id: reqId,
        symbol,
        resolution,
        initial_count: count,
      });
    });
  }

  closeChart(chartId: string): void {
    if (!chartId) return;
    this.send({
      type: "close_chart",
      chart_id: chartId,
    });
  }

  private send(data: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(data));
      } catch (err) {
        console.warn("[TvWsClient] send error:", err);
      }
    }
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.pingTimer = setInterval(() => {
      this.send({ type: "ping" });
    }, PING_INTERVAL_MS);
  }

  private stopHeartbeat(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    const delay = Math.min(
      RECONNECT_MAX_MS,
      RECONNECT_MIN_MS * Math.pow(2, this.reconnectAttempts),
    );
    this.reconnectAttempts++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect().catch(() => {});
    }, delay);
  }

  private cleanupSocket(): void {
    this.stopHeartbeat();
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
    this.isConnecting = false;
    this.connectPromise = null;
  }

  destroy(): void {
    this.closedExplicitly = true;
    this.cleanupSocket();
    for (const pending of this.pendingCharts.values()) {
      if (pending.timer) clearTimeout(pending.timer);
      pending.reject(new Error("TvWsClient destroyed"));
    }
    this.pendingCharts.clear();
  }
}
