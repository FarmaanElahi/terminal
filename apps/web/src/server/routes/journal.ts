/**
 * apps/web — Trading Journal API Routes.
 *
 * Endpoints for:
 * - Default journal & account initialization
 * - Account CRUD
 * - Broker tradebook CSV ingestion (Zerodha)
 * - Hot-path trades retrieval (KV Cache + In-memory filtering)
 * - Executions retrieval & manual split/revert operations
 * - Trade annotations (custom names, tags, notes, SL/TP)
 *
 * Zero non-null assertions (!).
 */

import { Hono } from "hono";
import { eq, and } from "drizzle-orm";
import type { Env } from "../env";
import type { AuthContextVariables } from "../auth/middleware";
import { getDb } from "../db/client";
import { brokerAccounts } from "../db/schema";
import { JournalService } from "../journal/journal-service";
import { CapitalService } from "../journal/capital-service";
import type { CapitalLedgerEventType } from "../journal/types";
import { getAdapter } from "../journal/adapters";
import { syncJournalAccountTrades } from "../journal/zerodha-sync";

const journalRoute = new Hono<{
  Bindings: Env;
  Variables: AuthContextVariables;
}>();

// Helper to get authenticated user or return 401
function getAuthUser(c: any) {
  const user = c.get("user");
  if (!user || !user.id) {
    return null;
  }
  return user;
}

/**
 * GET /api/journal
 * Returns or initializes the default journal and associated accounts for current user.
 */
journalRoute.get("/", async (c) => {
  const user = getAuthUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);

  const db = getDb(c.env);
  try {
    const result = await JournalService.getOrCreateDefaultJournal(db, user.id);
    return c.json(result);
  } catch (err: any) {
    return c.json({ error: err?.message || "Failed to get default journal" }, 500);
  }
});

/**
 * GET /api/journal/accounts
 * Lists all journal accounts for user's default journal.
 */
journalRoute.get("/accounts", async (c) => {
  const user = getAuthUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);

  const db = getDb(c.env);
  try {
    const { journal, accounts } = await JournalService.getOrCreateDefaultJournal(db, user.id);
    return c.json({ journalId: journal.id, accounts });
  } catch (err: any) {
    return c.json({ error: err?.message || "Failed to fetch accounts" }, 500);
  }
});

/**
 * POST /api/journal/accounts
 * Creates a new journal account.
 */
journalRoute.post("/accounts", async (c) => {
  const user = getAuthUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);

  const body = await c.req.json<{ label: string; broker?: string; brokerAccountId?: string }>();
  if (!body.label || body.label.trim().length === 0) {
    return c.json({ error: "Account label is required" }, 400);
  }

  const db = getDb(c.env);
  try {
    const { journal, accounts } = await JournalService.getOrCreateDefaultJournal(db, user.id);

    // If brokerAccountId is provided, validate ownership and uniqueness
    if (body.brokerAccountId) {
      const brokerAcc = await db
        .select()
        .from(brokerAccounts)
        .where(and(eq(brokerAccounts.id, body.brokerAccountId), eq(brokerAccounts.userId, user.id)))
        .get();

      if (!brokerAcc) {
        return c.json({ error: "Broker account not found or does not belong to you" }, 404);
      }

      // Check if already linked to this journal
      const existing = accounts.find((a) => a.brokerAccountId === body.brokerAccountId);
      if (existing) {
        return c.json({ error: "This broker account is already linked to your journal", account: existing }, 409);
      }
    }

    const account = await JournalService.createJournalAccount(
      db,
      journal.id,
      body.label,
      body.broker || "zerodha",
      body.brokerAccountId,
    );
    return c.json({ account }, 201);
  } catch (err: any) {
    return c.json({ error: err?.message || "Failed to create account" }, 500);
  }
});

/**
 * POST /api/journal/accounts/:id/sync
 * Manually triggers EOD trade sync for a linked broker account.
 */
journalRoute.post("/accounts/:id/sync", async (c) => {
  const user = getAuthUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);

  const accountId = c.req.param("id");
  const db = getDb(c.env);

  try {
    const { journal, accounts } = await JournalService.getOrCreateDefaultJournal(db, user.id);
    const targetAccount = accounts.find((a) => a.id === accountId);
    if (!targetAccount) {
      return c.json({ error: "Journal account not found" }, 404);
    }
    if (!targetAccount.brokerAccountId) {
      return c.json({ error: "This account has no linked broker. Only linked accounts can be synced." }, 400);
    }

    const syncResult = await syncJournalAccountTrades(db, c.env, targetAccount.id);
    if (!syncResult.success) {
      return c.json({ error: syncResult.error || "Sync failed", skipped: syncResult.skipped }, 400);
    }

    return c.json({
      success: true,
      insertedCount: syncResult.insertedCount,
      duplicateCount: syncResult.duplicateCount,
      totalReceived: syncResult.totalReceived,
    });
  } catch (err: any) {
    return c.json({ error: err?.message || "Failed to sync account trades" }, 500);
  }
});

