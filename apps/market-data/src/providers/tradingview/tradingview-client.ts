/**
 * Native TradingView Upstream Client for Cloudflare Workers.
 *
 * Connects directly to TradingView's WebSocket protocol:
 * wss://data.tradingview.com/socket.io/websocket?from=chart%2F&type=chart
 *
 * Responsibilities:
 *  1. Direct WebSocket connection with TV framing (~m~<len>~m~) and heartbeat echo (~h~).
 *  2. Fetching historical candle bars via ephemeral chart sessions.
 *  3. Live streaming developing candles via continuous 'du' (data update) frames.
 *  4. Exponential backoff auto-reconnect.
 */

import { decode, encode, encodeHeartbeatEcho } from "./tv-framing";
import type { RawBar } from "../market-data-provider";

export type TvConnectionStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "connection_error"
  | "disconnected";

export interface TvStatusEvent {
  type: "market_status";
  provider: "tradingview";
  status: TvConnectionStatus;
  message?: string;
  timestamp: number;
}

export interface TradingViewClientOptions {
  upstreamUrl?: string;
  upstreamOrigin?: string;
  upstreamUserAgent?: string;
  upstreamAuthToken?: string;
  upstreamTimezone?: string;
  onBarUpdate?: (symbol: string, resolution: string, bar: RawBar) => void;
  onStatusChange?: (status: TvStatusEvent) => void;
}

interface PendingBarsRequest {
  resolve: (bars: RawBar[]) => void;
  reject: (err: Error) => void;
  buffer: RawBar[];
  waiting: "symbol_resolved" | "series_completed";
  count: number;
  timer: ReturnType<typeof setTimeout>;
}

interface ActiveTvSession {
  csId: string;
  symbol: string;
  resolution: string;
  seenTimes: Set<number>;
  hasCompletedInitial: boolean;
  isSymbolResolved: boolean;
  queue: Promise<unknown>;
  pending?: PendingBarsRequest;
  isLiveSubscription?: boolean;
}

const DEFAULT_UPSTREAM_URL =
  "wss://data.tradingview.com/socket.io/websocket?from=chart%2F&type=chart";
const DEFAULT_ORIGIN = "https://in.tradingview.com";
const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36";
const DEFAULT_AUTH_TOKEN = "unauthorized_user_token";
const DEFAULT_TIMEZONE = "Asia/Kolkata";

export class TradingViewClient {
  private ws: WebSocket | null = null;
  private currentStatus: TvConnectionStatus = "idle";
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private isStopped = false;
  private readyWaiters: Array<() => void> = [];

  private readonly sessions = new Map<string, ActiveTvSession>(); // csId -> session
  private readonly seriesSessions = new Map<string, string>(); // seriesKey (symbol:resolution) -> csId
  private readonly liveSubscriptions = new Map<string, string>(); // chartKey -> csId
  private nextCsId = 1;

  private readonly upstreamUrl: string;
  private readonly upstreamOrigin: string;
  private readonly upstreamUserAgent: string;
  private readonly upstreamAuthToken: string;
  private readonly upstreamTimezone: string;
  private readonly onBarUpdate?: (symbol: string, resolution: string, bar: RawBar) => void;
  private readonly onStatusChange?: (status: TvStatusEvent) => void;

  constructor(opts?: TradingViewClientOptions) {
    this.upstreamUrl = opts?.upstreamUrl || DEFAULT_UPSTREAM_URL;
    this.upstreamOrigin = opts?.upstreamOrigin || DEFAULT_ORIGIN;
    this.upstreamUserAgent = opts?.upstreamUserAgent || DEFAULT_USER_AGENT;
    this.upstreamAuthToken = opts?.upstreamAuthToken || DEFAULT_AUTH_TOKEN;
    this.upstreamTimezone = opts?.upstreamTimezone || DEFAULT_TIMEZONE;
    this.onBarUpdate = opts?.onBarUpdate;
    this.onStatusChange = opts?.onStatusChange;
  }

  get status(): TvConnectionStatus {
    return this.currentStatus;
  }

  get isReady(): boolean {
    return this.currentStatus === "connected" && !!this.ws;
  }

