/**
 * Client WebSocket transport for /feed.
 * Handles auto-reconnect, message queueing, promise-based getBars requests,
 * and live streaming subscriptions for candles and DOM order book depth.
 * Zero non-null assertions (!).
 */
import type { CompactBar } from "../../server/shared/market-data-provider";
import type {
  DomUpdateMsg,
  QuoteUpdateMsg,
  FeedConnectionStatus,
  FeedStatusServerMsg,
  FeedDebugEvent,
  FeedDebugLevel,
  FeedDebugStage,
  FeedDebugServerMsg,
  FeedDebugHistoryServerMsg,
} from "../../server/feed/feed-protocol";

export type {
  DomUpdateMsg,
  DomDepthLevel,
  QuoteUpdateMsg,
  FeedConnectionStatus,
  FeedStatusServerMsg,
  FeedDebugEvent,
  FeedDebugLevel,
  FeedDebugStage,
  FeedDebugServerMsg,
  FeedDebugHistoryServerMsg,
} from "../../server/feed/feed-protocol";

export interface FeedStatusState {
  status: FeedConnectionStatus;
  message?: string;
  hasReceivedUpdate: boolean;
  lastUpdateTs?: number;
}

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

  // Connection and live data status state
  private feedStatusState: FeedStatusState = {
    status: "connecting",
    hasReceivedUpdate: false,
  };
  private readonly feedStatusListeners = new Set<(state: FeedStatusState) => void>();

  // Active subscriptions: "${symbol}:${tf}" -> Set of callbacks
  private readonly barSubscribers = new Map<string, Set<(bar: CompactBar) => void>>();
  // Active DOM subscriptions: symbol -> Set of callbacks
  private readonly domSubscribers = new Map<string, Set<(data: DomUpdateMsg) => void>>();
  // Active Quote subscriptions: symbol -> Set of callbacks
  private readonly quoteSubscribers = new Map<string, Set<(data: QuoteUpdateMsg) => void>>();

  // Feed Diagnostics & Debug Telemetry
  private debugEnabled = false;
  private readonly debugSubscribers = new Set<(event: FeedDebugEvent) => void>();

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

          // Re-subscribe all active bar subscriptions on reconnect
          for (const key of this.barSubscribers.keys()) {
            const parts = key.split(":");
            const sym = parts.slice(0, 2).join(":");
            const tf = parts[2] ?? "";
            if (sym && tf) {
              try {
                this.ws?.send(JSON.stringify({ type: "sub_bars", symbol: sym, tf }));
              } catch {}
            }
          }

          // Re-subscribe all active DOM subscriptions on reconnect
          for (const sym of this.domSubscribers.keys()) {
            try {
              this.ws?.send(JSON.stringify({ type: "sub_dom", symbol: sym }));
            } catch {}
          }

          // Re-subscribe all active Quote subscriptions on reconnect
          if (this.quoteSubscribers.size > 0) {
            const symbols = Array.from(this.quoteSubscribers.keys());
            try {
              this.ws?.send(JSON.stringify({ type: "sub_quotes", symbols }));
            } catch {}
          }

          // Re-subscribe debug events if enabled
          if (this.debugEnabled) {
            try {
              this.ws?.send(JSON.stringify({ type: "sub_debug" }));
            } catch {}
          }

          this.feedStatusState = {
            ...this.feedStatusState,
            status: "connecting",
            message: "Connected to gateway, awaiting feed status...",
          };
          this.notifyFeedStatus();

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
          this.feedStatusState = {
            ...this.feedStatusState,
            status: "error",
            message: "Gateway connection error",
          };
          this.notifyFeedStatus();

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

          this.feedStatusState = {
            ...this.feedStatusState,
            status: "disconnected",
            message: "Disconnected from server — reconnecting...",
          };
          this.notifyFeedStatus();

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

    const reqId = ++this.reqCounter;
    const reqKey = String(reqId);
    const fallbackKey = `${symbol}:${tf}`;

    return new Promise<BarsResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(reqKey);
        this.pending.delete(fallbackKey);
        reject(
          new Error(
            `Timeout awaiting bars for ${symbol}:${tf} (reqId=${reqId})`,
          ),
        );
      }, 10000);

      const pendingReq: PendingRequest = { resolve, reject, timer };
      this.pending.set(reqKey, pendingReq);
      if (!this.pending.has(fallbackKey)) {
        this.pending.set(fallbackKey, pendingReq);
      }

      const msg = {
        type: "get_bars",
        reqId,
        symbol,
        tf,
        to: toSec,
        count,
      };

      try {
        this.ws?.send(JSON.stringify(msg));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(reqKey);
        this.pending.delete(fallbackKey);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  /**
   * Subscribe to realtime candle updates for a symbol & timeframe.
   * Returns an unsubscription callback.
   */
  subscribeBars(
    symbol: string,
    tf: string,
    onBar: (bar: CompactBar) => void,
  ): () => void {
    const subKey = `${symbol}:${tf}`;
    let set = this.barSubscribers.get(subKey);
    const isFirst = !set || set.size === 0;
    if (!set) {
      set = new Set();
      this.barSubscribers.set(subKey, set);
    }
    set.add(onBar);

    if (isFirst) {
      void this.connect().then(() => {
        try {
          this.ws?.send(JSON.stringify({ type: "sub_bars", symbol, tf }));
        } catch {}
      });
    }

    return () => {
      const subs = this.barSubscribers.get(subKey);
      if (!subs) return;
      subs.delete(onBar);
      if (subs.size === 0) {
        this.barSubscribers.delete(subKey);
        if (this.ws?.readyState === WebSocket.OPEN) {
          try {
            this.ws.send(JSON.stringify({ type: "unsub_bars", symbol, tf }));
          } catch {}
        }
      }
    };
  }

  /**
   * Subscribe to realtime DOM order book depth updates for a symbol.
   * Returns an unsubscription callback.
   */
  subscribeDom(
    symbol: string,
    onUpdate: (data: DomUpdateMsg) => void,
  ): () => void {
    let set = this.domSubscribers.get(symbol);
    const isFirst = !set || set.size === 0;
    if (!set) {
      set = new Set();
      this.domSubscribers.set(symbol, set);
    }
    set.add(onUpdate);

    if (isFirst) {
      void this.connect().then(() => {
        try {
          this.ws?.send(JSON.stringify({ type: "sub_dom", symbol }));
        } catch {}
      });
    }

    return () => {
      const subs = this.domSubscribers.get(symbol);
      if (!subs) return;
      subs.delete(onUpdate);
      if (subs.size === 0) {
        this.domSubscribers.delete(symbol);
        if (this.ws?.readyState === WebSocket.OPEN) {
          try {
            this.ws.send(JSON.stringify({ type: "unsub_dom", symbol }));
          } catch {}
        }
      }
    };
  }

  /**
   * Subscribe to realtime quote updates for a batch of symbols.
   * Dispatches updates to the provided callback whenever new ticks arrive.
   * Returns an unsubscription callback.
   */
  subscribeQuotes(
    symbols: string[],
    onQuote: (quote: QuoteUpdateMsg) => void,
  ): () => void {
    if (symbols.length === 0) return () => {};

    const newlySubbed: string[] = [];
    for (const sym of symbols) {
      let set = this.quoteSubscribers.get(sym);
      const isFirst = !set || set.size === 0;
      if (!set) {
        set = new Set();
        this.quoteSubscribers.set(sym, set);
      }
      set.add(onQuote);
      if (isFirst) newlySubbed.push(sym);
    }

    if (newlySubbed.length > 0) {
      void this.connect().then(() => {
        try {
          this.ws?.send(
            JSON.stringify({ type: "sub_quotes", symbols: newlySubbed }),
          );
        } catch {}
      });
    }

    return () => {
      const toUnsub: string[] = [];
      for (const sym of symbols) {
        const set = this.quoteSubscribers.get(sym);
        if (!set) continue;
        set.delete(onQuote);
        if (set.size === 0) {
          this.quoteSubscribers.delete(sym);
          toUnsub.push(sym);
        }
      }

      if (toUnsub.length > 0 && this.ws?.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(
            JSON.stringify({ type: "unsub_quotes", symbols: toUnsub }),
          );
        } catch {}
      }
    };
  }

  /**
   * Enable or disable debug event streaming for this WebSocket connection.
   */
  setDebugEnabled(enabled: boolean): void {
    this.debugEnabled = enabled;
    if (this.ws?.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ type: "set_debug", enabled }));
      } catch {}
    }
  }

  isDebugEnabled(): boolean {
    return this.debugEnabled;
  }

  /**
   * Subscribe to realtime feed debug telemetry events.
   * Dispatches events emitted by UpstoxFeed and FeedDO.
   */
  subscribeDebug(cb: (event: FeedDebugEvent) => void): () => void {
    this.debugSubscribers.add(cb);
    return () => {
      this.debugSubscribers.delete(cb);
    };
  }

  private handleMessage(data: any): void {
    if (!data || typeof data !== "object") return;

    // ── Feed Debug Event ──
    if (data.type === "feed_debug" && data.event) {
      for (const cb of this.debugSubscribers) {
        try {
          cb(data.event);
        } catch (err) {
          console.warn("[WsChartTransport] debug subscriber error:", err);
        }
      }
      return;
    }

    // ── Feed Debug History Replay ──
    if (data.type === "feed_debug_history" && Array.isArray(data.events)) {
      for (const event of data.events) {
        for (const cb of this.debugSubscribers) {
          try {
            cb(event);
          } catch (err) {
            console.warn("[WsChartTransport] debug subscriber error:", err);
          }
        }
      }
      return;
    }

    // ── 0. Feed Connection Status Message ──
    if (data.type === "feed_status") {
      this.feedStatusState = {
        status: data.status,
        message: data.message,
        hasReceivedUpdate: Boolean(data.hasData || data.status === "connected" || this.feedStatusState.hasReceivedUpdate),
        lastUpdateTs: this.feedStatusState.lastUpdateTs || Date.now(),
      };
      this.notifyFeedStatus();
      return;
    }

    // ── 1. Historical Bars Response ──
    if (data.type === "bars") {
      let req: PendingRequest | undefined;
      let matchedKey: string | undefined;

      if (data.reqId != null) {
        const reqKey = String(data.reqId);
        req = this.pending.get(reqKey);
        if (req) matchedKey = reqKey;
      }

      if (!req && data.symbol && data.tf) {
        const fallbackKey = `${data.symbol}:${data.tf}`;
        req = this.pending.get(fallbackKey);
        if (req) matchedKey = fallbackKey;
      }

      if (req) {
        clearTimeout(req.timer);
        if (matchedKey) this.pending.delete(matchedKey);
        if (data.reqId != null) this.pending.delete(String(data.reqId));
        if (data.symbol && data.tf) {
          this.pending.delete(`${data.symbol}:${data.tf}`);
        }

        req.resolve({
          bars: Array.isArray(data.bars) ? data.bars : [],
          noData: Boolean(data.noData),
        });
      }
      return;
    }

    // ── 2. Realtime Bar Update ──
    if (data.type === "bar_update" && data.symbol && data.tf && Array.isArray(data.bar)) {
      this.markDataReceived();
      const subKey = `${data.symbol}:${data.tf}`;
      const subs = this.barSubscribers.get(subKey);
      if (subs && subs.size > 0) {
        for (const cb of subs) {
          try {
            cb(data.bar);
          } catch (err) {
            console.warn("[WsChartTransport] bar listener error:", err);
          }
        }
      }
      return;
    }

    // ── 3. Realtime DOM Update ──
    if (data.type === "dom_update" && data.symbol) {
      this.markDataReceived();
      const subs = this.domSubscribers.get(data.symbol);
      if (subs && subs.size > 0) {
        for (const cb of subs) {
          try {
            cb(data as DomUpdateMsg);
          } catch (err) {
            console.warn("[WsChartTransport] dom listener error:", err);
          }
        }
      }
      return;
    }

    // ── 4. Realtime Quote Update ──
    if (data.type === "quote_update" && data.symbol) {
      this.markDataReceived();
      const subs = this.quoteSubscribers.get(data.symbol);
      if (subs && subs.size > 0) {
        for (const cb of subs) {
          try {
            cb(data as QuoteUpdateMsg);
          } catch (err) {
            console.warn("[WsChartTransport] quote listener error:", err);
          }
        }
      }
      return;
    }
  }

  reconnectFeed(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ type: "reconnect_feed" }));
      } catch {}
    } else {
      void this.connect();
    }
  }

  getFeedStatus(): FeedStatusState {
    return { ...this.feedStatusState };
  }

  subscribeFeedStatus(cb: (state: FeedStatusState) => void): () => void {
    this.feedStatusListeners.add(cb);
    cb(this.getFeedStatus());
    return () => {
      this.feedStatusListeners.delete(cb);
    };
  }

  private notifyFeedStatus(): void {
    const current = this.getFeedStatus();
    for (const cb of this.feedStatusListeners) {
      try {
        cb(current);
      } catch (err) {
        console.warn("[WsChartTransport] feed status listener error:", err);
      }
    }
  }

  private markDataReceived(): void {
    this.feedStatusState.lastUpdateTs = Date.now();
    if (!this.feedStatusState.hasReceivedUpdate) {
      this.feedStatusState.hasReceivedUpdate = true;
      this.notifyFeedStatus();
    }
  }
}
