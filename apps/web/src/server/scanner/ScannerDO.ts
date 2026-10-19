/**
 * ScannerDO — Durable Object managing the 500-day in-memory matrix,
 * live market data ingestion pipeline, WebSocket screener multiplexing, and AST evaluations.
 *
 * Refactored architecture:
 * - LiveMarketFeedService: Upstox WS, REST prefetch, TradingView fallback, circuit breaker, telemetry.
 * - LiveTickService: Real-time trade tick router and symbol subscription multiplexer.
 * - MatrixStorageService: R2 snapshot hydration and persistence.
 * - MarketScheduleService: Automated premarket date rolling and postmarket EOD bootstrapping.
 * - SubscriptionManager: WebSocket client connection registry and tick dirty broadcasting.
 *
 * Zero non-null assertions (!).
 */

import { DurableObject } from "cloudflare:workers";
import type { Env } from "../env.js";
import type { FormulaEvalItem, FormulaEvalResult } from "../gateway/types.js";
import { BootstrapQueue, type BootstrapProgress, type BootstrapStats } from "./bootstrap-queue.js";
import { compileExecutionPlan } from "./cse-compiler.js";
import { LiveTickService } from "./live-tick-service.js";
import { LiveMarketFeedService } from "./live-market-feed.js";
import { MarketScheduleService } from "./market-routines.js";
import { MatrixStorageService } from "./matrix-storage.js";
import { MatrixStore } from "./matrix-store.js";
import { ScanEvaluator } from "./scan-evaluator.js";
import { SnapshotCache } from "./snapshot-cache.js";
import { sortAndPaginate } from "./sort-paginator.js";
import { SubscriptionManager } from "./subscription-manager.js";
import { fetchTradingViewSnapshot } from "./tv-snapshot-client.js";
import { TvWsDownloader } from "./tv-ws-downloader.js";
import type { ScanRequest, ScanResponse, ScannerStatus } from "./types.js";
import { getUpstoxToken } from "./upstox-token.js";

export class ScannerDO extends DurableObject<Env> {
  private market = "india";
  private readonly matrix = new MatrixStore();
  private readonly snapshotCache = new SnapshotCache(10_000);
  private readonly evaluator = new ScanEvaluator();
  private readonly wsDownloader: TvWsDownloader;
  private readonly bootstrapQueue: BootstrapQueue;

  private readonly storageService: MatrixStorageService;
  private readonly feedService: LiveMarketFeedService;
  private readonly scheduleService: MarketScheduleService;
  private readonly subscriptionManager: SubscriptionManager;
  private readonly liveTickService: LiveTickService;
  private lastValidTradeTs = 0;
  private isAlarmScheduled = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.wsDownloader = new TvWsDownloader();
    this.bootstrapQueue = new BootstrapQueue(this.matrix, this.wsDownloader);

    this.storageService = new MatrixStorageService(env, this.matrix);

    this.subscriptionManager = new SubscriptionManager({
      matrix: this.matrix,
      evaluator: this.evaluator,
      snapshotCache: this.snapshotCache,
      getSource: () => this.feedService.source,
    });

    this.liveTickService = new LiveTickService();

    this.feedService = new LiveMarketFeedService({
      matrix: this.matrix,
      snapshotCache: this.snapshotCache,
      onTickDirty: (sym, tick) => {
        this.subscriptionManager.onDataChanged(sym);
        if (sym && tick) {
          this.liveTickService.dispatchTick(sym, tick);
        }
      },
      onValidTradeTick: () => {
        this.lastValidTradeTs = Date.now();
        this.ensureAlarmScheduled();
      },
    });

    this.scheduleService = new MarketScheduleService({
      matrix: this.matrix,
      storage: ctx.storage,
      storageService: this.storageService,
      snapshotCache: this.snapshotCache,
      bootstrapQueue: this.bootstrapQueue,
      env,
      onTeardownLive: () => {
        this.feedService.dispose();
        this.subscriptionManager.disposeAll();
      },
      onResetTelemetry: () => this.feedService.resetDailyTelemetry(),
    });

