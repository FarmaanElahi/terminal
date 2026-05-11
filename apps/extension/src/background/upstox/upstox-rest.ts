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
 *
 * No SW-side cache. TV's datafeed keeps its own bar ring buffer and
 * doesn't re-request ranges it already has, so a second cache here
 * would just be dead weight.
 */

import {
  isIntradayUnit,
  tvResolutionToUpstox,
  upstoxChunkDays,
  type UpstoxUnit,
} from "./resolution.js";

const BASE_URL = "https://api.upstox.com/v3";
const MAX_RETRIES = 5;
const RETRY_BACKOFF_MS = 500;

// ── Global token-bucket rate limiter ──────────────────────────────
//
// Upstox V3's "other standard APIs" bucket caps us at:
//   50 req/sec, 500 req/min, 2000 req/30min
//
// We share that limit across every HTTP request out of this SW:
// candle history, intraday seeds, depth-bootstrap fetches. The
// largest practical burst is "user rapid-fires symbol switches on
// multiple chart widgets" — without throttling, two widgets × five
// chunks × ten clicks-per-second easily blows past 50 req/sec and
// the user starts seeing 429 storms.
//
// 40 req/sec keeps headroom for the per-minute / per-30min ceilings
// (40 × 60 = 2400 < 500 burst capacity is fine when we average down).
// Implementation is a classic token bucket: tokens accumulate at
// `TOKENS_PER_SEC` per second up to `BUCKET_CAPACITY`; every fetch
// awaits one token before going out.
const BUCKET_CAPACITY = 40;
const TOKENS_PER_SEC = 40;
let rateTokens = BUCKET_CAPACITY;
let rateLastRefill = Date.now();

async function acquireToken(): Promise<void> {
  for (;;) {
    const now = Date.now();
    const elapsed = now - rateLastRefill;
    if (elapsed > 0) {
      rateTokens = Math.min(
        BUCKET_CAPACITY,
        rateTokens + (elapsed * TOKENS_PER_SEC) / 1000,
      );
      rateLastRefill = now;
    }
    if (rateTokens >= 1) {
      rateTokens -= 1;
      return;
    }
    // Time until the next token is available — sleep at least that
    // long. Tokens refill continuously, so this resolves promptly.
    const waitMs = Math.max(5, Math.ceil((1 - rateTokens) * 1000 / TOKENS_PER_SEC));
    await new Promise<void>((r) => setTimeout(r, waitMs));
  }
}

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

/**
 * In-flight dedup. Two chart widgets on the same symbol/range fire
 * `getBars` simultaneously; without dedup we'd burn 2× the upstream
 * request budget and hit Upstox's per-token rate limits faster
 * (observed: all 5 retries 429 → 15s timeout). NOT a cache — keys are
 * dropped as soon as the underlying Promise settles.
 */
const inflight = new Map<string, Promise<FetchBarsResult>>();

function fetchBarsKey(args: FetchBarsArgs): string {
  return [
    args.instrumentKey,
    args.resolution,
    args.fromSec ?? "",
    args.toSec ?? "",
  ].join("|");
}

