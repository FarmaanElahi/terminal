/**
 * TvRealtimeTransport — singleton WebSocket client for the tv-realtime worker.
 *
 * Protocol (tv-realtime at wss://tv-realtime.devfarmaan.workers.dev/ws):
 *
 *   create_chart  → chart_created  (initial bars, session stays OPEN)
 *   load_more_bars → more_bars     (older bars for pagination)
 *   close_chart                    (release session)
 *   bar_update                     (realtime forming-bar tick)
 *
 * Bar format: [timestamp_seconds, open, high, low, close, volume]
 *
 * Two modes of use:
 *  1. Persistent session (main chart):
 *       createSession()  → initial bars, keeps session open
 *       loadMoreBars()   → paginate older history
 *       onBarUpdate()    → realtime tick callbacks
 *       closeSession()   → cleanup
 *
 *  2. One-shot (mini charts):
 *       getBars()        → create_chart → bars → close_chart
 */

/** [timestamp_sec, open, high, low, close, volume] */
export type TvBar = [number, number, number, number, number, number];

const TV_REALTIME_WS_URL =
  (import.meta.env.VITE_TV_REALTIME_WS as string | undefined) ??
  "wss://tv-realtime.devfarmaan.workers.dev/ws";

const RECONNECT_MIN_MS = 500;
const RECONNECT_MAX_MS = 10_000;
const REQUEST_TIMEOUT_MS = 20_000;
const KEEPALIVE_MS = 20_000;

interface PendingBars {
  resolve: (bars: TvBar[]) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

interface QueuedMessage {
  msg: object;
}

export class TvRealtimeTransport {
  private static instance: TvRealtimeTransport | null = null;

  private ws: WebSocket | null = null;
  private state: "idle" | "connecting" | "open" = "idle";
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private keepaliveTimer: ReturnType<typeof setInterval> | null = null;
  private reqCounter = 0;

  // req_id → pending promise (create_chart or load_more_bars)
  private readonly pendingBars = new Map<string, PendingBars>();

  // chart_id → set of onBarUpdate callbacks (for persistent sessions)
  private readonly barUpdateListeners = new Map<
    string,
    Set<(bar: TvBar) => void>
  >();

  // For reconnect: re-create persistent sessions.
  // chart_id → { symbol, resolution, lastCount } so we can recreate them.
  // We DON'T persist mini-chart sessions here (they are one-shot).
  private readonly persistentSessions = new Map<
    string,
    { symbol: string; resolution: string }
  >();

  // Queued messages for before connection is open
  private readonly sendQueue: QueuedMessage[] = [];

  static getInstance(): TvRealtimeTransport {
    if (!TvRealtimeTransport.instance) {
      TvRealtimeTransport.instance = new TvRealtimeTransport();
    }
    return TvRealtimeTransport.instance;
  }

  // ---------------------------------------------------------------------------
  // Mode 1 — Persistent session (main TradingView chart)
  // ---------------------------------------------------------------------------

