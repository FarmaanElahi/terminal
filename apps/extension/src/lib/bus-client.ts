/**
 * Typed sidepanel-side wrapper over `chrome.runtime.connect()`.
 *
 * Exposes three surfaces:
 *   - `subscribe(symbols, onQuote) → unsubscribe()` — live quote stream.
 *   - `getBars(symbol, resolution, count) → Promise<{ chartId, bars }>`
 *     `loadMoreBars(chartId, count) → Promise<bars>`
 *     `closeChart(chartId)` — fire-and-forget.
 *   - `search(query, limit) → Promise<SymbolHit[]>`
 *
 * Plus `onStatus(fn)` for the WS connection status indicator.
 *
 * The client hides reconnection semantics: the underlying Port is re-opened
 * transparently if the SW recycles (rare, but possible under MV3 idle timeout).
 * Outstanding promises reject with a clear error when that happens so callers
 * can retry.
 */

import {
  PORT_NAME,
  type Bar,
  type ClientMsg,
  type KiteOrder,
  type KiteRestOp,
  type QuoteData,
  type ScanQuery,
  type ScanResponse,
  type ServerMsg,
  type SymbolHit,
  type UpstoxBar,
  type WsStatus,
} from "./protocol.js";

type QuoteHandler = (symbol: string, data: QuoteData) => void;
type StatusHandler = (status: WsStatus) => void;
type BarUpdateHandler = (bars: Bar[]) => void;
type BarInitialHandler = (bars: Bar[]) => void;
type TvSymbolHandler = (symbol: string) => void;
type KiteOrderHandler = (accountId: string, order: KiteOrder) => void;
type KiteStreamStatusHandler = (accountId: string, status: WsStatus) => void;
type KiteAuthRequiredHandler = (accountId: string) => void;
type UpstoxTickHandler = (
  instrumentKey: string,
  tick: {
    interval: string;
    ts: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
  },
) => void;
/** Phase B: depth + LTPC snapshot. `depth` is empty until the first
 *  frame from the upstream feed lands. */
export interface UpstoxDepthSnapshot {
  instrumentKey: string;
  depth: Array<{ bidQ: number; bidP: number; askQ: number; askP: number }>;
  /** Last-traded price (most recent print). */
  ltp?: number;
  /** Last-traded timestamp (epoch ms). */
  ltt?: number;
  /** Last-traded quantity. */
  ltq?: number;
  /** Previous-day close. */
  cp?: number;
}
type UpstoxDepthHandler = (snapshot: UpstoxDepthSnapshot) => void;
type UpstoxFeedStatusHandler = (status: WsStatus) => void;

/** Wire shape of a live 1m / 1d bar surfaced to chart consumers. */
export interface UpstoxLiveBar {
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type UpstoxLiveEvent =
  | { kind: "snapshot"; minuteBars: UpstoxLiveBar[]; dailyBar: UpstoxLiveBar | null }
  | { kind: "minute"; bar: UpstoxLiveBar }
  | { kind: "daily"; bar: UpstoxLiveBar };

type UpstoxLiveHandler = (event: UpstoxLiveEvent) => void;

interface PendingBars {
  resolve: (r: { chartId: string; bars: Bar[] }) => void;
  reject: (err: Error) => void;
}
interface PendingMore {
  resolve: (bars: Bar[]) => void;
  reject: (err: Error) => void;
}
interface PendingSearch {
  resolve: (results: SymbolHit[]) => void;
  reject: (err: Error) => void;
}
interface PendingScan {
  resolve: (response: ScanResponse) => void;
  reject: (err: Error) => void;
}
interface PendingKiteRest {
  resolve: (data: unknown) => void;
  reject: (err: Error) => void;
}
export interface FetchUpstoxBarsResult {
  bars: UpstoxBar[];
  /** SW says no data exists before `bars[0]` for this resolution. */
  endOfData: boolean;
}

interface PendingUpstoxBars {
  resolve: (result: FetchUpstoxBarsResult) => void;
  reject: (err: Error) => void;
}

interface PendingUpstoxSeed {
  resolve: (bars: UpstoxBar[]) => void;
  reject: (err: Error) => void;
}

/** Day-fixed quote details (circuit limits + previous close) returned
 *  by `fetchUpstoxQuoteDetails`. Any field may be absent when the SW
 *  could not resolve it (no token, auth failed, key unsupported); the
 *  widget renders "—" for missing values. */
export interface UpstoxQuoteDetails {
  ucl?: number;
  lcl?: number;
  prevClose?: number;
}

interface PendingUpstoxQuoteDetails {
  resolve: (r: UpstoxQuoteDetails) => void;
  reject: (err: Error) => void;
}

interface KiteOrderStreamSub {
  handlers: Set<KiteOrderHandler>;
}

interface BarStreamSub {
  /** Per-(symbol|resolution) ref-counted subscribers. */
  initialHandlers: Set<BarInitialHandler>;
  updateHandlers: Set<BarUpdateHandler>;
  /** First initial-bars response — replayed to late joiners. */
  cachedInitial: Bar[] | null;
  /** Pending request id for the initial fetch. Cleared after response. */
  pendingReqId: string | null;
  /** Symbol + resolution + bar count remembered so we can re-issue
   *  `sub-bars` after the SW Port reconnects (MV3 reaps the SW after
   *  ~30 s idle; the new instance has no record of our streams). */
  symbol: string;
  resolution: string;
  count: number;
}

export class BusClient {
  private port: chrome.runtime.Port | null = null;
  private readonly quoteHandlers = new Map<string, Set<QuoteHandler>>();
  private readonly statusHandlers = new Set<StatusHandler>();
  private readonly tvSymbolHandlers = new Set<TvSymbolHandler>();
  private wsStatus: WsStatus = "connecting";