/**
 * DELETE /api/journal/accounts/:id
 * Deletes an account and its executions, triggering recompute.
 */
journalRoute.delete("/accounts/:id", async (c) => {
  const user = getAuthUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);

  const accountId = c.req.param("id");
  const db = getDb(c.env);
  try {
    const { journal } = await JournalService.getOrCreateDefaultJournal(db, user.id);
    await JournalService.deleteJournalAccount(db, c.env.BUCKET, journal.id, accountId);
    return c.json({ success: true });
  } catch (err: any) {
    return c.json({ error: err?.message || "Failed to delete account" }, 500);
  }
});

/**
 * POST /api/journal/accounts/:id/clear
 * Atomically clears all executions for this account and recomputes trades.
 */
journalRoute.post("/accounts/:id/clear", async (c) => {
  const user = getAuthUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);

  const accountId = c.req.param("id");
  const db = getDb(c.env);
  try {
    const { journal, accounts } = await JournalService.getOrCreateDefaultJournal(db, user.id);
    let targetAccount = accounts.find((a) => a.id === accountId);
    if (!targetAccount && accounts.length > 0 && accounts[0]) {
      targetAccount = accounts[0];
    }
    if (!targetAccount) {
      return c.json({ error: "No valid journal account found" }, 400);
    }
    await JournalService.clearAccountExecutions(db, c.env.BUCKET, journal.id, targetAccount.id);
    return c.json({ success: true });
  } catch (err: any) {
    return c.json({ error: err?.message || "Failed to clear executions" }, 500);
  }
});

/**
 * POST /api/journal/accounts/:id/import
 * Ingests tradebook CSV. Accepts either JSON `{ csvText: string, adapter?: string }`
 * or multipart file / form data.
 */
journalRoute.post("/accounts/:id/import", async (c) => {
  const user = getAuthUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);

  const accountId = c.req.param("id");
  let csvContent = "";
  let adapterId = "zerodha";

  const contentType = c.req.header("content-type") || "";
  if (contentType.includes("application/json")) {
    const json = await c.req.json<{ csvText: string; adapter?: string }>();
    csvContent = json.csvText || "";
    if (json.adapter) adapterId = json.adapter;
  } else if (contentType.includes("multipart/form-data")) {
    const formData = await c.req.formData();
    const file = formData.get("file");
    const text = formData.get("csvText");
    const adapterForm = formData.get("adapter");

    if (adapterForm && typeof adapterForm === "string") {
      adapterId = adapterForm;
    }

    if (file && typeof file === "object" && "text" in file) {
      csvContent = await (file as File).text();
    } else if (text && typeof text === "string") {
      csvContent = text;
    }
  } else {
    // Try reading raw body as string
    csvContent = await c.req.text();
  }

  if (!csvContent || csvContent.trim().length === 0) {
    return c.json({ error: "No CSV content provided" }, 400);
  }

  const adapter = getAdapter(adapterId);
  if (!adapter) {
    return c.json({ error: `Unsupported tradebook adapter: ${adapterId}` }, 400);
  }

  const parseResult = adapter.parse(csvContent);
  if (parseResult.executions.length === 0 && parseResult.errors.length > 0) {
    return c.json(
      {
        error: "Failed to parse any valid executions from CSV",
        details: parseResult.errors,
      },
      400,
    );
  }

  const db = getDb(c.env);
  try {
    const { journal, accounts } = await JournalService.getOrCreateDefaultJournal(db, user.id);
    let targetAccount = accounts.find((a) => a.id === accountId);
    if (!targetAccount && accounts.length > 0 && accounts[0]) {
      targetAccount = accounts[0];
    }
    if (!targetAccount) {
      return c.json({ error: "No valid journal account found" }, 400);
    }
    const targetAccountId = targetAccount.id;

    const ingestResult = await JournalService.ingestExecutions(
      db,
      c.env.BUCKET,
      journal.id,
      targetAccountId,
      parseResult.executions,
    );

    return c.json({
      success: true,
      insertedCount: ingestResult.insertedCount,
      duplicateCount: ingestResult.duplicateCount,
      totalReceived: ingestResult.totalReceived,
      parseErrors: parseResult.errors,
    });
  } catch (err: any) {
    return c.json({ error: err?.message || "Failed to ingest executions" }, 500);
  }
});

/**
 * GET /api/journal/executions
 * Queries executions with filtering and pagination.
 */