  /**
   * Create a persistent chart session. Returns the chart_id and initial bars.
   * The session stays open — call loadMoreBars() / onBarUpdate() / closeSession()
   * on this chart_id until you're done.
   */
  createSession(
    symbol: string,
    resolution: string,
    initialCount: number,
  ): Promise<{ chartId: string; bars: TvBar[] }> {
    const reqId = `c${this.reqCounter++}`;
    this.ensureConnected();

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pendingBars.has(reqId)) {
          this.pendingBars.delete(reqId);
          reject(new Error(`createSession timeout for ${symbol}@${resolution}`));
        }
      }, REQUEST_TIMEOUT_MS);

      // Override resolve: also record the chartId we received
      const wrappedResolve = (bars: TvBar[], chartId: string) => {
        clearTimeout(timer);
        this.pendingBars.delete(reqId);
        // Register as persistent session
        this.persistentSessions.set(chartId, { symbol, resolution });
        resolve({ chartId, bars });
      };

      // Store a sentinel resolve that carries chart_id through
      (this.pendingBars as Map<string, PendingBars & { _persistResolve?: (bars: TvBar[], chartId: string) => void }>).set(reqId, {
        resolve: (_bars) => { /* replaced by _persistResolve below */ },
        reject: (err) => { clearTimeout(timer); reject(err); },
        timer,
        _persistResolve: wrappedResolve,
      } as PendingBars & { _persistResolve: (bars: TvBar[], chartId: string) => void });

      this.send({
        type: "create_chart",
        req_id: reqId,
        symbol,
        resolution,
        initial_count: initialCount,
      });
    });
  }

  /**
   * Load older (more historical) bars for an existing persistent session.
   * Equivalent to the user scrolling left on the chart.
   */
  loadMoreBars(chartId: string, count: number): Promise<TvBar[]> {
    const reqId = `m${this.reqCounter++}`;
    this.ensureConnected();

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pendingBars.has(reqId)) {
          this.pendingBars.delete(reqId);
          reject(new Error(`loadMoreBars timeout for chart ${chartId}`));
        }
      }, REQUEST_TIMEOUT_MS);

      this.pendingBars.set(reqId, {
        resolve: (bars) => { clearTimeout(timer); resolve(bars); },
        reject: (err) => { clearTimeout(timer); reject(err); },
        timer,
      });

      this.send({
        type: "load_more_bars",
        req_id: reqId,
        chart_id: chartId,
        count,
      });
    });
  }

  /**
   * Register a callback for realtime bar_update events on a persistent session.
   * Returns an unsubscribe function.
   */
  onBarUpdate(chartId: string, cb: (bar: TvBar) => void): () => void {
    let listeners = this.barUpdateListeners.get(chartId);
    if (!listeners) {
      listeners = new Set();
      this.barUpdateListeners.set(chartId, listeners);
    }
    listeners.add(cb);
    return () => {
      const set = this.barUpdateListeners.get(chartId);
      if (set) {
        set.delete(cb);
        if (set.size === 0) this.barUpdateListeners.delete(chartId);
      }
    };
  }

  /**
   * Close a persistent chart session and release server resources.
   */
  closeSession(chartId: string): void {
    this.persistentSessions.delete(chartId);
    this.barUpdateListeners.delete(chartId);
    this.send({ type: "close_chart", chart_id: chartId });
  }

  // ---------------------------------------------------------------------------
  // Mode 2 — One-shot (mini charts / simple bar fetch)
  // ---------------------------------------------------------------------------

  /**
   * Fetch historical bars then immediately close the session.
   * No realtime updates. Suitable for mini chart tiles.
   */
  getBars(
    symbol: string,
    resolution: string,
    countBack: number,
  ): Promise<TvBar[]> {
    const reqId = `g${this.reqCounter++}`;
    this.ensureConnected();

    return new Promise<TvBar[]>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pendingBars.has(reqId)) {
          this.pendingBars.delete(reqId);
          reject(new Error(`getBars timeout for ${symbol}@${resolution}`));
        }
      }, REQUEST_TIMEOUT_MS);

      this.pendingBars.set(reqId, {
        resolve: (bars) => { clearTimeout(timer); resolve(bars); },
        reject: (err) => { clearTimeout(timer); reject(err); },
        timer,
      });

      this.send({
        type: "create_chart",
        req_id: reqId,
        symbol,
        resolution,
        initial_count: countBack,
      });
    });
  }

  /**
   * Create a persistent session for a mini chart that also needs realtime updates.
   * Returns bars + chartId. Call closeSession(chartId) on unmount.
   */
  subscribeBars(
    symbol: string,
    resolution: string,
    onBar: (bar: TvBar) => void,
  ): () => void {
    const reqId = `s${this.reqCounter++}`;
    this.ensureConnected();

    let chartId: string | null = null;

    const timer = setTimeout(() => {
      this.pendingBars.delete(reqId);
    }, REQUEST_TIMEOUT_MS);

    this.pendingBars.set(reqId, {
      resolve: (_bars) => {
        clearTimeout(timer);
        // chartId will be wired in _persistResolve below
      },
      reject: (err) => {
        clearTimeout(timer);
        console.warn("[TvRealtimeTransport] subscribeBars create error:", err);
      },
      timer,
      _persistResolve: (_bars: TvBar[], cid: string) => {
        clearTimeout(timer);
        chartId = cid;
        this.persistentSessions.set(cid, { symbol, resolution });
        // Register bar_update listener
        let listeners = this.barUpdateListeners.get(cid);
        if (!listeners) {
          listeners = new Set();
          this.barUpdateListeners.set(cid, listeners);
        }
        listeners.add(onBar);
      },
    } as PendingBars & { _persistResolve: (bars: TvBar[], chartId: string) => void });

    this.send({
      type: "create_chart",
      req_id: reqId,
      symbol,
      resolution,
      initial_count: 1,
    });

    return () => {
      this.pendingBars.delete(reqId);
      if (chartId !== null) {
        const set = this.barUpdateListeners.get(chartId);
        if (set) {
          set.delete(onBar);
          if (set.size === 0) this.barUpdateListeners.delete(chartId);
        }
        this.persistentSessions.delete(chartId);
        this.send({ type: "close_chart", chart_id: chartId });
      }
    };
  }

  // ---------------------------------------------------------------------------
  // Connection management
  // ---------------------------------------------------------------------------

  private ensureConnected(): void {
    if (this.state === "open" || this.state === "connecting") return;
    this.connect();
  }

  private connect(): void {
    if (this.state === "connecting" || this.state === "open") return;
    this.state = "connecting";

    try {
      const ws = new WebSocket(TV_REALTIME_WS_URL);
      this.ws = ws;
      ws.addEventListener("open", () => this.onOpen());
      ws.addEventListener("message", (ev) => this.onMessage(String(ev.data)));
      ws.addEventListener("close", () => this.onClose());
      ws.addEventListener("error", () => this.onClose());
    } catch (err) {
      console.error("[TvRealtimeTransport] WebSocket constructor error:", err);
      this.state = "idle";
      this.scheduleReconnect();
    }
  }

  private onOpen(): void {
    this.state = "open";
    this.reconnectAttempt = 0;

    // Flush queued messages
    while (this.sendQueue.length > 0) {
      const item = this.sendQueue.shift();
      if (item) this.sendNow(item.msg);
    }

    // Keepalive ping
    this.keepaliveTimer = setInterval(() => {
      this.sendNow({ type: "ping" });
    }, KEEPALIVE_MS);
  }

  private onClose(): void {
    this.ws = null;
    this.state = "idle";

    if (this.keepaliveTimer !== null) {
      clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }

    // Reject all pending requests
    for (const [reqId, p] of this.pendingBars) {
      clearTimeout(p.timer);
      p.reject(new Error("WebSocket disconnected"));
      this.pendingBars.delete(reqId);
    }

    // Clear bar_update listeners (sessions will be re-created on reconnect)
    this.barUpdateListeners.clear();

    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    const attempt = this.reconnectAttempt++;
    const backoff = Math.min(RECONNECT_MAX_MS, RECONNECT_MIN_MS * 2 ** attempt);
    const jitter = Math.random() * 0.3 * backoff;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, backoff + jitter);
  }

  // ---------------------------------------------------------------------------
  // Message handling
  // ---------------------------------------------------------------------------

  private onMessage(raw: string): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }

    const type = msg["type"] as string | undefined;

    switch (type) {
      case "welcome":
        // On reconnect, persistent sessions are gone server-side — datafeed
        // will detect its chartId is stale and re-resolve via the TV library's
        // cache reset mechanism. Nothing to do here proactively.
        break;

      case "chart_created": {
        const reqId = msg["req_id"] as string | undefined;
        const chartId = msg["chart_id"] as string | undefined;
        const bars = msg["bars"] as TvBar[] | undefined;
        if (!reqId || !chartId) break;

        const p = this.pendingBars.get(reqId) as (PendingBars & {
          _persistResolve?: (bars: TvBar[], chartId: string) => void;
        }) | undefined;
        if (!p) break;

        this.pendingBars.delete(reqId);
        clearTimeout(p.timer);

        const barsArr: TvBar[] = Array.isArray(bars) ? (bars as TvBar[]) : [];

        if (p._persistResolve) {
          // Persistent session — keep chart open, wire up callbacks
          p._persistResolve(barsArr, chartId);
        } else {
          // One-shot (getBars) — close chart immediately after delivering bars
          p.resolve(barsArr);
          this.send({ type: "close_chart", chart_id: chartId });
        }
        break;
      }

      case "more_bars": {
        const reqId = msg["req_id"] as string | undefined;
        const bars = msg["bars"] as TvBar[] | undefined;
        if (!reqId) break;

        const p = this.pendingBars.get(reqId);
        if (!p) break;

        this.pendingBars.delete(reqId);
        clearTimeout(p.timer);
        p.resolve(Array.isArray(bars) ? (bars as TvBar[]) : []);
        break;
      }

      case "bar_update": {
        const chartId = msg["chart_id"] as string | undefined;
        const bar = msg["bar"] as TvBar | undefined;
        if (!chartId || !Array.isArray(bar) || bar.length < 6) break;

        const listeners = this.barUpdateListeners.get(chartId);
        if (listeners) {
          for (const cb of listeners) {
            try {
              cb(bar as TvBar);
            } catch (err) {
              console.warn("[TvRealtimeTransport] bar_update callback error:", err);
            }
          }
        }
        break;
      }

      case "chart_closed": {
        const chartId = msg["chart_id"] as string | undefined;
        if (chartId) {
          this.persistentSessions.delete(chartId);
          this.barUpdateListeners.delete(chartId);
        }
        break;
      }

      case "error": {
        const reqId = msg["req_id"] as string | undefined;
        const message = (msg["message"] as string | undefined) ?? "unknown error";
        const code = (msg["code"] as string | undefined) ?? "error";
        console.warn(`[TvRealtimeTransport] server error [${code}]: ${message}`);
        if (reqId) {
          const p = this.pendingBars.get(reqId);
          if (p) {
            clearTimeout(p.timer);
            this.pendingBars.delete(reqId);
            p.reject(new Error(`[${code}] ${message}`));
          }
        }
        break;
      }

      case "pong":
      default:
        break;
    }
  }

  // ---------------------------------------------------------------------------
  // Send helpers
  // ---------------------------------------------------------------------------

  private send(msg: object): void {
    if (this.state === "open" && this.ws) {
      this.sendNow(msg);
    } else {
      this.sendQueue.push({ msg });
      this.ensureConnected();
    }
  }

  private sendNow(msg: object): void {
    try {
      this.ws?.send(JSON.stringify(msg));
    } catch (err) {
      console.warn("[TvRealtimeTransport] send error:", err);
    }
  }
}