  private readonly pendingBars = new Map<string, PendingBars>();
  private readonly pendingMore = new Map<string, PendingMore>();
  private readonly pendingSearch = new Map<string, PendingSearch>();
  private readonly pendingScan = new Map<string, PendingScan>();

  /** Active streaming bar subscriptions, keyed by `symbol|resolution`. */
  private readonly barStreams = new Map<string, BarStreamSub>();
  /** Map of pending bar-sub reqId → key, so bars-result resolves the right stream. */
  private readonly barReqIdToKey = new Map<string, string>();

  // Kite — keyed by accountId.
  private readonly kiteOrderSubs = new Map<string, KiteOrderStreamSub>();
  private readonly kiteStreamStatusHandlers = new Map<
    string,
    Set<KiteStreamStatusHandler>
  >();
  private readonly kiteAuthRequiredHandlers = new Set<KiteAuthRequiredHandler>();
  private readonly pendingKiteRest = new Map<string, PendingKiteRest>();

  // Upstox.
  private readonly pendingUpstoxBars = new Map<string, PendingUpstoxBars>();
  private readonly pendingUpstoxSeed = new Map<string, PendingUpstoxSeed>();
  private readonly pendingUpstoxQuoteDetails = new Map<
    string,
    PendingUpstoxQuoteDetails
  >();
  /** instrumentKey → set of tick handlers. */
  private readonly upstoxTickHandlers = new Map<
    string,
    Set<UpstoxTickHandler>
  >();
  /** instrumentKey → set of depth/quote handlers (Phase B). */
  private readonly upstoxDepthHandlers = new Map<
    string,
    Set<UpstoxDepthHandler>
  >();
  /** instrumentKey → set of live-series handlers (today's 1m + 1d). */
  private readonly upstoxLiveHandlers = new Map<
    string,
    Set<UpstoxLiveHandler>
  >();
  /** Last-known depth/quote per instrument — replayed to new
   *  subscribers so they get an immediate snapshot rather than waiting
   *  for the next frame. */
  private readonly upstoxDepthCache = new Map<string, UpstoxDepthSnapshot>();
  private readonly upstoxFeedStatusHandlers = new Set<UpstoxFeedStatusHandler>();
  private upstoxFeedStatus: WsStatus = "disconnected";

  private reqSeq = 1;

  connect(): void {
    if (this.port !== null) return;
    const port = chrome.runtime.connect({ name: PORT_NAME });
    this.port = port;

    port.onMessage.addListener((raw) => {
      this.handleMessage(raw as ServerMsg);
    });
    port.onDisconnect.addListener(() => {
      this.port = null;
      this.failAllPending(new Error("SW port disconnected"));
      // Transparent reconnect — the SW is almost always alive because a port
      // is the keepalive. Reopening triggers the status snapshot on connect.
      setTimeout(() => this.connect(), 200);
    });

    // Re-arm streaming subscriptions. The Map populated for an existing
    // BusClient instance survives the Port disconnect (we deliberately
    // keep handlers in `failAllPending` for this purpose), but the SW
    // we just reconnected to is a brand-new instance with no record of
    // anything we were subscribed to. Without this re-emit, bars and
    // quotes go dead after the first MV3 SW reap — the user sees alerts
    // stuck `active` forever even when the formula keeps tripping.
    this.rearmStreamingSubs();
  }

  /**
   * Re-emit every persistent streaming subscription (bars + quotes)
   * upstream. Idempotent — safe to call on first connect even though
   * the maps will be empty. The SW ref-counts identical subs on its
   * side, so a duplicate emit during a hot path is harmless.
   */
  private rearmStreamingSubs(): void {
    // Bar streams — re-issue `sub-bars` with a fresh reqId so the
    // initial-bars reply lands back in `cachedInitial` / onInitial.
    for (const [key, sub] of this.barStreams) {
      const reqId = this.nextReqId("sb");
      sub.pendingReqId = reqId;
      this.barReqIdToKey.set(reqId, key);
      this.send({
        t: "sub-bars",
        reqId,
        symbol: sub.symbol,
        resolution: sub.resolution,
        count: sub.count,
      });
    }
    // Quotes — `subscribe()` only sends `sub` for newly-added symbols,
    // so without this re-emit a reconnect leaves the SW with no record
    // of any active quote handler.
    const quoteKeys: string[] = [];
    for (const key of this.quoteHandlers.keys()) quoteKeys.push(key);
    if (quoteKeys.length > 0) {
      this.send({ t: "sub", symbols: quoteKeys });
    }
  }

