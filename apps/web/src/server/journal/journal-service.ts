/**
 * Core Journal Service.
 * Orchestrates immutable execution ingestion in Cloudflare R2,
 * in-memory deduplication, smart incremental D1 trade materialization,
 * and execution split/revert operations.
 * Zero non-null assertions (!).
 */

import { eq, and, inArray, desc, isNull, like, ne, count } from "drizzle-orm";
import type { Env } from "../env";
import {
  journals,
  journalAccounts,
  journalExecutionSplits,
  journalTradeAnnotations,
  journalTrades,
} from "../db/schema";
import { getMatchingEngine } from "./matching-engine/registry";
import type { Execution, Trade, ExecutionSplit, TradeDirection, TradeStatus } from "./types";

export interface IngestResult {
  insertedCount: number;
  duplicateCount: number;
  totalReceived: number;
}

export interface TradeFilterOptions {
  symbol?: string;
  status?: "open" | "closed" | "all";
  limit?: number;
  offset?: number;
}

export interface ExecutionFilterOptions {
  symbol?: string;
  side?: "buy" | "sell";
  limit?: number;
  offset?: number;
}

export class JournalService {
  /**
   * Resolves the target R2 bucket binding from Env or R2Bucket instance.
   */
  private static resolveBucket(target: Env | R2Bucket): R2Bucket {
    if (target && "get" in target && "put" in target && typeof (target as any).get === "function") {
      return target as R2Bucket;
    }
    const env = target as Env;
    const bucket = env.BUCKET ?? env.SYMBOLS_BUCKET;
    if (!bucket) {
      throw new Error("R2 storage bucket is not configured");
    }
    return bucket;
  }

  /**
   * Canonical R2 storage path for execution fills ledger.
   * Format: journal/{journalId}/execution/execution.json
   */
  private static getExecutionKey(journalId: string): string {
    return `journal/${journalId}/execution/execution.json`;
  }

  /**
   * Ensures a default journal and at least one journal account exists for the user.
   */
  static async getOrCreateDefaultJournal(
    db: any,
    userId: string,
  ): Promise<{ journal: typeof journals.$inferSelect; accounts: Array<typeof journalAccounts.$inferSelect> }> {
    let journal = await db
      .select()
      .from(journals)
      .where(and(eq(journals.userId, userId), eq(journals.isDefault, true)))
      .get();

    const now = new Date();

    if (!journal) {
      const journalId = crypto.randomUUID();
      await db.insert(journals).values({
        id: journalId,
        userId,
        name: "Default Journal",
        isDefault: true,
        calcMethod: "wavg",
        currency: "INR",
        timeZone: "Asia/Kolkata",
        createdAt: now,
        updatedAt: now,
      });

      journal = await db.select().from(journals).where(eq(journals.id, journalId)).get();
    }

    // Clean up any legacy auto-created dummy accounts if they have no linked broker and no executions
    const dummyAccounts = await db
      .select()
      .from(journalAccounts)
      .where(
        and(
          eq(journalAccounts.journalId, journal.id),
          eq(journalAccounts.label, "Zerodha Main"),
          isNull(journalAccounts.brokerAccountId),
        ),
      );

    for (const dummy of dummyAccounts) {
      const tradesForAccount = await db
        .select({ id: journalTrades.id })
        .from(journalTrades)
        .where(eq(journalTrades.journalAccountId, dummy.id))
        .get();
      if (!tradesForAccount) {
        await db.delete(journalAccounts).where(eq(journalAccounts.id, dummy.id));
      }
    }

    const accounts = await db
      .select()
      .from(journalAccounts)
      .where(eq(journalAccounts.journalId, journal.id));

    return { journal, accounts };
  }

  /**
   * Returns all journal accounts for a given journal.
   */
  static async getJournalAccounts(db: any, journalId: string): Promise<Array<typeof journalAccounts.$inferSelect>> {
    return db
      .select()
      .from(journalAccounts)
      .where(eq(journalAccounts.journalId, journalId));
  }

