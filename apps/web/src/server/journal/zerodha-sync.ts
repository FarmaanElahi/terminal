/**
 * Zerodha Kite Connect Daily Trade Fetching & Journal Auto-Sync Service.
 * Fetches all executed trades for the day via Kite Connect `GET /trades`
 * and ingests them into the user's trading journal.
 * Zero non-null assertions (!).
 */

import { eq, and, isNotNull } from "drizzle-orm";
import type { Env } from "../env";
import { brokerAccounts, journalAccounts } from "../db/schema";
import { getBrokerCrypto } from "../routes/broker";
import { parseKiteApiTrades, type KiteApiTrade } from "./adapters/zerodha-adapter";
import { JournalService } from "./journal-service";

export class KiteAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KiteAuthError";
  }
}

export interface SyncAccountResult {
  success: boolean;
  insertedCount: number;
  duplicateCount: number;
  totalReceived: number;
  error?: string;
  skipped?: boolean;
}

export interface SyncBatchSummary {
  processed: number;
  synced: number;
  skipped: number;
  errors: string[];
}

/**
 * Fetches today's executed trades directly from Kite Connect REST API.
 * Endpoint: GET https://api.kite.trade/trades
 */
export async function fetchKiteDailyTrades(
  apiKey: string,
  accessToken: string,
  fetchFn: typeof fetch = fetch,
): Promise<KiteApiTrade[]> {
  const url = "https://api.kite.trade/trades";
  const res = await fetchFn(url, {
    method: "GET",
    headers: {
      "X-Kite-Version": "3",
      Authorization: `token ${apiKey}:${accessToken}`,
    },
  });

  if (!res.ok) {
    let errorMsg = `HTTP ${res.status} ${res.statusText}`;
    try {
      const errJson = (await res.json()) as { message?: string; error_type?: string };
      if (errJson.message) {
        errorMsg = errJson.message;
      }
      if (res.status === 403 || errJson.error_type === "TokenException") {
        throw new KiteAuthError(`Kite session expired or invalid: ${errorMsg}`);
      }
    } catch (e) {
      if (e instanceof KiteAuthError) throw e;
    }

    if (res.status === 403) {
      throw new KiteAuthError(`Kite session expired: ${errorMsg}`);
    }
    throw new Error(`Failed to fetch trades from Kite API: ${errorMsg}`);
  }

  const json = (await res.json()) as { status: string; data?: KiteApiTrade[] };
  if (!json || json.status !== "success" || !Array.isArray(json.data)) {
    return [];
  }

  return json.data;
}

/**
 * Syncs today's trades for a specific journal account linked to a Zerodha broker account.
 * Idempotently ingests executions and triggers journal recompute.
 */