  connect(): void {
    if (this.isStopped) return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.currentStatus === "connecting" || this.currentStatus === "connected") return;
    this.setStatus("connecting", "Connecting to TradingView upstream...");
    void this.performConnect();
  }

  waitUntilReady(timeoutMs = 10000): Promise<void> {
    if (this.isReady) return Promise.resolve();
    if (this.isStopped) return Promise.reject(new Error("TradingView client stopped"));
    this.connect();

    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.readyWaiters.indexOf(onReady);
        if (idx >= 0) this.readyWaiters.splice(idx, 1);
        reject(new Error("Timeout waiting for TradingView upstream connection"));
      }, timeoutMs);

      const onReady = () => {
        clearTimeout(timer);
        resolve();
      };
      this.readyWaiters.push(onReady);
    });
  }

  private async performConnect(): Promise<void> {
    try {
      const fetchUrl = this.upstreamUrl
        .replace(/^wss:/i, "https:")
        .replace(/^ws:/i, "http:");

      const resp = await fetch(fetchUrl, {
        headers: {
          Upgrade: "websocket",
          Origin: this.upstreamOrigin,
          "User-Agent": this.upstreamUserAgent,
        },
      });

      if (resp.status !== 101 || !resp.webSocket) {
        throw new Error(`Upstream upgrade failed: ${resp.status} ${resp.statusText}`);
      }

      const ws = resp.webSocket;
      ws.accept();
      this.ws = ws;

      ws.addEventListener("message", (ev) => this.handleRawMessage(ev.data));
      ws.addEventListener("close", () => this.handleSocketClose());
      ws.addEventListener("error", () => this.handleSocketClose());

      // Send standard TV handshake
      this.rawSend(
        encode([
          { m: "set_auth_token", p: [this.upstreamAuthToken] },
          { m: "set_locale", p: ["en", "IN"] },
        ]),
      );

      this.setStatus("connected", "TradingView live feed connected");
      this.reconnectAttempt = 0;

      const waiters = this.readyWaiters;
      this.readyWaiters = [];
      for (const fn of waiters) fn();

      // Restore active sessions if any exist
      for (const session of this.sessions.values()) {
        if (session.isLiveSubscription) {
          session.seenTimes.clear();
          session.isSymbolResolved = false;
          session.hasCompletedInitial = false;
          this.sendSessionInit(session.csId, session.symbol, session.resolution, 300);
        }
      }
    } catch (err) {
      console.warn("[TradingViewClient] connect error:", err);
      this.setStatus("connection_error", `Connect failed: ${String(err)}`);
      this.scheduleReconnect();
    }
  }

  private getOrCreateSession(symbol: string, resolution: string): ActiveTvSession {
    const seriesKey = `${symbol}:${resolution}`;
    let csId = this.seriesSessions.get(seriesKey);
    let session = csId ? this.sessions.get(csId) : undefined;
    if (!session) {
      csId = `cs_${this.nextCsId++}`;
      session = {
        csId,
        symbol,
        resolution,
        seenTimes: new Set(),
        hasCompletedInitial: false,
        isSymbolResolved: false,
        queue: Promise.resolve(),
      };
      this.sessions.set(csId, session);
      this.seriesSessions.set(seriesKey, csId);
    }
    return session;
  }

  private enqueue<T>(session: ActiveTvSession, task: () => Promise<T>): Promise<T> {
    if (!session.pending) {
      const promise = task();
      session.queue = promise.then(
        () => {},
        () => {},
      );
      return promise;
    }
    const run = session.queue.then(task, task);
    session.queue = run.then(
      () => {},
      () => {},
    );
    return run;
  }

  /**
   * Fetches historical bars for a given symbol and resolution.
   * If firstDataRequest=true, cleanly closes any existing session and creates a fresh one.
   * If session already completed initial batch, fetches older bars via request_more_data.
   */
  async fetchBars(symbol: string, resolution: string, count = 300, firstDataRequest = false): Promise<RawBar[]> {
    if (firstDataRequest) {
      const seriesKey = `${symbol}:${resolution}`;
      const existingCsId = this.seriesSessions.get(seriesKey);
      if (existingCsId) {
        const existingSession = this.sessions.get(existingCsId);
        const wasLive = existingSession?.isLiveSubscription;
        this.closeSession(existingCsId);
        const newSession = this.getOrCreateSession(symbol, resolution);
        if (wasLive) newSession.isLiveSubscription = true;
      }
    }

    const doFetch = async () => {
      await this.waitUntilReady();
      const session = this.getOrCreateSession(symbol, resolution);
      return this.enqueue(session, async () => {
        if (!session.hasCompletedInitial) {
          return this.doInitialFetch(session, count);
        } else {
          return this.doRequestMore(session, count);
        }
      });
    };

    try {
      return await doFetch();
    } catch (err: any) {
      if (err?.message?.includes("disconnected") || err?.message?.includes("Timeout")) {
        console.warn(`[TradingViewClient] Retrying fetchBars for ${symbol} after disconnect...`);
        return await doFetch();
      }
      throw err;
    }
  }

  private doInitialFetch(session: ActiveTvSession, count: number): Promise<RawBar[]> {
    return new Promise<RawBar[]>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (session.pending) {
          session.pending = undefined;
          reject(new Error(`Timeout fetching initial TradingView bars for ${session.symbol}`));
        }
      }, 10000);

      session.pending = {
        resolve: (bars) => {
          clearTimeout(timer);
          session.hasCompletedInitial = true;
          session.pending = undefined;
          resolve(bars);
        },
        reject: (err) => {
          clearTimeout(timer);
          session.pending = undefined;
          reject(err);
        },
        buffer: [],
        waiting: session.isSymbolResolved ? "series_completed" : "symbol_resolved",
        count,
        timer,
      };

      this.sendSessionInit(session.csId, session.symbol, session.resolution, count);
    });
  }

  private doRequestMore(session: ActiveTvSession, count: number): Promise<RawBar[]> {
    return new Promise<RawBar[]>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (session.pending) {
          session.pending = undefined;
          reject(new Error(`Timeout fetching more TradingView bars for ${session.symbol}`));
        }
      }, 10000);

      session.pending = {
        resolve: (bars) => {
          clearTimeout(timer);
          session.pending = undefined;
          resolve(bars);
        },
        reject: (err) => {
          clearTimeout(timer);
          session.pending = undefined;
          reject(err);
        },
        buffer: [],
        waiting: "series_completed",
        count,
        timer,
      };

      this.rawSend(
        encode([
          {
            m: "request_more_data",
            p: [session.csId, "sds_1", count],
          },
        ]),
      );
    });
  }

  /**
   * Starts a persistent chart session for live streaming ticks / developing candles.
   */
  async subscribeLive(chartKey: string, symbol: string, resolution: string): Promise<string> {
    await this.waitUntilReady();

    const session = this.getOrCreateSession(symbol, resolution);
    if (!session.hasCompletedInitial && !session.pending) {
      this.sendSessionInit(session.csId, session.symbol, session.resolution, 300);
    }
    session.isLiveSubscription = true;
    this.liveSubscriptions.set(chartKey, session.csId);
    return session.csId;
  }

  unsubscribeLive(chartKey: string): void {
    const csId = this.liveSubscriptions.get(chartKey);
    if (!csId) return;

    this.liveSubscriptions.delete(chartKey);
    const session = this.sessions.get(csId);
    if (session) {
      const hasOtherLive = Array.from(this.liveSubscriptions.values()).some((id) => id === csId);
      if (!hasOtherLive) {
        session.isLiveSubscription = false;
        if (!session.pending) {
          this.closeSession(csId);
        }
      }
    }
  }

  private sendSessionInit(csId: string, symbol: string, resolution: string, count: number): void {
    const resolveArg = JSON.stringify({
      adjustment: "splits",
      symbol,
    });

    this.rawSend(
      encode([
        { m: "chart_create_session", p: [csId, ""] },
        { m: "switch_timezone", p: [csId, this.upstreamTimezone] },
        { m: "resolve_symbol", p: [csId, "sds_sym_1", `=${resolveArg}`] },
        { m: "create_series", p: [csId, "sds_1", "s1", "sds_sym_1", resolution, count] },
      ]),
    );
  }

  private closeSession(csId: string): void {
    const session = this.sessions.get(csId);
    if (!session) return;

    if (session.pending?.timer) {
      clearTimeout(session.pending.timer);
      session.pending.reject(new Error("Session closed"));
      session.pending = undefined;
    }
    this.sessions.delete(csId);
    this.seriesSessions.delete(`${session.symbol}:${session.resolution}`);

    if (this.isReady) {
      this.rawSend(encode([{ m: "chart_delete_session", p: [csId] }]));
    }
  }

  private rawSend(msg: string): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(msg);
      } catch (err) {
        console.warn("[TradingViewClient] rawSend error:", err);
      }
    }
  }

  private handleRawMessage(data: string | ArrayBuffer): void {
    const text = typeof data === "string" ? data : new TextDecoder().decode(data);

    for (const frame of decode(text)) {
      if (frame.kind === "heartbeat") {
        this.ws?.send(encodeHeartbeatEcho(frame.raw));
        continue;
      }

      if (frame.kind === "message" && frame.data) {
        this.handleTvMessage(frame.data as { m?: string; p?: any[] });
      }
    }
  }

  private handleTvMessage(msg: { m?: string; p?: any[] }): void {
    if (!msg?.m || !Array.isArray(msg.p)) return;

    const csId = typeof msg.p[0] === "string" ? msg.p[0] : "";
    const session = this.sessions.get(csId);
    if (!session) return;

    switch (msg.m) {
      case "symbol_resolved": {
        if (session.pending && session.pending.waiting === "symbol_resolved") {
          session.pending.waiting = "series_completed";
        }
        break;
      }

      case "symbol_error": {
        const reason = String(msg.p[2] || "symbol_error");
        if (session.pending) {
          session.pending.reject(new Error(`TradingView symbol error: ${reason}`));
        }
        this.closeSession(csId);
        break;
      }

      case "timescale_update": {
        const seriesData = msg.p[1]?.sds_1?.s;
        if (Array.isArray(seriesData)) {
          if (session.pending) {
            for (const row of seriesData) {
              const v = row?.v;
              if (Array.isArray(v) && v.length >= 6) {
                const time = Number(v[0]) * 1000;
                if (!session.seenTimes.has(time)) {
                  session.seenTimes.add(time);
                  session.pending.buffer.push({
                    time,
                    open: Number(v[1]),
                    high: Number(v[2]),
                    low: Number(v[3]),
                    close: Number(v[4]),
                    volume: Number(v[5]) || 0,
                  });
                }
              }
            }
          } else if (session.isLiveSubscription && seriesData.length > 0) {
            const lastRow = seriesData[seriesData.length - 1]?.v;
            if (Array.isArray(lastRow) && lastRow.length >= 6) {
              const bar: RawBar = {
                time: Number(lastRow[0]) * 1000,
                open: Number(lastRow[1]),
                high: Number(lastRow[2]),
                low: Number(lastRow[3]),
                close: Number(lastRow[4]),
                volume: Number(lastRow[5]) || 0,
              };
              session.seenTimes.add(bar.time);
              this.onBarUpdate?.(session.symbol, session.resolution, bar);
            }
          }
        }
        break;
      }

      case "series_completed": {
        if (session.pending && session.pending.waiting === "series_completed") {
          const p = session.pending;
          session.pending = undefined;
          clearTimeout(p.timer);
          const sorted = p.buffer.sort((a, b) => a.time - b.time);
          p.resolve(sorted);
        }
        break;
      }

      case "series_error": {
        const reason = String(msg.p[2] || "series_error");
        if (session.pending) {
          session.pending.reject(new Error(`TradingView series error: ${reason}`));
        }
        this.closeSession(csId);
        break;
      }

      case "du": {
        // Live developing candle update
        const seriesData = msg.p[1]?.sds_1?.s;
        if (Array.isArray(seriesData) && seriesData.length > 0) {
          const lastRow = seriesData[seriesData.length - 1]?.v;
          if (Array.isArray(lastRow) && lastRow.length >= 6) {
            const bar: RawBar = {
              time: Number(lastRow[0]) * 1000,
              open: Number(lastRow[1]),
              high: Number(lastRow[2]),
              low: Number(lastRow[3]),
              close: Number(lastRow[4]),
              volume: Number(lastRow[5]) || 0,
            };
            session.seenTimes.add(bar.time);
            this.onBarUpdate?.(session.symbol, session.resolution, bar);
          }
        }
        break;
      }
    }
  }

  private handleSocketClose(): void {
    if (this.isStopped) return;
    this.ws = null;
    for (const [csId, session] of Array.from(this.sessions.entries())) {
      if (session.pending) {
        clearTimeout(session.pending.timer);
        session.pending.reject(new Error("TradingView upstream disconnected"));
        session.pending = undefined;
      }
      if (!session.isLiveSubscription) {
        this.sessions.delete(csId);
        this.seriesSessions.delete(`${session.symbol}:${session.resolution}`);
      }
    }
    this.setStatus("reconnecting", "TradingView upstream connection dropped, reconnecting...");
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.isStopped || this.reconnectTimer) return;
    this.reconnectAttempt++;
    const delay = Math.min(1000 * Math.pow(1.5, this.reconnectAttempt - 1), 20000);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.performConnect();
    }, delay);
  }

  private setStatus(status: TvConnectionStatus, message = ""): void {
    this.currentStatus = status;
    const event: TvStatusEvent = {
      type: "market_status",
      provider: "tradingview",
      status,
      message: message || undefined,
      timestamp: Date.now(),
    };
    try {
      this.onStatusChange?.(event);
    } catch {}
  }

  disconnect(): void {
    this.isStopped = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, "Normal Closure");
      } catch {}
      this.ws = null;
    }
    for (const session of this.sessions.values()) {
      if (session.pending?.timer) {
        clearTimeout(session.pending.timer);
        session.pending.reject(new Error("TradingView client disconnected"));
        session.pending = undefined;
      }
    }
    this.sessions.clear();
    this.seriesSessions.clear();
    this.liveSubscriptions.clear();
    this.setStatus("disconnected", "TradingView client disconnected");
  }
}