  /**
   * Creates a new journal account.
   */
  static async createJournalAccount(
    db: any,
    journalId: string,
    label: string,
    broker = "zerodha",
    brokerAccountId?: string,
  ): Promise<typeof journalAccounts.$inferSelect> {
    const id = crypto.randomUUID();
    const now = new Date();
    await db.insert(journalAccounts).values({
      id,
      journalId,
      label: label.trim(),
      broker: broker.trim().toLowerCase(),
      brokerAccountId: brokerAccountId || null,
      syncStatus: "idle",
      createdAt: now,
      updatedAt: now,
    });

    return db.select().from(journalAccounts).where(eq(journalAccounts.id, id)).get();
  }

  /**
   * Deletes a journal account and all its executions from R2, then rematerializes trades in D1.
   */
  static async deleteJournalAccount(db: any, env: Env, journalId: string, accountId: string): Promise<boolean> {
    await db
      .delete(journalAccounts)
      .where(and(eq(journalAccounts.id, accountId), eq(journalAccounts.journalId, journalId)));

    await this.clearAccountExecutions(db, env, journalId, accountId);
    return true;
  }

  /**
   * Loads raw execution fills ledger from R2 object storage.
   */
  static async loadExecutions(
    target: Env | R2Bucket,
    journalId: string,
  ): Promise<{ executions: Execution[]; etag?: string }> {
    const bucket = this.resolveBucket(target);
    const key = this.getExecutionKey(journalId);
    const object = await bucket.get(key);
    if (!object) {
      return { executions: [], etag: undefined };
    }

    try {
      const text = await object.text();
      const rawList = JSON.parse(text);
      if (!Array.isArray(rawList)) {
        return { executions: [], etag: object.httpEtag };
      }

      const executions: Execution[] = rawList.map((e: any) => ({
        id: e.id || crypto.randomUUID(),
        journalAccountId: e.journalAccountId,
        brokerTradeId: String(e.brokerTradeId || ""),
        orderId: e.orderId ? String(e.orderId) : undefined,
        symbol: String(e.symbol || "").toUpperCase(),
        exchange: e.exchange || "NSE",
        assetClass: e.assetClass || "equity",
        side: e.side === "sell" ? "sell" : "buy",
        quantity: Number(e.quantity) || 0,
        price: Number(e.price) || 0,
        fee: Number(e.fee) || 0,
        currency: e.currency || "INR",
        executedAt: e.executedAt ? new Date(e.executedAt) : new Date(),
        source: e.source || "csv_import",
        rawPayload: e.rawPayload,
      }));

      return { executions, etag: object.httpEtag };
    } catch (err) {
      console.error("[journal-service] Failed to parse execution ledger from R2:", err);
      return { executions: [], etag: object.httpEtag };
    }
  }

  /**
   * Persists raw execution fills ledger into R2 object storage.
   */
  static async saveExecutions(
    target: Env | R2Bucket,
    journalId: string,
    executions: Execution[],
  ): Promise<string> {
    const bucket = this.resolveBucket(target);
    const key = this.getExecutionKey(journalId);

    const serialized = JSON.stringify(
      executions.map((e) => ({
        id: e.id || crypto.randomUUID(),
        journalAccountId: e.journalAccountId,
        brokerTradeId: e.brokerTradeId,
        orderId: e.orderId || null,
        symbol: e.symbol,
        exchange: e.exchange || "NSE",
        assetClass: e.assetClass || "equity",
        side: e.side,
        quantity: e.quantity,
        price: e.price,
        fee: e.fee ?? 0,
        currency: e.currency || "INR",
        executedAt:
          e.executedAt instanceof Date && !isNaN(e.executedAt.getTime())
            ? e.executedAt.toISOString()
            : new Date().toISOString(),
        source: e.source || "csv_import",
        rawPayload: e.rawPayload || null,
      })),
    );

    const res = await bucket.put(key, serialized, {
      httpMetadata: { contentType: "application/json" },
    });

    return res?.httpEtag ?? "";
  }

