export interface TransportBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface GetBarsParams {
  symbol: string;
  resolution: string;
  toSec: number;
  countBack: number;
  firstDataRequest: boolean;
}

export interface BarsResponse {
  bars: TransportBar[];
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
  private messageQueue: string[] = [];
  private reqCounter = 0;
  private readonly pending = new Map<string, PendingRequest>();
  private readonly subscriptions = new Map<string, (bar: TransportBar) => void>();

  static getInstance(): WsChartTransport {
    if (!WsChartTransport.instance) {
      WsChartTransport.instance = new WsChartTransport();
    }
    return WsChartTransport.instance;
  }

  private getWsUrl(): string {
    const configuredUrl =
      (typeof import.meta !== "undefined" &&
        (import.meta.env?.VITE_WS_URL as string | undefined)) ||
      "/ws";

    if (configuredUrl.startsWith("ws://") || configuredUrl.startsWith("wss://")) {
      return configuredUrl;
    }

    if (typeof window !== "undefined" && window.location && window.location.host) {
      const loc = window.location;
      if (loc.protocol !== "file:") {
        const proto = loc.protocol === "https:" ? "wss:" : "ws:";
        const path = configuredUrl.startsWith("/") ? configuredUrl : `/${configuredUrl}`;
        return `${proto}//${loc.host}${path}`;
      }
    }

    return "wss://terminal-market-data.devfarmaan.workers.dev/ws";
  }

  async ensureConnected(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return;
    }
    if (this.connectPromise) {
      return this.connectPromise;
    }

    this.connectPromise = new Promise<void>((resolve, reject) => {
      this.isConnecting = true;
      const url = this.getWsUrl();

      try {
        const ws = new WebSocket(url);
        this.ws = ws;

        ws.onopen = () => {
          this.isConnecting = false;
          this.connectPromise = null;

          // Flush queued messages
          while (this.messageQueue.length > 0) {
            const msg = this.messageQueue.shift();
            if (msg) ws.send(msg);
          }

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

          // Reject any pending requests that were waiting
          for (const [reqId, req] of this.pending) {
            clearTimeout(req.timer);
            req.reject(new Error("WebSocket closed while awaiting response"));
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

  send(msg: unknown): void {
    const raw = JSON.stringify(msg);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(raw);
    } else {
      this.messageQueue.push(raw);
      this.ensureConnected().catch((err) => {
        console.warn("[WsChartTransport] background connect failed:", err);
      });
    }
  }

  async getBars(chartId: string, params: GetBarsParams): Promise<BarsResponse> {
    await this.ensureConnected();

    const reqId = `r_${++this.reqCounter}_${Date.now()}`;

    return new Promise<BarsResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(reqId);
        reject(new Error(`Timeout awaiting bars for reqId ${reqId}`));
      }, 10000);

      this.pending.set(reqId, { resolve, reject, timer });

      this.send({
        type: "chart:get_bars",
        chartId,
        reqId,
        symbol: params.symbol,
        resolution: params.resolution,
        toSec: params.toSec,
        countBack: params.countBack,
        firstDataRequest: params.firstDataRequest,
      });
    });
  }

  subscribeBars(
    chartId: string,
    symbol: string,
    resolution: string,
    onRealtimeBar: (bar: TransportBar) => void,
  ): void {
    this.subscriptions.set(chartId, onRealtimeBar);
    this.send({
      type: "chart:subscribe",
      chartId,
      symbol,
      resolution,
    });
  }

  unsubscribeBars(chartId: string): void {
    this.subscriptions.delete(chartId);
    this.send({
      type: "chart:unsubscribe",
      chartId,
    });
  }

  closeChart(chartId: string): void {
    this.subscriptions.delete(chartId);
    this.send({
      type: "chart:close",
      chartId,
    });
  }

  private handleMessage(data: any): void {
    if (!data || typeof data !== "object") return;
    const { type, chartId, reqId } = data;

    if (type === "chart:bars_result" && reqId) {
      const req = this.pending.get(reqId);
      if (req) {
        clearTimeout(req.timer);
        this.pending.delete(reqId);
        req.resolve({
          bars: Array.isArray(data.bars) ? data.bars : [],
          noData: Boolean(data.noData),
        });
      }
      return;
    }

    if (type === "chart:error" && reqId) {
      const req = this.pending.get(reqId);
      if (req) {
        clearTimeout(req.timer);
        this.pending.delete(reqId);
        req.reject(new Error(data.error || "Unknown server error"));
      }
      return;
    }

    if (type === "chart:realtime_bar" && chartId) {
      const cb = this.subscriptions.get(chartId);
      if (cb && data.bar) {
        cb(data.bar);
      }
      return;
    }
  }
}
