import { CandleBuilder, type BuiltCandle } from "@terminal/shared";
import type {
  BackendSymbolItem,
  RawBar,
} from "../providers/market-data-provider";
import { ProviderRouter } from "../providers/provider-router";
import {
  UpstoxWsClient,
  type MarketStatusEvent,
  type UpstoxTick,
} from "../providers/upstox-ws-client";
import {
  TradingViewClient,
  type TvStatusEvent,
} from "../providers/tradingview-client";
import { TradingViewProvider } from "../providers/tradingview-provider";
import symbolsCatalog from "../symbols.json";

interface InMemStore {
  bars: Map<number, RawBar>;
  earliestTime: number;
  noMoreOlderData: boolean;
}

interface ChartSession {
  chartId: string;
  symbol: string;
  resolution: string;
  providerId?: "upstox" | "tradingview";
}

const MAX_CACHED_SERIES = 200;
const MAX_CANDLES_PER_SERIES = 10000;

export function normalizeResolutionKey(resolution: string): string {
  const clean = resolution.trim().toUpperCase();
  if (clean === "D" || clean === "1D") return "1D";
  if (clean === "W" || clean === "1W") return "1W";
  if (clean === "M" || clean === "1M") return "1M";
  return clean;
}

function parseResolution(resolution: string): {
  unit: string;
  interval: number;
  isDailyOrAbove: boolean;
} {
  const resUpper = resolution.toUpperCase().trim();
  if (resUpper === "D" || resUpper === "1D") {
    return { unit: "days", interval: 1, isDailyOrAbove: true };
  }
  if (resUpper === "W" || resUpper === "1W") {
    return { unit: "weeks", interval: 1, isDailyOrAbove: true };
  }
  if (resUpper === "M" || resUpper === "1M") {
    return { unit: "months", interval: 1, isDailyOrAbove: true };
  }
  let num = parseInt(resolution, 10);
  if (isNaN(num) || num <= 0) num = 1;
  return { unit: "minutes", interval: num, isDailyOrAbove: false };
}

export class ChartHubDO implements DurableObject {
  private readonly router = new ProviderRouter();
  private readonly symbolsMap = new Map<string, BackendSymbolItem>();
  private readonly symbolStores = new Map<string, InMemStore>();
  private readonly storeAccessOrder: string[] = []; // LRU tracking
  private readonly inFlightFetches = new Map<string, Promise<void>>();
  private readonly connections = new Map<WebSocket, Map<string, ChartSession>>();

  // Upstox realtime streaming & configurable batch broadcasting
  private readonly upstoxClient: UpstoxWsClient;
  private lastUpstoxStatus: MarketStatusEvent;
  private lastTvStatus: TvStatusEvent;
  private readonly throttleMs: number;
  private readonly candleBuilders = new Map<string, CandleBuilder>();
  private readonly pendingBarBroadcasts = new Map<string, RawBar>();
  private broadcastTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly instrumentKeyToSymbols = new Map<string, Set<string>>();
  private readonly instrumentKeyRefCount = new Map<string, number>();
  private readonly chartIdToInstrumentKey = new Map<string, string>();
  private readonly chartIdToSeriesKey = new Map<string, string>();

  // Native TradingView universal fallback client & provider
  private readonly tvClient: TradingViewClient;
  private readonly tvProvider: TradingViewProvider;

