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
import { DEFAULT_IDLE_GRACE_MS, decideFeedAction } from "./feed-demand.js";
import { LiveTickService } from "./live-tick-service.js";
import { LiveMarketFeedService } from "./live-market-feed.js";
import { getMarketSession } from "./market-session.js";
import { MarketScheduleService } from "./market-routines.js";
import { MatrixStorageService } from "./matrix-storage.js";
import { MatrixStore } from "./matrix-store.js";
import { ScanEvaluator } from "./scan-evaluator.js";
import { SnapshotCache } from "./snapshot-cache.js";
import {
  addTickSymbols,
  clearTickSymbols,
  readAttachment,
  removeSubscription,
  removeTickSymbols,
  upsertSubscription,
  writeAttachment,
} from "./socket-attachment.js";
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
  private subscriberCount = 0;
  private idleSince: number | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.wsDownloader = new TvWsDownloader(env.TV_REALTIME_WS);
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
        this.wsDownloader.close();
        this.subscriptionManager.disposeAll();
        for (const ws of this.ctx.getWebSockets()) {
          this.liveTickService.removeSocket(ws);
        }
        this.refreshFeedDemand();
      },
      onResetTelemetry: () => this.feedService.resetDailyTelemetry(),
    });

    // Hydrate matrix on cold wake purely from R2 ($0 Class B read)
    this.ctx.blockConcurrencyWhile(async () => {
      const res = await this.storageService.loadSnapshotFromR2(this.market);
      if (res.instruments) {
        this.feedService.setInstrumentMappings(res.instruments);
      }
      // Restore any sockets that survived hibernation before serving messages.
      await this.restoreSocketSubscriptions();
      this.refreshFeedDemand();
    });
  }

  // ─── Durable Object HTTP / RPC Handler ──────────────────────────────────────

  override async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);

    // WebSocket Upgrade (/api/screener/ws)
    if (req.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      const { 0: client, 1: server } = new WebSocketPair();
      this.ctx.acceptWebSocket(server);
      // The feed starts on the first subscribe, not on the socket handshake.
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

    // 1. Refresh the in-memory matrix for one-shot scans without opening or
    //    holding a persistent market feed (that is driven purely by demand).
    await this.ensureFreshForOneShotScan();
    // Scan runs purely in-memory against matrix buffer (0 subrequests).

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
      let stats: BootstrapStats;
      try {
        stats = await this.bootstrapQueue.run(targetSymbols);
      } finally {
        // One-shot cron bootstrap: release the tv-realtime socket so the DO can
        // hibernate once the download finishes instead of idling all night.
        this.wsDownloader.close();
      }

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

    let stats: BootstrapStats;
    try {
      stats = await this.bootstrapQueue.run(targetSymbols);
    } finally {
      this.wsDownloader.close();
    }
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

    const now = Date.now();
    const isMarketOpen = getMarketSession(this.market).isOpen;
    const action = decideFeedAction({
      isMarketOpen,
      subscriberCount: this.subscriberCount,
      idleSince: this.idleSince,
      now,
      idleGraceMs: DEFAULT_IDLE_GRACE_MS,
    });

    // No demand (or market closed): tear the feed down so the DO can hibernate.
    if (action === "dispose") {
      this.subscriptionManager.flush(now, true);
      if (this.feedService.initialized) {
        console.log(
          `[ScannerDO] Feed demand ended (marketOpen=${isMarketOpen}, subscribers=${this.subscriberCount}). Disposing live feed to allow hibernation.`,
        );
        this.feedService.dispose();
      }
      this.idleSince = null;
      return;
    }

    // Inside the grace window: keep the feed briefly, but stay on the alarm clock.
    if (action === "idle") {
      this.subscriptionManager.flush(now, true);
      this.ensureAlarmScheduled();
      return;
    }

    // Check market cooldown: has any valid trade tick arrived in the last 60 seconds?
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

  // ─── Feed Demand Lifecycle (client-gated, timer-free) ────────────────────────

  /**
   * Recomputes demand from screener subscriptions plus live tick subscriptions.
   * A tick-only listener still needs the market feed, so both count.
   */
  private refreshFeedDemand(): void {
    const count =
      this.subscriptionManager.size + this.liveTickService.activeSubscriptionCount;
    this.subscriberCount = count;

    if (count > 0) {
      this.acquireFeed();
    } else {
      this.releaseFeed();
    }
  }

  private acquireFeed(): void {
    this.idleSince = null;
    if (this.feedService.initialized) return;
    if (!getMarketSession(this.market).isOpen) return;
    void this.initializeLiveDataPipeline();
  }

  private releaseFeed(): void {
    if (this.subscriberCount > 0) return;
    if (this.idleSince !== null) return;
    this.idleSince = Date.now();
    // Only arm the grace alarm when there is actually a feed to tear down.
    // Otherwise the DO should hibernate immediately with its sockets.
    if (this.feedService.initialized) {
      this.ensureAlarmScheduled();
    }
  }

  /**
   * One-shot scans must be fresh but must not leave the persistent feed open.
   * Refreshes quotes over REST (throttled) and lets the matrix stay hot.
   */
  private async ensureFreshForOneShotScan(): Promise<void> {
    if (!getMarketSession(this.market).isOpen) return;

    const now = Date.now();
    const lastFetch = this.feedService.lastFetchTs;
    if (lastFetch !== null && now - lastFetch < 15_000) return;

    const token = await getUpstoxToken(this.env);
    await this.feedService.refreshLiveQuotes(this.market, token);
  }

  // ─── Hibernation Attachments ──────────────────────────────────────────────────

  /**
   * Rebuilds in-memory subscriptions for sockets that outlived a hibernation
   * eviction. Restoration is silent: the client keeps its cached view until the
   * first genuine data flush produces a full update.
   */
  private async restoreSocketSubscriptions(): Promise<void> {
    for (const ws of this.ctx.getWebSockets()) {
      const attachment = readAttachment(ws);
      for (const [subId, req] of Object.entries(attachment.subs)) {
        await this.subscriptionManager.restore(ws, req, subId);
      }
      for (const symbol of attachment.tickSymbols) {
        this.liveTickService.subscribe(ws, symbol, symbol);
      }
    }
  }

  private persistSubscription(ws: WebSocket, subId: string, req: ScanRequest): void {
    writeAttachment(ws, upsertSubscription(readAttachment(ws), subId, req));
  }

  private forgetSubscription(ws: WebSocket, subId?: string): void {
    const current = readAttachment(ws);
    if (subId === undefined) {
      writeAttachment(ws, { subs: {}, tickSymbols: current.tickSymbols });
      return;
    }
    writeAttachment(ws, removeSubscription(current, subId));
  }

  private persistTickSymbols(ws: WebSocket, symbols: readonly string[]): void {
    writeAttachment(ws, addTickSymbols(readAttachment(ws), symbols));
  }

  private forgetTickSymbols(ws: WebSocket, symbols: readonly string[]): void {
    writeAttachment(ws, removeTickSymbols(readAttachment(ws), symbols));
  }

  private forgetAllTickSymbols(ws: WebSocket): void {
    writeAttachment(ws, clearTickSymbols(readAttachment(ws)));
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
        await this.subscriptionManager.subscribe(ws, msg.req, subId, msg.id);
        this.persistSubscription(ws, subId, msg.req);
        this.refreshFeedDemand();
        return;
      }

      if (msg.type === "unsubscribe") {
        this.subscriptionManager.unsubscribe(ws, msg.subId);
        this.forgetSubscription(ws, msg.subId);
        this.refreshFeedDemand();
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
        const symbols = rawMsg.symbols.filter(
          (sym): sym is string => typeof sym === "string" && sym.length > 0,
        );
        for (const sym of symbols) {
          this.liveTickService.subscribe(ws, sym, rawMsg.subId ?? sym);
        }
        if (symbols.length > 0) {
          this.persistTickSymbols(ws, symbols);
          this.refreshFeedDemand();
        }
        return;
      }

      if (rawMsg.type === "subscribe_tick" && typeof rawMsg.symbol === "string") {
        this.liveTickService.subscribe(ws, rawMsg.symbol, rawMsg.subId ?? rawMsg.symbol);
        this.persistTickSymbols(ws, [rawMsg.symbol]);
        this.refreshFeedDemand();
        return;
      }

      if (rawMsg.type === "unsubscribe_ticks") {
        if (Array.isArray(rawMsg.symbols)) {
          const symbols = rawMsg.symbols.filter(
            (sym): sym is string => typeof sym === "string" && sym.length > 0,
          );
          for (const sym of symbols) {
            this.liveTickService.unsubscribe(ws, sym);
          }
          this.forgetTickSymbols(ws, symbols);
        } else {
          this.liveTickService.unsubscribe(ws);
          this.forgetAllTickSymbols(ws);
        }
        this.refreshFeedDemand();
        return;
      }

      if (rawMsg.type === "unsubscribe_tick" && typeof rawMsg.symbol === "string") {
        this.liveTickService.unsubscribe(ws, rawMsg.symbol, rawMsg.subId);
        this.forgetTickSymbols(ws, [rawMsg.symbol]);
        this.refreshFeedDemand();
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
    this.refreshFeedDemand();
    ws.close(code, reason);
  }

  override async webSocketError(ws: WebSocket, error: unknown): Promise<void> {
    console.error("[ScannerDO] WebSocket error:", error);
    this.subscriptionManager.removeSocket(ws);
    this.liveTickService.removeSocket(ws);
    this.refreshFeedDemand();
  }
}
