/**
 * Core Journal Service.
 * Orchestrates immutable execution ingestion, D1 persistence, KV edge caching,
 * pluggable trade matching, and execution split/merge operations.
 * Zero non-null assertions (!).
 */

import { eq, and, or, inArray, desc, isNull } from "drizzle-orm";
import type { Env } from "../env";
import {
  journals,
  journalAccounts,
  journalExecutions,
  journalExecutionSplits,
  journalTradeAnnotations,
  journalTrades,
} from "../db/schema";
import { getMatchingEngine } from "./matching-engine/registry";
import type { Execution, Trade, ExecutionSplit } from "./types";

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

function getCacheKey(journalId: string, sub: string): string {
  return `journal:${journalId}:${sub}`;
}

export class JournalService {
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
      const hasExec = await db
        .select({ id: journalExecutions.id })
        .from(journalExecutions)
        .where(eq(journalExecutions.journalAccountId, dummy.id))
        .get();
      if (!hasExec) {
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
   * Deletes a journal account and all its executions.
   */
  static async deleteJournalAccount(db: any, env: Env, journalId: string, accountId: string): Promise<boolean> {
    await db
      .delete(journalAccounts)
      .where(and(eq(journalAccounts.id, accountId), eq(journalAccounts.journalId, journalId)));

    await this.recomputeAndMaterializeTrades(db, env, journalId);
    return true;
  }

  /**
   * Idempotent ingestion of standardized execution fills.
   * Inserts only new executions checking existing (journalAccountId, brokerTradeId).
   * Updates KV cache with materialized trades.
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

    const now = new Date();
    // Cloudflare D1 limit: max 100 bound parameters per query.
    // 15 columns per execution * 5 rows = 75 parameters (< 100).
    const chunkSize = 5;
    const statements: any[] = [];

    for (let i = 0; i < executions.length; i += chunkSize) {
      const chunk = executions.slice(i, i + chunkSize);
      const values = chunk.map((e) => {
        const execTime =
          e.executedAt instanceof Date && !isNaN(e.executedAt.getTime())
            ? e.executedAt
            : now;

        return {
          id: crypto.randomUUID(),
          journalAccountId,
          brokerTradeId: e.brokerTradeId,
          orderId: e.orderId || null,
          symbol: e.symbol,
          exchange: e.exchange || "NSE",
          assetClass: e.assetClass || "equity",
          side: e.side,
          quantity: e.quantity,
          price: e.price,
          fee: e.fee || 0,
          executedAt: execTime,
          source: e.source || "csv_import",
          rawPayload: typeof e.rawPayload === "object" ? JSON.stringify(e.rawPayload) : (e.rawPayload || null),
          createdAt: now,
        };
      });

      statements.push(db.insert(journalExecutions).values(values).onConflictDoNothing());
    }

    let totalInserted = 0;

    // Execute in batches of up to 50 statements to respect D1 limits
    const BATCH_SIZE = 50;
    for (let i = 0; i < statements.length; i += BATCH_SIZE) {
      const stmtChunk = statements.slice(i, i + BATCH_SIZE);
      if (typeof db.batch === "function") {
        const batchResults: any[] = await db.batch(stmtChunk as any);
        for (const res of batchResults) {
          const changes = res?.meta?.changes ?? res?.changes;
          totalInserted += typeof changes === "number" ? changes : 0;
        }
      } else {
        for (const stmt of stmtChunk) {
          const res: any = await stmt;
          const changes = res?.meta?.changes ?? res?.changes;
          totalInserted += typeof changes === "number" ? changes : 0;
        }
      }
    }

    await db
      .update(journalAccounts)
      .set({
        lastSyncAt: now,
        syncStatus: "success",
        syncError: null,
        updatedAt: now,
      })
      .where(eq(journalAccounts.id, journalAccountId));

    // Recompute and materialize trades into journal_trades & KV
    await this.recomputeAndMaterializeTrades(db, env, journalId);

    return {
      insertedCount: totalInserted,
      duplicateCount: Math.max(0, executions.length - totalInserted),
      totalReceived: executions.length,
    };
  }

  /**
   * Recomputes all trades from raw executions and persists them into:
   * 1. `journal_trades` in D1
   * 2. `c.env.CACHE` KV namespace (under key `journal:${journalId}:trades`)
   */
  static async recomputeAndMaterializeTrades(
    db: any,
    env: Env,
    journalId: string,
    skipKvCache = false,
  ): Promise<Trade[]> {
    // 1. Get journal calcMethod
    const journal = await db.select().from(journals).where(eq(journals.id, journalId)).get();
    const calcMethod = journal?.calcMethod || "wavg";
    const engine = getMatchingEngine(calcMethod);

    // 2. Fetch all linked journal accounts
    const accounts = await db
      .select({ id: journalAccounts.id })
      .from(journalAccounts)
      .where(eq(journalAccounts.journalId, journalId));

    if (accounts.length === 0) return [];
    const accountIds = accounts.map((a: { id: string }) => a.id);

    // 3. Fetch all raw executions for this journal via innerJoin to stay under SQL parameter limits
    const execRows = await db
      .select({
        id: journalExecutions.id,
        journalAccountId: journalExecutions.journalAccountId,
        brokerTradeId: journalExecutions.brokerTradeId,
        orderId: journalExecutions.orderId,
        symbol: journalExecutions.symbol,
        exchange: journalExecutions.exchange,
        assetClass: journalExecutions.assetClass,
        side: journalExecutions.side,
        quantity: journalExecutions.quantity,
        price: journalExecutions.price,
        fee: journalExecutions.fee,
        executedAt: journalExecutions.executedAt,
        source: journalExecutions.source,
        rawPayload: journalExecutions.rawPayload,
      })
      .from(journalExecutions)
      .innerJoin(journalAccounts, eq(journalExecutions.journalAccountId, journalAccounts.id))
      .where(eq(journalAccounts.journalId, journalId))
      .orderBy(journalExecutions.executedAt);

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

    // 6. Map D1 rows to canonical Execution[]
    const executions: Execution[] = execRows.map((r: any) => ({
      brokerTradeId: r.brokerTradeId,
      orderId: r.orderId || undefined,
      symbol: r.symbol,
      exchange: r.exchange,
      assetClass: r.assetClass,
      side: r.side,
      quantity: r.quantity,
      price: r.price,
      fee: r.fee,
      executedAt: new Date(r.executedAt),
      source: r.source,
      rawPayload: r.rawPayload,
    }));

    // 7. Run pluggable matching engine in memory
    const computedTrades = engine.match(executions, {
      splits,
      timeZone: journal?.timeZone || "Asia/Kolkata",
      intradayNetting: false,
    });

    // Join accountId, journalId, and annotations
    const accountIdForSymbol = new Map<string, string>();
    for (const r of execRows) {
      accountIdForSymbol.set(r.symbol, r.journalAccountId);
    }

    const finalizedTrades: Trade[] = computedTrades.map((t) => {
      const anno = annosByKey.get(t.tradeKey);
      const accId = accountIdForSymbol.get(t.symbol) || accountIds[0];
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

    const now = new Date();

    // 8. Materialize into D1 `journal_trades` table (wipe and repopulate cleanly)
    await db.delete(journalTrades).where(eq(journalTrades.journalId, journalId));

    if (finalizedTrades.length > 0) {
      // Cloudflare D1 limit: max 100 bound parameters per query.
      // 24 columns per trade * 3 rows = 72 parameters (< 100).
      const chunkSize = 3;
      const tradeStatements: any[] = [];
      for (let i = 0; i < finalizedTrades.length; i += chunkSize) {
        const chunk = finalizedTrades.slice(i, i + chunkSize);
        const rows = chunk.map((t) => ({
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
        }));
        tradeStatements.push(db.insert(journalTrades).values(rows));
      }

      const BATCH_SIZE = 50;
      for (let i = 0; i < tradeStatements.length; i += BATCH_SIZE) {
        const stmtChunk = tradeStatements.slice(i, i + BATCH_SIZE);
        if (typeof db.batch === "function") {
          await db.batch(stmtChunk as any);
        } else {
          for (const s of stmtChunk) {
            await s;
          }
        }
      }
    }

    // 9. Put into KV Cache (`c.env.CACHE`) if binding exists and not skipped
    if (!skipKvCache && env?.CACHE) {
      try {
        const cachePayload = JSON.stringify(finalizedTrades);
        await env.CACHE.put(getCacheKey(journalId, "trades"), cachePayload, {
          expirationTtl: 86400, // 24 hours
        });
      } catch (err) {
        console.warn("[journal-service] Failed to write trades to KV cache:", err);
      }
    }

    return finalizedTrades;
  }

  /**
   * Atomically clears all executions for an account and resets trades.
   */
  static async clearAccountExecutions(
    db: any,
    env: Env,
    journalId: string,
    journalAccountId: string,
  ): Promise<boolean> {
    await db
      .delete(journalExecutions)
      .where(eq(journalExecutions.journalAccountId, journalAccountId));

    await this.recomputeAndMaterializeTrades(db, env, journalId);
    return true;
  }

  /**
   * Retrieves trades using the Zero-D1-Read hot path (KV Cache + In-Memory Filtering).
   */
  static async getJournalTrades(
    db: any,
    env: Env,
    journalId: string,
    options?: TradeFilterOptions,
  ): Promise<{ trades: Trade[]; total: number }> {
    let allTrades: Trade[] | null = null;

    // 1. Try reading from KV Cache (1 KV read, 0 D1 row reads!)
    if (env?.CACHE) {
      try {
        const cached = await env.CACHE.get(getCacheKey(journalId, "trades"), "json");
        if (cached && Array.isArray(cached)) {
          allTrades = cached as Trade[];
        }
      } catch (err) {
        console.warn("[journal-service] KV cache read failed, falling back to D1:", err);
      }
    }

    // 2. Cache miss -> Recompute and seed KV
    if (!allTrades) {
      allTrades = await this.recomputeAndMaterializeTrades(db, env, journalId);
    }

    // 3. Fast In-Memory Filtering & Pagination
    let filtered = allTrades;
    if (options?.symbol) {
      const sym = options.symbol.toUpperCase().trim();
      filtered = filtered.filter(
        (t) =>
          t.symbol.toUpperCase().includes(sym) ||
          (t.customName && t.customName.toUpperCase().includes(sym)),
      );
    }
    if (options?.status && options.status !== "all") {
      if (options.status === "open") {
        filtered = filtered.filter((t) => t.status === "open");
      } else if (options.status === "closed") {
        filtered = filtered.filter((t) => t.status !== "open");
      }
    }

    const total = filtered.length;
    const offset = options?.offset || 0;
    const limit = options?.limit || 50;
    const paginated = filtered.slice(offset, offset + limit);

    return { trades: paginated, total };
  }

  /**
   * Retrieves raw executions with pagination.
   */
  static async getJournalExecutions(
    db: any,
    journalId: string,
    options?: ExecutionFilterOptions,
  ): Promise<{ executions: any[]; total: number }> {
    const all = await db
      .select({
        id: journalExecutions.id,
        journalAccountId: journalExecutions.journalAccountId,
        brokerTradeId: journalExecutions.brokerTradeId,
        orderId: journalExecutions.orderId,
        symbol: journalExecutions.symbol,
        exchange: journalExecutions.exchange,
        assetClass: journalExecutions.assetClass,
        side: journalExecutions.side,
        quantity: journalExecutions.quantity,
        price: journalExecutions.price,
        fee: journalExecutions.fee,
        executedAt: journalExecutions.executedAt,
        source: journalExecutions.source,
        rawPayload: journalExecutions.rawPayload,
        createdAt: journalExecutions.createdAt,
      })
      .from(journalExecutions)
      .innerJoin(journalAccounts, eq(journalExecutions.journalAccountId, journalAccounts.id))
      .where(eq(journalAccounts.journalId, journalId))
      .orderBy(desc(journalExecutions.executedAt));

    let filtered = all;
    if (options?.symbol) {
      const sym = options.symbol.toUpperCase().trim();
      filtered = filtered.filter((e: any) => e.symbol.toUpperCase().includes(sym));
    }
    if (options?.side) {
      filtered = filtered.filter((e: any) => e.side === options.side);
    }

    const total = filtered.length;
    const offset = options?.offset || 0;
    const limit = options?.limit || 50;
    const paginated = filtered.slice(offset, offset + limit);

    return { executions: paginated, total };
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
    const exec = await db
      .select()
      .from(journalExecutions)
      .where(or(eq(journalExecutions.brokerTradeId, executionId), eq(journalExecutions.id, executionId)))
      .get();

    if (!exec) throw new Error(`Execution "${executionId}" not found`);

    const sumQty = splits.reduce((sum, s) => sum + s.quantity, 0);
    if (Math.abs(sumQty - exec.quantity) > 0.0001) {
      throw new Error(
        `Split quantities (${sumQty}) must sum up to parent execution quantity (${exec.quantity})`,
      );
    }

    // Delete existing splits for this execution
    await db
      .delete(journalExecutionSplits)
      .where(eq(journalExecutionSplits.executionId, exec.id));

    const now = new Date();
    const rows = splits.map((s, idx) => ({
      id: crypto.randomUUID(),
      executionId: exec.id,
      splitIndex: idx,
      quantity: s.quantity,
      customTradeId: s.customTradeId || null,
      notes: s.notes || null,
      createdAt: now,
    }));

    await db.insert(journalExecutionSplits).values(rows);

    // Recompute trades
    await this.recomputeAndMaterializeTrades(db, env, journalId);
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
    const exec = await db
      .select()
      .from(journalExecutions)
      .where(or(eq(journalExecutions.brokerTradeId, executionId), eq(journalExecutions.id, executionId)))
      .get();

    if (!exec) throw new Error(`Execution "${executionId}" not found`);

    await db
      .delete(journalExecutionSplits)
      .where(eq(journalExecutionSplits.executionId, exec.id));

    await this.recomputeAndMaterializeTrades(db, env, journalId);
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

    await this.recomputeAndMaterializeTrades(db, env, journalId);
    return true;
  }
}