  constructor(_state: DurableObjectState, private readonly env: any) {
    // Populate backend symbol catalog with bundled seed
    if (Array.isArray(symbolsCatalog.symbols)) {
      for (const item of symbolsCatalog.symbols as BackendSymbolItem[]) {
        this.symbolsMap.set(item.s, item);
      }
    }
    // Asynchronously load compact symbol lookup from R2 if available
    void this.loadCompactSymbolsFromR2();

    const token =
      this.env?.upstock_read_token || this.env?.UPSTOX_READ_TOKEN || null;
    const configuredThrottle = Number(this.env?.TICK_THROTTLE_MS);
    this.throttleMs =
      !isNaN(configuredThrottle) && configuredThrottle >= 0
        ? configuredThrottle
        : 250;

    this.lastUpstoxStatus = {
      type: "market_status",
      provider: "upstox",
      status: token ? "idle" : "connection_error",
      message: token
        ? undefined
        : "Missing Upstox read token in Cloudflare secret store (upstock_read_token)",
      timestamp: Date.now(),
    };

    this.lastTvStatus = {
      type: "market_status",
      provider: "tradingview",
      status: "idle",
      timestamp: Date.now(),
    };

    const idleTimeoutEnv = Number(this.env?.UPSTOX_IDLE_TIMEOUT_MS);
    const idleTimeoutMs =
      !isNaN(idleTimeoutEnv) && idleTimeoutEnv >= 0 ? idleTimeoutEnv : 60000;

    this.upstoxClient = new UpstoxWsClient({
      token,
      idleTimeoutMs,
      onStatusChange: (status) => this.handleMarketStatusChange(status),
      onTick: (tick) => this.handleUpstoxTick(tick),
    });

    this.tvClient = new TradingViewClient({
      onBarUpdate: (symbol, resolution, bar) =>
        this.handleTvBarUpdate(symbol, resolution, bar),
      onStatusChange: (status) => this.handleTvStatusChange(status),
    });
    this.tvProvider = new TradingViewProvider(this.tvClient);
    this.router.setFallbackProvider(this.tvProvider);

    // Asynchronously resolve token from secret store if not set synchronously
    if (!token) {
      void this.ensureTokenResolved();
    }
  }

  applyToken(token: string | null): void {
    if (!token) return;
    this.upstoxClient.setToken(token);
    if (
      this.lastUpstoxStatus.status === "connection_error" &&
      this.lastUpstoxStatus.message?.includes("Missing Upstox read token")
    ) {
      this.lastUpstoxStatus = {
        type: "market_status",
        provider: "upstox",
        status: "idle",
        timestamp: Date.now(),
      };
    }
  }

  async ensureTokenResolved(): Promise<string | null> {
    if (this.env?.UPSTOX_SECRET && typeof this.env.UPSTOX_SECRET.get === "function") {
      try {
        const val = await this.env.UPSTOX_SECRET.get();
        if (typeof val === "string" && val.trim().length > 0) {
          const t = val.trim();
          this.applyToken(t);
          return t;
        }
      } catch (err) {
        console.warn("[ChartHubDO] UPSTOX_SECRET.get() error:", err);
      }
    }

    if (typeof this.env?.upstock_read_token === "string" && this.env.upstock_read_token.trim().length > 0) {
      const val = this.env.upstock_read_token.trim();
      this.applyToken(val);
      return val;
    }

    if (typeof this.env?.UPSTOX_READ_TOKEN === "string" && this.env.UPSTOX_READ_TOKEN.trim().length > 0) {
      const val = this.env.UPSTOX_READ_TOKEN.trim();
      this.applyToken(val);
      return val;
    }

    return null;
  }

