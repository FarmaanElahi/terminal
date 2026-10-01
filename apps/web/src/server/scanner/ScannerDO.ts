/**
 * ScannerDO — Cloudflare Durable Object managing the 500-day in-memory matrix,
 * SQLite persistence, TradingView live snapshot overlay, and vector formula evaluations.
 * Zero non-null assertions (!).
 */

import { DurableObject } from "cloudflare:workers";
import type { Env } from "../env.js";
import { getUpstoxToken } from "./upstox-token.js";
import { BootstrapQueue, type BootstrapProgress, type BootstrapStats } from "./bootstrap-queue.js";
import { patchLiveBar } from "./candle-packer.js";
import { compileExecutionPlan } from "./cse-compiler.js";
import { getMarketSession } from "./market-session.js";
import { MatrixStore } from "./matrix-store.js";
import { QueryCache } from "./query-cache.js";
import { ScanEvaluator } from "./scan-evaluator.js";
import { SnapshotCache } from "./snapshot-cache.js";
import { sortAndPaginate } from "./sort-paginator.js";
import { fetchTradingViewSnapshot } from "./tv-snapshot-client.js";
import { TvWsDownloader } from "./tv-ws-downloader.js";
import {
  BAR_COUNT,
  OFFSET_CLOSE,
  OFFSET_HIGH,
  OFFSET_LOW,
  OFFSET_VOLUME,
  type ScanRequest,
  type ScanResponse,
  type ScannerStatus,
} from "./types.js";
import {
  harvestTvInstruments,
  loadInstrumentsFromR2,
  saveInstrumentsToR2,
} from "./upstox-instrument-mapper.js";
import { fetchUpstoxV3Quotes, UpstoxRateLimitError } from "./upstox-quote-client.js";
import { syncSymbolsToR2 } from "./sync-symbols.js";
import { isTradingDay } from "./market-holiday-client.js";
import { UpstoxWsFeed } from "./upstox-ws-feed.js";
import type { LtpcTick } from "./feed-decoder.js";
import { Scanner } from "./scanner.js";

export class ScannerDO extends DurableObject<Env> {
  private market = "india";
  private readonly matrix = new MatrixStore();
  private readonly snapshotCache = new SnapshotCache(10_000); // 10-second snapshot freshness window
  private readonly evaluator = new ScanEvaluator();
  private readonly queryCache = new QueryCache(50);
  private readonly wsDownloader: TvWsDownloader;
  private readonly bootstrapQueue: BootstrapQueue;
  private readonly symbolToInstrumentKey = new Map<string, string>();
  private readonly instrumentKeyToSymbol = new Map<string, string>();
  private liveSource: "upstox" | "tradingview" = "tradingview";
  private upstoxBlockedUntil = 0; // Cooldown timestamp for 429 rate-limit circuit breaker
  private lastLiveFetchTs: number | null = null;
  private upstoxWsFeed: UpstoxWsFeed | null = null;
  private readonly scanners = new Map<string, Scanner>();
  private livePipelineInitialized = false;
  private totalTicksReceived = 0;
  private windowTicksReceived = 0;
  private readonly symbolsTickedToday = new Set<string>();
  private readonly symbolsTickedWindow = new Set<string>();
  private lastTelemetryLogTs = Date.now();
  private telemetryInterval: ReturnType<typeof setInterval> | null = null;

  constructor(
    ctx: DurableObjectState,
    env: Env,
  ) {
    super(ctx, env);
    this.wsDownloader = new TvWsDownloader();
    this.bootstrapQueue = new BootstrapQueue(this.matrix, this.wsDownloader);

    // Hydrate matrix on cold wake purely from R2 ($0 Class B read)
    this.ctx.blockConcurrencyWhile(async () => {
      await this.loadSnapshotFromR2(this.market);
      await this.initializeLiveDataPipeline();
    });
  }

  // ─── Durable Object HTTP / RPC Handler ──────────────────────────────────────

