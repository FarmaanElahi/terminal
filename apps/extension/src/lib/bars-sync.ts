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

    const result = await persistBars(
      symbols,
      "1D",
      undefined,
      (done, total, lastSymbol, _ok) => {
        onProgress({
          phase: "fetching",
          totalSymbols: total,
          done,
          failed: 0, // re-derived from persistBars's return — see below
          currentSymbol: lastSymbol,
        });
      },
      cancel,
      options.concurrency,
    );

    onProgress({
      phase: cancelled ? "cancelled" : "done",
      totalSymbols: symbols.length,
      done: result.ok,
      failed: result.failed,
    });
  })();

  return {
    cancel() {
      cancelled = true;
    },
  };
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
      const response = await getBusClient().scan({
        ...scopeQuery,
        range: [offset, offset + SCAN_PAGE_SIZE],
      });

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