journalRoute.get("/executions", async (c) => {
  const user = getAuthUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);

  const symbol = c.req.query("symbol");
  const side = c.req.query("side") as "buy" | "sell" | undefined;
  const limit = c.req.query("limit") ? parseInt(c.req.query("limit") as string, 10) : 50;
  const offset = c.req.query("offset") ? parseInt(c.req.query("offset") as string, 10) : 0;

  const db = getDb(c.env);
  try {
    const { journal } = await JournalService.getOrCreateDefaultJournal(db, user.id);
    const ifNoneMatch = c.req.header("if-none-match");

    const result = await JournalService.getExecutions(c.env.BUCKET, journal.id, {
      symbol: symbol || undefined,
      side: side === "buy" || side === "sell" ? side : undefined,
      limit: isNaN(limit) ? 50 : limit,
      offset: isNaN(offset) ? 0 : offset,
    });

    if (result.etag) {
      c.header("ETag", result.etag);
      if (ifNoneMatch && ifNoneMatch === result.etag && !symbol && !side) {
        return c.body(null, 304);
      }
    }

    return c.json(result);
  } catch (err: any) {
    return c.json({ error: err?.message || "Failed to fetch executions" }, 500);
  }
});

/**
 * POST /api/journal/executions/:id/split
 * Splits an execution fill into custom sub-lots.
 */
journalRoute.post("/executions/:id/split", async (c) => {
  const user = getAuthUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);

  const executionId = c.req.param("id");
  const body = await c.req.json<{
    splits: Array<{ quantity: number; customTradeId?: string; notes?: string }>;
  }>();

  if (!body.splits || !Array.isArray(body.splits) || body.splits.length === 0) {
    return c.json({ error: "Splits array is required" }, 400);
  }

  const db = getDb(c.env);
  try {
    const { journal } = await JournalService.getOrCreateDefaultJournal(db, user.id);
    await JournalService.splitExecution(db, c.env.BUCKET, journal.id, executionId, body.splits);
    return c.json({ success: true });
  } catch (err: any) {
    return c.json({ error: err?.message || "Failed to split execution" }, 400);
  }
});

/**
 * DELETE /api/journal/executions/:id/split
 * Reverts split back to original single execution lot.
 */
journalRoute.delete("/executions/:id/split", async (c) => {
  const user = getAuthUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);

  const executionId = c.req.param("id");
  const db = getDb(c.env);
  try {
    const { journal } = await JournalService.getOrCreateDefaultJournal(db, user.id);
    await JournalService.removeExecutionSplit(db, c.env.BUCKET, journal.id, executionId);
    return c.json({ success: true });
  } catch (err: any) {
    return c.json({ error: err?.message || "Failed to revert execution split" }, 500);
  }
});

/**
 * GET /api/journal/trades
 * Retrieves trades via the Zero-D1-Read hot path (KV Cache + In-Memory filter).
 */
journalRoute.get("/trades", async (c) => {
  const user = getAuthUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);

  const symbol = c.req.query("symbol");
  const status = c.req.query("status") as "open" | "closed" | "all" | undefined;
  const limit = c.req.query("limit") ? parseInt(c.req.query("limit") as string, 10) : 50;
  const offset = c.req.query("offset") ? parseInt(c.req.query("offset") as string, 10) : 0;

  const db = getDb(c.env);
  try {
    const { journal } = await JournalService.getOrCreateDefaultJournal(db, user.id);
    const result = await JournalService.getJournalTrades(db, c.env.BUCKET, journal.id, {
      symbol: symbol || undefined,
      status: status || "all",
      limit: isNaN(limit) ? 50 : limit,
      offset: isNaN(offset) ? 0 : offset,
    });
    return c.json(result);
  } catch (err: any) {
    return c.json({ error: err?.message || "Failed to fetch trades" }, 500);
  }
});

/**
 * POST /api/journal/trades/:tradeKey/annotation
 * Annotates a trade with custom name, notes, tags, stop loss, profit target.
 */
journalRoute.post("/trades/:tradeKey/annotation", async (c) => {
  const user = getAuthUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);

  const tradeKey = decodeURIComponent(c.req.param("tradeKey"));
  const body = await c.req.json<{
    customName?: string;
    tags?: string[];
    notes?: string;
    stopLoss?: number;
    profitTarget?: number;
  }>();

  const db = getDb(c.env);
  try {
    const { journal } = await JournalService.getOrCreateDefaultJournal(db, user.id);
    await JournalService.updateTradeAnnotation(db, c.env.BUCKET, journal.id, tradeKey, body);
    return c.json({ success: true });
  } catch (err: any) {
    return c.json({ error: err?.message || "Failed to update trade annotation" }, 500);
  }
});

/**
 * GET /api/journal/capital
 * Returns capital summary, ledger history, and enriched trade metrics.
 */