    // Hydrate matrix on cold wake purely from R2 ($0 Class B read)
    this.ctx.blockConcurrencyWhile(async () => {
      const res = await this.storageService.loadSnapshotFromR2(this.market);
      if (res.instruments) {
        this.feedService.setInstrumentMappings(res.instruments);
      }
      await this.initializeLiveDataPipeline();
    });
  }

  // ─── Durable Object HTTP / RPC Handler ──────────────────────────────────────

  override async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);

    // WebSocket Upgrade (/api/screener/ws)
    if (req.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      const { 0: client, 1: server } = new WebSocketPair();
      this.ctx.acceptWebSocket(server);
      if (!this.feedService.initialized) {
        void this.initializeLiveDataPipeline();
      }
      return new Response(null, { status: 101, webSocket: client });
    }

    if (url.pathname === "/scan" && req.method === "POST") {
      const body = (await req.json().catch(() => ({}))) as ScanRequest;
      const result = await this.scan(body);
      return Response.json(result);
    }

    if (url.pathname === "/formulas/eval" && req.method === "POST") {
      const body = (await req.json().catch(() => ({}))) as { items?: FormulaEvalItem[] };
      return Response.json(await this.evaluateFormulas(body.items ?? []));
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
      const res = await this.scheduleService.runPremarketRoutine(this.market, body.date);
      return Response.json(res);
    }

    if (url.pathname === "/eod" && req.method === "POST") {
      const body = (await req.json().catch(() => ({}))) as { date?: string };
      await this.scheduleService.runEodRoutine(
        this.market,
        () => this.bootstrap(undefined, this.market),
        body.date,
      );
      return Response.json({ ok: true });
    }

    if (url.pathname === "/status" && req.method === "GET") {
      const status = await this.getStatus();
      return Response.json(status);
    }

    if (url.pathname === "/snapshot/save" && req.method === "POST") {
      const body = (await req.json().catch(() => ({}))) as { market?: string };
      const market = body.market ?? this.market;
      const res = await this.storageService.saveSnapshotToR2(market);
      return Response.json({ ok: res.ok, stockCount: res.stockCount, market });
    }

    if (url.pathname === "/instruments/sync" && req.method === "POST") {
      const body = (await req.json().catch(() => ({}))) as { market?: string };
      const market = body.market ?? this.market;
      const instruments = await this.storageService.syncInstruments(market);
      this.feedService.setInstrumentMappings(instruments);
      return Response.json({ ok: true, count: Object.keys(instruments).length, market });
    }

    if (url.pathname === "/reset") {
      for (const ws of this.ctx.getWebSockets()) {
        try { ws.close(1012, "Resetting DO"); } catch {}
      }
      this.feedService.dispose();
      this.ctx.abort("Manual reset requested");
      return Response.json({ ok: true });
    }

    return new Response("Not found", { status: 404 });
  }

  // ─── Core RPC Methods ───────────────────────────────────────────────────────

  async scan(req: ScanRequest): Promise<ScanResponse> {
    const startTime = performance.now();
    const market = req.market ?? "india";
    this.market = market;

    // 1. Ensure live pipeline is running or live snapshot in RAM is fresh
    if (!this.feedService.initialized) {
      await this.initializeLiveDataPipeline();
    }
    // Scan runs purely in-memory against matrix buffer (0 subrequests).
    // Quote freshness is maintained by the tick-driven alarm loop.

    // 2. Resolve candidate symbols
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

    const totalSearchCount =
      candidateSymbols === undefined ? this.matrix.size : candidateSymbols.length;

    // 3. Compile AST and extract Common Subexpressions
    const plan = compileExecutionPlan(
      req.conditions,
      req.columns,
      req.conditionalLogic,
      candidateSymbols,
    );
    const columnIds = plan.columns.map((c) => c.id);

    // 4. Evaluate execution plan across MatrixStore
    const evalStart = performance.now();
    const allMatches = this.evaluator.evaluatePlan(
      plan,
      this.matrix,
      req.conditionalLogic,
      candidateSymbols,
    );
    const evalDurationMs = Math.round((performance.now() - evalStart) * 100) / 100;

    // 5. Sort and paginate for the active viewport
    const paged = sortAndPaginate(allMatches, columnIds, req.sort, req.page);

    return {
      total: totalSearchCount,
      filterCount: allMatches.length,
      filteredCount: allMatches.length,
      columns: columnIds,
      rows: paged.rows,
      cached: false,
      snapshotAgeMs:
        this.feedService.lastFetchTs !== null
          ? Date.now() - this.feedService.lastFetchTs
          : this.snapshotCache.ageSec !== null
            ? this.snapshotCache.ageSec * 1000
            : 0,
      durationMs: Math.round(performance.now() - startTime),
      evalDurationMs,
      source: this.feedService.source,
    };
  }

  /**
   * Batch formula evaluation against the in-memory matrix (RPC for ScreenerGateway).
   * Pure read: no user state, no side effects. Per-item failures go in `error`.
   */
  async evaluateFormulas(items: FormulaEvalItem[]): Promise<FormulaEvalResult[]> {
    return items.map((item) => {
      const r = this.evaluator.evaluateFormula(
        this.matrix,
        item.symbol,
        item.formula,
        item.timeframe ?? "1D",
      );
      return {
        id: item.id,
        symbol: item.symbol,
        result: r.result,
        ltp: r.ltp,
        ...(r.error !== undefined ? { error: r.error } : {}),
      };
    });
  }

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

      // 1. Run full bootstrap across discovered active universe
      const stats = await this.bootstrapQueue.run(targetSymbols);

      // 2. Identify and prune any delisted tickers
      const activeSet = new Set(targetSymbols);
      const existingSymbols = this.matrix.getSymbols();
      const toDelete = existingSymbols.filter((s) => !activeSet.has(s));
      prunedCount = toDelete.length;
      if (prunedCount > 0) {
        const activeSymbols = existingSymbols.filter((s) => activeSet.has(s));
        this.matrix.compactInPlace(activeSymbols);
      }

      // 3. Invalidate caches & persist snapshot
      this.snapshotCache.resetWatermark();
      this.snapshotCache.bumpVersion();
      await this.storageService.saveSnapshotToR2(market);

      // 4. Discover and persist Upstox instrument keys
      try {
        console.log(`[ScannerDO] Bootstrapping Upstox instrument keys for market:${market}...`);
        const instruments = await this.storageService.syncInstruments(market);
        this.feedService.setInstrumentMappings(instruments);
        console.log(
          `[ScannerDO] Bootstrapped ${Object.keys(instruments).length} Upstox instruments for market:${market}`,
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
    await this.storageService.saveSnapshotToR2(market);
    return stats;
  }

  getBootstrapProgress(): BootstrapProgress {
    return this.bootstrapQueue.getProgress();
  }

  async runPremarketRoutine(
    dateStr?: string,
  ): Promise<{ ok: boolean; rolled: boolean; reason?: string }> {
    return this.scheduleService.runPremarketRoutine(this.market, dateStr);
  }

  async runEodRoutine(dateStr?: string): Promise<void> {
    await this.scheduleService.runEodRoutine(
      this.market,
      () => this.bootstrap(undefined, this.market),
      dateStr,
    );
  }

  async getStatus(): Promise<ScannerStatus> {
    const isCircuitBreakerOpen = this.feedService.isCircuitBreakerOpen;
    const telemetry = this.feedService.getTelemetry();

    return {
      ready: true,
      stockCount: this.matrix.size,
      maxStocks: this.matrix.capacity,
      ramBytes: this.matrix.byteLength,
      lastSnapshotTs: this.feedService.lastFetchTs ?? this.snapshotCache.lastRunAt,
      snapshotAgeSec:
        this.feedService.lastFetchTs !== null
          ? Math.floor((Date.now() - this.feedService.lastFetchTs) / 1000)
          : this.snapshotCache.ageSec,
      candleVersion: this.snapshotCache.version,
      watermarkTs: this.snapshotCache.watermarkTs,
      source: this.feedService.source,
      circuitBreakerOpen: isCircuitBreakerOpen,
      circuitBreakerUntil: this.feedService.circuitBreakerUntil,
      feedTelemetry: telemetry,
    };
  }

  async saveSnapshot(market = "india"): Promise<{ ok: boolean; stockCount: number; market: string }> {
    const res = await this.storageService.saveSnapshotToR2(market);
    return { ok: res.ok, stockCount: res.stockCount, market };
  }


  // ─── Tick-Driven Alarm Lifecycle (Independent Context, Fresh 50 Subrequests) ─

  private ensureAlarmScheduled(): void {
    if (this.isAlarmScheduled) return;
    this.isAlarmScheduled = true;
    this.ctx.storage.setAlarm(Date.now() + 30_000).catch((err) => {
      console.warn("[ScannerDO] Failed to set tick alarm:", err);
      this.isAlarmScheduled = false;
    });
  }

  override async alarm(): Promise<void> {
    this.isAlarmScheduled = false;

    // Check market cooldown: has any valid trade tick arrived in the last 60 seconds?
    const now = Date.now();
    const isMarketActive = this.lastValidTradeTs > 0 && now - this.lastValidTradeTs < 60_000;

    if (!isMarketActive) {
      // Flush any trailing dirty state before allowing hibernation.
      this.subscriptionManager.flush(now, true);
      console.log(
        `[ScannerDO] Market quiet (idle ${Math.round((now - this.lastValidTradeTs) / 1000)}s). Terminating 30s alarm loop to allow hibernation.`,
      );
      return;
    }

    try {
      const token = await getUpstoxToken(this.env);
      if (token) {
        // Runs in isolated alarm invocation: receives full fresh 50-subrequest budget!
        // Uses exactly 7 subrequests for 3,190 stocks.
        await this.feedService.refreshLiveQuotes(this.market, token, true);
      }
    } catch (err) {
      console.warn("[ScannerDO] Alarm refreshLiveQuotes error:", err);
    }

    // Preserve periodic observability even if the tick feed goes silent.
    this.feedService.logTelemetryIfDue(now);

    // refreshLiveQuotes triggers a non-forced flush; force a final flush to
    // catch dirty state raised after the last tick.
    this.subscriptionManager.flush(Date.now(), true);

    // Schedule next alarm in 30s as long as market remains active
    this.ensureAlarmScheduled();
  }

  async refreshQuotes(market = "india"): Promise<{ ok: boolean; version: number }> {
    const token = await getUpstoxToken(this.env);
    const ver = await this.feedService.refreshLiveQuotes(market, token, true);
    return { ok: true, version: ver };
  }

  private async initializeLiveDataPipeline(): Promise<void> {
    const token = await getUpstoxToken(this.env);
    await this.feedService.initialize(token);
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
        await this.subscriptionManager.subscribe(ws, msg.req, msg.subId, msg.id);
        return;
      }

      if (msg.type === "unsubscribe") {
        this.subscriptionManager.unsubscribe(ws, msg.subId);
        ws.send(JSON.stringify({ type: "unsubscribed", id: msg.id, subId: msg.subId }));
        return;
      }

      // Realtime Tick Subscription Protocol
      const rawMsg = msg as {
        type?: string;
        id?: string;
        subId?: string;
        symbol?: string;
        symbols?: string[];
      };

      if (rawMsg.type === "subscribe_ticks" && Array.isArray(rawMsg.symbols)) {
        for (const sym of rawMsg.symbols) {
          if (typeof sym === "string" && sym.length > 0) {
            this.liveTickService.subscribe(ws, sym, rawMsg.subId ?? sym);
          }
        }
        return;
      }

      if (rawMsg.type === "subscribe_tick" && typeof rawMsg.symbol === "string") {
        this.liveTickService.subscribe(ws, rawMsg.symbol, rawMsg.subId ?? rawMsg.symbol);
        return;
      }

      if (rawMsg.type === "unsubscribe_ticks") {
        if (Array.isArray(rawMsg.symbols)) {
          for (const sym of rawMsg.symbols) {
            this.liveTickService.unsubscribe(ws, sym);
          }
        } else {
          this.liveTickService.unsubscribe(ws);
        }
        return;
      }

      if (rawMsg.type === "unsubscribe_tick" && typeof rawMsg.symbol === "string") {
        this.liveTickService.unsubscribe(ws, rawMsg.symbol, rawMsg.subId);
        return;
      }
    } catch (err) {
      ws.send(
        JSON.stringify({
          type: "error",
          message: err instanceof Error ? err.message : String(err),
        }),
      );
    }
  }

  override async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    this.subscriptionManager.removeSocket(ws);
    this.liveTickService.removeSocket(ws);
    ws.close(code, reason);
  }

  override async webSocketError(ws: WebSocket, error: unknown): Promise<void> {
    console.error("[ScannerDO] WebSocket error:", error);
    this.subscriptionManager.removeSocket(ws);
    this.liveTickService.removeSocket(ws);
  }
}
