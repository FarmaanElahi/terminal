/**
 * Upstox V3 historical + intraday candle fetcher.
 *
 * Public endpoints (no Authorization header required):
 *   GET /v3/historical-candle/{instrument_key}/{unit}/{num}/{to}/{from}
 *   GET /v3/historical-candle/intraday/{instrument_key}/{unit}/{num}
 *
 * Mirrors `UpstoxClient` from terminal-data/src/terminal/candles/upstox.py:
 *   - Chunks historical fetches into ranges <= upstoxChunkDays(unit) wide
 *     and runs them in parallel, deduping/merging timestamps in the result.
 *   - Adds intraday candles on top when the requested window includes today
 *     and the unit supports intraday.
 *   - 60-second TTL cache + in-flight dedup so two simultaneous opens of
 *     the same chart share one HTTP fan-out.
 */

import {
  isIntradayUnit,
  tvResolutionToUpstox,
  upstoxChunkDays,
  type UpstoxUnit,
} from "./resolution.js";

const BASE_URL = "https://api.upstox.com/v3";
const CACHE_TTL_MS = 60_000;
const MAX_RETRIES = 5;
const RETRY_BACKOFF_MS = 500;

export interface UpstoxBar {
  /** Epoch ms (UTC). */
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  oi: number;
}

/**
 * Result of a candle fetch.
 *
 *  - `endOfData: true` means we tried fetching the oldest part of the
 *    requested range and Upstox returned nothing — the symbol simply
 *    doesn't have data that far back. Surfaced to the chart so it can
 *    set TradingView's `noData=true` and stop scrolling-back further.
 *
 * For intraday and weekly/monthly the rule is the same: if the
 * earliest historical chunk we asked for came back empty, we've hit
 * the symbol's listing date.
 */
export interface FetchBarsResult {
  bars: UpstoxBar[];
  endOfData: boolean;
}