journalRoute.get("/capital", async (c) => {
  const user = getAuthUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);

  const period = c.req.query("period") || "current_year";
  const db = getDb(c.env);

  try {
    const { journal } = await JournalService.getOrCreateDefaultJournal(db, user.id);
    const ledger = await CapitalService.getLedgerEntries(db, journal.id);
    const tradesResult = await JournalService.getJournalTrades(db, c.env?.BUCKET, journal.id, { limit: 10000 });

    const { summary, tradeMetrics } = CapitalService.evaluateCapitalTimeline(ledger, tradesResult.trades, period);

    return c.json({
      summary,
      ledger,
      tradeMetrics,
    });
  } catch (err: any) {
    return c.json({ error: err?.message || "Failed to fetch capital summary" }, 500);
  }
});

/**
 * POST /api/journal/capital/ledger
 * Creates a capital ledger event (initial_balance, deposit, withdrawal, charges).
 */
journalRoute.post("/capital/ledger", async (c) => {
  const user = getAuthUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);

  const body = await c.req.json<{
    eventType: CapitalLedgerEventType;
    amount: number;
    timestamp: string | number;
    journalAccountId?: string | null;
    notes?: string | null;
  }>();

  const VALID_EVENT_TYPES: CapitalLedgerEventType[] = [
    "initial_balance",
    "deposit",
    "withdrawal",
    "charges",
    "carried_forward_pnl",
  ];

  if (!body.eventType || !VALID_EVENT_TYPES.includes(body.eventType)) {
    return c.json({ error: "Invalid or missing eventType" }, 400);
  }

  const isCf = body.eventType === "carried_forward_pnl";
  if (
    typeof body.amount !== "number" ||
    isNaN(body.amount) ||
    (!isCf && body.amount <= 0) ||
    (isCf && body.amount === 0)
  ) {
    return c.json({ error: isCf ? "Amount cannot be zero" : "Amount must be a positive number" }, 400);
  }

  if (!body.timestamp) {
    return c.json({ error: "Timestamp is required" }, 400);
  }

  const db = getDb(c.env);
  try {
    const { journal } = await JournalService.getOrCreateDefaultJournal(db, user.id);
    const entry = await CapitalService.addLedgerEntry(db, journal.id, {
      eventType: body.eventType,
      amount: body.amount,
      timestamp: body.timestamp,
      journalAccountId: body.journalAccountId,
      notes: body.notes,
    });

    return c.json({ success: true, entry });
  } catch (err: any) {
    return c.json({ error: err?.message || "Failed to add ledger entry" }, 500);
  }
});

/**
 * PUT /api/journal/capital/ledger/:id
 * Updates an existing capital ledger entry.
 */
journalRoute.put("/capital/ledger/:id", async (c) => {
  const user = getAuthUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);

  const id = c.req.param("id");
  const body = await c.req.json<{
    eventType?: CapitalLedgerEventType;
    amount?: number;
    timestamp?: string | number;
    journalAccountId?: string | null;
    notes?: string | null;
  }>();

  const VALID_EVENT_TYPES: CapitalLedgerEventType[] = [
    "initial_balance",
    "deposit",
    "withdrawal",
    "charges",
    "carried_forward_pnl",
  ];

  if (body.eventType && !VALID_EVENT_TYPES.includes(body.eventType)) {
    return c.json({ error: "Invalid eventType" }, 400);
  }

  if (body.amount !== undefined && (typeof body.amount !== "number" || isNaN(body.amount) || body.amount === 0)) {
    return c.json({ error: "Amount cannot be zero" }, 400);
  }

  const db = getDb(c.env);
  try {
    const { journal } = await JournalService.getOrCreateDefaultJournal(db, user.id);
    const updated = await CapitalService.updateLedgerEntry(db, journal.id, id, body);
    if (!updated) {
      return c.json({ error: "Ledger entry not found" }, 404);
    }
    return c.json({ success: true, entry: updated });
  } catch (err: any) {
    return c.json({ error: err?.message || "Failed to update ledger entry" }, 500);
  }
});

/**
 * DELETE /api/journal/capital/ledger/:id
 * Deletes a capital ledger entry.
 */
journalRoute.delete("/capital/ledger/:id", async (c) => {
  const user = getAuthUser(c);
  if (!user) return c.json({ error: "Unauthorized" }, 401);

  const id = c.req.param("id");
  const db = getDb(c.env);
  try {
    const { journal } = await JournalService.getOrCreateDefaultJournal(db, user.id);
    await CapitalService.deleteLedgerEntry(db, journal.id, id);
    return c.json({ success: true });
  } catch (err: any) {
    return c.json({ error: err?.message || "Failed to delete ledger entry" }, 500);
  }
});

export default journalRoute;
