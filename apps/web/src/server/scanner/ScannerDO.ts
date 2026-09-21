/**
 * ScannerDO — Cloudflare Durable Object managing the 500-day in-memory matrix,
 * SQLite persistence, TradingView live snapshot overlay, and vector formula evaluations.
 * Zero non-null assertions (!).
 */

import { DurableObject } from "cloudflare:workers";
import type { Env } from "../env.js";
import { BootstrapQueue, type BootstrapProgress, type BootstrapStats } from "./bootstrap-queue.js";
import { compileExecutionPlan } from "./cse-compiler.js";
import { getMarketSession } from "./market-session.js";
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
  private market = "india";
  private readonly matrix = new MatrixStore();
  private readonly repo: ScannerRepository;
  private readonly snapshotCache = new SnapshotCache(60_000); // 1-minute snapshot freshness window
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

    // Hydrate matrix on cold wake (Prefer R2 for $0 Class B read; fallback to SQLite if unseeded)
    this.ctx.blockConcurrencyWhile(async () => {
      const r2Loaded = await this.loadSnapshotFromR2(this.market);
      if (!r2Loaded) {
        this.repo.initSchema();
        const count = this.repo.getCount();
        if (count > 0) {
          this.matrix.ensureCapacity(count);
          this.repo.hydrateMatrix(this.matrix);
          // Seed R2 immediately from SQLite so future cold wakes use R2
          await this.saveSnapshotToR2(this.market);
        }
      }

      // Arm market session alarm
      await this.ensureAlarmArmed();
    });
  }

  // ─── Durable Object HTTP / RPC Handler ──────────────────────────────────────

  override async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);

    // ─── WebSocket Upgrade (/api/screener/ws) ──────────────────────────────────
    if (req.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      const { 0: client, 1: server } = new WebSocketPair();
      this.ctx.acceptWebSocket(server);
      await this.ensureAlarmArmed();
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

    return new Response("Not found", { status: 404 });
  }

  // ─── Core RPC Methods ───────────────────────────────────────────────────────

  async scan(req: ScanRequest): Promise<ScanResponse> {
    const startTime = performance.now();
    const market = req.market ?? "india";
    this.market = market;
    void this.ensureAlarmArmed();

    // 1. Ensure live snapshot in RAM is fresh (< 60s)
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
      const { bars: snapshot } = await fetchTradingViewSnapshot(market, exchanges);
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
      this.snapshotCache.resetWatermark();
      this.snapshotCache.bumpVersion();
      this.queryCache.clear();

      // 5. Save updated matrix snapshot to R2 for future cold wakes
      await this.saveSnapshotToR2(market);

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
    return {
      ready: true,
      stockCount: this.matrix.size,
      maxStocks: this.matrix.capacity,
      ramBytes: this.matrix.byteLength,
      lastSnapshotTs: this.snapshotCache.lastRunAt,
      snapshotAgeSec: this.snapshotCache.ageSec,
      candleVersion: this.snapshotCache.version,
      watermarkTs: this.snapshotCache.watermarkTs,
    };
  }

  async saveSnapshot(market = "india"): Promise<{ ok: boolean; stockCount: number; market: string }> {
    await this.saveSnapshotToR2(market);
    return { ok: true, stockCount: this.matrix.size, market };
  }

  // ─── Market-Aware Alarm (1-Minute Active Heartbeat / Off-Hours Sleep) ────────

  override async alarm(): Promise<void> {
    const session = getMarketSession(this.market);

    if (session.isOpen) {
      try {
        const oldVersion = this.snapshotCache.version;
        const newVersion = await this.snapshotCache.ensureFresh(this.matrix, this.market);
        // If live quotes updated, broadcast fresh results to connected WebSocket clients
        if (newVersion !== oldVersion) {
          await this.broadcastToSubscribers();
        }
      } catch (err) {
        console.warn(`[ScannerDO] Periodic snapshot refresh error:`, err);
      }

      // Re-arm alarm in 60 seconds (1 minute interval) to keep DO resident in RAM
      await this.ctx.storage.setAlarm(Date.now() + 60_000);
    } else {
      console.log(
        `[ScannerDO] Market ${this.market} active window closed (16:05 IST). Sleeping until next open at ${new Date(session.nextOpenMs).toISOString()}`,
      );
      await this.ctx.storage.setAlarm(session.nextOpenMs);
      // DO will now idle and unload from memory, saving 100% of RAM/CPU off-hours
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
        const currentAttachment = (ws.deserializeAttachment() as { subs?: Record<string, ScanRequest>; req?: ScanRequest } | null) ?? {};
        const subs = { ...(currentAttachment.subs ?? {}) };
        subs[subId] = msg.req;
        ws.serializeAttachment({ subs });

        const result = await this.scan(msg.req);
        ws.send(JSON.stringify({ type: "scan_update", id: msg.id, subId, ...result }));
        return;
      }

      if (msg.type === "unsubscribe") {
        const subId = msg.subId;
        const currentAttachment = (ws.deserializeAttachment() as { subs?: Record<string, ScanRequest>; req?: ScanRequest } | null) ?? {};
        if (subId) {
          const subs = { ...(currentAttachment.subs ?? {}) };
          delete subs[subId];
          ws.serializeAttachment(Object.keys(subs).length > 0 ? { subs } : null);
        } else {
          ws.serializeAttachment(null);
        }
        ws.send(JSON.stringify({ type: "unsubscribed", id: msg.id, subId }));
        return;
      }
    } catch (err) {
      ws.send(JSON.stringify({ type: "error", message: err instanceof Error ? err.message : String(err) }));
    }
  }

  override async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    ws.close(code, reason);
  }

  override async webSocketError(_ws: WebSocket, error: unknown): Promise<void> {
    console.error("[ScannerDO] WebSocket error:", error);
  }

  private async broadcastToSubscribers(): Promise<void> {
    const sockets = this.ctx.getWebSockets();
    if (sockets.length === 0) return;

    for (const ws of sockets) {
      const attachment = ws.deserializeAttachment() as { subs?: Record<string, ScanRequest>; req?: ScanRequest } | null;
      if (!attachment) continue;

      if (attachment.subs && Object.keys(attachment.subs).length > 0) {
        for (const [subId, req] of Object.entries(attachment.subs)) {
          if (req) {
            try {
              const result = await this.scan(req);
              ws.send(JSON.stringify({ type: "scan_update", subId, ...result }));
            } catch (err) {
              console.error("[ScannerDO] broadcast error for subId", subId, err);
            }
          }
        }
      } else if (attachment.req) {
        try {
          const result = await this.scan(attachment.req);
          ws.send(JSON.stringify({ type: "scan_update", ...result }));
        } catch (err) {
          console.error("[ScannerDO] broadcast error:", err);
        }
      }
    }
  }

  // ─── R2 Binary Snapshot Hydration & Storage ──────────────────────────────────

  private async loadSnapshotFromR2(market: string): Promise<boolean> {
    try {
      if (!this.env.SYMBOLS_BUCKET) return false;
      const [matrixObj, symbolsObj] = await Promise.all([
        this.env.SYMBOLS_BUCKET.get(`scanner/${market}/matrix.bin`),
        this.env.SYMBOLS_BUCKET.get(`scanner/${market}/symbols.json`),
      ]);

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

  private async ensureAlarmArmed(): Promise<void> {
    try {
      const currentAlarm = await this.ctx.storage.getAlarm();
      if (currentAlarm === null) {
        const session = getMarketSession(this.market);
        if (session.isOpen) {
          await this.ctx.storage.setAlarm(Date.now() + 60_000);
        } else {
          await this.ctx.storage.setAlarm(session.nextOpenMs);
        }
      }
    } catch (err) {
      console.warn("[ScannerDO] Failed to arm market alarm:", err);
    }
  }
}
