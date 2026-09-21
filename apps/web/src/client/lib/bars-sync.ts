/**
 * Global "sync market data" orchestrator for apps/web.
 *
 * Two phases:
 *   1. Discover — call /api/scan for each selected (market, exchange)
 *      to enumerate the symbol universe.
 *   2. Persist — for every discovered symbol, fetch up to 5,000 daily
 *      candles via TradingView WebSocket and write them directly into IndexedDB.
 *
 * Cancellable: controller flips a flag checked between symbols.
 * Zero non-null assertions (!).
 */

import type { Candle } from "@terminal/shared";
import {
  readCandleFreshness,
  writeCandles,
} from "./storage/candle-cache.js";
import { TvWsClient, type Bar } from "./tv-ws-client.js";

async function fetchScan(
  query: Record<string, unknown>,
): Promise<{ totalCount: number; data: Array<{ s: string; d: Array<unknown> }> }> {
  const resp = await fetch("/api/scan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(query),
  });
  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    throw new Error(`Scan failed: HTTP ${resp.status} ${text}`);
  }
  return (await resp.json()) as {
    totalCount: number;
    data: Array<{ s: string; d: Array<unknown> }>;
  };
}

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
  totalSymbols: number;
  done: number;
  failed: number;
  currentSymbol?: string;
  error?: string;
  retryAttempt?: number;
  maxRetries?: number;
}

export interface SyncController {
  cancel(): void;
}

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

const SCAN_PAGE_SIZE = 5_000;
const MAX_RETRY_PASSES = 2;
const RETRY_DELAY_MS = 2_000;
const DEFAULT_CONCURRENCY = 8;
const PERSIST_FRESHNESS_MS = 30_000;
const PERSIST_BARS_TIMEOUT_MS = 30_000;
const FULL_REFRESH_COUNT = 5_000;

export interface CancelToken {
  readonly cancelled: boolean;
}

export interface SyncOptions {
  concurrency?: number;
}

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

    if (cancel.cancelled) {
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
      FULL_REFRESH_COUNT,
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
      !cancel.cancelled;
      attempt++
    ) {
      await sleep(RETRY_DELAY_MS, cancel);
      if (cancel.cancelled) break;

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
        FULL_REFRESH_COUNT,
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
      phase: cancel.cancelled ? "cancelled" : "done",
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

async function discoverSymbols(
  scopes: readonly SyncScope[],
  cancel: CancelToken,
): Promise<string[]> {
  const seen = new Set<string>();
  const out: string[] = [];

  for (const scope of scopes) {
    if (cancel.cancelled) break;

    const scopeQuery = {
      markets: [scope.market],
      exchanges: scope.exchanges,
      columns: ["name", "description", "close"],
      sort_by: "market_cap_basic",
      sort_order: "desc" as const,
    };

    let offset = 0;
    let total = Number.POSITIVE_INFINITY;

    while (offset < total && !cancel.cancelled) {
      const response = await fetchScan({
        ...scopeQuery,
        range: [offset, offset + SCAN_PAGE_SIZE],
      });

      total = response.totalCount;
      for (const entry of response.data) {
        if (!entry || !entry.s) continue;
        if (!seen.has(entry.s)) {
          seen.add(entry.s);
          out.push(entry.s);
        }
      }

      if (response.data.length === 0) break;
      offset += response.data.length;
    }
  }

  return out;
}

export interface SyncProgressFn {
  (done: number, total: number, lastSymbol: string, ok: boolean): void;
}

export async function persistBars(
  symbols: readonly string[],
  timeframe: string = "1D",
  count: number = FULL_REFRESH_COUNT,
  onProgress?: SyncProgressFn,
  cancel?: CancelToken,
  concurrency: number = DEFAULT_CONCURRENCY,
): Promise<{ ok: number; failed: number; failedSymbols: string[] }> {
  let nextIndex = 0;
  let completed = 0;
  let ok = 0;
  let failed = 0;
  const failedSymbols: string[] = [];

  const tvWs = TvWsClient.getInstance();

  const worker = async (): Promise<void> => {
    for (;;) {
      if (cancel?.cancelled === true) return;
      const i = nextIndex++;
      if (i >= symbols.length) return;

      const symbol = symbols[i];
      if (!symbol) continue;

      let success = false;
      try {
        const updatedAt = await readCandleFreshness(symbol, timeframe);
        const isFresh =
          updatedAt !== null && Date.now() - updatedAt < PERSIST_FRESHNESS_MS;

        if (isFresh) {
          success = true;
        } else {
          const result = await tvWs.getBars(symbol, timeframe, count, {
            timeoutMs: PERSIST_BARS_TIMEOUT_MS,
          });
          const candles = barsToCandles(result.bars);
          try {
            tvWs.closeChart(result.chartId);
          } catch {}

          if (candles.length > 0) {
            await writeCandles(symbol, timeframe, candles);
            success = true;
          } else {
            success = false;
          }
        }
      } catch (err) {
        console.warn(`[bars-sync] persistBars failed for ${symbol}:`, err);
        success = false;
      }

      completed++;
      if (success) {
        ok++;
      } else {
        failed++;
        failedSymbols.push(symbol);
      }
      onProgress?.(completed, symbols.length, symbol, success);
    }
  };

  const pool = Math.max(1, Math.min(concurrency, symbols.length || 1));
  await Promise.all(Array.from({ length: pool }, () => worker()));
  return { ok, failed, failedSymbols };
}

function barsToCandles(bars: Bar[]): Candle[] {
  const candles: Candle[] = [];
  for (const b of bars) {
    if (!b || b.length < 6) continue;
    candles.push({
      t: b[0] ?? 0,
      o: b[1] ?? 0,
      h: b[2] ?? 0,
      l: b[3] ?? 0,
      c: b[4] ?? 0,
      v: b[5] ?? 0,
    });
  }
  return candles;
}