  /**
   * Idempotent ingestion of standardized execution fills.
   * Loads executions from R2, performs O(1) in-memory deduplication via Set<brokerTradeId>,
   * appends net-new fills, saves to R2, and incrementally materializes trades in D1.
   */
  static async ingestExecutions(
    db: any,
    env: Env,
    journalId: string,
    journalAccountId: string,
    executions: Execution[],
  ): Promise<IngestResult> {
    if (executions.length === 0) {
      return { insertedCount: 0, duplicateCount: 0, totalReceived: 0 };
    }

    // 1. Load current execution ledger from R2
    const { executions: existing } = await this.loadExecutions(env, journalId);

    // 2. In-memory Set for O(1) deduplication check
    const existingTradeIds = new Set(existing.map((e) => e.brokerTradeId));

    // 3. Filter only net-new fills
    const newFills: Execution[] = [];
    let dupCount = 0;
    for (const e of executions) {
      if (e.brokerTradeId && existingTradeIds.has(e.brokerTradeId)) {
        dupCount++;
      } else {
        if (e.brokerTradeId) {
          existingTradeIds.add(e.brokerTradeId);
        }
        newFills.push({
          id: e.id || crypto.randomUUID(),
          journalAccountId: e.journalAccountId || journalAccountId,
          brokerTradeId: e.brokerTradeId,
          orderId: e.orderId,
          symbol: e.symbol,
          exchange: e.exchange || "NSE",
          assetClass: e.assetClass || "equity",
          side: e.side,
          quantity: e.quantity,
          price: e.price,
          fee: e.fee ?? 0,
          currency: e.currency || "INR",
          executedAt:
            e.executedAt instanceof Date && !isNaN(e.executedAt.getTime())
              ? e.executedAt
              : new Date(),
          source: e.source || "csv_import",
          rawPayload: e.rawPayload,
        });
      }
    }

    if (newFills.length === 0) {
      return {
        insertedCount: 0,
        duplicateCount: dupCount,
        totalReceived: executions.length,
      };
    }

    // 4. Append and chronologically sort all executions
    const allExecutions = [...existing, ...newFills].sort(
      (a, b) => new Date(a.executedAt).getTime() - new Date(b.executedAt).getTime(),
    );

    // 5. Persist updated execution ledger in R2
    await this.saveExecutions(env, journalId, allExecutions);

    // 6. Update journal account sync state in D1
    const now = new Date();
    await db
      .update(journalAccounts)
      .set({
        lastSyncAt: now,
        syncStatus: "success",
        syncError: null,
        updatedAt: now,
      })
      .where(eq(journalAccounts.id, journalAccountId));

    // 7. Incrementally materialize trades into D1 (0 writes for unchanged closed trades)
    await this.materializeTrades(db, env, journalId, allExecutions);

    return {
      insertedCount: newFills.length,
      duplicateCount: dupCount,
      totalReceived: executions.length,
    };
  }

