/**
 * ScannerDO — Cloudflare Durable Object managing the 500-day in-memory matrix,
 * SQLite persistence, TradingView live snapshot overlay, and vector formula evaluations.
 * Zero non-null assertions (!).
 */

import { DurableObject } from "cloudflare:workers";
import type { Env } from "../env.js";
import { BootstrapQueue, type BootstrapProgress, type BootstrapStats } from "./bootstrap-queue.js";
import { rollStockBuffer } from "./candle-packer.js";
import { compileExecutionPlan } from "./cse-compiler.js";
import { MatrixStore } from "./matrix-store.js";
import { QueryCache } from "./query-cache.js";
import { ScanEvaluator } from "./scan-evaluator.js";
import { ScannerRepository } from "./scanner-repository.js";
import { SnapshotCache } from "./snapshot-cache.js";
import { sortAndPaginate } from "./sort-paginator.js";
import { TvWsDownloader } from "./tv-ws-downloader.js";
import {
  MATRIX_TOTAL_BYTES,
  MAX_STOCKS,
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
      const body = (await req.json().catch(() => ({}))) as { symbols?: string[] };
      const symbols = Array.isArray(body.symbols) ? body.symbols : [];
      const stats = await this.bootstrap(symbols);
      return Response.json(stats);
    }

    if (url.pathname === "/status" && req.method === "GET") {
      const status = await this.getStatus();
      return Response.json(status);
    }

    if (url.pathname === "/roll" && req.method === "POST") {
      const body = (await req.json().catch(() => ({}))) as { market?: string };
      const result = await this.rollEndOfDay(body.market);
      return Response.json(result);
    }

    return new Response("Not found", { status: 404 });
  }

  // ─── Core RPC Methods ───────────────────────────────────────────────────────

  async scan(req: ScanRequest): Promise<ScanResponse> {
    const startTime = Date.now();
    const market = req.market ?? "india";

    // 1. Ensure live snapshot in RAM is fresh (< 15s)
    const candleVersion = await this.snapshotCache.ensureFresh(this.matrix, market);

    // 2. Compile AST and extract Common Subexpressions
    const plan = compileExecutionPlan(req.conditions, req.columns, req.conditionalLogic, req.symbols);

    const columnIds = plan.columns.map((c) => c.id);

    // 3. Check version-aware query cache
    const cached = this.queryCache.get(candleVersion, plan.querySignature);
    if (cached !== null) {
      const paged = sortAndPaginate(cached.rows, columnIds, req.sort, req.page);
      return {
        total: cached.total,
        columns: columnIds,
        rows: paged.rows,
        cached: true,
        snapshotAgeMs: this.snapshotCache.ageSec !== null ? this.snapshotCache.ageSec * 1000 : 0,
        durationMs: Date.now() - startTime,
      };
    }

    // 4. Evaluate execution plan across MatrixStore
    const allMatches = this.evaluator.evaluatePlan(plan, this.matrix, req.conditionalLogic, req.symbols);

    // 5. Store full evaluated matches in query cache
    this.queryCache.set(candleVersion, plan.querySignature, {
      total: allMatches.length,
      rows: allMatches,
    });

    // 6. Sort and paginate for the active viewport
    const paged = sortAndPaginate(allMatches, columnIds, req.sort, req.page);

    return {
      total: allMatches.length,
      columns: columnIds,
      rows: paged.rows,
      cached: false,
      snapshotAgeMs: this.snapshotCache.ageSec !== null ? this.snapshotCache.ageSec * 1000 : 0,
      durationMs: Date.now() - startTime,
    };
  }

  async bootstrap(symbols: string[]): Promise<BootstrapStats> {
    const stats = await this.bootstrapQueue.run(symbols);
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
      maxStocks: MAX_STOCKS,
      ramBytes: MATRIX_TOTAL_BYTES,
      lastSnapshotTs: this.snapshotCache.lastRunAt,
      snapshotAgeSec: this.snapshotCache.ageSec,
      candleVersion: this.snapshotCache.version,
    };
  }

  /**
   * Rolls the 500-day window after market close:
   * Shifts index 1..499 into 0..498 for all stocks, flushes updated buffers to SQLite,
   * and clears memory caches.
   */
  async rollEndOfDay(_market?: string): Promise<{ rolledCount: number; timestamp: number }> {
    const symbols = this.matrix.getSymbols();
    const nowTs = Math.floor(Date.now() / 1000);

    const batch: Array<{ symbol: string; stockIndex: number; bars: ArrayBuffer }> = [];

    for (const symbol of symbols) {
      const offset = this.matrix.getByteOffsetForSymbol(symbol);
      const stockIndex = this.matrix.getIndex(symbol);
      if (offset === undefined || stockIndex === undefined) continue;

      rollStockBuffer(this.matrix.buffer, offset, nowTs);

      const stockSlice = this.matrix.exportStockBuffer(symbol);
      if (stockSlice) {
        batch.push({ symbol, stockIndex, bars: stockSlice });
      }
    }

    if (batch.length > 0) {
      this.repo.saveBatch(batch);
    }
    this.snapshotCache.bumpVersion();
    this.queryCache.clear();

    return { rolledCount: batch.length, timestamp: nowTs };
  }
}
