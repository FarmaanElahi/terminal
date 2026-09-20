/**
 * Global "sync market data" orchestrator.
 *
 * Two phases:
 *   1. **Discover** — call `/scan` for each selected `(market, exchange)`
 *      to enumerate the symbol universe. TV's scanner returns symbols
 *      ranked by market cap; `range` paginates if a single market exceeds
 *      one page.
 *   2. **Persist** — for every discovered symbol, fetch FULL_REFRESH_COUNT
 *      daily candles via `bars-cache.persistBars` and write them to the
 *      FSA `candles/` directory. The in-memory ring buffer is NOT populated
 *      (would balloon with thousands of symbols); screeners will load the
 *      data lazily from FSA when a symbol is actually displayed.
 *
 * Cancellable: the returned controller flips a flag the inner loops check
 * between symbols. Already-completed writes are kept; in-flight ones are
 * not interrupted (best-effort cancel).
 */

import { getBusClient } from "./bus-client.js";
import {
  persistBars,
  type CancelToken,
} from "../components/widgets/screener/bars-cache.js";
import {
  cacheKeyForScanQuery,
  metaFromScanRow,
  STATIC_FIELD_ORDER,
  writeSymbolCache,
  type SymbolMeta,
} from "./symbols-cache.js";

/** One (market, exchange) target — e.g. India's NSE. */
export interface SyncScope {
  market: string;
  exchanges: string[];
}

export type SyncPhase =
  | "idle"
  | "discovering"
  | "fetching"
  | "retrying"
  | "done"
  | "cancelled"
  | "error";

export interface SyncProgress {
  phase: SyncPhase;
  /** Total symbols discovered (set after discovery phase). */
  totalSymbols: number;
  done: number;
  failed: number;
  /** Last symbol the fetcher touched — for the "Doing X…" line. */
  currentSymbol?: string;
  error?: string;
  /** During "retrying" phase: 1-based retry pass index. */
  retryAttempt?: number;
  /** During "retrying" phase: total retry passes that will be attempted. */
  maxRetries?: number;
}

export interface SyncController {
  cancel(): void;
}

/** A few useful presets the SyncDialog exposes as checkboxes. */
export const SYNC_PRESETS: ReadonlyArray<
  SyncScope & { id: string; label: string }
> = [
  { id: "india-nse", label: "India · NSE", market: "india", exchanges: ["NSE"] },
  { id: "india-bse", label: "India · BSE", market: "india", exchanges: ["BSE"] },
  {
    id: "america-nasdaq",
    label: "America · NASDAQ",
    market: "america",
    exchanges: ["NASDAQ"],
  },
  {
    id: "america-nyse",
    label: "America · NYSE",
    market: "america",
    exchanges: ["NYSE"],
  },
];

/** TV scanner's max symbols per page. Empirically large; raise if needed. */
const SCAN_PAGE_SIZE = 5_000;

/**
 * Per-page `/scan` timeout. Without this a silently-dropped scan request
 * leaves the discovery loop stuck on "Discovering symbols…" forever.
 * Generous compared to typical p99 (~3 s) so legitimate slow pages aren't
 * thrown away.
 */
const SCAN_TIMEOUT_MS = 60_000;

/**
 * Failed downloads in the initial fetch pass are retried up to this many times
 * on just the failed subset. Most failures are transient (TV rate-limits, proxy
 * WS hiccups), so a couple of retry passes recovers the long tail without much
 * extra wall-clock time.
 */
const MAX_RETRY_PASSES = 2;

/**
 * Pause between retry passes. Long enough for upstream rate-limit windows to
 * roll over, short enough that the user doesn't think the sync stalled.
 */
const RETRY_DELAY_MS = 2_000;

export interface SyncOptions {
  /**
   * Number of `/bars` calls running in parallel during the fetch phase.
   * Higher = faster but more pressure on TV upstream. `bars-cache` defaults
   * to 8 when omitted.
   */
  concurrency?: number;
}

/**
 * Kick off a sync. The returned controller's `cancel()` is best-effort —
 * it stops the loop between symbols, and any in-flight `/bars` request
 * runs to completion.
 */