  /**
   * Smart Incremental Trade Materialization:
   * 1. Matches executions in memory using journal matching engine (WAVG / FIFO).
   * 2. Diffs computed trades against existing rows in D1 `journal_trades`.
   * 3. Performs ZERO D1 writes on unchanged trades.
   * 4. Only executes INSERT on net-new trades and UPDATE on modified trades.
   * 5. Eliminates KV writes entirely.
   */
  static async materializeTrades(
    db: any,
    env: Env,
    journalId: string,
    executionsInput?: Execution[],
  ): Promise<Trade[]> {
    // 1. Get journal calcMethod & timeZone
    const journal = await db.select().from(journals).where(eq(journals.id, journalId)).get();
    const calcMethod = journal?.calcMethod || "wavg";
    const engine = getMatchingEngine(calcMethod);

    // 2. Fetch all linked journal accounts
    const accounts = await db
      .select({ id: journalAccounts.id })
      .from(journalAccounts)
      .where(eq(journalAccounts.journalId, journalId));

    const accountIds = accounts.map((a: { id: string }) => a.id);
    const defaultAccountId = accountIds[0] || "";

    // 3. Load executions from input or from R2
    let executions = executionsInput;
    if (!executions) {
      const loaded = await this.loadExecutions(env, journalId);
      executions = loaded.executions;
    }

    // 4. Fetch all splits
    const splitRows = await db.select().from(journalExecutionSplits);
    const splits: ExecutionSplit[] = splitRows.map((s: any) => ({
      executionId: s.executionId,
      splitIndex: s.splitIndex,
      quantity: s.quantity,
      customTradeId: s.customTradeId,
      notes: s.notes,
    }));

    // 5. Fetch annotations
    const annoRows = await db
      .select()
      .from(journalTradeAnnotations)
      .where(eq(journalTradeAnnotations.journalId, journalId));

    const annosByKey = new Map<string, any>();
    for (const a of annoRows) {
      annosByKey.set(a.tradeKey, a);
    }

    // 6. Pluggable in-memory matching engine
    const computedTrades = engine.match(executions, {
      splits,
      timeZone: journal?.timeZone || "Asia/Kolkata",
      intradayNetting: false,
    });

    // Map symbols to accountIds
    const accountIdForSymbol = new Map<string, string>();
    for (const r of executions) {
      if (r.journalAccountId) {
        accountIdForSymbol.set(r.symbol, r.journalAccountId);
      }
    }

    const finalizedTrades: Trade[] = computedTrades.map((t) => {
      const anno = annosByKey.get(t.tradeKey);
      const accId = accountIdForSymbol.get(t.symbol) || defaultAccountId;
      return {
        ...t,
        journalId,
        journalAccountId: accId,
        customName: anno?.customName || t.customName,
        notes: anno?.notes || undefined,
        tags: anno?.tags ? JSON.parse(anno.tags) : undefined,
        stopLoss: anno?.stopLoss || undefined,
        profitTarget: anno?.profitTarget || undefined,
      };
    });

    // 7. Incremental D1 reconciliation (Diff fresh trades against existing D1 rows)
    const existingRows = await db
      .select()
      .from(journalTrades)
      .where(eq(journalTrades.journalId, journalId));

    const existingMap = new Map<string, typeof journalTrades.$inferSelect>();
    for (const r of existingRows) {
      existingMap.set(r.id, r);
    }

    const freshMap = new Map<string, Trade>();
    const toInsert: any[] = [];
    const toUpdate: any[] = [];

    const now = new Date();

    for (const t of finalizedTrades) {
      freshMap.set(t.tradeKey, t);
      const existing = existingMap.get(t.tradeKey);

      const rowValues = {
        id: t.tradeKey,
        journalId,
        journalAccountId: t.journalAccountId,
        symbol: t.symbol,
        exchange: t.exchange,
        direction: t.direction,
        status: t.status,
        quantity: t.quantity,
        openQuantity: t.openQuantity,
        avgEntryPrice: t.avgEntryPrice,
        avgExitPrice: t.avgExitPrice || null,
        grossPnl: t.grossPnl,
        fees: t.fees,
        netPnl: t.netPnl,
        returnPct: t.returnPct,
        executionCount: t.executionCount,
        legsJson: JSON.stringify(t.legs),
        openedAt: t.openedAt,
        closedAt: t.closedAt || null,
        durationMs: t.durationMs || null,
        customName: t.customName || null,
        notes: t.notes || null,
        tags: t.tags ? JSON.stringify(t.tags) : null,
        updatedAt: now,
      };

      if (!existing) {
        // Net-new trade
        toInsert.push(rowValues);
      } else {
        // Check if dirty (status changed, fills added, or pnl recalculated)
        const isUnchanged =
          existing.status === t.status &&
          existing.executionCount === t.executionCount &&
          Math.abs(existing.openQuantity - t.openQuantity) < 0.0001 &&
          Math.abs(existing.quantity - t.quantity) < 0.0001 &&
          Math.abs(existing.netPnl - t.netPnl) < 0.01 &&
          Math.abs(existing.grossPnl - t.grossPnl) < 0.01 &&
          Math.abs(existing.fees - t.fees) < 0.01 &&
          Math.abs(existing.avgEntryPrice - t.avgEntryPrice) < 0.0001 &&
          Math.abs((existing.avgExitPrice ?? 0) - (t.avgExitPrice ?? 0)) < 0.0001 &&
          existing.customName === (t.customName || null) &&
          existing.notes === (t.notes || null) &&
          existing.legsJson === rowValues.legsJson;

        if (!isUnchanged) {
          toUpdate.push(rowValues);
        }
      }
    }

    // Find removed trades (e.g. if executions were cleared or split reverted)
    const toDeleteIds: string[] = [];
    for (const existing of existingRows) {
      if (!freshMap.has(existing.id)) {
        toDeleteIds.push(existing.id);
      }
    }

    // 8. Execute batch operations in D1 ONLY for dirty / new / deleted rows
    const statements: any[] = [];

    // Deletions
    if (toDeleteIds.length > 0) {
      statements.push(
        db.delete(journalTrades).where(inArray(journalTrades.id, toDeleteIds)),
      );
    }

    // Inserts (chunked 3 rows per statement to stay well below 100 D1 bound parameters)
    const INSERT_CHUNK = 3;
    for (let i = 0; i < toInsert.length; i += INSERT_CHUNK) {
      const chunk = toInsert.slice(i, i + INSERT_CHUNK);
      statements.push(db.insert(journalTrades).values(chunk));
    }

    // Updates
    for (const row of toUpdate) {
      statements.push(
        db
          .update(journalTrades)
          .set({
            journalAccountId: row.journalAccountId,
            symbol: row.symbol,
            exchange: row.exchange,
            direction: row.direction,
            status: row.status,
            quantity: row.quantity,
            openQuantity: row.openQuantity,
            avgEntryPrice: row.avgEntryPrice,
            avgExitPrice: row.avgExitPrice,
            grossPnl: row.grossPnl,
            fees: row.fees,
            netPnl: row.netPnl,
            returnPct: row.returnPct,
            executionCount: row.executionCount,
            legsJson: row.legsJson,
            openedAt: row.openedAt,
            closedAt: row.closedAt,
            durationMs: row.durationMs,
            customName: row.customName,
            notes: row.notes,
            tags: row.tags,
            updatedAt: now,
          })
          .where(eq(journalTrades.id, row.id)),
      );
    }

    // Execute in batches of 50 statements
    if (statements.length > 0) {
      const BATCH_SIZE = 50;
      for (let i = 0; i < statements.length; i += BATCH_SIZE) {
        const chunk = statements.slice(i, i + BATCH_SIZE);
        if (typeof db.batch === "function") {
          await db.batch(chunk as any);
        } else {
          for (const s of chunk) {
            await s;
          }
        }
      }
    }

    return finalizedTrades;
  }