export async function syncJournalAccountTrades(
  db: any,
  env: Env,
  journalAccountId: string,
  options?: { fetchFn?: typeof fetch },
): Promise<SyncAccountResult> {
  const account = await db
    .select()
    .from(journalAccounts)
    .where(eq(journalAccounts.id, journalAccountId))
    .get();

  if (!account) {
    return {
      success: false,
      insertedCount: 0,
      duplicateCount: 0,
      totalReceived: 0,
      error: "Journal account not found",
      skipped: true,
    };
  }

  if (!account.brokerAccountId) {
    return {
      success: false,
      insertedCount: 0,
      duplicateCount: 0,
      totalReceived: 0,
      error: "Account has no linked broker account. Only linked accounts can be auto-synced.",
      skipped: true,
    };
  }

  const brokerAccount = await db
    .select()
    .from(brokerAccounts)
    .where(eq(brokerAccounts.id, account.brokerAccountId))
    .get();

  if (!brokerAccount) {
    return {
      success: false,
      insertedCount: 0,
      duplicateCount: 0,
      totalReceived: 0,
      error: "Linked Zerodha account not found in database",
      skipped: true,
    };
  }

  if (brokerAccount.expired) {
    return {
      success: false,
      insertedCount: 0,
      duplicateCount: 0,
      totalReceived: 0,
      error: "Zerodha session is expired. Please re-authenticate in Settings.",
      skipped: true,
    };
  }

  // Decrypt credentials
  const cryptoEngine = getBrokerCrypto(env);
  let apiKey = "";
  let accessToken = "";

  try {
    const creds = await cryptoEngine.decryptCredentials(
      {
        salt: brokerAccount.salt,
        iv: brokerAccount.iv,
        authTag: brokerAccount.authTag,
        ciphertext: brokerAccount.encryptedCredentials,
      },
      brokerAccount.userId,
      brokerAccount.id,
      brokerAccount.broker,
    );
    apiKey = creds.apiKey;
    accessToken = creds.accessToken || "";
  } catch (err: any) {
    return {
      success: false,
      insertedCount: 0,
      duplicateCount: 0,
      totalReceived: 0,
      error: `Failed to decrypt broker credentials: ${err?.message || String(err)}`,
      skipped: true,
    };
  }

  if (!accessToken || !apiKey) {
    return {
      success: false,
      insertedCount: 0,
      duplicateCount: 0,
      totalReceived: 0,
      error: "No active access token found. Please log in to Zerodha in Settings.",
      skipped: true,
    };
  }

  // Fetch trades from Kite Connect
  let rawTrades: KiteApiTrade[] = [];
  try {
    rawTrades = await fetchKiteDailyTrades(apiKey, accessToken, options?.fetchFn);
  } catch (err: any) {
    if (err instanceof KiteAuthError) {
      // Mark broker account expired to avoid spamming Kite
      await db
        .update(brokerAccounts)
        .set({ expired: true, lastVerifiedAt: Date.now() })
        .where(eq(brokerAccounts.id, brokerAccount.id));

      await db
        .update(journalAccounts)
        .set({
          syncStatus: "error",
          syncError: err.message,
          updatedAt: new Date(),
        })
        .where(eq(journalAccounts.id, account.id));

      return {
        success: false,
        insertedCount: 0,
        duplicateCount: 0,
        totalReceived: 0,
        error: err.message,
        skipped: true,
      };
    }

    return {
      success: false,
      insertedCount: 0,
      duplicateCount: 0,
      totalReceived: 0,
      error: err?.message || "Failed to fetch trades from Zerodha",
      skipped: false,
    };
  }

  // Map to canonical Execution[]
  const executions = parseKiteApiTrades(rawTrades);

  // Ingest idempotently into Journal
  const ingestResult = await JournalService.ingestExecutions(
    db,
    env.BUCKET,
    account.journalId,
    account.id,
    executions,
  );

  return {
    success: true,
    insertedCount: ingestResult.insertedCount,
    duplicateCount: ingestResult.duplicateCount,
    totalReceived: ingestResult.totalReceived,
  };
}

/**
 * Runs across all journal accounts with linked Zerodha broker accounts.
 * Invoked during post-market scheduled EOD cron (4:05 PM IST, Monday - Friday).
 */
export async function syncAllActiveBrokerAccounts(
  db: any,
  env: Env,
  options?: { fetchFn?: typeof fetch },
): Promise<SyncBatchSummary> {
  const linkedAccounts = await db
    .select({
      id: journalAccounts.id,
      label: journalAccounts.label,
      broker: journalAccounts.broker,
      brokerAccountId: journalAccounts.brokerAccountId,
    })
    .from(journalAccounts)
    .where(and(isNotNull(journalAccounts.brokerAccountId), eq(journalAccounts.broker, "zerodha")));

  const summary: SyncBatchSummary = {
    processed: linkedAccounts.length,
    synced: 0,
    skipped: 0,
    errors: [],
  };

  for (const acc of linkedAccounts) {
    try {
      const res = await syncJournalAccountTrades(db, env, acc.id, options);
      if (res.success) {
        summary.synced++;
        console.log(
          `[EOD Trade Sync] Synced ${acc.label} (${acc.id}): ${res.insertedCount} new, ${res.duplicateCount} existing.`,
        );
      } else if (res.skipped) {
        summary.skipped++;
        console.log(`[EOD Trade Sync] Skipped ${acc.label}: ${res.error}`);
      } else {
        summary.errors.push(`${acc.label}: ${res.error || "Unknown error"}`);
      }
    } catch (err: any) {
      summary.errors.push(`${acc.label}: ${err?.message || String(err)}`);
    }
  }

  return summary;
}