export function syncAllBars(
  scopes: readonly SyncScope[],
  onProgress: (p: SyncProgress) => void,
  options: SyncOptions = {},
): SyncController {
  let cancelled = false;
  const cancel: CancelToken = {
    get cancelled() {
      return cancelled;
    },
  };

  void (async () => {
    onProgress({
      phase: "discovering",
      totalSymbols: 0,
      done: 0,
      failed: 0,
    });

    let symbols: string[];
    try {
      symbols = await discoverSymbols(scopes, cancel);
    } catch (err) {
      onProgress({
        phase: "error",
        totalSymbols: 0,
        done: 0,
        failed: 0,
        error: err instanceof Error ? err.message : String(err),
      });
      return;
    }

    if (cancelled) {
      onProgress({
        phase: "cancelled",
        totalSymbols: symbols.length,
        done: 0,
        failed: 0,
      });
      return;
    }

    onProgress({
      phase: "fetching",
      totalSymbols: symbols.length,
      done: 0,
      failed: 0,
    });

    let failedSoFar = 0;
    const initial = await persistBars(
      symbols,
      "1D",
      undefined,
      (done, total, lastSymbol, ok) => {
        if (!ok) failedSoFar++;
        onProgress({
          phase: "fetching",
          totalSymbols: total,
          done,
          failed: failedSoFar,
          currentSymbol: lastSymbol,
        });
      },
      cancel,
      options.concurrency,
    );

    let cumulativeOk = initial.ok;
    let pendingFailures = initial.failedSymbols;

    for (
      let attempt = 1;
      attempt <= MAX_RETRY_PASSES &&
      pendingFailures.length > 0 &&
      !cancelled;
      attempt++
    ) {
      await sleep(RETRY_DELAY_MS, cancel);
      if (cancelled) break;

      const retryBatch = pendingFailures;
      let retryFailedSoFar = 0;
      onProgress({
        phase: "retrying",
        totalSymbols: retryBatch.length,
        done: 0,
        failed: 0,
        retryAttempt: attempt,
        maxRetries: MAX_RETRY_PASSES,
      });

      const retryResult = await persistBars(
        retryBatch,
        "1D",
        undefined,
        (done, total, lastSymbol, ok) => {
          if (!ok) retryFailedSoFar++;
          onProgress({
            phase: "retrying",
            totalSymbols: total,
            done,
            failed: retryFailedSoFar,
            currentSymbol: lastSymbol,
            retryAttempt: attempt,
            maxRetries: MAX_RETRY_PASSES,
          });
        },
        cancel,
        options.concurrency,
      );

      cumulativeOk += retryResult.ok;
      pendingFailures = retryResult.failedSymbols;
    }

    onProgress({
      phase: cancelled ? "cancelled" : "done",
      totalSymbols: symbols.length,
      done: cumulativeOk,
      failed: pendingFailures.length,
    });
  })();

  return {
    cancel() {
      cancelled = true;
    },
  };
}

/**
 * Cancellable sleep — wakes early if the cancel flag flips, so the retry
 * pause doesn't block a Cancel click for the full delay.
 */
function sleep(ms: number, cancel: CancelToken): Promise<void> {
  return new Promise((resolve) => {
    const start = Date.now();
    const tick = (): void => {
      if (cancel.cancelled || Date.now() - start >= ms) {
        resolve();
        return;
      }
      setTimeout(tick, Math.min(100, ms - (Date.now() - start)));
    };
    tick();
  });
}

/**
 * Discover symbols across `scopes` via `/scan` AND persist a per-scope
 * symbol-metadata cache to disk. Two outputs from a single scan:
 *
 *   1. The flat de-duplicated symbol list (used to drive the bars fetch loop).
 *   2. A `symbols/{cacheKey}.json` file per scope so the screener can later
 *      hydrate the universe + static columns (sector, industry, market cap,
 *      etc.) from disk without paying for a /scan.
 *
 * Pages within a single scope if `totalCount > SCAN_PAGE_SIZE`. De-duplicates
 * across scopes for the bars-fetch list (same symbol can appear if exchange
 * filters overlap), but the per-scope cache files are written independently
 * so each one is self-contained.
 */
async function discoverSymbols(
  scopes: readonly SyncScope[],
  cancel: CancelToken,
): Promise<string[]> {
  const seen = new Set<string>();
  const out: string[] = [];

  for (const scope of scopes) {
    if (cancel.cancelled) break;

    // Per-scope metadata buffer — written to disk once the scope is fully
    // paged in, so we don't half-write a stale cache on cancel.
    const scopeMeta: SymbolMeta[] = [];
    const scopeQuery = {
      markets: [scope.market],
      exchanges: scope.exchanges,
      columns: [...STATIC_FIELD_ORDER],
      sort_by: "market_cap_basic",
      sort_order: "desc" as const,
    };

    let offset = 0;
    let total = Number.POSITIVE_INFINITY;
    let pagedFully = true;

    while (offset < total && !cancel.cancelled) {
      const response = await getBusClient().scan(
        {
          ...scopeQuery,
          range: [offset, offset + SCAN_PAGE_SIZE],
        },
        { timeoutMs: SCAN_TIMEOUT_MS },
      );

      total = response.totalCount;
      for (const entry of response.data) {
        const meta = metaFromScanRow(entry);
        if (meta === null) continue;
        scopeMeta.push(meta);
        if (seen.has(meta.s)) continue;
        seen.add(meta.s);
        out.push(meta.s);
      }

      if (response.data.length === 0) break;
      offset += response.data.length;
    }

    if (cancel.cancelled) {
      pagedFully = false;
    }

    // Only write the cache when we paged the scope to completion — a
    // half-paged scope on disk would silently truncate the universe on the
    // next read.
    if (pagedFully && scopeMeta.length > 0) {
      const key = cacheKeyForScanQuery(scopeQuery);
      try {
        await writeSymbolCache(key, scopeMeta);
      } catch (err) {
        // Non-fatal — sync continues; user can rerun if they care.
        console.warn("[bars-sync] symbol cache write failed:", err);
      }
    }
  }

  return out;
}
