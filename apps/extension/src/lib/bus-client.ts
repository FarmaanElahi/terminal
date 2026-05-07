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
  type KiteTick,
  type KiteTickMode,
  type QuoteData,
  type ScanQuery,
  type ScanResponse,
  type ServerMsg,
  type SymbolHit,
  type WsStatus,
} from "./protocol.js";

type QuoteHandler = (symbol: string, data: QuoteData) => void;
type StatusHandler = (status: WsStatus) => void;
type BarUpdateHandler = (bars: Bar[]) => void;
type BarInitialHandler = (bars: Bar[]) => void;
type TvSymbolHandler = (symbol: string) => void;
type KiteTickHandler = (accountId: string, tick: KiteTick) => void;
type KiteOrderHandler = (accountId: string, order: KiteOrder) => void;
type KiteWsStatusHandler = (accountId: string, status: WsStatus) => void;
type KiteAuthRequiredHandler = (accountId: string) => void;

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

interface KiteTickStreamSub {
  /** token → set of handlers (per-handler so unsubscribe can be precise). */
  perToken: Map<number, Set<KiteTickHandler>>;
  /** Highest mode any handler asked for — re-sent on every add. */
  highestMode: KiteTickMode;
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
  private readonly kiteTickSubs = new Map<string, KiteTickStreamSub>();
  private readonly kiteOrderSubs = new Map<string, KiteOrderStreamSub>();
  private readonly kiteWsStatusHandlers = new Map<string, Set<KiteWsStatusHandler>>();
  private readonly kiteAuthRequiredHandlers = new Set<KiteAuthRequiredHandler>();
  private readonly pendingKiteRest = new Map<string, PendingKiteRest>();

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
  ): Promise<{ chartId: string; bars: Bar[] }> {
    const reqId = this.nextReqId("b");
    return new Promise((resolve, reject) => {
      this.pendingBars.set(reqId, { resolve, reject });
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
  scan(query: ScanQuery): Promise<ScanResponse> {
    const reqId = this.nextReqId("z");
    return new Promise((resolve, reject) => {
      this.pendingScan.set(reqId, { resolve, reject });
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
      };
      this.barStreams.set(key, sub);
      const reqId = this.nextReqId("sb");
      sub.pendingReqId = reqId;
      this.barReqIdToKey.set(reqId, key);
      this.send({ t: "sub-bars", reqId, symbol, resolution, count });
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

  /**
   * Subscribe to Kite ticks for a set of `instrument_token`s on an account.
   * The handler fires for every matching tick arriving on the SW's WS.
   */
  subscribeKiteTicks(
    accountId: string,
    tokens: readonly number[],
    mode: KiteTickMode,
    handler: KiteTickHandler,
  ): () => void {
    let sub = this.kiteTickSubs.get(accountId);
    if (sub === undefined) {
      sub = { perToken: new Map(), highestMode: mode };
      this.kiteTickSubs.set(accountId, sub);
    }
    if (modeRank(mode) > modeRank(sub.highestMode)) sub.highestMode = mode;
    const newlySubscribed: number[] = [];
    for (const t of tokens) {
      let set = sub.perToken.get(t);
      if (set === undefined) {
        set = new Set();
        sub.perToken.set(t, set);
        newlySubscribed.push(t);
      }
      set.add(handler);
    }
    if (newlySubscribed.length > 0) {
      this.send({
        t: "kite-sub-ticks",
        accountId,
        tokens: newlySubscribed,
        mode,
      });
    }
    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      const s = this.kiteTickSubs.get(accountId);
      if (s === undefined) return;
      const removed: number[] = [];
      for (const t of tokens) {
        const set = s.perToken.get(t);
        if (set === undefined) continue;
        set.delete(handler);
        if (set.size === 0) {
          s.perToken.delete(t);
          removed.push(t);
        }
      }
      if (removed.length > 0) {
        this.send({ t: "kite-unsub-ticks", accountId, tokens: removed });
      }
      if (s.perToken.size === 0) this.kiteTickSubs.delete(accountId);
    };
  }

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

  /** Trigger `chrome.identity.launchWebAuthFlow`; resolves on success. */
  startKiteOauth(
    accountId: string,
  ): Promise<{ userId?: string; loginTime?: string }> {
    const reqId = this.nextReqId("k");
    return new Promise((resolve, reject) => {
      this.pendingKiteRest.set(reqId, {
        resolve: (data) =>
          resolve(
            (data ?? {}) as { userId?: string; loginTime?: string },
          ),
        reject,
      });
      this.send({ t: "kite-oauth", reqId, accountId });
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

  onKiteWsStatus(
    accountId: string,
    handler: KiteWsStatusHandler,
  ): () => void {
    let set = this.kiteWsStatusHandlers.get(accountId);
    if (set === undefined) {
      set = new Set();
      this.kiteWsStatusHandlers.set(accountId, set);
    }
    set.add(handler);
    return () => {
      const s = this.kiteWsStatusHandlers.get(accountId);
      if (s === undefined) return;
      s.delete(handler);
      if (s.size === 0) this.kiteWsStatusHandlers.delete(accountId);
    };
  }

  onKiteAuthRequired(handler: KiteAuthRequiredHandler): () => void {
    this.kiteAuthRequiredHandlers.add(handler);
    return () => {
      this.kiteAuthRequiredHandlers.delete(handler);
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
      case "kite-tick": {
        const sub = this.kiteTickSubs.get(msg.accountId);
        if (sub === undefined) return;
        const handlers = sub.perToken.get(msg.tick.instrument_token);
        if (handlers === undefined) return;
        for (const h of handlers) {
          try {
            h(msg.accountId, msg.tick);
          } catch (err) {
            console.error("[terminal:bus-client] kite tick handler threw:", err);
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
      case "kite-ws-status": {
        const set = this.kiteWsStatusHandlers.get(msg.accountId);
        if (set === undefined) return;
        for (const h of set) {
          try {
            h(msg.accountId, msg.status);
          } catch (err) {
            console.error("[terminal:bus-client] kite ws-status handler threw:", err);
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

    // Bar streams: drop any pending initial-fetch reqId; keep handlers so
    // callers can re-subscribe when the SW reconnects.
    this.barReqIdToKey.clear();
    for (const sub of this.barStreams.values()) {
      sub.pendingReqId = null;
      sub.cachedInitial = null;
    }
  }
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

function modeRank(m: KiteTickMode): number {
  return m === "ltp" ? 1 : m === "quote" ? 2 : 3;
}
