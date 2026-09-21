/**
 * ScannerDO — Cloudflare Durable Object managing the 500-day in-memory matrix,
 * SQLite persistence, TradingView live snapshot overlay, and vector formula evaluations.
 * Zero non-null assertions (!).
 */

import { DurableObject } from "cloudflare:workers";
import type { Env } from "../env.js";
import { BootstrapQueue, type BootstrapProgress, type BootstrapStats } from "./bootstrap-queue.js";
import { compileExecutionPlan } from "./cse-compiler.js";
import { MatrixStore } from "./matrix-store.js";
import { QueryCache } from "./query-cache.js";
import { ScanEvaluator } from "./scan-evaluator.js";
import { ScannerRepository } from "./scanner-repository.js";
import { SnapshotCache } from "./snapshot-cache.js";
import { sortAndPaginate } from "./sort-paginator.js";
import { fetchTradingViewSnapshot } from "./tv-snapshot-client.js";
import { TvWsDownloader } from "./tv-ws-downloader.js";
import {
  type ScanRequest,
  type ScanResponse,
  type ScannerStatus,
} from "./types.js";

export class ScannerDO extends DurableObject<Env> {
  private readonly matrix = new MatrixStore();
  private readonly repo: ScannerRepository;
  private readonly snapshotCache = new SnapshotCache(15_000);
  private readonly evaluator = new ScanEvaluator();
  private readonly queryCache = new QueryCache(50);
  private readonly wsDownloader: TvWsDownloader;
  private readonly bootstrapQueue: BootstrapQueue;
  constructor(
    ctx: DurableObjectState,
    env: Env,
  ) {
    super(ctx, env);
    this.repo = new ScannerRepository(this.ctx.storage.sql);
    this.wsDownloader = new TvWsDownloader();
    this.bootstrapQueue = new BootstrapQueue(this.matrix, this.repo, this.wsDownloader);

    // Hydrate in-memory matrix from SQLite on cold wake
    this.ctx.blockConcurrencyWhile(async () => {
      this.repo.initSchema();
      const count = this.repo.getCount();
      if (count > 0) {
        this.matrix.ensureCapacity(count);
      }
      this.repo.hydrateMatrix(this.matrix);
    });
  }

  // ─── Durable Object HTTP / RPC Handler ──────────────────────────────────────

  override async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);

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

    if (url.pathname === "/status" && req.method === "GET") {
      const status = await this.getStatus();
      return Response.json(status);
    }

    return new Response("Not found", { status: 404 });
  }

  // ─── Core RPC Methods ───────────────────────────────────────────────────────

  async scan(req: ScanRequest): Promise<ScanResponse> {
    const startTime = performance.now();
    const market = req.market ?? "india";

    // 1. Ensure live snapshot in RAM is fresh (< 15s)
    const candleVersion = await this.snapshotCache.ensureFresh(this.matrix, market);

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

    const totalSearchCount = candidateSymbols ? candidateSymbols.length : this.matrix.size;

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
        snapshotAgeMs: this.snapshotCache.ageSec !== null ? this.snapshotCache.ageSec * 1000 : 0,
        durationMs: Math.round(performance.now() - startTime),
        evalDurationMs: 0,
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
      snapshotAgeMs: this.snapshotCache.ageSec !== null ? this.snapshotCache.ageSec * 1000 : 0,
      durationMs: Math.round(performance.now() - startTime),
      evalDurationMs,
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
      const snapshot = await fetchTradingViewSnapshot(market, exchanges);
      targetSymbols = Array.from(snapshot.keys());

      // 1. Run full bootstrap across discovered active universe with multi-pass retries
      const stats = await this.bootstrapQueue.run(targetSymbols);

      // 2. Identify and prune any delisted tickers from SQLite
      const activeSet = new Set(targetSymbols);
      const existingSymbols = this.repo.getAllSymbols();
      const toDelete = existingSymbols.filter((s) => !activeSet.has(s));
      prunedCount = this.repo.deleteStocks(toDelete);

      // 3. Cleanly rehydrate MatrixStore from SQLite
      this.matrix.clear();
      this.repo.hydrateMatrix(this.matrix);

      // 4. Invalidate caches
      this.snapshotCache.bumpVersion();
      this.queryCache.clear();

      return {
        ...stats,
        prunedCount,
      };
    }

    const stats = await this.bootstrapQueue.run(targetSymbols);
    this.snapshotCache.bumpVersion();
    this.queryCache.clear();
    return stats;
  }

  getBootstrapProgress(): BootstrapProgress {
    return this.bootstrapQueue.getProgress();
  }

  async getStatus(): Promise<ScannerStatus> {
    return {
      ready: true,
      stockCount: this.matrix.size,
      maxStocks: this.matrix.capacity,
      ramBytes: this.matrix.byteLength,
      lastSnapshotTs: this.snapshotCache.lastRunAt,
      snapshotAgeSec: this.snapshotCache.ageSec,
      candleVersion: this.snapshotCache.version,
    };
  }
}
