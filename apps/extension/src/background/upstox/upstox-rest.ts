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
import { toTvDailyTs } from "./bucket-boundaries.js";

/** Is this unit "daily or above" — i.e. one whose timestamps need
 *  to be re-anchored to 12:00 UTC of the IST trading day before
 *  being handed to TradingView? */
function isDailyOrAbove(unit: UpstoxUnit): boolean {
  return unit === "days" || unit === "weeks" || unit === "months";
}

/** Apply `toTvDailyTs` to every bar's `ts`. Returns a new array so
 *  the caller can pass the result on without mutating shared
 *  references. */
function normalizeBarsForTv(bars: UpstoxBar[]): UpstoxBar[] {
  return bars.map((b) => ({ ...b, ts: toTvDailyTs(b.ts) }));
}

const BASE_URL = "https://api.upstox.com/v3";
/** V2 base — kept separate from `BASE_URL` because the full-market-quote
 *  endpoint we use for circuit limits lives on V2 (V3 returns a different
 *  shape). Everything else here is V3. */
const BASE_URL_V2 = "https://api.upstox.com/v2";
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
 * In-flight + brief-settled dedup. Two cases we have to absorb:
 *
 *   1. **Concurrent** identical `getBars` calls (two chart widgets,
 *      same symbol+range firing in lockstep) — strict in-flight
 *      dedup handles this: while the upstream promise is open, every
 *      additional caller awaits the same instance.
 *
 *   2. **Rapid-sequential** identical `getBars` calls — observed
 *      from the TradingView library itself. TV re-fires `getBars`
 *      for the same `(symbol, resolution, fromSec, toSec)` triple
 *      multiple times within a few seconds during initial chart
 *      construction (window resize, drawing-layer settle, etc.).
 *      Without holding the settled result for a short cooldown,
 *      each repeat re-hits Upstox, producing the duplicate-chunk
 *      storms users see in the network log.
 *
 * The cooldown is intentionally short: bars for past ranges are
 * immutable, so a 4s window is safe; bars for ranges that include
 * today get refreshed naturally by the live-series subscription
 * (the chart's in-progress bar is owned by `UpstoxBarsHub`, not by
 * this cache). The cache is NEVER consulted by the hub's seed
 * fetches — they go through their own `seedDedup` to keep the
 * canonical live state authoritative.
 */