  async loadCompactSymbolsFromR2(): Promise<number> {
    if (!this.env?.SYMBOLS_BUCKET) return 0;
    try {
      const obj = await this.env.SYMBOLS_BUCKET.get("symbols-compact.json");
      if (!obj) return 0;
      const text = await obj.text();
      const items = JSON.parse(text) as BackendSymbolItem[];
      if (Array.isArray(items)) {
        for (const item of items) {
          if (item?.s) {
            this.symbolsMap.set(item.s, item);
          }
        }
        return items.length;
      }
    } catch (err) {
      console.warn("[ChartHubDO] failed to load compact symbols from R2:", err);
    }
    return 0;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // Internal hook: reload symbols from R2
    if (url.pathname === "/internal/reload-symbols") {
      const count = await this.loadCompactSymbolsFromR2();
      return new Response(
        JSON.stringify({ ok: true, count, total: this.symbolsMap.size }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    // WebSocket upgrade path
    if (
      request.headers.get("Upgrade")?.toLowerCase() === "websocket" ||
      url.pathname === "/ws"
    ) {
      const incomingToken =
        request.headers.get("x-upstox-token") ||
        url.searchParams.get("upstox_token");
      if (incomingToken) {
        this.applyToken(incomingToken);
      } else {
        void this.ensureTokenResolved();
      }

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);

      server.accept();
      this.handleWebSocket(server);

      return new Response(null, {
        status: 101,
        webSocket: client,
      });
    }

    return new Response("ChartHubDO active", { status: 200 });
  }

  private resolveProviderIdForSymbol(symbol: string): "upstox" | "tradingview" {
    let symbolItem = this.symbolsMap.get(symbol);
    if (!symbolItem) {
      const parts = symbol.split(":");
      const exch = parts.length > 1 ? parts[0] : "TV";
      const name = parts.length > 1 ? parts[1] : symbol;
      symbolItem = { s: symbol, n: name, d: name, type: "stock", exch };
    }
    const provider = this.router.getProviderForSymbol(symbolItem);
    return provider?.id === "upstox" ? "upstox" : "tradingview";
  }

  private handleMarketStatusChange(status: MarketStatusEvent): void {
    this.lastUpstoxStatus = status;
    for (const [ws, sessions] of this.connections.entries()) {
      const hasUpstox = Array.from(sessions.values()).some(
        (s) => s.providerId === "upstox",
      );
      if (hasUpstox || sessions.size === 0) {
        this.sendSafe(ws, status);
      }
    }
  }

  private handleTvStatusChange(status: TvStatusEvent): void {
    this.lastTvStatus = status;
    for (const [ws, sessions] of this.connections.entries()) {
      const hasTv = Array.from(sessions.values()).some(
        (s) => s.providerId === "tradingview",
      );
      if (hasTv || sessions.size === 0) {
        this.sendSafe(ws, status);
      }
    }
  }

  private handleTvBarUpdate(symbol: string, resolution: string, bar: RawBar): void {
    const seriesKey = `${symbol}:${normalizeResolutionKey(resolution)}`;
    this.onBarUpdate(seriesKey, bar);
  }

  private handleWebSocket(ws: WebSocket): void {
    this.connections.set(ws, new Map());

    // Initially push idle hub status to newly connected client
    this.sendSafe(ws, {
      type: "market_status",
      status: "idle",
      message: "Connected to Market Data Hub",
      timestamp: Date.now(),
    });

    ws.addEventListener("message", async (event) => {
      try {
        const raw = typeof event.data === "string" ? event.data : "";
        if (!raw) return;
        const msg = JSON.parse(raw);
        await this.handleClientMessage(ws, msg);
      } catch (err) {
        console.error("[ChartHubDO] message handling error:", err);
      }
    });

    const cleanup = () => {
      const sessions = this.connections.get(ws);
      if (sessions) {
        for (const chartId of sessions.keys()) {
          this.unsubscribeChart(chartId);
        }
      }
      this.connections.delete(ws);
    };

    ws.addEventListener("close", cleanup);
    ws.addEventListener("error", cleanup);
  }

  private async handleClientMessage(ws: WebSocket, msg: any): Promise<void> {
    const chartSessions = this.connections.get(ws);
    if (!chartSessions) return;

    const { type } = msg;

    // Handle keepalive heartbeat ping
    if (type === "ping") {
      this.sendSafe(ws, { type: "pong", timestamp: Date.now() });
      return;
    }

    const { chartId } = msg;
    if (!chartId || typeof chartId !== "string") return;

    switch (type) {
      case "chart:init": {
        chartSessions.set(chartId, {
          chartId,
          symbol: msg.symbol || "NSE:NIFTY",
          resolution: msg.resolution || "15",
          providerId: this.resolveProviderIdForSymbol(msg.symbol || "NSE:NIFTY"),
        });
        break;
      }

      case "chart:get_bars": {
        const {
          reqId,
          symbol,
          resolution,
          toSec,
          countBack = 300,
          firstDataRequest = false,
        } = msg;

        try {
          const result = await this.getBars({
            symbol,
            resolution,
            toSec: Number(toSec),
            countBack: Number(countBack),
            firstDataRequest: Boolean(firstDataRequest),
          });

          this.sendSafe(ws, {
            type: "chart:bars_result",
            chartId,
            reqId,
            bars: result.bars,
            noData: result.noData,
          });
        } catch (err) {
          this.sendSafe(ws, {
            type: "chart:error",
            chartId,
            reqId,
            error: err instanceof Error ? err.message : String(err),
          });
        }
        break;
      }

      case "chart:subscribe": {
        const session: ChartSession = chartSessions.get(chartId) || {
          chartId,
          symbol: msg.symbol,
          resolution: msg.resolution,
        };
        const prevSymbol = session.symbol;
        const prevResolution = session.resolution;

        if (prevSymbol !== msg.symbol || prevResolution !== msg.resolution) {
          this.unsubscribeChart(chartId);
        }

        const providerId = this.resolveProviderIdForSymbol(msg.symbol);
        session.symbol = msg.symbol;
        session.resolution = msg.resolution;
        session.providerId = providerId;
        chartSessions.set(chartId, session);

        this.subscribeChart(chartId, msg.symbol, msg.resolution);

        // Immediately notify client of active provider status for this chart
        if (providerId === "tradingview") {
          const tvReady = this.tvClient.isReady || this.lastTvStatus.status === "connected";
          const statusEvent: TvStatusEvent = {
            type: "market_status",
            provider: "tradingview",
            status: tvReady ? "connected" : "connecting",
            message: tvReady
              ? "TradingView live feed connected"
              : "Connecting to TradingView live feed...",
            timestamp: Date.now(),
          };
          this.lastTvStatus = statusEvent;
          this.sendSafe(ws, statusEvent);
        } else {
          this.sendSafe(ws, this.lastUpstoxStatus);
        }
        break;
      }

      case "chart:unsubscribe": {
        this.unsubscribeChart(chartId);
        chartSessions.delete(chartId);
        break;
      }

      case "chart:close": {
        this.unsubscribeChart(chartId);
        chartSessions.delete(chartId);
        break;
      }
    }
  }

  private subscribeChart(chartId: string, symbol: string, resolution: string): void {
    let symbolItem = this.symbolsMap.get(symbol);
    if (!symbolItem) {
      const parts = symbol.split(":");
      const exch = parts.length > 1 ? parts[0] : "TV";
      const name = parts.length > 1 ? parts[1] : symbol;
      symbolItem = { s: symbol, n: name, d: name, type: "stock", exch };
    }

    let provider = this.router.getProviderForSymbol(symbolItem);
    if (!provider) {
      provider = this.tvProvider;
    }

    let instrumentKey = provider.resolveInstrumentKey(symbolItem);
    if (!instrumentKey) {
      instrumentKey = this.tvProvider.resolveInstrumentKey(symbolItem);
      provider = this.tvProvider;
    }
    if (!instrumentKey) return;

    this.chartIdToInstrumentKey.set(chartId, instrumentKey);
    const normRes = normalizeResolutionKey(resolution);
    const chartKey = `${symbol}:${normRes}`;
    this.chartIdToSeriesKey.set(chartId, chartKey);

    let symbolsSet = this.instrumentKeyToSymbols.get(instrumentKey);
    if (!symbolsSet) {
      symbolsSet = new Set();
      this.instrumentKeyToSymbols.set(instrumentKey, symbolsSet);
    }
    symbolsSet.add(symbol);

    const prevCount = this.instrumentKeyRefCount.get(instrumentKey) || 0;
    this.instrumentKeyRefCount.set(instrumentKey, prevCount + 1);

    if (provider.id === "upstox") {
      if (prevCount === 0) {
        this.upstoxClient.subscribe([instrumentKey]);
      }
    } else {
      // TradingView live subscription
      void this.tvClient.subscribeLive(chartKey, symbol, normRes);
    }

    // Ensure CandleBuilder is ready in RAM
    this.getOrCreateCandleBuilder(symbol, resolution);
  }

  private unsubscribeChart(chartId: string): void {
    const instrumentKey = this.chartIdToInstrumentKey.get(chartId);
    if (!instrumentKey) return;

    this.chartIdToInstrumentKey.delete(chartId);
    const seriesKey = this.chartIdToSeriesKey.get(chartId);
    this.chartIdToSeriesKey.delete(chartId);

    const prevCount = this.instrumentKeyRefCount.get(instrumentKey) || 0;
    const newCount = Math.max(0, prevCount - 1);
    if (newCount === 0) {
      this.instrumentKeyRefCount.delete(instrumentKey);
      this.instrumentKeyToSymbols.delete(instrumentKey);
      if (instrumentKey.startsWith("NSE_") || instrumentKey.startsWith("BSE_")) {
        this.upstoxClient.unsubscribe([instrumentKey]);
      } else if (seriesKey) {
        this.tvClient.unsubscribeLive(seriesKey);
      }
    } else {
      this.instrumentKeyRefCount.set(instrumentKey, newCount);
    }
  }

  private handleUpstoxTick(tick: UpstoxTick): void {
    const symbols = this.instrumentKeyToSymbols.get(tick.instrumentKey);
    if (!symbols || symbols.size === 0) return;

    for (const symbol of symbols) {
      // Collect all resolutions actively watched for this symbol
      const activeResolutions = new Set<string>();
      for (const sessions of this.connections.values()) {
        for (const session of sessions.values()) {
          if (session.symbol === symbol) {
            activeResolutions.add(session.resolution);
          }
        }
      }

      for (const resolution of activeResolutions) {
        const builder = this.getOrCreateCandleBuilder(symbol, resolution);
        builder.addTick({
          timestamp: tick.timestamp,
          price: tick.price,
          volume: tick.volume,
        });
      }
    }
  }

  private getOrCreateCandleBuilder(symbol: string, resolution: string): CandleBuilder {
    const normRes = normalizeResolutionKey(resolution);
    const seriesKey = `${symbol}:${normRes}`;
    let builder = this.candleBuilders.get(seriesKey);
    if (builder) return builder;

    builder = new CandleBuilder({
      resolution: normRes,
      onBarUpdate: (bar) => this.onBarUpdate(seriesKey, bar),
      onBarClose: (bar) => this.onBarClose(seriesKey, bar),
    });

    // Seed builder with latest bar from in-memory store if available
    const store = this.symbolStores.get(seriesKey);
    if (store && store.bars.size > 0) {
      let latestBar: RawBar | null = null;
      for (const bar of store.bars.values()) {
        if (!latestBar || bar.time > latestBar.time) {
          latestBar = bar;
        }
      }
      if (latestBar) {
        builder.seed([latestBar]);
      }
    }

    this.candleBuilders.set(seriesKey, builder);
    return builder;
  }

  private onBarUpdate(seriesKey: string, bar: BuiltCandle): void {
    // 1. Update in-memory store in RAM (zero DO storage operations)
    const store = this.symbolStores.get(seriesKey);
    if (store) {
      store.bars.set(bar.time, bar);
    }

    // 2. Queue for throttled batch broadcast
    this.pendingBarBroadcasts.set(seriesKey, bar);

    if (this.throttleMs <= 0) {
      this.flushPendingBroadcasts();
      return;
    }

    if (!this.broadcastTimer) {
      this.broadcastTimer = setTimeout(() => {
        this.broadcastTimer = null;
        this.flushPendingBroadcasts();
      }, this.throttleMs);
    }
  }

  private onBarClose(seriesKey: string, closedBar: BuiltCandle): void {
    // 1. Update in-memory store
    const store = this.symbolStores.get(seriesKey);
    if (store) {
      store.bars.set(closedBar.time, closedBar);
      this.trimSeriesToMaxCandles(store);
    }

    // 2. Bar close is immediate: dispatch without throttle
    this.pendingBarBroadcasts.delete(seriesKey);
    this.broadcastBarToSubscribers(seriesKey, closedBar);
  }

  private flushPendingBroadcasts(): void {
    if (this.broadcastTimer) {
      clearTimeout(this.broadcastTimer);
      this.broadcastTimer = null;
    }

    for (const [seriesKey, bar] of this.pendingBarBroadcasts.entries()) {
      this.broadcastBarToSubscribers(seriesKey, bar);
    }
    this.pendingBarBroadcasts.clear();
  }

  private broadcastBarToSubscribers(seriesKey: string, bar: RawBar): void {
    const colonIdx = seriesKey.lastIndexOf(":");
    const seriesSymbol = colonIdx > 0 ? seriesKey.slice(0, colonIdx) : seriesKey;
    const seriesRes = colonIdx > 0 ? seriesKey.slice(colonIdx + 1) : "";
    const normSeriesRes = normalizeResolutionKey(seriesRes);

    for (const [ws, sessions] of this.connections.entries()) {
      for (const [chartId, session] of sessions.entries()) {
        if (
          session.symbol === seriesSymbol &&
          normalizeResolutionKey(session.resolution) === normSeriesRes
        ) {
          this.sendSafe(ws, {
            type: "chart:realtime_bar",
            chartId,
            bar,
          });
        }
      }
    }
  }

  /**
   * Evaluates bar request:
   * 1. Checks in-memory store.
   * 2. If needed, uses singleflight request coalescing to fetch maximum allowable batch from provider.
   * 3. Slices requested `countBack` strictly up to `toSec` (< toSec on incremental, <= toSec on first load).
   */
  async getBars(params: {
    symbol: string;
    resolution: string;
    toSec: number;
    countBack: number;
    firstDataRequest: boolean;
  }): Promise<{ bars: RawBar[]; noData: boolean }> {
    const { symbol, resolution, toSec, countBack, firstDataRequest } = params;
    let symbolItem = this.symbolsMap.get(symbol);
    if (!symbolItem) {
      const parts = symbol.split(":");
      const exch = parts.length > 1 ? parts[0] : "TV";
      const name = parts.length > 1 ? parts[1] : symbol;
      symbolItem = { s: symbol, n: name, d: name, type: "stock", exch };
    }

    let provider = this.router.getProviderForSymbol(symbolItem);
    if (!provider) {
      provider = this.tvProvider;
    }

    let instrumentKey = provider.resolveInstrumentKey(symbolItem);
    if (!instrumentKey) {
      instrumentKey = this.tvProvider.resolveInstrumentKey(symbolItem);
      provider = this.tvProvider;
    }
    if (!instrumentKey) {
      return { bars: [], noData: true };
    }

    const { unit, interval, isDailyOrAbove } = parseResolution(resolution);
    const toMs = toSec * 1000;
    const maxAllowedTime = firstDataRequest ? toMs : toMs - 1;

    const normRes = normalizeResolutionKey(resolution);
    const storeKey = `${symbol}:${normRes}`;
    let store = this.symbolStores.get(storeKey);
    if (!store) {
      this.evictLruIfNeeded();
      store = {
        bars: new Map(),
        earliestTime: Infinity,
        noMoreOlderData: false,
      };
      this.symbolStores.set(storeKey, store);
    }
    this.touchLru(storeKey);

    const getAvailableBars = (): RawBar[] => {
      const out: RawBar[] = [];
      for (const bar of store!.bars.values()) {
        if (bar.time <= maxAllowedTime) {
          out.push(bar);
        }
      }
      return out.sort((a, b) => a.time - b.time);
    };

    let availableBars = getAvailableBars();

    const needsNetworkFetch =
      store.bars.size === 0 ||
      (availableBars.length === 0 && !store.noMoreOlderData);

    if (needsNetworkFetch) {
      let targetToDateStr: string;
      if (store.bars.size > 0 && store.earliestTime < Infinity) {
        const prevDate = new Date(store.earliestTime - 86400 * 1000);
        targetToDateStr = prevDate.toISOString().slice(0, 10);
      } else {
        targetToDateStr = new Date(toMs).toISOString().slice(0, 10);
      }

      const fetchKey = `${storeKey}:${targetToDateStr}`;
      let fetchPromise = this.inFlightFetches.get(fetchKey);

      if (!fetchPromise) {
        fetchPromise = (async () => {
          try {
            let rawCandles: RawBar[] = [];
            try {
              rawCandles = await provider!.fetchHistoricalCandles(
                instrumentKey!,
                unit,
                interval,
                targetToDateStr,
                isDailyOrAbove,
                countBack,
              );
            } catch (err) {
              console.warn(
                `[ChartHubDO] primary provider fetch error for ${symbol}:`,
                err,
              );
            }

            // Fallback to TradingView if specialist provider returned 0 bars
            if (rawCandles.length === 0 && provider !== this.tvProvider) {
              try {
                const tvKey = this.tvProvider.resolveInstrumentKey(symbolItem!);
                if (tvKey) {
                  rawCandles = await this.tvProvider.fetchHistoricalCandles(
                    tvKey,
                    unit,
                    interval,
                    targetToDateStr,
                    isDailyOrAbove,
                    countBack,
                  );
                }
              } catch (tvErr) {
                console.warn(
                  `[ChartHubDO] TradingView fallback fetch error for ${symbol}:`,
                  tvErr,
                );
              }
            }

            const prevEarliestTime = store!.earliestTime;
            if (rawCandles.length > 0) {
              for (const c of rawCandles) {
                store!.bars.set(c.time, c);
                if (c.time < store!.earliestTime) {
                  store!.earliestTime = c.time;
                }
              }
              this.trimSeriesToMaxCandles(store!);
            } else {
              store!.noMoreOlderData = true;
            }

            // If the provider returned bars but none were older than what we already had,
            // mark noMoreOlderData = true so Charting Library does not loop requesting older data.
            if (store!.earliestTime >= prevEarliestTime && store!.bars.size > 0) {
              store!.noMoreOlderData = true;
            }

            // On first data request for minute units, also ingest completed intraday candles
            if (
              firstDataRequest &&
              unit === "minutes" &&
              provider.fetchIntradayCandles
            ) {
              try {
                const intradayCandles = await provider.fetchIntradayCandles(
                  instrumentKey,
                  unit,
                  interval,
                  isDailyOrAbove,
                );
                for (const c of intradayCandles) {
                  store!.bars.set(c.time, c);
                }
              } catch {}
            }
          } finally {
            this.inFlightFetches.delete(fetchKey);
          }
        })();

        this.inFlightFetches.set(fetchKey, fetchPromise);
      }

      await fetchPromise;
      availableBars = getAvailableBars();

      // Seed candle builder if active
      const builder = this.candleBuilders.get(storeKey);
      if (builder && availableBars.length > 0) {
        const lastBar = availableBars[availableBars.length - 1];
        if (lastBar) builder.seed([lastBar]);
      }
    }

    if (availableBars.length === 0) {
      return { bars: [], noData: true };
    }

    const returnBars =
      countBack && availableBars.length > countBack
        ? availableBars.slice(-countBack)
        : availableBars;

    return { bars: returnBars, noData: false };
  }

  private trimSeriesToMaxCandles(store: InMemStore): void {
    if (store.bars.size <= MAX_CANDLES_PER_SERIES) return;
    const sortedTimes = Array.from(store.bars.keys()).sort((a, b) => a - b);
    const dropCount = store.bars.size - MAX_CANDLES_PER_SERIES;
    for (let i = 0; i < dropCount; i++) {
      const timeToDrop = sortedTimes[i];
      if (timeToDrop !== undefined) {
        store.bars.delete(timeToDrop);
      }
    }
    const newEarliest = sortedTimes[dropCount];
    if (newEarliest !== undefined) {
      store.earliestTime = newEarliest;
    }
  }

  private touchLru(key: string): void {
    const idx = this.storeAccessOrder.indexOf(key);
    if (idx !== -1) {
      this.storeAccessOrder.splice(idx, 1);
    }
    this.storeAccessOrder.push(key);
  }

  private evictLruIfNeeded(): void {
    while (
      this.symbolStores.size >= MAX_CACHED_SERIES &&
      this.storeAccessOrder.length > 0
    ) {
      const oldestKey = this.storeAccessOrder.shift();
      if (oldestKey) {
        this.symbolStores.delete(oldestKey);
        this.candleBuilders.delete(oldestKey);
      }
    }
  }

  private sendSafe(ws: WebSocket, payload: unknown): void {
    try {
      ws.send(JSON.stringify(payload));
    } catch (err) {
      console.warn("[ChartHubDO] ws.send failed:", err);
    }
  }
}
