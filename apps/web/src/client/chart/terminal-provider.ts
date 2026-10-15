/**
 * Terminal Unified Vela DataProvider.
 * Conforms to @luxalgo/vela DataProvider interface.
 * Connects to the global ChartDO WebSocket (/ws/chart) for high-speed
 * streaming (getBars, subscribe) and queries /api/chart/* for catalog and calendar data.
 * Zero broker naming leaks (Upstox/Fyers/IBKR) in client code.
 * Zero non-null assertions (!).
 */

import type { ServerChartMessage } from "../../server/chart/protocol.js";
import type {
  ExchangeCalendarInfo,
  OHLCV,
  SymbolDescriptor,
} from "../../server/chart/providers/types.js";

export interface DataRange {
  from?: number; // Epoch ms
  to?: number;   // Epoch ms
  limit?: number;
  session?: string;
}

export interface TerminalDataProviderOptions {
  wsUrl?: string;
  apiUrl?: string;
  defaultExchange?: string;
}

interface InFlightRequest {
  resolve: (bars: OHLCV[]) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class TerminalDataProvider {
  private readonly wsUrl: string;
  private readonly apiUrl: string;
  private readonly defaultExchange?: string;

  private ws: WebSocket | null = null;
  private isConnecting = false;
  private shouldReconnect = true;
  private reconnectDelay = 1000;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  /** Map of req_id -> in-flight promise handlers */
  private readonly inFlight = new Map<string, InFlightRequest>();

  /** Map of request key -> in-flight promise to coalesce duplicate calls */
  private readonly inFlightByKey = new Map<string, Promise<OHLCV[]>>();

  /** Map of channel key (`${ticker}:${timeframe}`) -> Set of onBar callbacks */
  private readonly subscriptions = new Map<string, Set<(bar: OHLCV) => void>>();

  /** Cached symbol catalog */
  private cachedSymbols: SymbolDescriptor[] | null = null;
  private symbolsPromise: Promise<SymbolDescriptor[]> | null = null;

  /** Cached exchange calendars */
  private cachedCalendars: ExchangeCalendarInfo[] | null = null;
  private calendarsPromise: Promise<ExchangeCalendarInfo[]> | null = null;

  /** Pending send callbacks to flush when socket opens */
  private readonly pendingSends: Array<() => void> = [];

  constructor(opts?: TerminalDataProviderOptions) {
    this.defaultExchange = opts?.defaultExchange;

    if (opts?.wsUrl) {
      this.wsUrl = opts.wsUrl;
    } else if (typeof window !== "undefined") {
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      this.wsUrl = `${proto}//${window.location.host}/ws/chart`;
    } else {
      this.wsUrl = "ws://localhost:5173/ws/chart";
    }

    if (opts?.apiUrl) {
      this.apiUrl = opts.apiUrl.replace(/\/$/, "");
    } else if (typeof window !== "undefined") {
      this.apiUrl = window.location.origin;
    } else {
      this.apiUrl = "http://localhost:5173";
    }

    // Auto-connect if in browser environment
    if (typeof window !== "undefined") {
      this.connect();
    }
  }

  private resolveTicker(ticker: string): string {
    if (ticker.includes(":") || !this.defaultExchange) {
      return ticker;
    }
    return `${this.defaultExchange}:${ticker}`;
  }

  // ─── WebSocket Connection Management ───────────────────────────────────────

  connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.isConnecting = true;
    this.shouldReconnect = true;

    try {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        this.isConnecting = false;
        this.reconnectDelay = 1000;

        // Flush any queued requests that arrived while connecting
        while (this.pendingSends.length > 0) {
          const fn = this.pendingSends.shift();
          try {
            fn?.();
          } catch (err) {
            console.warn("[TerminalDataProvider] pending send error:", err);
          }
        }

        // Re-subscribe all active channels upon reconnect
        this.resubscribeAll();
      };

      ws.onmessage = (event: MessageEvent) => {
        this.handleMessage(event.data);
      };

      ws.onclose = () => {
        this.ws = null;
        this.isConnecting = false;
        if (this.shouldReconnect) {
          this.scheduleReconnect();
        }
      };

      ws.onerror = (err) => {
        console.warn("[TerminalDataProvider] WebSocket error:", err);
      };
    } catch (err) {
      this.isConnecting = false;
      if (this.shouldReconnect) {
        this.scheduleReconnect();
      }
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, this.reconnectDelay);
    this.reconnectDelay = Math.min(this.reconnectDelay * 1.5, 30_000);
  }

  private handleMessage(raw: unknown): void {
    if (typeof raw !== "string") return;

    let msg: ServerChartMessage;
    try {
      msg = JSON.parse(raw) as ServerChartMessage;
    } catch {
      return;
    }

    if (!msg || typeof msg.type !== "string") return;

    switch (msg.type) {
      case "bars": {
        const firstBar = msg.bars?.[0];
        const lastBar = msg.bars && msg.bars.length > 0 ? msg.bars[msg.bars.length - 1] : undefined;
        console.log("[TerminalDataProvider:getBars] Response received:", {
          req_id: msg.req_id,
          ticker: msg.ticker,
          timeframe: msg.timeframe,
          count: msg.bars?.length,
          firstTime: firstBar ? new Date(firstBar.time).toISOString() : null,
          lastTime: lastBar ? new Date(lastBar.time).toISOString() : null,
        });
        const handler = this.inFlight.get(msg.req_id);
        if (handler) {
          clearTimeout(handler.timer);
          this.inFlight.delete(msg.req_id);
          handler.resolve(Array.from(msg.bars));
        }
        break;
      }

      case "bar_update": {
        const key = `${msg.ticker}:${msg.timeframe}`;
        const subs = this.subscriptions.get(key);
        if (subs) {
          for (const callback of subs) {
            try {
              callback(msg.bar);
            } catch (err) {
              console.warn("[TerminalDataProvider] onBar callback error:", err);
            }
          }
        }
        break;
      }

      case "error": {
        if (msg.req_id) {
          const handler = this.inFlight.get(msg.req_id);
          if (handler) {
            clearTimeout(handler.timer);
            this.inFlight.delete(msg.req_id);
            handler.reject(new Error(msg.message));
          }
        } else {
          console.warn("[TerminalDataProvider] Server error:", msg.message);
        }
        break;
      }

      default:
        break;
    }
  }

  private send(payload: Record<string, unknown>): boolean {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }

  private resubscribeAll(): void {
    for (const key of this.subscriptions.keys()) {
      const colonIndex = key.lastIndexOf(":");
      if (colonIndex > 0) {
        const ticker = key.slice(0, colonIndex);
        const timeframe = key.slice(colonIndex + 1);
        this.send({ type: "subscribe", ticker, timeframe });
      }
    }
  }

  // ─── Vela DataProvider API ─────────────────────────────────────────────────

  /**
   * Fetches historical bars for symbol and timeframe over WebSocket.
   * Coalesces identical concurrent in-flight requests to eliminate duplicate socket messages.
   */
  async getBars(ticker: string, timeframe: string, range?: DataRange): Promise<OHLCV[]> {
    this.connect();
    const resolvedTicker = this.resolveTicker(ticker);
    console.log("[TerminalDataProvider:getBars] Called with:", { ticker: resolvedTicker, timeframe, range });
    const key = `${resolvedTicker}:${timeframe}:${range?.from ?? ""}:${range?.to ?? ""}:${range?.limit ?? ""}`;

    const existing = this.inFlightByKey.get(key);
    if (existing) {
      return existing;
    }

    const promise = this.doGetBars(resolvedTicker, timeframe, range).finally(() => {
      this.inFlightByKey.delete(key);
    });

    this.inFlightByKey.set(key, promise);
    return promise;
  }

  private doGetBars(resolvedTicker: string, timeframe: string, range?: DataRange): Promise<OHLCV[]> {
    return new Promise<OHLCV[]>((resolve, reject) => {
      const reqId = `req_${Math.random().toString(36).slice(2)}_${Date.now()}`;

      const timer = setTimeout(() => {
        this.inFlight.delete(reqId);
        reject(new Error(`getBars timed out for ${resolvedTicker} (${timeframe})`));
      }, 30_000);

      this.inFlight.set(reqId, { resolve, reject, timer });

      const payload = {
        type: "get_bars",
        req_id: reqId,
        ticker: resolvedTicker,
        timeframe,
        range,
      };

      if (!this.send(payload)) {
        this.pendingSends.push(() => {
          this.send(payload);
        });
      }
    });
  }

  /**
   * Subscribes to live real-time bar updates for symbol and timeframe.
   * Calls `onBar` with forming candles.
   * Returns an unsubscribe function.
   */
  subscribe(
    ticker: string,
    timeframe: string,
    onBar: (bar: OHLCV) => void,
  ): () => void {
    this.connect();
    const resolvedTicker = this.resolveTicker(ticker);

    const key = `${resolvedTicker}:${timeframe}`;
    let subs = this.subscriptions.get(key);

    if (!subs) {
      subs = new Set();
      this.subscriptions.set(key, subs);
      this.send({ type: "subscribe", ticker: resolvedTicker, timeframe });
    }

    subs.add(onBar);

    return () => {
      const current = this.subscriptions.get(key);
      if (current) {
        current.delete(onBar);
        if (current.size === 0) {
          this.subscriptions.delete(key);
          this.send({ type: "unsubscribe", ticker: resolvedTicker, timeframe });
        }
      }
    };
  }

  /**
   * Lists symbols available for autocomplete / search via GET /api/chart/symbols.
   */
  async listSymbols(): Promise<SymbolDescriptor[]> {
    if (this.cachedSymbols) return this.cachedSymbols;
    if (this.symbolsPromise) return this.symbolsPromise;

    this.symbolsPromise = (async () => {
      try {
        const resp = await fetch(`${this.apiUrl}/api/chart/symbols`);
        if (!resp.ok) {
          throw new Error(`Failed to fetch symbols: HTTP ${resp.status}`);
        }
        const data = (await resp.json()) as SymbolDescriptor[];
        this.cachedSymbols = Array.isArray(data) ? data : [];
        return this.cachedSymbols;
      } catch (err) {
        console.warn("[TerminalDataProvider] listSymbols error:", err);
        return [];
      } finally {
        this.symbolsPromise = null;
      }
    })();

    return this.symbolsPromise;
  }

  /**
   * Returns provider capabilities and metadata for Vela integration.
   */
  info(): {
    name: string;
    displayName: string;
    supportedTimeframes: readonly string[];
    capabilities: {
      enumerate: boolean;
      stream: boolean;
      symbolInfo: boolean;
    };
  } {
    return {
      name: "terminal",
      displayName: "Terminal Unified",
      supportedTimeframes: [
        "1", "2", "3", "5", "10", "15", "30", "60", "120", "240", "300",
        "1m", "2m", "3m", "5m", "10m", "15m", "30m", "1h", "2h", "4h", "5h",
        "1D", "D", "1W", "W", "1M", "M"
      ],
      capabilities: {
        enumerate: true,
        stream: true,
        symbolInfo: false,
      },
    };
  }

  /**
   * Returns trading session calendar windows for the ticker's exchange via GET /api/chart/calendar.
   */
  async getCalendar(
    ticker: string,
    range: { from: number; to: number; session?: string } | [number, number],
  ): Promise<ReadonlyArray<readonly [number, number]>> {
    const calendars = await this.fetchCalendars();
    const resolvedTicker = this.resolveTicker(ticker);
    const colonIndex = resolvedTicker.indexOf(":");
    const exchange = colonIndex > 0 ? resolvedTicker.slice(0, colonIndex).toUpperCase() : "NSE";

    const exchCal = calendars.find((c) => c.exchange === exchange) || calendars[0];
    if (!exchCal) return [];

    const fromMs = Array.isArray(range) ? range[0] : range.from;
    const toMs = Array.isArray(range) ? range[1] : range.to;

    // If precomputed windows are provided, filter within range
    if (Array.isArray(exchCal.tradingWindows) && exchCal.tradingWindows.length > 0) {
      return exchCal.tradingWindows.filter(([openMs, closeMs]) => closeMs >= fromMs && openMs <= toMs);
    }

    // Otherwise compute trading windows using the session timings and holidays
    return this.computeTradingWindows(exchCal, fromMs, toMs);
  }

  private async fetchCalendars(): Promise<ExchangeCalendarInfo[]> {
    if (this.cachedCalendars) return this.cachedCalendars;
    if (this.calendarsPromise) return this.calendarsPromise;

    this.calendarsPromise = (async () => {
      try {
        const resp = await fetch(`${this.apiUrl}/api/chart/calendar`);
        if (!resp.ok) {
          throw new Error(`Failed to fetch calendars: HTTP ${resp.status}`);
        }
        const data = (await resp.json()) as ExchangeCalendarInfo[];
        this.cachedCalendars = Array.isArray(data) ? data : [];
        return this.cachedCalendars;
      } catch (err) {
        console.warn("[TerminalDataProvider] getCalendar error:", err);
        return [];
      } finally {
        this.calendarsPromise = null;
      }
    })();

    return this.calendarsPromise;
  }

  private computeTradingWindows(
    cal: ExchangeCalendarInfo,
    fromMs: number,
    toMs: number,
  ): ReadonlyArray<readonly [number, number]> {
    const windows: Array<readonly [number, number]> = [];
    const holidaySet = new Set(cal.holidays.map((h) => h.date));

    const cur = new Date(fromMs);
    const end = new Date(toMs);

    // Normalize cur to start of day UTC
    cur.setUTCHours(0, 0, 0, 0);

    const isCrypto = cal.exchange === "BINANCE" || cal.exchange === "CRYPTO";
    const openHourStr = String(cal.session.openHour).padStart(2, "0");
    const openMinuteStr = String(cal.session.openMinute).padStart(2, "0");
    const closeHourStr = String(cal.session.closeHour).padStart(2, "0");
    const closeMinuteStr = String(cal.session.closeMinute).padStart(2, "0");

    while (cur.getTime() <= end.getTime()) {
      const dayOfWeek = cur.getUTCDay();
      const dateStr = cur.toISOString().slice(0, 10);

      // Skip weekends (unless 24/7 like Crypto) and known holidays
      const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

      if ((isCrypto || !isWeekend) && !holidaySet.has(dateStr)) {
        if (isCrypto) {
          const openMs = cur.getTime();
          const closeMs = cur.getTime() + 86_400_000;
          windows.push([openMs, closeMs]);
        } else {
          // Indian exchanges (NSE/BSE) operate in Asia/Kolkata (+05:30)
          const openMs = new Date(`${dateStr}T${openHourStr}:${openMinuteStr}:00+05:30`).getTime();
          const closeMs = new Date(`${dateStr}T${closeHourStr}:${closeMinuteStr}:00+05:30`).getTime();
          windows.push([openMs, closeMs]);
        }
      }

      cur.setUTCDate(cur.getUTCDate() + 1);
    }

    return windows;
  }

  dispose(): void {
    this.shouldReconnect = false;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    for (const req of this.inFlight.values()) {
      clearTimeout(req.timer);
      req.reject(new Error("DataProvider disposed"));
    }
    this.inFlight.clear();
    this.subscriptions.clear();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