const FETCH_BARS_SETTLED_TTL_MS = 4000;
interface FetchBarsEntry {
  promise: Promise<FetchBarsResult>;
  /** `null` while in flight; set to settle time once resolved. */
  settledAt: number | null;
}
const inflight = new Map<string, FetchBarsEntry>();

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
  const existing = inflight.get(key);
  if (existing !== undefined) {
    const fresh =
      existing.settledAt === null ||
      Date.now() - existing.settledAt < FETCH_BARS_SETTLED_TTL_MS;
    if (fresh) {
      console.log(
        `[upstox-rest] fetchBars ${args.instrumentKey} res=${args.resolution} (dedup hit, ${existing.settledAt === null ? "in-flight" : "settled"})`,
      );
      return existing.promise;
    }
    // Stale — drop and refetch below.
    inflight.delete(key);
  }
  const t0 = Date.now();
  const entry: FetchBarsEntry = {
    promise: (async () => {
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
        const cur = inflight.get(key);
        if (cur !== undefined) {
          cur.settledAt = Date.now();
          setTimeout(() => {
            const stale = inflight.get(key);
            if (stale === cur) inflight.delete(key);
          }, FETCH_BARS_SETTLED_TTL_MS);
        }
      }
    })(),
    settledAt: null,
  };
  inflight.set(key, entry);
  return entry.promise;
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
  // Always fetch at least one full `chunkDays` of history. TV's
  // UDF library accepts older-than-requested bars (it merges them
  // into its data store for future scrollback), so over-fetching
  // is a net win: a single `getBars` call returns enough context
  // that the user can typically scroll back without firing
  // another network round-trip. For resolutions where chunkDays
  // is large (daily=3650, weekly/monthly=9000) this often means
  // the entire symbol history arrives in one response.
  const minFromDate = addDays(effectiveTo, -(chunkDays - 1));
  if (fromDate.getTime() > minFromDate.getTime()) {
    fromDate = minFromDate;
  }

  const chunks = makeChunks(fromDate, effectiveTo, chunkDays);

  console.log(
    `[upstox-rest] fetchBarsUncached ${args.instrumentKey} res=${args.resolution} ` +
      `unit=${unit}/${num} ` +
      `tvFrom=${args.fromSec === undefined ? "—" : new Date(args.fromSec * 1000).toISOString()} ` +
      `tvTo=${args.toSec === undefined ? "—" : new Date(args.toSec * 1000).toISOString()} ` +
      `swFrom=${fromDate.toISOString()} swTo=${effectiveTo.toISOString()} ` +
      `chunks=${chunks.length} chunkDays=${chunkDays}`,
  );

  // Whether TV's range includes today (in IST/UTC), which is what
  // the intraday endpoint covers. We can't rely on `effectiveTo`
  // here — that's clamped to today's UTC midnight which is
  // always-in-the-past for IST-hours requests.
  const wantsIntraday =
    isIntradayUnit(unit) &&
    (args.toSec === undefined ||
      new Date(args.toSec * 1000).getTime() >= today.getTime());

  // TV's `subscribeBars` rejects bars older than its last bar, so
  // today's already-closed buckets MUST come via `getBars`. We hit
  // `/historical-candle/intraday/{unit}/{num}` at the chart's
  // requested resolution — Upstox returns today's bars natively
  // bucketed (no client-side bucketing). Strict in-flight dedup at
  // the chunk URL level still prevents concurrent identical fetches
  // from doubling up; sequential scrollbacks ask for OLDER ranges
  // so they typically don't include today and don't re-fetch
  // intraday. The hub's live-series state owns only the
  // in-progress bar from this point on.
  //
  // `makeChunks` walks from most-recent → oldest, so the LAST
  // entry in `chunks` is the oldest range we asked for. If that
  // chunk returns empty, the symbol simply has no data that far
  // back — flag it so the chart can stop the user scrolling back
  // forever.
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
  const intraPromise = wantsIntraday
    ? fetchCandlesPath(
        `/historical-candle/intraday/${encodedKey}/${unit}/${num}`,
      ).catch((err) => {
        console.warn("[upstox-rest] intraday fetch failed:", err);
        return [] as UpstoxBar[];
      })
    : Promise.resolve([] as UpstoxBar[]);
  const [histChunks, intraBars] = await Promise.all([histPromise, intraPromise]);

  // TV identifies daily / weekly / monthly bars by the UTC date of
  // their `time` field. Upstox's daily-and-above timestamps are
  // anchored to "00:00 IST" which `Date.parse` resolves to "18:30
  // UTC of the previous calendar day" — TV would plot every daily
  // bar one day earlier than its actual trading day, looking like
  // gaps / shifted candles. Re-anchor to 12:00 UTC of the IST
  // trading-day before merging so the keys in `merged` collapse
  // intraday + history correctly. Intraday (minutes / hours) is
  // untouched — TV expects UTC ms verbatim there.
  const needsTvNormalize = isDailyOrAbove(unit);
  const histBars = needsTvNormalize
    ? histChunks.map((c) => normalizeBarsForTv(c))
    : histChunks;
  const normIntraBars = needsTvNormalize
    ? normalizeBarsForTv(intraBars)
    : intraBars;

  const merged = new Map<number, UpstoxBar>();
  for (const chunk of histBars) {
    for (const bar of chunk) merged.set(bar.ts, bar);
  }
  // Intraday wins over history when they overlap on the same `ts`
  // (intraday is the fresher source for today's closed buckets).
  for (const bar of normIntraBars) merged.set(bar.ts, bar);
  const bars = Array.from(merged.values()).sort((a, b) => a.ts - b.ts);

  // End-of-data signal — only flip to `true` when we're confident
  // there's nothing older to fetch. A spurious `endOfData=true`
  // makes TV stop scrolling back for the chart's lifetime, even if
  // the empty response was caused by something benign:
  //
  //   • Today's intraday returned bars → symbol is active, history
  //     exists somewhere. Never claim end-of-data.
  //   • The oldest chunk we asked for was NARROW (e.g. TV's
  //     scrollback fires `from=Feb 19, to=Feb 20` — one day,
  //     happens to be a weekend → 0 bars). A narrow empty chunk
  //     tells us nothing about whether older data exists. Only
  //     trust the signal when the empty chunk's date range was
  //     wide enough that a real trading symbol couldn't plausibly
  //     have skipped every day (>= 14 calendar days catches the
  //     longest typical NSE holiday clusters with a margin).
  //
  // Without this guard, scrollback through any weekend or extended
  // market holiday silently terminates the chart's history fetch.
  const oldest = histChunks[histChunks.length - 1];
  const oldestRequest = chunks[chunks.length - 1];
  const oldestSpanDays =
    oldestRequest !== undefined
      ? (oldestRequest.to.getTime() - oldestRequest.from.getTime()) /
        86_400_000
      : 0;
  const MIN_END_OF_DATA_SPAN_DAYS = 14;
  const histEnd =
    chunks.length > 0 &&
    oldest !== undefined &&
    oldest.length === 0 &&
    oldestSpanDays >= MIN_END_OF_DATA_SPAN_DAYS;
  const endOfData =
    intraBars.length > 0
      ? false
      : chunks.length === 0
        ? true
        : histEnd;

  console.log(
    `[upstox-rest] fetchBarsUncached done ${args.instrumentKey} res=${args.resolution} ` +
      `histBars=${histChunks.reduce((s, c) => s + c.length, 0)} ` +
      `intraBars=${intraBars.length} merged=${bars.length} ` +
      `endOfData=${endOfData}`,
  );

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
  const bar = bars[0];
  if (bar === undefined) return null;
  // Normalize to 12:00 UTC of the IST trading day — see commentary
  // in `fetchBarsUncached` and `toTvDailyTs`. Live-series subscribers
  // / `LiveBucketBuilder` consumers all expect this normalized
  // anchor so their bucket keys match `getBars` output exactly.
  return { ...bar, ts: toTvDailyTs(bar.ts) };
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
        // Normalize past daily bars to TV's expected 12:00 UTC anchor.
        for (const b of past) out.push({ ...b, ts: toTvDailyTs(b.ts) });
      } catch (err) {
        console.warn("[upstox-rest] fetchDailyBarsForBucket past failed:", err);
      }
    }
    // `fetchTodayDailyBar` already returns a normalized bar.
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
 * In-flight + brief-settled dedup at the chunk URL level. Same
 * rationale as `fetchBars` above: TV refires identical `getBars`
 * within a few seconds (window resize / drawing-layer settle /
 * scroll-back re-issue), and each refire hits this layer with the
 * exact same `path`. A 4s settled window absorbs the repeats so
 * we don't hammer Upstox.
 */