  /**
   * Alias for backward compatibility. Recomputes and materializes trades.
   */
  static async recomputeAndMaterializeTrades(
    db: any,
    env: Env,
    journalId: string,
    _skipKvCache = true,
  ): Promise<Trade[]> {
    return this.materializeTrades(db, env, journalId);
  }

  /**
   * Atomically clears all executions for an account in R2 and rematerializes D1 trades.
   */
  static async clearAccountExecutions(
    db: any,
    env: Env,
    journalId: string,
    journalAccountId: string,
  ): Promise<boolean> {
    const { executions } = await this.loadExecutions(env, journalId);
    const remaining = executions.filter((e) => e.journalAccountId !== journalAccountId);
    await this.saveExecutions(env, journalId, remaining);
    await this.materializeTrades(db, env, journalId, remaining);
    return true;
  }

  /**
   * Fast SQL retrieval of trades directly from D1 (Zero KV writes, Zero KV lag).
   */
  static async getJournalTrades(
    db: any,
    env: Env,
    journalId: string,
    options?: TradeFilterOptions,
  ): Promise<{ trades: Trade[]; total: number }> {
    const conditions = [eq(journalTrades.journalId, journalId)];

    if (options?.symbol) {
      const sym = options.symbol.toUpperCase().trim();
      conditions.push(like(journalTrades.symbol, `%${sym}%`));
    }

    if (options?.status && options.status !== "all") {
      if (options.status === "open") {
        conditions.push(eq(journalTrades.status, "open"));
      } else if (options.status === "closed") {
        conditions.push(ne(journalTrades.status, "open"));
      }
    }

    const whereClause = conditions.length === 1 ? conditions[0] : and(...conditions);

    // Total count query
    const countRes = await db
      .select({ count: count() })
      .from(journalTrades)
      .where(whereClause);
    let total = Number(countRes[0]?.count ?? 0);

    const limit = options?.limit || 50;
    const offset = options?.offset || 0;

    // If D1 is empty on a cold journal, attempt initial hydration from R2
    if (total === 0 && !options?.symbol && (!options?.status || options.status === "all")) {
      const { executions } = await this.loadExecutions(env, journalId);
      if (executions.length > 0) {
        const recomputed = await this.materializeTrades(db, env, journalId, executions);
        if (recomputed.length > 0) {
          total = recomputed.length;
          return {
            trades: recomputed.slice(offset, offset + limit),
            total,
          };
        }
      }
    }

    const rows = await db
      .select()
      .from(journalTrades)
      .where(whereClause)
      .orderBy(desc(journalTrades.openedAt))
      .limit(limit)
      .offset(offset);

    const trades: Trade[] = rows.map((r: any) => ({
      id: r.id,
      tradeKey: r.id,
      journalId: r.journalId,
      journalAccountId: r.journalAccountId,
      symbol: r.symbol,
      exchange: r.exchange,
      direction: r.direction as TradeDirection,
      status: r.status as TradeStatus,
      quantity: r.quantity,
      openQuantity: r.openQuantity,
      avgEntryPrice: r.avgEntryPrice,
      avgExitPrice: r.avgExitPrice ?? undefined,
      grossPnl: r.grossPnl,
      fees: r.fees,
      netPnl: r.netPnl,
      returnPct: r.returnPct,
      executionCount: r.executionCount,
      legs: r.legsJson ? JSON.parse(r.legsJson) : [],
      openedAt: new Date(r.openedAt),
      closedAt: r.closedAt ? new Date(r.closedAt) : undefined,
      durationMs: r.durationMs ?? undefined,
      customName: r.customName ?? undefined,
      notes: r.notes ?? undefined,
      tags: r.tags ? JSON.parse(r.tags) : undefined,
    }));

    return { trades, total };
  }

