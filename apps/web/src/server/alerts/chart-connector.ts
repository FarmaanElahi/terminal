/**
 * ChartConnector — DO-to-DO WebSocket manager between AlertsDO and ChartDO.
 * Streams real-time bar_updates from ChartDO into AlertsDO for active channels.
 * Zero non-null assertions (!).
 */

import type { Env } from "../env.js";
import type { OHLCV } from "../chart/providers/types.js";

export type BarCallback = (ticker: string, timeframe: string, bar: OHLCV) => void;

export interface ChartConnectorStub {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export class ChartConnector {
  private ws: WebSocket | null = null;
  private activeSubscriptions = new Set<string>(); // channel keys: `${ticker}:${timeframe}`
  private onBarCallback: BarCallback | null = null;
  private isConnected = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly env: Env,
    private readonly chartStub?: ChartConnectorStub,
  ) {}

  setBarCallback(cb: BarCallback): void {
    this.onBarCallback = cb;
  }

  private parseChannel(channel: string): { ticker: string; timeframe: string } {
    const lastColon = channel.lastIndexOf(":");
    if (lastColon > 0) {
      return {
        ticker: channel.slice(0, lastColon),
        timeframe: channel.slice(lastColon + 1),
      };
    }
    return {
      ticker: channel,
      timeframe: "1D",
    };
  }

  /**
   * Synchronizes subscribed channels (ticker:timeframe) with ChartDO.
   * Connects if not already connected and sends subscribe/unsubscribe deltas.
   */
  async syncSubscriptions(channels: Set<string>): Promise<void> {
    this.isConnected = true;

    if (channels.size === 0) {
      this.disconnectAll();
      return;
    }

    const toAdd: string[] = [];
    for (const c of channels) {
      if (!this.activeSubscriptions.has(c)) {
        toAdd.push(c);
      }
    }

    const toRemove: string[] = [];
    for (const c of this.activeSubscriptions) {
      if (!channels.has(c)) {
        toRemove.push(c);
      }
    }

    const isNewConnection = !this.ws || this.ws.readyState !== 1;
    let ws = this.ws;
    if (isNewConnection) {
      ws = await this.connect();
    }

    if (ws && ws.readyState === 1) {
      const toSubscribe = isNewConnection ? Array.from(channels) : toAdd;
      for (const c of toSubscribe) {
        const { ticker, timeframe } = this.parseChannel(c);
        ws.send(JSON.stringify({ type: "subscribe", ticker, timeframe }));
      }
      if (!isNewConnection) {
        for (const c of toRemove) {
          const { ticker, timeframe } = this.parseChannel(c);
          ws.send(JSON.stringify({ type: "unsubscribe", ticker, timeframe }));
        }
      }
      this.activeSubscriptions = new Set(channels);
    }
  }

  private async connect(): Promise<WebSocket | null> {
    try {
      const stub =
        this.chartStub ??
        this.env.CHART_DO.get(this.env.CHART_DO.idFromName("global"));

      const res = await stub.fetch("http://chart-do/api/chart/ws", {
        headers: { Upgrade: "websocket" },
      });

      const ws = res.webSocket;
      if (!ws) {
        console.error("[ChartConnector] Failed to get WebSocket from ChartDO");
        return null;
      }

      ws.accept();
      this.ws = ws;

      ws.addEventListener("message", (event) => {
        try {
          const raw = typeof event.data === "string" ? JSON.parse(event.data) : null;
          if (
            raw &&
            typeof raw === "object" &&
            raw.type === "bar_update" &&
            typeof raw.ticker === "string" &&
            typeof raw.timeframe === "string" &&
            raw.bar &&
            typeof raw.bar === "object"
          ) {
            this.onBarCallback?.(raw.ticker, raw.timeframe, raw.bar as OHLCV);
          }
        } catch (err) {
          console.error("[ChartConnector] Error parsing bar update message:", err);
        }
      });

      ws.addEventListener("close", () => {
        this.ws = null;
        if (this.isConnected && this.activeSubscriptions.size > 0) {
          this.scheduleReconnect();
        }
      });

      ws.addEventListener("error", (err) => {
        console.error("[ChartConnector] Socket error with ChartDO:", err);
      });

      return ws;
    } catch (err) {
      console.error("[ChartConnector] Failed to connect to ChartDO:", err);
      return null;
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.isConnected && this.activeSubscriptions.size > 0) {
        void this.syncSubscriptions(new Set(this.activeSubscriptions));
      }
    }, 1500);
  }

  /**
   * Shuts down DO-to-DO WebSocket connection when AlertsDO hibernates.
   */
  disconnectAll(): void {
    this.isConnected = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, "Hibernating");
      } catch {}
      this.ws = null;
    }
    this.activeSubscriptions.clear();
  }

  getActiveSubscriptions(): ReadonlySet<string> {
    return this.activeSubscriptions;
  }
}