const CHUNK_SETTLED_TTL_MS = 4000;
interface ChunkEntry {
  promise: Promise<UpstoxBar[]>;
  settledAt: number | null;
}
const chunkInflight = new Map<string, ChunkEntry>();

async function fetchCandlesPath(path: string): Promise<UpstoxBar[]> {
  const existing = chunkInflight.get(path);
  if (existing !== undefined) {
    const fresh =
      existing.settledAt === null ||
      Date.now() - existing.settledAt < CHUNK_SETTLED_TTL_MS;
    if (fresh) return existing.promise;
    chunkInflight.delete(path);
  }
  const entry: ChunkEntry = {
    promise: fetchCandlesPathUncached(path).finally(() => {
      const cur = chunkInflight.get(path);
      if (cur !== undefined) {
        cur.settledAt = Date.now();
        setTimeout(() => {
          const stale = chunkInflight.get(path);
          if (stale === cur) chunkInflight.delete(path);
        }, CHUNK_SETTLED_TTL_MS);
      }
    }),
    settledAt: null,
  };
  chunkInflight.set(path, entry);
  return entry.promise;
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

// ── Full market quote (UC / LC + previous close) ──────────────────────
//
// One-shot fetch from Upstox V2's `/market-quote/quotes`. Circuit limits
// are fixed for the trading day, so a long settled-TTL is correct — the
// widget asks once per symbol selection and gets a cached value back
// across rapid re-selects of the same key.
//
// Auth: requires the same Bearer token the WS feed uses. On 401/403 we
// return `null` rather than throwing — the widget already handles the
// "token expired" empty state separately, and a thrown error would
// pollute its console for users who simply haven't logged into Upstox.

export interface UpstoxMarketQuoteDetails {
  /** Upper circuit limit (price). */
  ucl: number;
  /** Lower circuit limit (price). */
  lcl: number;
  /** Previous-day close — the divisor for UC% / LC%. Mirrors `cp` on
   *  the WS depth snapshot; surfaced here so the widget can render
   *  circuit % even before the first WS depth frame lands. */
  prevClose: number;
}

const QUOTE_SETTLED_TTL_MS = 60 * 60 * 1000; // 1 hour — UC/LC static intraday.
interface QuoteEntry {
  promise: Promise<UpstoxMarketQuoteDetails | null>;
  settledAt: number | null;
}
const quoteInflight = new Map<string, QuoteEntry>();

export function fetchUpstoxMarketQuote(
  instrumentKey: string,
  accessToken: string,
): Promise<UpstoxMarketQuoteDetails | null> {
  const key = instrumentKey;
  const existing = quoteInflight.get(key);
  if (existing !== undefined) {
    const fresh =
      existing.settledAt === null ||
      Date.now() - existing.settledAt < QUOTE_SETTLED_TTL_MS;
    if (fresh) return existing.promise;
    quoteInflight.delete(key);
  }
  const entry: QuoteEntry = {
    promise: (async () => {
      try {
        return await fetchUpstoxMarketQuoteUncached(instrumentKey, accessToken);
      } finally {
        const cur = quoteInflight.get(key);
        if (cur !== undefined) {
          cur.settledAt = Date.now();
          setTimeout(() => {
            const stale = quoteInflight.get(key);
            if (stale === cur) quoteInflight.delete(key);
          }, QUOTE_SETTLED_TTL_MS);
        }
      }
    })(),
    settledAt: null,
  };
  quoteInflight.set(key, entry);
  return entry.promise;
}

async function fetchUpstoxMarketQuoteUncached(
  instrumentKey: string,
  accessToken: string,
): Promise<UpstoxMarketQuoteDetails | null> {
  const url =
    `${BASE_URL_V2}/market-quote/quotes` +
    `?instrument_key=${encodeURIComponent(instrumentKey)}`;
  await acquireToken();
  let resp: Response;
  try {
    resp = await fetch(url, {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch (err) {
    console.warn(`[upstox-rest] fetchUpstoxMarketQuote ${instrumentKey} network failed:`, err);
    return null;
  }
  if (resp.status === 401 || resp.status === 403) {
    console.warn(`[upstox-rest] fetchUpstoxMarketQuote ${instrumentKey} auth failed (${resp.status})`);
    return null;
  }
  if (!resp.ok) {
    const body = await resp.text().catch(() => "");
    console.warn(
      `[upstox-rest] fetchUpstoxMarketQuote ${instrumentKey} HTTP ${resp.status}: ${body.slice(0, 200)}`,
    );
    return null;
  }
  const data = (await resp.json().catch(() => null)) as {
    status?: string;
    data?: Record<string, unknown>;
  } | null;
  if (data === null || data.status !== "success" || data.data === undefined) {
    console.warn(`[upstox-rest] fetchUpstoxMarketQuote ${instrumentKey} non-success body`);
    return null;
  }
  // `data.data` is keyed by exchange symbol ("NSE_EQ:NHPC"), not by the
  // instrument key we sent in. There's only one entry — take its value.
  const firstKey = Object.keys(data.data)[0];
  if (firstKey === undefined) return null;
  const row = data.data[firstKey] as {
    upper_circuit_limit?: number;
    lower_circuit_limit?: number;
    ohlc?: { close?: number };
  };
  const ucl = typeof row.upper_circuit_limit === "number" ? row.upper_circuit_limit : 0;
  const lcl = typeof row.lower_circuit_limit === "number" ? row.lower_circuit_limit : 0;
  // `ohlc.close` on the full-quote response is the previous-day close.
  const prevClose = typeof row.ohlc?.close === "number" ? row.ohlc.close : 0;
  if (ucl <= 0 && lcl <= 0 && prevClose <= 0) {
    console.warn(`[upstox-rest] fetchUpstoxMarketQuote ${instrumentKey} returned empty values`);
    return null;
  }
  return { ucl, lcl, prevClose };
}

export type { UpstoxUnit };