  disconnect(): void {
    this.port?.disconnect();
    this.port = null;
  }

  // --- quotes ---

  /** Subscribe to a batch of symbols. Returns an unsubscribe function. */
  subscribe(symbols: readonly string[], handler: QuoteHandler): () => void {
    const added: string[] = [];
    for (const symbol of symbols) {
      let set = this.quoteHandlers.get(symbol);
      if (set === undefined) {
        set = new Set();
        this.quoteHandlers.set(symbol, set);
        added.push(symbol);
      }
      set.add(handler);
    }
    if (added.length > 0) {
      this.send({ t: "sub", symbols: added });
    }
    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      const removed: string[] = [];
      for (const symbol of symbols) {
        const set = this.quoteHandlers.get(symbol);
        if (set === undefined) continue;
        set.delete(handler);
        if (set.size === 0) {
          this.quoteHandlers.delete(symbol);
          removed.push(symbol);
        }
      }
      if (removed.length > 0) {
        this.send({ t: "unsub", symbols: removed });
      }
    };
  }

  // --- bars / chart ---

  getBars(
    symbol: string,
    resolution: string,
    count: number,
    opts?: { timeoutMs?: number },
  ): Promise<{ chartId: string; bars: Bar[] }> {
    const reqId = this.nextReqId("b");
    return new Promise((resolve, reject) => {
      // TV occasionally swallows `/bars` requests during chart-create races
      // and rate-limit windows. Without a timeout the pending entry sits
      // forever, blocking the calling worker — the manual sync hangs
      // partway through "Fetching X/Y" with no error. Callers that need
      // to bound the wait (sync paths) pass `timeoutMs`; widget streams
      // skip it and keep the original "resolve when TV gets around to it"
      // behavior.
      const timer = scheduleTimeout(opts?.timeoutMs, () => {
        this.pendingBars.delete(reqId);
        reject(new Error(`bars timeout after ${opts!.timeoutMs}ms`));
      });
      this.pendingBars.set(reqId, {
        resolve: (r) => {
          cancelTimeout(timer);
          resolve(r);
        },
        reject: (err) => {
          cancelTimeout(timer);
          reject(err);
        },
      });
      this.send({ t: "bars", reqId, symbol, resolution, count });
    });
  }

  loadMoreBars(chartId: string, count: number): Promise<Bar[]> {
    const reqId = this.nextReqId("m");
    return new Promise((resolve, reject) => {
      this.pendingMore.set(reqId, { resolve, reject });
      this.send({ t: "more-bars", reqId, chartId, count });
    });
  }

  closeChart(chartId: string): void {
    this.send({ t: "close-chart", chartId });
  }

  // --- search ---

  search(query: string, limit?: number): Promise<SymbolHit[]> {
    const reqId = this.nextReqId("s");
    return new Promise((resolve, reject) => {
      this.pendingSearch.set(reqId, { resolve, reject });
      this.send({ t: "search", reqId, query, ...(limit !== undefined ? { limit } : {}) });
    });
  }

  /**
   * Run a TradingView scanner query via the proxy's POST /scan. Returns the
   * raw scanner shape so callers can interpret `data[i].d` against their
   * `columns` request order.
   */
  scan(
    query: ScanQuery,
    opts?: { timeoutMs?: number },
  ): Promise<ScanResponse> {
    const reqId = this.nextReqId("z");
    return new Promise((resolve, reject) => {
      const timer = scheduleTimeout(opts?.timeoutMs, () => {
        this.pendingScan.delete(reqId);
        reject(new Error(`scan timeout after ${opts!.timeoutMs}ms`));
      });
      this.pendingScan.set(reqId, {
        resolve: (r) => {
          cancelTimeout(timer);
          resolve(r);
        },
        reject: (err) => {
          cancelTimeout(timer);
          reject(err);
        },
      });
      this.send({ t: "scan", reqId, query });
    });
  }

  // --- streaming bars ---