  /**
   * Retrieves raw executions from R2 object storage with in-memory filtering and pagination.
   */
  static async getExecutions(
    target: Env | R2Bucket,
    journalId: string,
    options?: ExecutionFilterOptions,
  ): Promise<{ executions: Execution[]; total: number; etag?: string }> {
    const { executions, etag } = await this.loadExecutions(target, journalId);

    // Sort descending by executedAt for audit display
    let filtered = [...executions].sort(
      (a, b) => new Date(b.executedAt).getTime() - new Date(a.executedAt).getTime(),
    );

    if (options?.symbol) {
      const sym = options.symbol.toUpperCase().trim();
      filtered = filtered.filter((e) => e.symbol.toUpperCase().includes(sym));
    }
    if (options?.side) {
      filtered = filtered.filter((e) => e.side === options.side);
    }

    const total = filtered.length;
    const offset = options?.offset || 0;
    const limit = options?.limit || 50;
    const paginated = filtered.slice(offset, offset + limit);

    return { executions: paginated, total, etag };
  }

  /**
   * Alias for backward compatibility.
   */
  static async getJournalExecutions(
    targetOrDb: any,
    journalIdOrTarget: any,
    optionsOrJournalId?: any,
    maybeOptions?: any,
  ): Promise<{ executions: Execution[]; total: number; etag?: string }> {
    let target: Env | R2Bucket;
    let journalId: string;
    let opts: ExecutionFilterOptions | undefined;

    if (typeof journalIdOrTarget === "string") {
      target = targetOrDb;
      journalId = journalIdOrTarget;
      opts = optionsOrJournalId;
    } else {
      target = targetOrDb;
      journalId = optionsOrJournalId as string;
      opts = maybeOptions;
    }

    return this.getExecutions(target, journalId, opts);
  }