interface CacheEntry {
  result: FetchBarsResult;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<FetchBarsResult>>();

export interface FetchBarsArgs {
  /** e.g. `NSE_EQ|INE002A01018` */
  instrumentKey: string;
  /** TradingView resolution (`1`, `5`, `60`, `1D`, `1W`, `1M`, …). */
  resolution: string;
  /** Inclusive lower bound, epoch seconds. Optional — defaults to the
   *  per-unit minimum window (5 years for daily+, 1 chunk for intraday). */
  fromSec?: number;
  /** Inclusive upper bound, epoch seconds. Optional — defaults to today. */
  toSec?: number;
}

export async function fetchBars(args: FetchBarsArgs): Promise<FetchBarsResult> {
  const cacheKey = JSON.stringify([
    args.instrumentKey,
    args.resolution,
    args.fromSec ?? null,
    args.toSec ?? null,
  ]);
  const now = Date.now();

  const hit = cache.get(cacheKey);
  if (hit !== undefined) {
    if (hit.expiresAt > now) return hit.result;
    cache.delete(cacheKey);
  }
  const pending = inflight.get(cacheKey);
  if (pending !== undefined) return pending;

  const p = (async (): Promise<FetchBarsResult> => {
    try {
      const result = await fetchBarsUncached(args);
      cache.set(cacheKey, { result, expiresAt: Date.now() + CACHE_TTL_MS });
      return result;
    } finally {
      inflight.delete(cacheKey);
    }
  })();
  inflight.set(cacheKey, p);
  return p;
}

async function fetchBarsUncached(args: FetchBarsArgs): Promise<FetchBarsResult> {
  const res = tvResolutionToUpstox(args.resolution);
  if (res === null) {
    console.warn(
      `[upstox-rest] cannot map resolution ${JSON.stringify(args.resolution)} to Upstox`,
    );
    return { bars: [], endOfData: true };
  }
  const { unit, num } = res;
  const encodedKey = encodeURIComponent(args.instrumentKey);

  const today = startOfUtcDay(new Date());
  const effectiveTo = clampDate(
    args.toSec !== undefined ? new Date(args.toSec * 1000) : today,
    today,
  );

  const chunkDays = upstoxChunkDays(unit);
  const minWindowDays = unit === "minutes" || unit === "hours" ? chunkDays : 1825;
  let fromDate =
    args.fromSec !== undefined ? new Date(args.fromSec * 1000) : null;
  const minFrom = addDays(effectiveTo, -minWindowDays);
  if (fromDate === null || fromDate.getTime() > minFrom.getTime()) {
    fromDate = minFrom;
  }

  const chunks = makeChunks(fromDate, effectiveTo, chunkDays);
  const needIntraday =
    isIntradayUnit(unit) && effectiveTo.getTime() >= today.getTime();

  // `makeChunks` walks from most-recent → oldest, so the LAST entry in
  // `chunks` is the oldest range we asked for. If that chunk returns
  // empty, the symbol simply has no data that far back — flag it so
  // the chart can stop the user scrolling back forever.
  const histPromise = Promise.all(
    chunks.map((c) =>
      fetchCandlesPath(
        `/historical-candle/${encodedKey}/${unit}/${num}/${isoDate(c.to)}/${isoDate(c.from)}`,
      ).catch((err) => {
        console.warn("[upstox-rest] chunk fetch failed:", err);
        return [] as UpstoxBar[];
      }),
    ),
  );

  const intraPromise = needIntraday
    ? fetchCandlesPath(
        `/historical-candle/intraday/${encodedKey}/${unit}/${num}`,
      ).catch((err) => {
        console.warn("[upstox-rest] intraday fetch failed:", err);
        return [] as UpstoxBar[];
      })
    : Promise.resolve<UpstoxBar[]>([]);

  const [histChunks, intra] = await Promise.all([histPromise, intraPromise]);

  // Deduplicate by timestamp; intraday wins over historical for the same ts.
  const merged = new Map<number, UpstoxBar>();
  for (const chunk of histChunks) {
    for (const bar of chunk) merged.set(bar.ts, bar);
  }
  for (const bar of intra) merged.set(bar.ts, bar);
  const bars = Array.from(merged.values()).sort((a, b) => a.ts - b.ts);

  // End-of-data signal:
  //   - any historical chunk was attempted AND the OLDEST one came
  //     back empty → we've reached the symbol's start; or
  //   - no chunks were attempted at all (we asked Upstox nothing).
  // Either way, telling TV `noData=true` here saves it the next
  // scrollback round-trip that would also return empty.
  const oldest = histChunks[histChunks.length - 1];
  const endOfData =
    histChunks.length === 0 || (oldest !== undefined && oldest.length === 0);

  return { bars, endOfData };
}

function makeChunks(
  fromDate: Date,
  toDate: Date,
  chunkDays: number,
): Array<{ from: Date; to: Date }> {
  const chunks: Array<{ from: Date; to: Date }> = [];
  let currentTo = toDate;
  while (currentTo.getTime() >= fromDate.getTime()) {
    const candidate = addDays(currentTo, -(chunkDays - 1));
    const currentFrom =
      candidate.getTime() < fromDate.getTime() ? fromDate : candidate;
    chunks.push({ from: currentFrom, to: currentTo });
    currentTo = addDays(currentFrom, -1);
  }
  return chunks;
}

async function fetchCandlesPath(path: string): Promise<UpstoxBar[]> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      const resp = await fetch(BASE_URL + path, {
        headers: { Accept: "application/json" },
      });
      if (resp.status === 429) {
        await sleep(RETRY_BACKOFF_MS * 2 ** attempt);
        continue;
      }
      if (!resp.ok) {
        const body = await resp.text().catch(() => "");
        console.warn(
          `[upstox-rest] HTTP ${resp.status} for ${path}: ${body.slice(0, 200)}`,
        );
        return [];
      }
      const data = (await resp.json()) as {
        status?: string;
        data?: { candles?: unknown };
      };
      if (data.status !== "success") {
        console.warn(`[upstox-rest] non-success for ${path}:`, data);
        return [];
      }
      const raw = data.data?.candles;
      if (!Array.isArray(raw)) return [];
      return parseCandles(raw);
    } catch (err) {
      lastErr = err;
      await sleep(RETRY_BACKOFF_MS * 2 ** attempt);
    }
  }
  console.warn(
    `[upstox-rest] giving up on ${path} after ${MAX_RETRIES} attempts:`,
    lastErr,
  );
  return [];
}

/**
 * Upstox returns candles newest-first as
 *   [timestamp_iso, open, high, low, close, volume, oi]
 * Reverse for chronological order and convert ISO strings to UTC ms.
 */
function parseCandles(raw: unknown[]): UpstoxBar[] {
  const out: UpstoxBar[] = [];
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const ts = Date.parse(String(row[0]));
    if (!Number.isFinite(ts)) continue;
    out.push({
      ts,
      open: Number(row[1]),
      high: Number(row[2]),
      low: Number(row[3]),
      close: Number(row[4]),
      volume: Number(row[5]),
      oi: row.length > 6 ? Number(row[6]) : 0,
    });
  }
  out.reverse();
  return out;
}

function isoDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function startOfUtcDay(d: Date): Date {
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
  );
}

function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * 86_400_000);
}

function clampDate(value: Date, max: Date): Date {
  return value.getTime() > max.getTime() ? max : value;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export type { UpstoxUnit };