  /**
   * Subscribe to a streaming bar feed for `(symbol, resolution)`.
   *
   *   - `onInitial` fires once with the loaded historical bars.
   *   - `onUpdate` fires for every subsequent bar update from the proxy.
   *
   * Multiple sidepanel callers asking for the same `(symbol, resolution)`
   * pair share one upstream chart — the SW ref-counts them. Returns an
   * unsubscribe function; the SW closes the chart when ref drops to 0.
   */
  subscribeBars(
    symbol: string,
    resolution: string,
    count: number,
    handlers: { onInitial: BarInitialHandler; onUpdate: BarUpdateHandler },
  ): () => void {
    const key = `${symbol}|${resolution}`;
    let sub = this.barStreams.get(key);

    if (sub === undefined) {
      sub = {
        initialHandlers: new Set(),
        updateHandlers: new Set(),
        cachedInitial: null,
        pendingReqId: null,
        symbol,
        resolution,
        count,
      };
      this.barStreams.set(key, sub);
      const reqId = this.nextReqId("sb");
      sub.pendingReqId = reqId;
      this.barReqIdToKey.set(reqId, key);
      this.send({ t: "sub-bars", reqId, symbol, resolution, count });
    } else if (count > sub.count) {
      // A later joiner asked for a deeper history than the current
      // upstream subscription delivers. Remember the new max so a
      // reconnect re-arms with enough headroom; we don't bother
      // re-issuing right now because the SW is already streaming the
      // same (symbol, resolution) — TV ref-counts on its side too.
      sub.count = count;
    }

    sub.initialHandlers.add(handlers.onInitial);
    sub.updateHandlers.add(handlers.onUpdate);

    // Late joiner: replay cached initial.
    if (sub.cachedInitial !== null) {
      try {
        handlers.onInitial(sub.cachedInitial);
      } catch (err) {
        console.error("[terminal:bus-client] onInitial replay threw:", err);
      }
    }

    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      const s = this.barStreams.get(key);
      if (s === undefined) return;
      s.initialHandlers.delete(handlers.onInitial);
      s.updateHandlers.delete(handlers.onUpdate);
      if (s.initialHandlers.size === 0 && s.updateHandlers.size === 0) {
        this.barStreams.delete(key);
        if (s.pendingReqId !== null) this.barReqIdToKey.delete(s.pendingReqId);
        this.send({ t: "unsub-bars", symbol, resolution });
      }
    };
  }

  // --- status ---

  getStatus(): WsStatus {
    return this.wsStatus;
  }

  onStatus(handler: StatusHandler): () => void {
    this.statusHandlers.add(handler);
    handler(this.wsStatus);
    return () => {
      this.statusHandlers.delete(handler);
    };
  }

  setWsUrl(url: string): void {
    this.send({ t: "set-ws-url", url });
  }

  // --- TradingView bridge ---

  /**
   * Tell the SW to broadcast a `tv-change-symbol` to every tradingview.com
   * tab so the chart there follows the screener's current selection. The
   * SW does the actual `chrome.tabs.sendMessage` fan-out — see the SW
   * `bus.ts` dispatch.
   */
  publishTvSymbol(symbol: string): void {
    console.log(`[terminal:bus-client] publishTvSymbol → ${symbol}`);
    this.send({ t: "tv-change-symbol", symbol });
  }

  /**
   * Listen for `tv-symbol-changed` events the SW relays from the TV
   * content scripts (the user changed the symbol on tradingview.com). The
   * sidepanel uses this to drive the selected symbol on the global
   * channel so every widget follows.
   */
  onTvSymbolChanged(handler: TvSymbolHandler): () => void {
    this.tvSymbolHandlers.add(handler);
    return () => {
      this.tvSymbolHandlers.delete(handler);
    };
  }

  // --- Kite ---

  /** Subscribe to order_update events for an account. */
  subscribeKiteOrders(
    accountId: string,
    handler: KiteOrderHandler,
  ): () => void {
    let sub = this.kiteOrderSubs.get(accountId);
    if (sub === undefined) {
      sub = { handlers: new Set() };
      this.kiteOrderSubs.set(accountId, sub);
      this.send({ t: "kite-sub-orders", accountId });
    }
    sub.handlers.add(handler);
    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      const s = this.kiteOrderSubs.get(accountId);
      if (s === undefined) return;
      s.handlers.delete(handler);
      if (s.handlers.size === 0) {
        this.kiteOrderSubs.delete(accountId);
        this.send({ t: "kite-unsub-orders", accountId });
      }
    };
  }

  /** REST passthrough — payload shape per `op` (see KiteRestOp). */
  callKiteRest(
    accountId: string,
    op: KiteRestOp,
    payload?: unknown,
  ): Promise<unknown> {
    const reqId = this.nextReqId("k");
    return new Promise((resolve, reject) => {
      this.pendingKiteRest.set(reqId, { resolve, reject });
      this.send({ t: "kite-rest", reqId, accountId, op, payload });
    });
  }

  /** Probe `/user/profile` to confirm token validity. */
  verifyKiteToken(accountId: string): Promise<void> {
    const reqId = this.nextReqId("k");
    return new Promise((resolve, reject) => {
      this.pendingKiteRest.set(reqId, {
        resolve: () => resolve(),
        reject,
      });
      this.send({ t: "kite-verify", reqId, accountId });
    });
  }

  /**
   * Subscribe to per-account Kite-stream status updates. Today the stream
   * is the SW's `/orders` poller; the handler fires with "connecting" /
   * "connected" / "disconnected" depending on whether the most recent
   * poll succeeded.
   */
  onKiteStreamStatus(
    accountId: string,
    handler: KiteStreamStatusHandler,
  ): () => void {
    let set = this.kiteStreamStatusHandlers.get(accountId);
    if (set === undefined) {
      set = new Set();
      this.kiteStreamStatusHandlers.set(accountId, set);
    }
    set.add(handler);
    return () => {
      const s = this.kiteStreamStatusHandlers.get(accountId);
      if (s === undefined) return;
      s.delete(handler);
      if (s.size === 0) this.kiteStreamStatusHandlers.delete(accountId);
    };
  }

  onKiteAuthRequired(handler: KiteAuthRequiredHandler): () => void {
    this.kiteAuthRequiredHandlers.add(handler);
    return () => {
      this.kiteAuthRequiredHandlers.delete(handler);
    };
  }

  // ── Upstox ──────────────────────────────────────────────────────────────

  /** One-shot REST candle fetch (history + intraday). */
  fetchUpstoxBars(args: {
    instrumentKey: string;
    resolution: string;
    fromSec?: number;
    toSec?: number;
  }): Promise<FetchUpstoxBarsResult> {
    const reqId = this.nextReqId("u");
    const t0 = performance.now();
    console.log(
      `[t-getBars] bus-client send ${args.instrumentKey} res=${args.resolution} reqId=${reqId}`,
    );
    return new Promise<FetchUpstoxBarsResult>((resolve, reject) => {
      this.pendingUpstoxBars.set(reqId, {
        resolve: (r) => {
          const dur = performance.now() - t0;
          console.log(
            `[t-getBars] bus-client recv ${args.instrumentKey} bars=${r.bars.length} ` +
              `dur=${dur.toFixed(0)}ms`,
          );
          resolve(r);
        },
        reject,
      });
      this.send({
        t: "upstox-bars",
        reqId,
        instrumentKey: args.instrumentKey,
        resolution: args.resolution,
        ...(args.fromSec !== undefined ? { fromSec: args.fromSec } : {}),
        ...(args.toSec !== undefined ? { toSec: args.toSec } : {}),
      });
    });
  }

  /**
   * Pull "base" bars (1m or 1d) from Upstox to seed `LiveBucketBuilder`
   * on `subscribeBars` open. `kind` picks which endpoint the SW hits:
   *   - `today-minutes` → today's 1m intraday bars
   *   - `today-daily`   → today's in-progress 1d bar (returned as a
   *     single-element array)
   *   - `daily-bucket`  → daily bars from `bucketStartMs` through today
   */
  fetchUpstoxSeed(args: {
    instrumentKey: string;
    kind: "today-minutes" | "today-daily" | "daily-bucket";
    bucketStartMs?: number;
  }): Promise<UpstoxBar[]> {
    const reqId = this.nextReqId("us");
    return new Promise<UpstoxBar[]>((resolve, reject) => {
      this.pendingUpstoxSeed.set(reqId, { resolve, reject });
      this.send({
        t: "upstox-seed",
        reqId,
        instrumentKey: args.instrumentKey,
        kind: args.kind,
        ...(args.bucketStartMs !== undefined
          ? { bucketStartMs: args.bucketStartMs }
          : {}),
      });
    });
  }

  /**
   * Subscribe to live ticks for `instrumentKey` from the singleton
   * Upstox WebSocket. The SW ref-counts the upstream subscription, so
   * many callers on the same key share one WS sub.
   *
   * Realtime ticks only flow if `setUpstoxToken` has been called with a
   * valid access token. Without a token the feed stays closed; the
   * subscribe call still returns a cleanup function — useful for
   * idempotent mount/unmount paths.
   */
  subscribeUpstoxTicks(
    instrumentKey: string,
    handler: UpstoxTickHandler,
  ): () => void {
    let set = this.upstoxTickHandlers.get(instrumentKey);
    const fresh = set === undefined;
    if (set === undefined) {
      set = new Set();
      this.upstoxTickHandlers.set(instrumentKey, set);
    }
    set.add(handler);
    if (fresh) {
      this.send({ t: "upstox-sub-bars", instrumentKeys: [instrumentKey] });
    }
    return () => {
      const s = this.upstoxTickHandlers.get(instrumentKey);
      if (s === undefined) return;
      s.delete(handler);
      if (s.size === 0) {
        this.upstoxTickHandlers.delete(instrumentKey);
        this.send({
          t: "upstox-unsub-bars",
          instrumentKeys: [instrumentKey],
        });
      }
    };
  }

  /**
   * Phase B: subscribe to depth + LTPC for `instrumentKey`. Shares
   * the upstream `mode: "full"` subscription with bar ticks (the SW
   * hub only opens one upstream connection per instrument). Replays
   * the last-known snapshot to the handler synchronously if cached,
   * so the order ticket / DOM widget gets a price immediately.
   */
  subscribeUpstoxDepth(
    instrumentKey: string,
    handler: UpstoxDepthHandler,
  ): () => void {
    let set = this.upstoxDepthHandlers.get(instrumentKey);
    const fresh = set === undefined;
    if (set === undefined) {
      set = new Set();
      this.upstoxDepthHandlers.set(instrumentKey, set);
    }
    set.add(handler);
    if (fresh) {
      this.send({ t: "upstox-sub-depth", instrumentKeys: [instrumentKey] });
    }
    const cached = this.upstoxDepthCache.get(instrumentKey);
    if (cached !== undefined) {
      try {
        handler(cached);
      } catch (err) {
        console.warn("[bus-client] upstoxDepth replay threw:", err);
      }
    }
    return () => {
      const s = this.upstoxDepthHandlers.get(instrumentKey);
      if (s === undefined) return;
      s.delete(handler);
      if (s.size === 0) {
        this.upstoxDepthHandlers.delete(instrumentKey);
        this.upstoxDepthCache.delete(instrumentKey);
        this.send({
          t: "upstox-unsub-depth",
          instrumentKeys: [instrumentKey],
        });
      }
    };
  }

  /**
   * Subscribe to the live-series channel for `instrumentKey`. The SW
   * hub maintains today's 1m bars + today's 1d bar per instrument
   * and pushes:
   *   1. a `snapshot` event immediately (may be empty until seed
   *      lands or first WS frame arrives);
   *   2. `minute` events on every minute-bar state change;
   *   3. `daily` events on every today's-daily change.
   *
   * Shares the upstream WS subscription with bar-tick / depth
   * subscribers via the hub's ref-counting. Live state is dropped
   * by the hub on last unsubscribe — no idle bandwidth.
   */
  subscribeUpstoxLiveSeries(
    instrumentKey: string,
    handler: UpstoxLiveHandler,
  ): () => void {
    let set = this.upstoxLiveHandlers.get(instrumentKey);
    const fresh = set === undefined;
    if (set === undefined) {
      set = new Set();
      this.upstoxLiveHandlers.set(instrumentKey, set);
    }
    set.add(handler);
    if (fresh) {
      this.send({
        t: "upstox-sub-live-series",
        instrumentKeys: [instrumentKey],
      });
    }
    return () => {
      const s = this.upstoxLiveHandlers.get(instrumentKey);
      if (s === undefined) return;
      s.delete(handler);
      if (s.size === 0) {
        this.upstoxLiveHandlers.delete(instrumentKey);
        this.send({
          t: "upstox-unsub-live-series",
          instrumentKeys: [instrumentKey],
        });
      }
    };
  }

  /** Hand the SW the access token to use for the realtime feed. */
  setUpstoxToken(token: string | null): void {
    this.send({ t: "upstox-set-token", token });
  }

  /**
   * One-shot fetch of day-fixed quote details (UC, LC, previous close)
   * for an Upstox instrument key. The SW caches the result for an hour,
   * so rapid re-selects of the same symbol don't round-trip again.
   * Resolves with an empty object when the SW couldn't satisfy the
   * request (no token, auth failed, unsupported key) — callers should
   * treat absent fields as "no data" and render a placeholder.
   */
  fetchUpstoxQuoteDetails(
    instrumentKey: string,
  ): Promise<UpstoxQuoteDetails> {
    const reqId = this.nextReqId("uq");
    return new Promise<UpstoxQuoteDetails>((resolve, reject) => {
      this.pendingUpstoxQuoteDetails.set(reqId, { resolve, reject });
      this.send({ t: "fetch-upstox-quote-details", reqId, instrumentKey });
    });
  }

  onUpstoxFeedStatus(handler: UpstoxFeedStatusHandler): () => void {
    this.upstoxFeedStatusHandlers.add(handler);
    // Snapshot current status synchronously.
    try {
      handler(this.upstoxFeedStatus);
    } catch {
      /* ignore */
    }
    return () => {
      this.upstoxFeedStatusHandlers.delete(handler);
    };
  }

  // --- internal ---

  private nextReqId(prefix: string): string {
    return `${prefix}${this.reqSeq++}`;
  }

  private send(msg: ClientMsg): void {
    if (this.port === null) {
      console.warn("[terminal:bus-client] send with no port — reconnecting");
      this.connect();
    }
    try {
      this.port?.postMessage(msg);
    } catch (err) {
      console.error("[terminal:bus-client] postMessage failed:", err);
    }
  }

  private handleMessage(msg: ServerMsg): void {
    switch (msg.t) {
      case "quote": {
        const set = this.quoteHandlers.get(msg.symbol);
        if (set === undefined) return;
        for (const h of set) {
          try {
            h(msg.symbol, msg.data);
          } catch (err) {
            console.error("[terminal:bus-client] quote handler threw:", err);
          }
        }
        return;
      }
      case "bars-result": {
        // 1) Streaming bar subscription initial response?
        const streamKey = this.barReqIdToKey.get(msg.reqId);
        if (streamKey !== undefined) {
          this.barReqIdToKey.delete(msg.reqId);
          const sub = this.barStreams.get(streamKey);
          if (sub !== undefined) {
            sub.pendingReqId = null;
            if (msg.error !== undefined) {
              console.warn(
                `[terminal:bus-client] sub-bars error for ${streamKey}:`,
                msg.error,
              );
              // Drop the empty subscription so the next caller can retry.
              this.barStreams.delete(streamKey);
            } else if (msg.bars !== undefined) {
              sub.cachedInitial = msg.bars;
              for (const h of sub.initialHandlers) {
                try {
                  h(msg.bars);
                } catch (err) {
                  console.error(
                    "[terminal:bus-client] onInitial handler threw:",
                    err,
                  );
                }
              }
            }
          }
          return;
        }
        // 2) One-shot bars / more-bars (existing chart-hub path).
        const p = this.pendingBars.get(msg.reqId) ?? this.pendingMore.get(msg.reqId);
        if (p === undefined) return;
        if (this.pendingBars.delete(msg.reqId)) {
          const pb = p as PendingBars;
          if (msg.error !== undefined) {
            pb.reject(new Error(msg.error));
          } else if (msg.chartId !== undefined && msg.bars !== undefined) {
            pb.resolve({ chartId: msg.chartId, bars: msg.bars });
          } else {
            pb.reject(new Error("bars-result missing chartId/bars"));
          }
        } else if (this.pendingMore.delete(msg.reqId)) {
          const pm = p as PendingMore;
          if (msg.error !== undefined) pm.reject(new Error(msg.error));
          else if (msg.bars !== undefined) pm.resolve(msg.bars);
          else pm.reject(new Error("more-bars-result missing bars"));
        }
        return;
      }
      case "bars-update": {
        const key = `${msg.symbol}|${msg.resolution}`;
        const sub = this.barStreams.get(key);
        if (sub === undefined) return;
        for (const h of sub.updateHandlers) {
          try {
            h(msg.bars);
          } catch (err) {
            console.error("[terminal:bus-client] onUpdate handler threw:", err);
          }
        }
        return;
      }
      case "search-result": {
        const p = this.pendingSearch.get(msg.reqId);
        if (p === undefined) return;
        this.pendingSearch.delete(msg.reqId);
        if (msg.error !== undefined) p.reject(new Error(msg.error));
        else p.resolve(msg.results ?? []);
        return;
      }
      case "scan-result": {
        const p = this.pendingScan.get(msg.reqId);
        if (p === undefined) return;
        this.pendingScan.delete(msg.reqId);
        if (msg.error !== undefined) {
          p.reject(new Error(msg.error));
        } else if (msg.response !== undefined) {
          p.resolve(msg.response);
        } else {
          p.reject(new Error("scan-result missing response"));
        }
        return;
      }
      case "ws-status": {
        this.wsStatus = msg.status;
        for (const h of this.statusHandlers) {
          try {
            h(msg.status);
          } catch (err) {
            console.error("[terminal:bus-client] status handler threw:", err);
          }
        }
        return;
      }
      case "alert-fired": {
        // Placeholder — Milestone 4 hooks alerts into a toast.
        console.log("[terminal:bus-client] alert fired:", msg);
        return;
      }
      case "tv-symbol-changed": {
        for (const h of this.tvSymbolHandlers) {
          try {
            h(msg.symbol);
          } catch (err) {
            console.error("[terminal:bus-client] tv handler threw:", err);
          }
        }
        return;
      }
      case "kite-order-update": {
        const sub = this.kiteOrderSubs.get(msg.accountId);
        if (sub === undefined) return;
        for (const h of sub.handlers) {
          try {
            h(msg.accountId, msg.order);
          } catch (err) {
            console.error("[terminal:bus-client] kite order handler threw:", err);
          }
        }
        return;
      }
      case "kite-rest-result": {
        const p = this.pendingKiteRest.get(msg.reqId);
        if (p === undefined) return;
        this.pendingKiteRest.delete(msg.reqId);
        if (msg.ok) p.resolve(msg.data);
        else p.reject(new Error(msg.error ?? `HTTP ${msg.status ?? 0}`));
        return;
      }
      case "kite-stream-status": {
        const set = this.kiteStreamStatusHandlers.get(msg.accountId);
        if (set === undefined) return;
        for (const h of set) {
          try {
            h(msg.accountId, msg.status);
          } catch (err) {
            console.error(
              "[terminal:bus-client] kite stream-status handler threw:",
              err,
            );
          }
        }
        return;
      }
      case "kite-auth-required": {
        for (const h of this.kiteAuthRequiredHandlers) {
          try {
            h(msg.accountId);
          } catch (err) {
            console.error("[terminal:bus-client] kite auth handler threw:", err);
          }
        }
        return;
      }
      case "upstox-bars-result": {
        const p = this.pendingUpstoxBars.get(msg.reqId);
        if (p === undefined) return;
        this.pendingUpstoxBars.delete(msg.reqId);
        if (msg.error !== undefined) {
          p.reject(new Error(msg.error));
        } else {
          p.resolve({
            bars: msg.bars ?? [],
            endOfData: msg.endOfData === true,
          });
        }
        return;
      }
      case "upstox-seed-result": {
        const p = this.pendingUpstoxSeed.get(msg.reqId);
        if (p === undefined) return;
        this.pendingUpstoxSeed.delete(msg.reqId);
        if (msg.error !== undefined) {
          p.reject(new Error(msg.error));
        } else {
          p.resolve(msg.bars ?? []);
        }
        return;
      }
      case "upstox-quote-details-result": {
        const p = this.pendingUpstoxQuoteDetails.get(msg.reqId);
        if (p === undefined) return;
        this.pendingUpstoxQuoteDetails.delete(msg.reqId);
        if (msg.error !== undefined) {
          p.reject(new Error(msg.error));
        } else {
          p.resolve({
            ucl: msg.ucl,
            lcl: msg.lcl,
            prevClose: msg.prevClose,
          });
        }
        return;
      }
      case "upstox-bar-tick": {
        const set = this.upstoxTickHandlers.get(msg.instrumentKey);
        if (set === undefined) return;
        const tick = {
          interval: msg.interval,
          ts: msg.ts,
          open: msg.open,
          high: msg.high,
          low: msg.low,
          close: msg.close,
          volume: msg.volume,
        };
        for (const h of set) {
          try {
            h(msg.instrumentKey, tick);
          } catch (err) {
            console.error(
              "[terminal:bus-client] upstox tick handler threw:",
              err,
            );
          }
        }
        return;
      }
      case "upstox-depth-tick": {
        const snap: UpstoxDepthSnapshot = {
          instrumentKey: msg.instrumentKey,
          depth: msg.depth,
          ltp: msg.ltp,
          ltt: msg.ltt,
          ltq: msg.ltq,
          cp: msg.cp,
        };
        // Cache so newly-attaching subscribers get an immediate snapshot.
        this.upstoxDepthCache.set(msg.instrumentKey, snap);
        const set = this.upstoxDepthHandlers.get(msg.instrumentKey);
        if (set === undefined) return;
        for (const h of set) {
          try {
            h(snap);
          } catch (err) {
            console.error(
              "[terminal:bus-client] upstox depth handler threw:",
              err,
            );
          }
        }
        return;
      }
      case "upstox-live-snapshot": {
        const set = this.upstoxLiveHandlers.get(msg.instrumentKey);
        if (set === undefined) return;
        const ev: UpstoxLiveEvent = {
          kind: "snapshot",
          minuteBars: msg.minuteBars,
          dailyBar: msg.dailyBar,
        };
        for (const h of set) {
          try {
            h(ev);
          } catch (err) {
            console.error("[bus-client] upstox live snapshot handler threw:", err);
          }
        }
        return;
      }
      case "upstox-live-minute": {
        const set = this.upstoxLiveHandlers.get(msg.instrumentKey);
        if (set === undefined) return;
        const ev: UpstoxLiveEvent = { kind: "minute", bar: msg.bar };
        for (const h of set) {
          try {
            h(ev);
          } catch (err) {
            console.error("[bus-client] upstox live minute handler threw:", err);
          }
        }
        return;
      }
      case "upstox-live-daily": {
        const set = this.upstoxLiveHandlers.get(msg.instrumentKey);
        if (set === undefined) return;
        const ev: UpstoxLiveEvent = { kind: "daily", bar: msg.bar };
        for (const h of set) {
          try {
            h(ev);
          } catch (err) {
            console.error("[bus-client] upstox live daily handler threw:", err);
          }
        }
        return;
      }
      case "upstox-feed-status": {
        this.upstoxFeedStatus = msg.status;
        for (const h of this.upstoxFeedStatusHandlers) {
          try {
            h(msg.status);
          } catch (err) {
            console.error(
              "[terminal:bus-client] upstox feed-status handler threw:",
              err,
            );
          }
        }
        return;
      }
    }
  }

  private failAllPending(err: Error): void {
    for (const p of this.pendingBars.values()) p.reject(err);
    this.pendingBars.clear();
    for (const p of this.pendingMore.values()) p.reject(err);
    this.pendingMore.clear();
    for (const p of this.pendingSearch.values()) p.reject(err);
    this.pendingSearch.clear();
    for (const p of this.pendingScan.values()) p.reject(err);
    this.pendingScan.clear();
    for (const p of this.pendingKiteRest.values()) p.reject(err);
    this.pendingKiteRest.clear();
    for (const p of this.pendingUpstoxBars.values()) p.reject(err);
    this.pendingUpstoxBars.clear();
    for (const p of this.pendingUpstoxSeed.values()) p.reject(err);
    this.pendingUpstoxSeed.clear();
    for (const p of this.pendingUpstoxQuoteDetails.values()) p.reject(err);
    this.pendingUpstoxQuoteDetails.clear();

    // Bar streams: drop any pending initial-fetch reqId; keep handlers so
    // callers can re-subscribe when the SW reconnects.
    this.barReqIdToKey.clear();
    for (const sub of this.barStreams.values()) {
      sub.pendingReqId = null;
      sub.cachedInitial = null;
    }
  }
}

type TimeoutHandle = ReturnType<typeof setTimeout> | null;

function scheduleTimeout(
  ms: number | undefined,
  onFire: () => void,
): TimeoutHandle {
  if (ms === undefined || ms <= 0) return null;
  return setTimeout(onFire, ms);
}

function cancelTimeout(handle: TimeoutHandle): void {
  if (handle !== null) clearTimeout(handle);
}

/** Lazy-initialised singleton — sidepanel never needs more than one. */
let instance: BusClient | null = null;
export function getBusClient(): BusClient {
  if (instance === null) {
    instance = new BusClient();
    instance.connect();
  }
  return instance;
}