export async function fetchBars(args: FetchBarsArgs): Promise<FetchBarsResult> {
  const key = fetchBarsKey(args);
  const pending = inflight.get(key);
  if (pending !== undefined) {
    console.log(
      `[upstox-rest] fetchBars ${args.instrumentKey} res=${args.resolution} (dedup hit)`,
    );
    return pending;
  }
  const t0 = Date.now();
  const promise = (async () => {
    try {
      const result = await fetchBarsUncached(args);
      const dur = Date.now() - t0;
      console.log(
        `[upstox-rest] fetchBars ${args.instrumentKey} res=${args.resolution} ` +
          `bars=${result.bars.length} endOfData=${result.endOfData} ` +
          `total=${dur}ms`,
      );
      return result;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, promise);
  return promise;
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

  const chunkDays = upstoxChunkDays(unit, num);
  // Honor TV's requested range as-is. Earlier code extended the
  // request back to a per-resolution "min window" to pre-load
  // scrollback data, but that over-fetched 50–90 % more than the
  // chart actually needed on first paint and hammered Upstox's
  // 50 req/sec quota. With chunkDays sized to match Upstox's
  // per-resolution max range, TV's typical first-paint window fits
  // in ONE request anyway; scrollback then triggers a single
  // additional request only if/when the user actually scrolls
  // beyond the first window. Default-fallback (when TV gives no
  // `fromSec`) is one chunk back from `effectiveTo`.
  let fromDate =
    args.fromSec !== undefined ? new Date(args.fromSec * 1000) : null;
  if (fromDate === null) {
    fromDate = addDays(effectiveTo, -(chunkDays - 1));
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

// ── Seed-fetch helpers for LiveBucketBuilder ─────────────────────────
//
// These wrap Upstox's intraday + historical endpoints to produce the
// "base bars" (1m for sub-day resolutions, 1d for week/month) that
// `LiveBucketBuilder` needs to seed the in-progress bucket on
// `subscribeBars` open. Light per-(instrument, kind) dedup keeps
// channel-symbol-flap from causing 429s.

const seedInflight = new Map<string, Promise<UpstoxBar[]>>();

function seedDedup(
  key: string,
  fetcher: () => Promise<UpstoxBar[]>,
): Promise<UpstoxBar[]> {
  const pending = seedInflight.get(key);
  if (pending !== undefined) return pending;
  const promise = fetcher().finally(() => {
    seedInflight.delete(key);
  });
  seedInflight.set(key, promise);
  return promise;
}

/**
 * Today's 1-minute bars from the intraday endpoint. Used to seed
 * any sub-day-resolution chart's in-progress bucket. May return an
 * empty array pre-market / on holidays.
 */
export function fetchTodayMinuteBars(
  instrumentKey: string,
): Promise<UpstoxBar[]> {
  const encoded = encodeURIComponent(instrumentKey);
  const path = `/historical-candle/intraday/${encoded}/minutes/1`;
  return seedDedup(`${instrumentKey}|min1`, () =>
    fetchCandlesPath(path).catch((err) => {
      console.warn("[upstox-rest] fetchTodayMinuteBars failed:", err);
      return [] as UpstoxBar[];
    }),
  );
}

/**
 * Today's in-progress daily bar (or null if pre-market). Used to seed
 * weekly / monthly buckets.
 */
export async function fetchTodayDailyBar(
  instrumentKey: string,
): Promise<UpstoxBar | null> {
  const encoded = encodeURIComponent(instrumentKey);
  const path = `/historical-candle/intraday/${encoded}/days/1`;
  const bars = await seedDedup(`${instrumentKey}|day1`, () =>
    fetchCandlesPath(path).catch((err) => {
      console.warn("[upstox-rest] fetchTodayDailyBar failed:", err);
      return [] as UpstoxBar[];
    }),
  );
  return bars[0] ?? null;
}

/**
 * Daily bars from the bucket start (inclusive) through today. Yes-
 * yesterday range pulls from the historical endpoint; today (live,
 * in-progress) is appended from `fetchTodayDailyBar`. Used to seed
 * `LiveBucketBuilder` for weekly and N-month resolutions.
 */
export async function fetchDailyBarsForBucket(
  instrumentKey: string,
  bucketStartMs: number,
): Promise<UpstoxBar[]> {
  const encoded = encodeURIComponent(instrumentKey);
  const today = startOfUtcDay(new Date());
  const yesterday = addDays(today, -1);
  const bucketStart = new Date(bucketStartMs);
  const dedupKey = `${instrumentKey}|dailyBucket|${bucketStartMs}`;
  return seedDedup(dedupKey, async () => {
    const out: UpstoxBar[] = [];
    if (yesterday.getTime() >= bucketStart.getTime()) {
      const path =
        `/historical-candle/${encoded}/days/1/` +
        `${isoDate(yesterday)}/${isoDate(bucketStart)}`;
      try {
        const past = await fetchCandlesPath(path);
        for (const b of past) out.push(b);
      } catch (err) {
        console.warn("[upstox-rest] fetchDailyBarsForBucket past failed:", err);
      }
    }
    const todayBar = await fetchTodayDailyBar(instrumentKey).catch(
      () => null,
    );
    if (todayBar !== null) out.push(todayBar);
    return out;
  });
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

/**
 * Chunk-URL-level in-flight dedup. Strictly NOT a result cache —
 * entries drop as soon as the underlying Promise settles. Catches
 * concurrent callers (e.g. two chart widgets at the same symbol +
 * resolution + range, or `fetchBars` racing with `fetchTodayMinuteBars`
 * for the same date) without changing observed semantics.
 */
const chunkInflight = new Map<string, Promise<UpstoxBar[]>>();

async function fetchCandlesPath(path: string): Promise<UpstoxBar[]> {
  const pending = chunkInflight.get(path);
  if (pending !== undefined) {
    return pending;
  }
  const promise = fetchCandlesPathUncached(path).finally(() => {
    chunkInflight.delete(path);
  });
  chunkInflight.set(path, promise);
  return promise;
}

async function fetchCandlesPathUncached(path: string): Promise<UpstoxBar[]> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const t0 = performance.now();
    try {
      // Globally rate-limit to stay under Upstox's 50 req/sec ceiling
      // (see token bucket above).
      await acquireToken();
      const resp = await fetch(BASE_URL + path, {
        headers: { Accept: "application/json" },
      });
      if (resp.status === 429) {
        // Set lastErr so the `giving up` log message is informative
        // (otherwise it logs `: undefined` and the user can't tell
        // rate-limiting from a network blip).
        lastErr = new Error(`HTTP 429 rate-limited (attempt ${attempt + 1})`);
        console.warn(
          `[upstox-rest] HTTP 429 on ${path} (attempt ${attempt + 1}/${MAX_RETRIES}) — backing off`,
        );
        await sleep(RETRY_BACKOFF_MS * 2 ** attempt);
        continue;
      }
      const tHeaders = performance.now();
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
      const tBody = performance.now();
      if (data.status !== "success") {
        console.warn(`[upstox-rest] non-success for ${path}:`, data);
        return [];
      }
      const raw = data.data?.candles;
      if (!Array.isArray(raw)) return [];
      const out = parseCandles(raw);
      const tParsed = performance.now();
      console.log(
        `[t-getBars] chunk ${path} rows=${out.length} ` +
          `headers=${(tHeaders - t0).toFixed(0)}ms ` +
          `body=${(tBody - tHeaders).toFixed(0)}ms ` +
          `parse=${(tParsed - tBody).toFixed(0)}ms ` +
          `total=${(tParsed - t0).toFixed(0)}ms`,
      );
      return out;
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