  /**
   * Splits an execution fill into multiple custom trade lots.
   */
  static async splitExecution(
    db: any,
    env: Env,
    journalId: string,
    executionId: string,
    splits: Array<{ quantity: number; customTradeId?: string; notes?: string }>,
  ): Promise<boolean> {
    const { executions } = await this.loadExecutions(env, journalId);
    const exec = executions.find(
      (e) => e.brokerTradeId === executionId || e.id === executionId,
    );

    if (!exec) throw new Error(`Execution "${executionId}" not found`);

    const sumQty = splits.reduce((sum, s) => sum + s.quantity, 0);
    if (Math.abs(sumQty - exec.quantity) > 0.0001) {
      throw new Error(
        `Split quantities (${sumQty}) must sum up to parent execution quantity (${exec.quantity})`,
      );
    }

    const execKey = exec.id || exec.brokerTradeId;

    // Delete existing splits for this execution
    await db
      .delete(journalExecutionSplits)
      .where(eq(journalExecutionSplits.executionId, execKey));

    const now = new Date();
    const rows = splits.map((s, idx) => ({
      id: crypto.randomUUID(),
      executionId: execKey,
      splitIndex: idx,
      quantity: s.quantity,
      customTradeId: s.customTradeId || null,
      notes: s.notes || null,
      createdAt: now,
    }));

    await db.insert(journalExecutionSplits).values(rows);

    // Rematerialize trades with incremental diffing
    await this.materializeTrades(db, env, journalId, executions);
    return true;
  }

  /**
   * Reverts / removes splits on an execution, restoring it to a single lot.
   */
  static async removeExecutionSplit(
    db: any,
    env: Env,
    journalId: string,
    executionId: string,
  ): Promise<boolean> {
    const { executions } = await this.loadExecutions(env, journalId);
    const exec = executions.find(
      (e) => e.brokerTradeId === executionId || e.id === executionId,
    );

    if (!exec) throw new Error(`Execution "${executionId}" not found`);

    const execKey = exec.id || exec.brokerTradeId;

    await db
      .delete(journalExecutionSplits)
      .where(eq(journalExecutionSplits.executionId, execKey));

    await this.materializeTrades(db, env, journalId, executions);
    return true;
  }

  /**
   * Updates custom annotation (name, tags, notes, stop loss) for a trade.
   */
  static async updateTradeAnnotation(
    db: any,
    env: Env,
    journalId: string,
    tradeKey: string,
    annotation: { customName?: string; tags?: string[]; notes?: string; stopLoss?: number; profitTarget?: number },
  ): Promise<boolean> {
    const existing = await db
      .select()
      .from(journalTradeAnnotations)
      .where(and(eq(journalTradeAnnotations.journalId, journalId), eq(journalTradeAnnotations.tradeKey, tradeKey)))
      .get();

    const now = new Date();

    if (existing) {
      await db
        .update(journalTradeAnnotations)
        .set({
          customName: annotation.customName !== undefined ? annotation.customName : existing.customName,
          tags: annotation.tags !== undefined ? JSON.stringify(annotation.tags) : existing.tags,
          notes: annotation.notes !== undefined ? annotation.notes : existing.notes,
          stopLoss: annotation.stopLoss !== undefined ? annotation.stopLoss : existing.stopLoss,
          profitTarget: annotation.profitTarget !== undefined ? annotation.profitTarget : existing.profitTarget,
          updatedAt: now,
        })
        .where(eq(journalTradeAnnotations.id, existing.id));
    } else {
      await db.insert(journalTradeAnnotations).values({
        id: crypto.randomUUID(),
        journalId,
        tradeKey,
        customName: annotation.customName || null,
        tags: annotation.tags ? JSON.stringify(annotation.tags) : null,
        notes: annotation.notes || null,
        stopLoss: annotation.stopLoss || null,
        profitTarget: annotation.profitTarget || null,
        createdAt: now,
        updatedAt: now,
      });
    }

    await this.materializeTrades(db, env, journalId);
    return true;
  }
}