  override async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);

    // ─── WebSocket Upgrade (/api/screener/ws) ──────────────────────────────────
    if (req.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      const { 0: client, 1: server } = new WebSocketPair();
      this.ctx.acceptWebSocket(server);
      if (!this.livePipelineInitialized) {
        void this.initializeLiveDataPipeline();
      }
      return new Response(null, { status: 101, webSocket: client });
    }

    if (url.pathname === "/scan" && req.method === "POST") {
      const body = (await req.json().catch(() => ({}))) as ScanRequest;
      const result = await this.scan(body);
      return Response.json(result);
    }

    if (url.pathname === "/bootstrap" && req.method === "POST") {
      const body = (await req.json().catch(() => ({}))) as {
        symbols?: string[];
        market?: string;
        exchanges?: string[];
      };
      const stats = await this.bootstrap(body.symbols, body.market, body.exchanges);
      return Response.json(stats);
    }

    if (url.pathname === "/premarket" && req.method === "POST") {
      const body = (await req.json().catch(() => ({}))) as { date?: string };
      const res = await this.runPremarketRoutine(body.date);
      return Response.json(res);
    }

    if (url.pathname === "/eod" && req.method === "POST") {
      const body = (await req.json().catch(() => ({}))) as { date?: string };
      await this.runEodRoutine(body.date);
      return Response.json({ ok: true });
    }

    if (url.pathname === "/status" && req.method === "GET") {
      const status = await this.getStatus();
      return Response.json(status);
    }

    if (url.pathname === "/snapshot/save" && req.method === "POST") {
      const body = (await req.json().catch(() => ({}))) as { market?: string };
      const market = body.market ?? this.market;
      await this.saveSnapshotToR2(market);
      return Response.json({ ok: true, stockCount: this.matrix.size, market });
    }

    if (url.pathname === "/instruments/sync" && req.method === "POST") {
      const body = (await req.json().catch(() => ({}))) as { market?: string };
      const market = body.market ?? this.market;
      const instruments = await harvestTvInstruments(market);
      if (this.env.SYMBOLS_BUCKET) {
        await saveInstrumentsToR2(this.env.SYMBOLS_BUCKET, market, instruments);
      }
      this.symbolToInstrumentKey.clear();
      this.instrumentKeyToSymbol.clear();
      for (const [sym, key] of Object.entries(instruments)) {
        this.symbolToInstrumentKey.set(sym, key);
        this.instrumentKeyToSymbol.set(key, sym);
      }
      return Response.json({ ok: true, count: this.symbolToInstrumentKey.size, market });
    }

    return new Response("Not found", { status: 404 });
  }

  // ─── Core RPC Methods ───────────────────────────────────────────────────────

  async scan(req: ScanRequest): Promise<ScanResponse> {
    const startTime = performance.now();
    const market = req.market ?? "india";
    this.market = market;

    // 1. Ensure live pipeline is running or live snapshot in RAM is fresh (< 15s)
    if (!this.livePipelineInitialized) {
      await this.initializeLiveDataPipeline();
    }

    let candleVersion = this.snapshotCache.version;
    if (!this.livePipelineInitialized) {
      candleVersion = await this.refreshLiveQuotes(market);
    }

    // 2. Resolve candidate symbols (from explicit symbols array, or exchange filter)
    let candidateSymbols = req.symbols;
    const effectiveExchanges =
      req.exchanges && req.exchanges.length > 0
        ? req.exchanges
        : market === "india"
          ? ["NSE"]
          : undefined;

    if (!candidateSymbols && effectiveExchanges && effectiveExchanges.length > 0) {
      const allowed = new Set(effectiveExchanges);
      candidateSymbols = this.matrix.getSymbols().filter((sym) => {
        const exch = sym.split(":")[0];
        return exch !== undefined && allowed.has(exch);
      });
    }

    // `undefined` = no filter; `[]` = explicit empty set (list has no members)
    const totalSearchCount =
      candidateSymbols === undefined ? this.matrix.size : candidateSymbols.length;

    // 3. Compile AST and extract Common Subexpressions
    const plan = compileExecutionPlan(req.conditions, req.columns, req.conditionalLogic, candidateSymbols);

    const columnIds = plan.columns.map((c) => c.id);

    // 4. Check version-aware query cache
    const cached = this.queryCache.get(candleVersion, plan.querySignature);
    if (cached !== null) {
      const paged = sortAndPaginate(cached.rows, columnIds, req.sort, req.page);
      return {
        total: cached.total,
        filterCount: cached.filterCount,
        filteredCount: cached.filterCount,
        columns: columnIds,
        rows: paged.rows,
        cached: true,
        snapshotAgeMs:
          this.lastLiveFetchTs !== null
            ? Date.now() - this.lastLiveFetchTs
            : this.snapshotCache.ageSec !== null
              ? this.snapshotCache.ageSec * 1000
              : 0,
        durationMs: Math.round(performance.now() - startTime),
        evalDurationMs: 0,
        source: this.liveSource,
      };
    }

    // 5. Evaluate execution plan across MatrixStore
    const evalStart = performance.now();
    const allMatches = this.evaluator.evaluatePlan(
      plan,
      this.matrix,
      req.conditionalLogic,
      candidateSymbols,
    );
    const evalDurationMs = Math.round((performance.now() - evalStart) * 100) / 100;

    // 6. Store full evaluated matches in query cache
    this.queryCache.set(candleVersion, plan.querySignature, {
      total: totalSearchCount,
      filterCount: allMatches.length,
      rows: allMatches,
      evalDurationMs,
    });

    // 7. Sort and paginate for the active viewport (unpaginated if page is omitted)
    const paged = sortAndPaginate(allMatches, columnIds, req.sort, req.page);

    return {
      total: totalSearchCount,
      filterCount: allMatches.length,
      filteredCount: allMatches.length,
      columns: columnIds,
      rows: paged.rows,
      cached: false,
      snapshotAgeMs:
        this.lastLiveFetchTs !== null
          ? Date.now() - this.lastLiveFetchTs
          : this.snapshotCache.ageSec !== null
            ? this.snapshotCache.ageSec * 1000
            : 0,
      durationMs: Math.round(performance.now() - startTime),
      evalDurationMs,
      source: this.liveSource,
    };
  }

  /**
   * Comprehensive 500-day historical candle bootstrap with multi-pass retries:
   * - If symbols are provided: seeds those specific tickers.
   * - If symbols are omitted or empty: dynamically discovers the uncapped active universe
   *   from TradingView, ingests all symbols, prunes delisted stocks from SQLite,
   *   and cleanly rehydrates memory.
   */
  async bootstrap(
    symbols?: string[],
    market = "india",
    exchanges: string[] = market === "india" ? ["NSE"] : [],
  ): Promise<BootstrapStats & { prunedCount?: number }> {
    let targetSymbols = Array.isArray(symbols) && symbols.length > 0 ? symbols : [];
    let prunedCount = 0;

    if (targetSymbols.length === 0) {
      const { bars: snapshot } = await fetchTradingViewSnapshot(market, exchanges);
      targetSymbols = Array.from(snapshot.keys());

      // 1. Run full bootstrap across discovered active universe with multi-pass retries
      const stats = await this.bootstrapQueue.run(targetSymbols);

      // 2. Identify and prune any delisted tickers
      const activeSet = new Set(targetSymbols);
      const existingSymbols = this.matrix.getSymbols();
      const toDelete = existingSymbols.filter((s) => !activeSet.has(s));
      prunedCount = toDelete.length;
      if (prunedCount > 0) {
        const activeSymbols = existingSymbols.filter((s) => activeSet.has(s));
        const compacted = new MatrixStore(activeSymbols.length);
        for (const s of activeSymbols) {
          const buf = this.matrix.exportStockBuffer(s);
          if (buf) compacted.setStockBuffer(s, buf);
        }
        this.matrix.hydrateFromSnapshot(compacted.buffer, activeSymbols);
      }

      // 4. Invalidate caches
      this.snapshotCache.resetWatermark();
      this.snapshotCache.bumpVersion();
      this.queryCache.clear();

      // 5. Save updated matrix snapshot to R2 for future cold wakes
      await this.saveSnapshotToR2(market);

      // 6. Bootstrap Upstox instrument keys once during 1-time bootstrap
      try {
        console.log(`[ScannerDO] Bootstrapping Upstox instrument keys for market:${market}...`);
        const instruments = await harvestTvInstruments(market);
        if (this.env.SYMBOLS_BUCKET) {
          await saveInstrumentsToR2(this.env.SYMBOLS_BUCKET, market, instruments);
        }
        this.symbolToInstrumentKey.clear();
        this.instrumentKeyToSymbol.clear();
        for (const [sym, key] of Object.entries(instruments)) {
          this.symbolToInstrumentKey.set(sym, key);
          this.instrumentKeyToSymbol.set(key, sym);
        }
        console.log(
          `[ScannerDO] Bootstrapped ${this.symbolToInstrumentKey.size} Upstox instruments for market:${market}`,
        );
      } catch (err) {
        console.warn(`[ScannerDO] Failed to bootstrap Upstox instruments:`, err);
      }

      const tz = market === "india" ? "Asia/Kolkata" : "America/New_York";
      const todayDateStr = new Date().toLocaleDateString("en-CA", { timeZone: tz });
      await this.ctx.storage.put("lastEodDate", todayDateStr);

      return {
        ...stats,
        prunedCount,
      };
    }

    const stats = await this.bootstrapQueue.run(targetSymbols);
    this.snapshotCache.resetWatermark();
    this.snapshotCache.bumpVersion();
    this.queryCache.clear();
    await this.saveSnapshotToR2(market);
    return stats;
  }

  getBootstrapProgress(): BootstrapProgress {
    return this.bootstrapQueue.getProgress();
  }

  async getStatus(): Promise<ScannerStatus> {
    const isCircuitBreakerOpen = Date.now() < this.upstoxBlockedUntil;
    const now = Date.now();
    const elapsedSec = Math.max(1, Math.round((now - this.lastTelemetryLogTs) / 1000));
    const tps = Math.round(this.windowTicksReceived / elapsedSec);
    const totalSubscribed = this.symbolToInstrumentKey.size;
    const silentSymbols: string[] = [];
    if (totalSubscribed > 0) {
      for (const sym of this.symbolToInstrumentKey.keys()) {
        if (!this.symbolsTickedToday.has(sym)) {
          silentSymbols.push(sym);
          if (silentSymbols.length >= 10) break;
        }
      }
    }

    return {
      ready: true,
      stockCount: this.matrix.size,
      maxStocks: this.matrix.capacity,
      ramBytes: this.matrix.byteLength,
      lastSnapshotTs: this.lastLiveFetchTs ?? this.snapshotCache.lastRunAt,
      snapshotAgeSec:
        this.lastLiveFetchTs !== null
          ? Math.floor((Date.now() - this.lastLiveFetchTs) / 1000)
          : this.snapshotCache.ageSec,
      candleVersion: this.snapshotCache.version,
      watermarkTs: this.snapshotCache.watermarkTs,
      source: this.liveSource,
      circuitBreakerOpen: isCircuitBreakerOpen,
      circuitBreakerUntil: isCircuitBreakerOpen ? this.upstoxBlockedUntil : null,
      feedTelemetry: {
        totalTicks: this.totalTicksReceived,
        windowTicks: this.windowTicksReceived,
        ticksPerSec: tps,
        activeSymbols1m: this.symbolsTickedWindow.size,
        activeSymbolsToday: this.symbolsTickedToday.size,
        totalSubscribed,
        silentSymbolsCount: Math.max(0, totalSubscribed - this.symbolsTickedToday.size),
        silentSample: silentSymbols,
      },
    };
  }

  async saveSnapshot(market = "india"): Promise<{ ok: boolean; stockCount: number; market: string }> {
    await this.saveSnapshotToR2(market);
    return { ok: true, stockCount: this.matrix.size, market };
  }

  /**
   * Refreshes live quotes with 10-second TTL cache.
   * Prefers Upstox V3 Market Quote REST API when token and instrument mapping are available.
   * Automatically falls back to TradingView snapshot on error or when token is absent.
   */
  private async refreshLiveQuotes(market = this.market): Promise<number> {
    const now = Date.now();
    if (this.lastLiveFetchTs !== null && now - this.lastLiveFetchTs < 10_000) {
      return this.snapshotCache.version;
    }

    const session = getMarketSession(market);
    if (!session.isOpen) {
      return this.snapshotCache.version;
    }

    // Lazy-load instruments from R2 if empty in memory
    if (this.symbolToInstrumentKey.size === 0 && this.env.SYMBOLS_BUCKET) {
      const mapping = await loadInstrumentsFromR2(this.env.SYMBOLS_BUCKET, market);
      if (mapping) {
        for (const [sym, key] of Object.entries(mapping)) {
          this.symbolToInstrumentKey.set(sym, key);
          this.instrumentKeyToSymbol.set(key, sym);
        }
      }
    }

    const token = await getUpstoxToken(this.env as Env);
    let updatedQuotes = 0;

    const isUpstoxBlocked = Date.now() < this.upstoxBlockedUntil;

    if (token && this.symbolToInstrumentKey.size > 0 && !isUpstoxBlocked) {
      try {
        const keys = Array.from(this.symbolToInstrumentKey.values());
        const quotes = await fetchUpstoxV3Quotes(keys, token);
        if (quotes.size > 0) {
          const buf = this.matrix.buffer;
          for (const [key, bar] of quotes) {
            const sym = this.instrumentKeyToSymbol.get(key);
            if (sym) {
              const offset = this.matrix.getByteOffsetForSymbol(sym);
              if (offset !== undefined) {
                patchLiveBar(buf, offset, bar);
                updatedQuotes++;
              }
            }
          }
          if (updatedQuotes > 0) {
            this.liveSource = "upstox";
            this.lastLiveFetchTs = Date.now();
            return this.snapshotCache.bumpVersion();
          }
        }
      } catch (err) {
        if (err instanceof UpstoxRateLimitError) {
          // Open circuit breaker for 5 minutes (300,000 ms)
          this.upstoxBlockedUntil = Date.now() + 5 * 60 * 1000;
          console.warn(
            `[ScannerDO] Upstox rate limit hit (HTTP 429). Circuit breaker open for 5 minutes until ${new Date(this.upstoxBlockedUntil).toISOString()}`,
          );
        } else {
          console.warn("[ScannerDO] Upstox quotes fetch failed, falling back to TV:", err);
        }
      }
    }

    // Fallback to TradingView snapshot
    try {
      const ver = await this.snapshotCache.ensureFresh(this.matrix, market);
      this.liveSource = "tradingview";
      this.lastLiveFetchTs = Date.now();
      for (const scanner of this.scanners.values()) {
        scanner.markDirty();
      }
      return ver;
    } catch (err) {
      console.warn("[ScannerDO] TradingView snapshot fallback error:", err);
      return this.snapshotCache.version;
    }
  }

  /**
   * Initializes the live market data pipeline:
   * 1. Prefetches all symbols via Upstox REST to establish full OHLCV baseline
   * 2. Connects Upstox WebSocket in ltpc mode for real-time tick streaming
   */
  private async initializeLiveDataPipeline(): Promise<void> {
    if (this.livePipelineInitialized) return;

    // Lazy-load instruments from R2 if empty in memory
    if (this.symbolToInstrumentKey.size === 0 && this.env.SYMBOLS_BUCKET) {
      const mapping = await loadInstrumentsFromR2(this.env.SYMBOLS_BUCKET, this.market);
      if (mapping) {
        for (const [sym, key] of Object.entries(mapping)) {
          this.symbolToInstrumentKey.set(sym, key);
          this.instrumentKeyToSymbol.set(key, sym);
        }
      }
    }

    const token = await getUpstoxToken(this.env as Env);
    if (!token) {
      console.log("[ScannerDO] initializeLiveDataPipeline: No Upstox token found (UPSTOX_SECRET is unset or empty).");
      return;
    }
    if (this.symbolToInstrumentKey.size === 0) {
      console.log("[ScannerDO] initializeLiveDataPipeline: No instrument mappings found in memory or R2.");
      return;
    }
    console.log(`[ScannerDO] Starting Upstox live pipeline with ${this.symbolToInstrumentKey.size} instruments...`);

    const keys = Array.from(this.symbolToInstrumentKey.values());

    // 1. One-time REST prefetch to establish baseline candle in matrix
    try {
      console.log(`[ScannerDO] Running one-time REST prefetch for ${keys.length} instruments...`);
      const quotes = await fetchUpstoxV3Quotes(keys, token);
      if (quotes.size > 0) {
        let updatedCount = 0;
        for (const [key, bar] of quotes) {
          const sym = this.instrumentKeyToSymbol.get(key);
          if (sym) {
            let offset = this.matrix.getByteOffsetForSymbol(sym);
            if (offset === undefined) {
              const idx = this.matrix.allocateOrGetIndex(sym);
              offset = this.matrix.getByteOffset(idx);
            }
            patchLiveBar(this.matrix.buffer, offset, bar);
            updatedCount++;
          }
        }
        if (updatedCount > 0) {
          this.liveSource = "upstox";
          this.lastLiveFetchTs = Date.now();
          this.snapshotCache.bumpVersion();
          console.log(`[ScannerDO] REST prefetch loaded ${updatedCount} live quotes`);
        }
      }
    } catch (err) {
      console.warn("[ScannerDO] Upstox REST prefetch error:", err);
    }

    // 2. Connect Upstox WebSocket for real-time ticks in LTPC mode
    this.upstoxWsFeed = new UpstoxWsFeed({
      onTick: (tick) => this.handleUpstoxTick(tick),
      onStatus: (status) => console.log(`[ScannerDO] Upstox WS status: ${status}`),
    });
    this.upstoxWsFeed.setToken(token);
    this.upstoxWsFeed.subscribe(keys);
    this.livePipelineInitialized = true;

    if (!this.telemetryInterval) {
      this.telemetryInterval = setInterval(() => {
        const now = Date.now();
        if (now - this.lastTelemetryLogTs >= 60_000) {
          this.logFeedTelemetry(now);
        }
      }, 60_000);
    }
  }

  /**
   * Logs a periodic 1-minute summary of incoming WebSocket tick velocity and symbol coverage.
   */
  private logFeedTelemetry(now = Date.now()): void {
    const elapsedSec = Math.max(1, Math.round((now - this.lastTelemetryLogTs) / 1000));
    const tps = Math.round(this.windowTicksReceived / elapsedSec);
    const totalSubscribed = this.symbolToInstrumentKey.size;
    const windowSymbolsCount = this.symbolsTickedWindow.size;
    const todaySymbolsCount = this.symbolsTickedToday.size;
    const silentCount = Math.max(0, totalSubscribed - todaySymbolsCount);

    console.log(
      `[ScannerDO:Telemetry] Ticks: ${this.windowTicksReceived} (${tps}/s) | ` +
      `Active (1m): ${windowSymbolsCount}/${totalSubscribed} (${totalSubscribed > 0 ? Math.round((windowSymbolsCount / totalSubscribed) * 100) : 0}%) | ` +
      `Active (Today): ${todaySymbolsCount}/${totalSubscribed} (${totalSubscribed > 0 ? Math.round((todaySymbolsCount / totalSubscribed) * 100) : 0}%) | ` +
      `Silent Today: ${silentCount}`,
    );

    this.windowTicksReceived = 0;
    this.symbolsTickedWindow.clear();
    this.lastTelemetryLogTs = now;
  }

  /**
   * Handles each real-time LTPC tick from Upstox WebSocket:
   * - Updates bar 499 close price to tick.ltp
   * - Extends high if ltp > high
   * - Extends low if ltp < low
   * - Accumulates volume from tick.ltq
   * - Tracks symbol-level telemetry & logs periodic 1m summaries
   * - Marks all active Scanners dirty for next backpressure cycle
   */
  private handleUpstoxTick(tick: LtpcTick): void {
    const sym = this.instrumentKeyToSymbol.get(tick.instrumentKey);
    if (!sym) return;

    this.totalTicksReceived++;
    this.windowTicksReceived++;
    this.symbolsTickedToday.add(sym);
    this.symbolsTickedWindow.add(sym);

    const now = Date.now();
    if (now - this.lastTelemetryLogTs >= 60_000) {
      this.logFeedTelemetry(now);
    }

    let offset = this.matrix.getByteOffsetForSymbol(sym);
    if (offset === undefined) {
      const idx = this.matrix.allocateOrGetIndex(sym);
      offset = this.matrix.getByteOffset(idx);
    }

    const buf = this.matrix.buffer;
    const last = BAR_COUNT - 1;

    const h = new Float32Array(buf, offset + OFFSET_HIGH, BAR_COUNT);
    const l = new Float32Array(buf, offset + OFFSET_LOW, BAR_COUNT);
    const c = new Float32Array(buf, offset + OFFSET_CLOSE, BAR_COUNT);
    const v = new Float32Array(buf, offset + OFFSET_VOLUME, BAR_COUNT);

    c[last] = tick.ltp;

    const currentHigh = h[last];
    if (currentHigh === undefined || Number.isNaN(currentHigh) || tick.ltp > currentHigh) {
      h[last] = tick.ltp;
    }

    const currentLow = l[last];
    if (currentLow === undefined || Number.isNaN(currentLow) || tick.ltp < currentLow) {
      l[last] = tick.ltp;
    }

    if (tick.ltq > 0) {
      const currentVol = v[last];
      v[last] = (currentVol === undefined || Number.isNaN(currentVol) ? 0 : currentVol) + tick.ltq;
    }

    this.liveSource = "upstox";
    this.lastLiveFetchTs = Date.now();

    // Mark all active scanners dirty with the specific ticked symbol
    for (const scanner of this.scanners.values()) {
      scanner.markDirty(sym);
    }
  }

  /**
   * Executes premarket 08:00 AM IST processing:
   * 1. Checks if today is an active trading session using Upstox Market Holidays API.
   * 2. If it is a holiday/weekend with no trading session, safely skips.
   * 3. If it is an active trading day and matrix has not yet been rolled for today:
   *    - Rolls all stocks forward by 1 bar (bar 499 becomes bar 498, bar 499 reset for today).
   *    - Updates lastRolledDate in DO storage.
   *    - Clears query cache, bumps version, saves baseline snapshot to R2.
   *    - Arms alarm for market open (09:00 IST).
   */
  async runPremarketRoutine(dateStr?: string): Promise<{ ok: boolean; rolled: boolean; reason?: string }> {
    const tz = this.market === "india" ? "Asia/Kolkata" : "America/New_York";
    const targetDateStr = dateStr ?? new Date().toLocaleDateString("en-CA", { timeZone: tz });

    console.log(`[ScannerDO] Running premarket routine for market:${this.market} (${targetDateStr})...`);

    // 1. Check if target date is an active trading day for this market
    const tradingDay = await isTradingDay(targetDateStr, this.market);
    if (!tradingDay) {
      console.log(`[ScannerDO] ${targetDateStr} is NOT an active trading session for ${this.market}. Skipping premarket candle reset.`);
      return { ok: true, rolled: false, reason: "not_a_trading_day" };
    }

    // 2. Prevent duplicate rolls on the same day
    const lastRolled = await this.ctx.storage.get<string>("lastRolledDate");
    const matrixDate = this.matrix.getLatestBarDate(this.market);

    if (lastRolled === targetDateStr || matrixDate === targetDateStr) {
      console.log(`[ScannerDO] Matrix already rolled for ${targetDateStr} (lastRolled=${lastRolled}, matrixDate=${matrixDate}). Skipping duplicate roll.`);
      return { ok: true, rolled: false, reason: "already_rolled" };
    }

    // 3. Roll all stocks forward by 1 bar
    const [year, month, day] = targetDateStr.split("-").map(Number);
    const sessionOpenMs = Date.UTC(year ?? 2026, (month ?? 1) - 1, day ?? 1, 3, 45, 0); // 09:15 AM IST = 03:45 UTC
    const sessionOpenSec = Math.floor(sessionOpenMs / 1000);

    this.matrix.rollAllStocks(sessionOpenSec);
    await this.ctx.storage.put("lastRolledDate", targetDateStr);

    this.snapshotCache.resetWatermark();
    this.snapshotCache.bumpVersion();
    this.queryCache.clear();

    this.symbolsTickedToday.clear();
    this.symbolsTickedWindow.clear();
    this.totalTicksReceived = 0;
    this.windowTicksReceived = 0;
    this.lastTelemetryLogTs = Date.now();

    await this.saveSnapshotToR2(this.market);

    console.log(`[ScannerDO] Successfully rolled matrix for trading day ${targetDateStr}. Bar 498 now holds yesterday's finalized candle.`);
    return { ok: true, rolled: true };
  }

  /**
   * Executes post-market EOD processing:
   * 1. Tears down live Upstox WebSocket feed and active scanners.
   * 2. Syncs active symbols to R2.
   * 3. Bootstraps full 500-day bars from TradingView across the universe.
   * 4. Prunes delisted stocks and saves matrix snapshot to R2.
   * 5. Updates lastEodDate marker in DO storage.
   */
  async runEodRoutine(dateStr?: string): Promise<void> {
    const tz = this.market === "india" ? "Asia/Kolkata" : "America/New_York";
    const effectiveDateStr = dateStr ?? new Date().toLocaleDateString("en-CA", { timeZone: tz });
    console.log(
      `[ScannerDO] Running automated EOD routine for market ${this.market} (${effectiveDateStr})...`,
    );

    // Cleanly tear down live WebSocket feed and scanners
    if (this.telemetryInterval) {
      clearInterval(this.telemetryInterval);
      this.telemetryInterval = null;
    }
    if (this.upstoxWsFeed) {
      this.upstoxWsFeed.dispose();
      this.upstoxWsFeed = null;
      this.livePipelineInitialized = false;
    }
    for (const [subId, scanner] of this.scanners) {
      scanner.dispose();
      this.scanners.delete(subId);
    }

    try {
      if (this.env.SYMBOLS_BUCKET) {
        console.log(`[ScannerDO] Syncing symbols to R2...`);
        await syncSymbolsToR2(this.env as Env);
      }
      console.log(`[ScannerDO] Running full bootstrap from TradingView for market:${this.market}...`);
      const stats = await this.bootstrap(undefined, this.market);
      console.log(
        `[ScannerDO] EOD bootstrap completed: ${stats.succeeded}/${stats.total} succeeded, ${stats.failed} failed, ${stats.prunedCount ?? 0} pruned in ${stats.durationMs}ms`,
      );
      await this.ctx.storage.put("lastEodDate", effectiveDateStr);
    } catch (err) {
      console.error(`[ScannerDO] EOD bootstrap failed:`, err);
    }
  }

  // ─── WebSocket Streaming Protocol ────────────────────────────────────────────

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string") return;
    try {
      const msg = JSON.parse(message) as {
        type?: string;
        id?: string;
        subId?: string;
        req?: ScanRequest;
      };

      if (msg.type === "ping") {
        ws.send(JSON.stringify({ type: "pong", ts: Date.now() }));
        return;
      }

      if (msg.type === "scan" && msg.req) {
        const result = await this.scan(msg.req);
        ws.send(JSON.stringify({ type: "scan_result", id: msg.id, subId: msg.subId, ...result }));
        return;
      }

      if (msg.type === "subscribe" && msg.req) {
        const subId = msg.subId ?? "default";

        // If existing scanner already exists for this subId on this WebSocket, update in-place
        const existing = this.scanners.get(subId);
        if (existing && existing.belongsTo(ws)) {
          existing.updateRequest(msg.req, msg.id);
          return;
        }

        // Dispose previous scanner for this subId if any (e.g. from a superseded socket)
        if (existing) {
          existing.dispose();
        }

        const scanner = new Scanner({
          subId,
          req: msg.req,
          ws,
          matrix: this.matrix,
          evaluator: this.evaluator,
          getCandleVersion: () => this.snapshotCache.version,
          getSource: () => this.liveSource,
          initialId: msg.id,
        });

        this.scanners.set(subId, scanner);
        await scanner.start();
        return;
      }

      if (msg.type === "unsubscribe") {
        const subId = msg.subId;
        if (subId) {
          const scanner = this.scanners.get(subId);
          if (scanner) {
            scanner.dispose();
            this.scanners.delete(subId);
          }
        } else {
          for (const [sId, scanner] of this.scanners) {
            if (scanner.belongsTo(ws)) {
              scanner.dispose();
              this.scanners.delete(sId);
            }
          }
        }
        ws.send(JSON.stringify({ type: "unsubscribed", id: msg.id, subId }));
        return;
      }
    } catch (err) {
      ws.send(JSON.stringify({ type: "error", message: err instanceof Error ? err.message : String(err) }));
    }
  }

  override async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    for (const [subId, scanner] of this.scanners) {
      if (scanner.belongsTo(ws)) {
        scanner.dispose();
        this.scanners.delete(subId);
      }
    }
    ws.close(code, reason);
  }

  override async webSocketError(ws: WebSocket, error: unknown): Promise<void> {
    console.error("[ScannerDO] WebSocket error:", error);
    for (const [subId, scanner] of this.scanners) {
      if (scanner.belongsTo(ws)) {
        scanner.dispose();
        this.scanners.delete(subId);
      }
    }
  }

  // ─── R2 Binary Snapshot Hydration & Storage ──────────────────────────────────

  private async loadSnapshotFromR2(market: string): Promise<boolean> {
    try {
      if (!this.env.SYMBOLS_BUCKET) return false;
      const [matrixObj, symbolsObj, instrumentsMapping] = await Promise.all([
        this.env.SYMBOLS_BUCKET.get(`scanner/${market}/matrix.bin`),
        this.env.SYMBOLS_BUCKET.get(`scanner/${market}/symbols.json`),
        loadInstrumentsFromR2(this.env.SYMBOLS_BUCKET, market),
      ]);

      if (instrumentsMapping) {
        this.symbolToInstrumentKey.clear();
        this.instrumentKeyToSymbol.clear();
        for (const [sym, key] of Object.entries(instrumentsMapping)) {
          this.symbolToInstrumentKey.set(sym, key);
          this.instrumentKeyToSymbol.set(key, sym);
        }
        console.log(
          `[ScannerDO] Loaded ${this.symbolToInstrumentKey.size} Upstox instruments from R2`,
        );
      }

      if (!matrixObj || !symbolsObj) {
        return false;
      }

      const buffer = await matrixObj.arrayBuffer();
      const symbols = (await symbolsObj.json()) as string[];

      if (buffer.byteLength === 0 || symbols.length === 0) {
        return false;
      }

      this.matrix.hydrateFromSnapshot(buffer, symbols);
      console.log(
        `[ScannerDO] Successfully hydrated ${symbols.length} stocks from R2 (${(buffer.byteLength / 1024 / 1024).toFixed(1)} MB)`,
      );
      return true;
    } catch (err) {
      console.warn(`[ScannerDO] Failed to hydrate from R2:`, err);
      return false;
    }
  }

  private async saveSnapshotToR2(market: string): Promise<void> {
    try {
      if (!this.env.SYMBOLS_BUCKET) return;
      const snapshot = this.matrix.exportSnapshot();
      if (snapshot.symbols.length === 0) return;

      await Promise.all([
        this.env.SYMBOLS_BUCKET.put(`scanner/${market}/matrix.bin`, snapshot.buffer, {
          customMetadata: {
            stockCount: String(snapshot.symbols.length),
            updatedAt: String(Date.now()),
          },
        }),
        this.env.SYMBOLS_BUCKET.put(
          `scanner/${market}/symbols.json`,
          JSON.stringify(snapshot.symbols),
        ),
      ]);
      console.log(
        `[ScannerDO] Saved ${snapshot.symbols.length} stocks snapshot to R2 for market:${market}`,
      );
    } catch (err) {
      console.error(`[ScannerDO] Failed to save snapshot to R2:`, err);
    }
  }
}
