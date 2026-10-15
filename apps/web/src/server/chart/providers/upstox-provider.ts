/**
 * Upstox Upstream Market Data Provider (V3 API).
 * Implements historical and real-time candle data for Indian exchanges (NSE & BSE).
 * Integrates Upstox V3 historical and intraday APIs to merge completed past sessions
 * with the active trading session into a single, unified candle stream.
 * Converts intraday/daily data into arbitrary timeframes, including weekly and monthly candles.
 * Zero leakage of Upstox internals to common or outer layers.
 * Zero non-null assertions (!).
 */

import type { Env } from "../../env.js";
import {
  CURATED_INDEX_KEYS,
  loadInstrumentsFromR2,
} from "../../scanner/upstox-instrument-mapper.js";
import { getUpstoxToken } from "../../scanner/upstox-token.js";
import { UpstoxWsFeed } from "../../scanner/upstox-ws-feed.js";
import type { LtpcTick } from "../../scanner/feed-decoder.js";
import type {
  BarRange,
  ExchangeCalendarInfo,
  HolidayEntry,
  IUpstreamDataProvider,
  OHLCV,
  ParsedSymbol,
  SymbolDescriptor,
  UpstreamTick,
} from "./types.js";

const UPSTOX_V3_HISTORICAL_URL = "https://api.upstox.com/v3/historical-candle";
const UPSTOX_V3_INTRADAY_URL = "https://api.upstox.com/v3/historical-candle/intraday";
const UPSTOX_HOLIDAYS_URL = "https://api.upstox.com/v2/market/holidays";

const SUPPORTED_EXCHANGES = ["NSE", "BSE"] as const;

export interface UpstoxProviderOptions {
  env?: Env;
  token?: string;
}

export interface V3TimeframePlan {
  readonly kind: "intraday" | "daily" | "weekly" | "monthly";
  readonly v3Unit: "minutes" | "hours" | "days" | "weeks" | "months";
  readonly v3Interval: number;
  readonly aggregateIntervalMs?: number;
  readonly multiplier?: number;
}

export interface CandleCacheEntry {
  bars: OHLCV[];
  oldestDateStr: string;
  newestDateStr: string;
  genesisReached: boolean;
  lastLiveFetchMs: number;
  lastFetchMs: number;
}

// ─── Timeframe & Calendar Helper Utilities ───────────────────────────────────

/**
 * Normalizes an Upstox candle time string or ISO string into an epoch ms timestamp.
 * Daily, Weekly, and Monthly bars are strictly normalized to 00:00:00.000 UTC of the
 * calendar trading date (Date.UTC(y, m - 1, d)), ensuring perfect alignment with
 * Vela Charts and TradingView timescale standards, avoiding 18:30 UTC day-boundary offsets.
 */
export function normalizeUpstoxCandleTime(rawTime: string, isDailyOrAbove: boolean): number {
  if (isDailyOrAbove) {
    const datePart = rawTime.slice(0, 10);
    const parts = datePart.split("-").map(Number);
    const year = parts[0];
    const month = parts[1];
    const day = parts[2];
    if (year !== undefined && month !== undefined && day !== undefined && !isNaN(year) && !isNaN(month) && !isNaN(day)) {
      return Date.UTC(year, month - 1, day);
    }
  }
  return new Date(rawTime).getTime();
}

/**
 * Returns the epoch ms timestamp for Monday 00:00:00.000 UTC of the ISO calendar week containing timestampMs.
 */
export function getMondayOfIsoWeek(timestampMs: number): number {
  const d = new Date(timestampMs);
  const day = d.getUTCDay(); // 0 is Sun, 1 is Mon, ..., 6 is Sat
  const diff = d.getUTCDate() - day + (day === 0 ? -6 : 1);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), diff);
}

/**
 * Returns the epoch ms timestamp for the 1st of the month 00:00:00.000 UTC containing timestampMs.
 */
export function getFirstOfMonth(timestampMs: number): number {
  const d = new Date(timestampMs);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
}

/**
 * Formats a Date into YYYY-MM-DD in Asia/Kolkata (IST) timezone.
 */
export function formatIstDate(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/**
 * Returns Monday-to-Sunday ISO calendar week key for an epoch ms timestamp (e.g. "2026-W40").
 */
export function getIsoWeekKey(timestampMs: number): string {
  const d = new Date(timestampMs);
  const target = new Date(d.valueOf());
  const dayNr = (d.getUTCDay() + 6) % 7; // Monday = 0, Sunday = 6
  target.setUTCDate(target.getUTCDate() - dayNr + 3);
  const firstThursday = target.valueOf();
  target.setUTCMonth(0, 1);
  if (target.getUTCDay() !== 4) {
    target.setUTCMonth(0, 1 + ((4 - target.getUTCDay() + 7) % 7));
  }
  const weekNum = 1 + Math.ceil((firstThursday - target.valueOf()) / 604_800_000);
  return `${d.getUTCFullYear()}-W${String(weekNum).padStart(2, "0")}`;
}

/**
 * Returns absolute month key (year * 12 + monthIndex 0..11) for integer comparison.
 */
export function getMonthKey(timestampMs: number): number {
  const d = new Date(timestampMs);
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
}

/**
 * Returns the epoch ms timestamp representing the start of today (00:00:00 IST).
 */
export function getStartOfTodayIstMs(): number {
  const istDateStr = formatIstDate(new Date());
  return new Date(`${istDateStr}T00:00:00+05:30`).getTime();
}

/**
 * Offsets a YYYY-MM-DD IST date string by a given number of calendar days.
 */
export function stepDateBack(dateStr: string, daysBack: number): string {
  const d = new Date(dateStr);
  d.setUTCDate(d.getUTCDate() - daysBack);
  return formatIstDate(d);
}

/**
 * Calculates a lookback fromDate string in IST based on timeframe plan and target limit.
 * Accounts for weekends, Indian market holidays, and non-trading periods so that
 * enough trading sessions are fetched to satisfy targetLimit.
 */
export function calculateLookbackDate(
  toDateStr: string,
  plan: V3TimeframePlan,
  targetLimit: number,
): string {
  const to = new Date(toDateStr);
  const limit = Math.max(targetLimit, 1);
  let daysBack = 7;

  switch (plan.kind) {
    case "intraday": {
      const intervalMinutes =
        plan.aggregateIntervalMs && plan.aggregateIntervalMs > 0
          ? Math.max(1, Math.floor(plan.aggregateIntervalMs / 60_000))
          : plan.v3Unit === "hours"
            ? plan.v3Interval * 60
            : plan.v3Interval;

      // Indian market session: 09:15 to 15:30 = 375 minutes
      const barsPerTradingDay = Math.max(1, Math.floor(375 / intervalMinutes));
      const tradingDaysNeeded = Math.ceil(limit / barsPerTradingDay);
      // Weekend multiplier (1.55) + 7 days safety buffer for market holidays.
      // Up to 365 calendar days to ensure large limits (e.g. 500 hourly bars) are fully satisfied.
      daysBack = Math.min(Math.max(7, Math.ceil(tradingDaysNeeded * 1.55) + 7), 365);
      break;
    }

    case "daily": {
      // ~245 trading sessions per 365 calendar days (~1.55 multiplier) + 30 days buffer.
      // Cap at 3650 calendar days (10 years) which is the Upstox single-query maximum.
      daysBack = Math.min(Math.max(365, Math.ceil(limit * 1.6) + 30), 3650);
      break;
    }

    case "weekly": {
      // 1 candle per 7 days + 60 days buffer
      daysBack = Math.min(Math.max(365 * 3, Math.ceil(limit * 7.5) + 60), 3650);
      break;
    }

    case "monthly": {
      // 1 candle per ~30.5 days + 90 days buffer
      daysBack = Math.min(Math.max(365 * 5, Math.ceil(limit * 32) + 90), 3650);
      break;
    }
  }

  to.setUTCDate(to.getUTCDate() - daysBack);
  return formatIstDate(to);
}

/**
 * Merges historical and intraday candles, deduplicating overlapping timestamps.
 * Intraday bar takes precedence when timestamps collide.
 * Result is sorted ascending by time.
 */
export function mergeCandles(
  historical: ReadonlyArray<OHLCV>,
  intraday: ReadonlyArray<OHLCV>,
): OHLCV[] {
  const map = new Map<number, OHLCV>();
  for (const bar of historical) {
    map.set(bar.time, { ...bar });
  }
  for (const bar of intraday) {
    map.set(bar.time, { ...bar });
  }
  const merged = Array.from(map.values());
  merged.sort((a, b) => a.time - b.time);
  return merged;
}

/**
 * Aggregates chronological daily bars (including today's live session) into
 * standard ISO Weekly candles (Monday to Sunday).
 */
export function aggregateDailyToWeekly(dailyBars: ReadonlyArray<OHLCV>): OHLCV[] {
  if (dailyBars.length === 0) return [];
  const weekly: OHLCV[] = [];
  let curWeek: OHLCV | null = null;
  let curWeekKey = "";

  for (const bar of dailyBars) {
    const wKey = getIsoWeekKey(bar.time);
    if (curWeek === null || curWeekKey !== wKey) {
      if (curWeek !== null) weekly.push(curWeek);
      curWeek = { ...bar, time: getMondayOfIsoWeek(bar.time) };
      curWeekKey = wKey;
    } else {
      if (bar.high > curWeek.high) curWeek.high = bar.high;
      if (bar.low < curWeek.low) curWeek.low = bar.low;
      curWeek.close = bar.close;
      curWeek.volume += bar.volume;
    }
  }
  if (curWeek !== null) weekly.push(curWeek);
  return weekly;
}

/**
 * Aggregates chronological daily bars (including today's live session) into
 * standard Calendar Monthly candles (1st of month to month end).
 */
export function aggregateDailyToMonthly(dailyBars: ReadonlyArray<OHLCV>): OHLCV[] {
  if (dailyBars.length === 0) return [];
  const monthly: OHLCV[] = [];
  let curMonth: OHLCV | null = null;
  let curMonthKey = -1;

  for (const bar of dailyBars) {
    const mKey = getMonthKey(bar.time);
    if (curMonth === null || curMonthKey !== mKey) {
      if (curMonth !== null) monthly.push(curMonth);
      curMonth = { ...bar, time: getFirstOfMonth(bar.time) };
      curMonthKey = mKey;
    } else {
      if (bar.high > curMonth.high) curMonth.high = bar.high;
      if (bar.low < curMonth.low) curMonth.low = bar.low;
      curMonth.close = bar.close;
      curMonth.volume += bar.volume;
    }
  }
  if (curMonth !== null) monthly.push(curMonth);
  return monthly;
}

/**
 * Aggregates bars into arbitrary custom millisecond intervals (e.g. 7m, 45m, 2h).
 */
export function aggregateToCustomInterval(
  bars: ReadonlyArray<OHLCV>,
  intervalMs: number,
): OHLCV[] {
  if (bars.length === 0 || intervalMs <= 0) return Array.from(bars);
  const result: OHLCV[] = [];
  let cur: OHLCV | null = null;

  for (const b of bars) {
    const bucketTime = Math.floor(b.time / intervalMs) * intervalMs;
    if (!cur || cur.time !== bucketTime) {
      if (cur) result.push(cur);
      cur = {
        time: bucketTime,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
      };
    } else {
      if (b.high > cur.high) cur.high = b.high;
      if (b.low < cur.low) cur.low = b.low;
      cur.close = b.close;
      cur.volume += b.volume;
    }
  }

  if (cur) result.push(cur);
  return result;
}

/**
 * Resolves any incoming arbitrary timeframe into an Upstox V3 execution plan.
 * Unlocks unlimited timeframes (1m, 3m, 7m, 15m, 45m, 1h, 2h, 4h, 1D, 2D, 1W, 2W, 1M, 3M).
 */
export function resolveV3TimeframePlan(timeframe: string): V3TimeframePlan {
  const trimmed = (timeframe || "").trim();

  // Monthly: "1M", "M", "3M"
  if (trimmed === "1M" || trimmed === "M" || trimmed.toUpperCase() === "1MONTH") {
    return { kind: "monthly", v3Unit: "months", v3Interval: 1 };
  }
  if (trimmed.endsWith("M") && !trimmed.endsWith("m")) {
    const multiplier = parseInt(trimmed.slice(0, -1), 10) || 1;
    return { kind: "monthly", v3Unit: "months", v3Interval: 1, multiplier };
  }

  const clean = trimmed.toLowerCase();

  // Weekly: "1W", "W", "2W"
  if (clean === "1w" || clean === "w") {
    return { kind: "weekly", v3Unit: "weeks", v3Interval: 1 };
  }
  if (clean.endsWith("w")) {
    const multiplier = parseInt(clean.slice(0, -1), 10) || 1;
    return { kind: "weekly", v3Unit: "weeks", v3Interval: 1, multiplier };
  }

  // Daily: "1D", "D", "2D", "3D"
  if (clean === "1d" || clean === "d") {
    return { kind: "daily", v3Unit: "days", v3Interval: 1 };
  }
  if (clean.endsWith("d")) {
    const days = parseInt(clean.slice(0, -1), 10) || 1;
    return {
      kind: "daily",
      v3Unit: "days",
      v3Interval: 1,
      aggregateIntervalMs: days * 86_400_000,
    };
  }

  // Hours: "1h", "2h", "4h"
  if (clean.endsWith("h")) {
    const hours = parseInt(clean.slice(0, -1), 10) || 1;
    if (hours <= 5) {
      return { kind: "intraday", v3Unit: "hours", v3Interval: hours };
    }
    return {
      kind: "intraday",
      v3Unit: "hours",
      v3Interval: 1,
      aggregateIntervalMs: hours * 3_600_000,
    };
  }

  // Minutes: "1m", "5m", "15m", "7m", or pure numbers like "1", "5", "60", "240"
  let minutes = 1;
  if (clean.endsWith("m")) {
    minutes = parseInt(clean.slice(0, -1), 10) || 1;
  } else {
    const num = parseInt(clean, 10);
    if (!isNaN(num) && num > 0) {
      minutes = num;
    }
  }

  // If minutes is 60 or 120, map to hours
  if (minutes === 60) {
    return { kind: "intraday", v3Unit: "hours", v3Interval: 1 };
  }
  if (minutes === 120) {
    return { kind: "intraday", v3Unit: "hours", v3Interval: 2 };
  }

  // Upstox V3 supports minutes 1..300 natively!
  if (minutes >= 1 && minutes <= 300) {
    return { kind: "intraday", v3Unit: "minutes", v3Interval: minutes };
  }

  // Larger custom minute interval: fetch at 1m and aggregate
  return {
    kind: "intraday",
    v3Unit: "minutes",
    v3Interval: 1,
    aggregateIntervalMs: minutes * 60_000,
  };
}

// ─── UpstoxDataProvider Class ────────────────────────────────────────────────

export class UpstoxDataProvider implements IUpstreamDataProvider {
  readonly id = "upstox";
  readonly supportedExchanges = SUPPORTED_EXCHANGES;

  private env?: Env;
  private token: string | null = null;
  private wsFeed: UpstoxWsFeed | null = null;

  /** Map standard raw ticker (e.g. "NSE:RELIANCE") -> Upstox instrument key ("NSE_EQ|INE002A01018") */
  private readonly symbolToKey = new Map<string, string>();
  /** Map Upstox instrument key -> standard raw ticker */
  private readonly keyToSymbol = new Map<string, string>();
  /** Active subscriptions: instrumentKey -> Set of tick callbacks */
  private readonly activeSubscribers = new Map<string, Set<(tick: UpstreamTick) => void>>();

  /** In-memory candle cache: cacheKey (e.g. `${encodedKey}:${unit}:${interval}`) -> CandleCacheEntry */
  private readonly candleCache = new Map<string, CandleCacheEntry>();

  /** Map of in-flight fetch keys -> active Promise to coalesce concurrent identical requests */
  private readonly inFlightFetches = new Map<string, Promise<void>>();

  /** Cooldown timestamp (ms) when Upstox returns HTTP 429 rate limit */
  private rateLimitedUntil = 0;

  private isHydrated = false;
  private hydratePromise: Promise<void> | null = null;

  /**
   * Resets the in-memory candle cache. Useful for test isolation or manual invalidation.
   */
  clearCache(): void {
    this.candleCache.clear();
    this.inFlightFetches.clear();
  }

  constructor(opts?: UpstoxProviderOptions) {
    if (opts?.env) this.env = opts.env;
    if (opts?.token) this.token = opts.token;
  }

  supports(symbol: ParsedSymbol): boolean {
    const exch = symbol.exchange.toUpperCase();
    return exch === "NSE" || exch === "BSE";
  }

  async init(env?: unknown): Promise<void> {
    if (env) {
      this.env = env as Env;
    }

    if (!this.token && this.env) {
      this.token = await getUpstoxToken(this.env);
    }

    await this.ensureHydrated();
    this.ensureWsFeed();
  }

  async ensureHydrated(): Promise<void> {
    if (this.isHydrated) return;
    if (this.hydratePromise) return this.hydratePromise;

    this.hydratePromise = (async () => {
      try {
        // 1. Curated indices
        for (const [sym, key] of Object.entries(CURATED_INDEX_KEYS)) {
          this.symbolToKey.set(sym, key);
          this.keyToSymbol.set(key, sym);
        }

        // 2. Hydrate from R2 scanner instruments mapping
        if (this.env?.SYMBOLS_BUCKET) {
          const mapping = await loadInstrumentsFromR2(this.env.SYMBOLS_BUCKET, "india");
          if (mapping) {
            for (const [sym, key] of Object.entries(mapping)) {
              if (sym && key) {
                this.symbolToKey.set(sym, key);
                this.keyToSymbol.set(key, sym);
              }
            }
          }
        }

        this.isHydrated = true;
      } catch (err) {
        console.warn("[UpstoxDataProvider] Failed to hydrate instruments mapping:", err);
      } finally {
        this.hydratePromise = null;
      }
    })();

    return this.hydratePromise;
  }

  resolveInstrumentKey(symbol: ParsedSymbol): string | null {
    const direct = this.symbolToKey.get(symbol.raw);
    if (direct) return direct;

    const upperSym = symbol.ticker.toUpperCase();
    if (symbol.exchange === "NSE" && CURATED_INDEX_KEYS[`NSE:${upperSym}`]) {
      return CURATED_INDEX_KEYS[`NSE:${upperSym}`] || null;
    }
    if (symbol.exchange === "BSE" && CURATED_INDEX_KEYS[`BSE:${upperSym}`]) {
      return CURATED_INDEX_KEYS[`BSE:${upperSym}`] || null;
    }

    return null;
  }

  async listSymbols(): Promise<SymbolDescriptor[]> {
    await this.ensureHydrated();
    const result: SymbolDescriptor[] = [];

    for (const [ticker, key] of this.symbolToKey.entries()) {
      const parts = ticker.split(":");
      const exchange = parts[0] || "NSE";
      const name = parts[1] || ticker;
      const isIndex = key.includes("_INDEX");

      result.push({
        ticker,
        name,
        description: isIndex ? `${name} Index` : name,
        exchange,
        type: isIndex ? "index" : "equity",
        pricescale: 100,
        minmov: 5,
        currency: "INR",
        prefix: exchange,
      });
    }

    return result;
  }

  async getCalendar(_range?: { from?: number; to?: number }): Promise<ExchangeCalendarInfo[]> {
    let holidays: HolidayEntry[] = [];
    try {
      const resp = await fetch(UPSTOX_HOLIDAYS_URL, {
        headers: { Accept: "application/json" },
      });
      if (resp.ok) {
        const body = (await resp.json()) as { status: string; data?: any[] };
        if (Array.isArray(body?.data)) {
          holidays = body.data.map((item) => ({
            date: item.date,
            description: item.description || "Market Holiday",
            holidayType: item.holiday_type || "TRADING_HOLIDAY",
          }));
        }
      }
    } catch (err) {
      console.warn("[UpstoxDataProvider] Failed to fetch market holidays:", err);
    }

    const nseCalendar: ExchangeCalendarInfo = {
      exchange: "NSE",
      timezone: "Asia/Kolkata",
      isOpen: this.isMarketOpenNow("Asia/Kolkata", 9, 15, 15, 30),
      session: { openHour: 9, openMinute: 15, closeHour: 15, closeMinute: 30 },
      holidays,
    };

    const bseCalendar: ExchangeCalendarInfo = {
      exchange: "BSE",
      timezone: "Asia/Kolkata",
      isOpen: this.isMarketOpenNow("Asia/Kolkata", 9, 15, 15, 30),
      session: { openHour: 9, openMinute: 15, closeHour: 15, closeMinute: 30 },
      holidays,
    };

    return [nseCalendar, bseCalendar];
  }

  /**
   * Fetches and merges historical and current intraday candles using Upstox V3 APIs.
   * Handles arbitrary timeframes, converting daily data into weekly and monthly candles.
   * Caches full multi-day and multi-year series in memory to eliminate rate limits.
   * Pre-fetches at least the maximum capacity of 1 Upstox request (25 days for intraday,
   * 1,000+ days for daily) so that small chart slice requests (5-10 candles) are served
   * directly from in-memory cache without hitting Upstox API limits.
   * Coalesces concurrent in-flight requests and bridges holiday/weekend gaps.
   */
  async getBars(symbol: ParsedSymbol, timeframe: string, range: BarRange): Promise<OHLCV[]> {
    await this.ensureHydrated();
    const instrumentKey = this.resolveInstrumentKey(symbol);
    if (!instrumentKey) {
      throw new Error(`[UpstoxDataProvider] Unknown instrument key for symbol: ${symbol.raw}`);
    }

    const plan = resolveV3TimeframePlan(timeframe);
    const rangeTo = range.to;
    const rangeFrom = range.from;
    const targetLimit = range.limit && range.limit > 0 ? range.limit : 500;
    const startOfTodayMs = getStartOfTodayIstMs();
    // Only query live intraday / live today bar if rangeTo is unset or >= start of today IST
    const isLiveQuery = rangeTo == null || rangeTo >= startOfTodayMs;

    const toDate = rangeTo != null ? formatIstDate(new Date(rangeTo)) : formatIstDate(new Date());
    const encodedKey = encodeURIComponent(instrumentKey);

    // Determine the base cache series key and unit/interval.
    // Daily, weekly, and monthly all share the same daily base cache ("days:1").
    const isDailyBase = plan.kind === "daily" || plan.kind === "weekly" || plan.kind === "monthly";
    const cacheUnit = isDailyBase ? "days" : plan.v3Unit;
    const cacheInterval = isDailyBase ? 1 : plan.v3Interval;
    const cacheKey = `${encodedKey}:${cacheUnit}:${cacheInterval}`;

    // Overfetch window: at least 1 full Upstox request capacity
    // - Intraday: at least 25 calendar days (Upstox single-query maximum)
    // - Daily: at least 1,000 calendar days (~3 years)
    const minLookbackDays = isDailyBase ? 1000 : 25;
    let fromDate: string;
    if (rangeFrom != null) {
      const diffDays = Math.ceil((new Date(toDate).getTime() - new Date(rangeFrom).getTime()) / 86_400_000);
      const lookbackDays = Math.max(minLookbackDays, diffDays);
      fromDate = stepDateBack(toDate, lookbackDays);
    } else {
      const calcFrom = calculateLookbackDate(toDate, plan, targetLimit);
      const calcDays = Math.ceil((new Date(toDate).getTime() - new Date(calcFrom).getTime()) / 86_400_000);
      const lookbackDays = Math.max(minLookbackDays, calcDays);
      fromDate = stepDateBack(toDate, lookbackDays);
    }

    // Calculate effective base limit needed for weekly, monthly, and aggregated timeframes
    const effectiveBaseLimit = plan.kind === "weekly"
      ? targetLimit * 6
      : plan.kind === "monthly"
        ? targetLimit * 25
        : (plan.multiplier && plan.multiplier > 1 ? targetLimit * plan.multiplier : targetLimit);

    // Check if cache can already satisfy the request without network calls
    let entry = this.candleCache.get(cacheKey);
    const canServeFromCache = entry && this.isCacheSufficient(
      entry,
      rangeFrom,
      rangeTo,
      range.limit != null ? effectiveBaseLimit : undefined,
      isLiveQuery,
    );

    if (!canServeFromCache) {
      let fetchTo = toDate;
      let fetchFrom = fromDate;

      // If cache exists and we need older history before cache's oldest candle:
      if (entry && entry.bars.length > 0 && rangeTo != null) {
        const firstBarTime = entry.bars[0]?.time ?? 0;
        if (rangeTo <= firstBarTime) {
          fetchTo = formatIstDate(new Date(rangeTo));
          fetchFrom = stepDateBack(fetchTo, minLookbackDays);
        }
      }

      await this.ensureDataFetchedAndCached(
        encodedKey,
        cacheKey,
        cacheUnit,
        cacheInterval,
        fetchTo,
        fetchFrom,
        effectiveBaseLimit,
        isLiveQuery,
        isDailyBase,
      );

      entry = this.candleCache.get(cacheKey);
    }

    // Slice bars from cache
    let bars = entry ? entry.bars : [];
    if (rangeTo != null) {
      bars = bars.filter((b) => b.time <= rangeTo);
    }

    // Gap bridging: If query lands on a holiday/weekend gap and yielded zero candles older than rangeTo, extend lookback
    const needsGapBridge = rangeTo != null
      ? bars.filter((b) => b.time < rangeTo).length === 0
      : bars.length === 0;

    if (needsGapBridge && !entry?.genesisReached) {
      const bridgeDays = isDailyBase ? Math.max(90, Math.ceil(targetLimit * 1.6)) : 14;
      const oldestBar = entry?.bars[0];
      const bridgeTo = oldestBar ? formatIstDate(new Date(oldestBar.time)) : toDate;
      const bridgeFrom = stepDateBack(bridgeTo, bridgeDays);

      await this.ensureDataFetchedAndCached(
        encodedKey,
        cacheKey,
        cacheUnit,
        cacheInterval,
        bridgeTo,
        bridgeFrom,
        effectiveBaseLimit,
        false,
        isDailyBase,
      );

      entry = this.candleCache.get(cacheKey);
      bars = entry ? entry.bars : [];
      if (rangeTo != null) {
        bars = bars.filter((b) => b.time <= rangeTo);
      }
    }

    // ── Ensure the limit is filled up ───────────────────────────────────────
    // If an explicit limit is requested and fewer bars than effectiveBaseLimit are available,
    // actively fetch older chunks backwards until the requested limit is filled up or genesis is reached.
    if (range.limit != null && rangeFrom == null && bars.length < effectiveBaseLimit) {
      let fillAttempts = 0;
      while (
        bars.length < effectiveBaseLimit &&
        entry &&
        !entry.genesisReached &&
        fillAttempts < 10 &&
        Date.now() >= this.rateLimitedUntil
      ) {
        fillAttempts++;
        const prevCount = entry.bars.length;
        const oldestTime = entry.bars[0]?.time;
        if (oldestTime === undefined) break;
        const fetchTo = formatIstDate(new Date(oldestTime));
        const fetchFrom = stepDateBack(fetchTo, minLookbackDays);

        await this.ensureDataFetchedAndCached(
          encodedKey,
          cacheKey,
          cacheUnit,
          cacheInterval,
          fetchTo,
          fetchFrom,
          effectiveBaseLimit,
          false,
          isDailyBase,
        );

        entry = this.candleCache.get(cacheKey);
        if (!entry || entry.bars.length <= prevCount) {
          break;
        }

        bars = entry.bars;
        if (rangeTo != null) {
          bars = bars.filter((b) => b.time <= rangeTo);
        }
      }
    } else if (rangeFrom != null && entry && !entry.genesisReached) {
      let fillAttempts = 0;
      while (
        (entry.bars[0]?.time ?? Infinity) > rangeFrom &&
        !entry.genesisReached &&
        fillAttempts < 10 &&
        Date.now() >= this.rateLimitedUntil
      ) {
        fillAttempts++;
        const prevCount = entry.bars.length;
        const oldestTime = entry.bars[0]?.time;
        if (oldestTime === undefined) break;
        const fetchTo = formatIstDate(new Date(oldestTime));
        const fetchFrom = stepDateBack(fetchTo, minLookbackDays);

        await this.ensureDataFetchedAndCached(
          encodedKey,
          cacheKey,
          cacheUnit,
          cacheInterval,
          fetchTo,
          fetchFrom,
          effectiveBaseLimit,
          false,
          isDailyBase,
        );

        entry = this.candleCache.get(cacheKey);
        if (!entry || entry.bars.length <= prevCount) {
          break;
        }
      }
      bars = entry ? entry.bars : [];
      if (rangeTo != null) {
        bars = bars.filter((b) => b.time <= rangeTo);
      }
    }

    // Apply lower bound filter (rangeFrom) if requested
    if (rangeFrom != null) {
      bars = bars.filter((b) => b.time >= rangeFrom);
    }

    // ── Timeframe-specific Aggregations ──────────────────────────────────────
    if (plan.kind === "weekly") {
      let weekly = aggregateDailyToWeekly(bars);
      if (plan.multiplier && plan.multiplier > 1) {
        weekly = this.groupMultiCandles(weekly, plan.multiplier);
      }
      return this.applyLimit(weekly, targetLimit);
    }

    if (plan.kind === "monthly") {
      let monthly = aggregateDailyToMonthly(bars);
      if (plan.multiplier && plan.multiplier > 1) {
        monthly = this.groupMultiCandles(monthly, plan.multiplier);
      }
      return this.applyLimit(monthly, targetLimit);
    }

    if (plan.aggregateIntervalMs && plan.aggregateIntervalMs > 0) {
      bars = aggregateToCustomInterval(bars, plan.aggregateIntervalMs);
    }

    return this.applyLimit(bars, targetLimit);
  }

  private isCacheSufficient(
    entry: CandleCacheEntry,
    rangeFrom: number | undefined,
    rangeTo: number | undefined,
    effectiveTargetLimit: number | undefined,
    isLiveQuery: boolean,
  ): boolean {
    if (entry.bars.length === 0) return false;

    // If live query, ensure live data is fresh (< 3000ms old)
    if (isLiveQuery && Date.now() - entry.lastLiveFetchMs > 3000) {
      return false;
    }

    // Right-edge check: if rangeTo is specified, must be <= newest bar time or newest date
    if (rangeTo != null && !isLiveQuery) {
      const lastBar = entry.bars[entry.bars.length - 1];
      if (lastBar && rangeTo > lastBar.time + 86_400_000) {
        return false;
      }
    }

    // Left-edge check:
    const firstBar = entry.bars[0];
    if (!firstBar) return false;

    if (rangeFrom != null) {
      if (rangeFrom < firstBar.time && !entry.genesisReached) {
        return false;
      }
    } else if (effectiveTargetLimit != null) {
      const count = rangeTo != null
        ? entry.bars.filter((b) => b.time <= rangeTo).length
        : entry.bars.length;

      if (count < effectiveTargetLimit && !entry.genesisReached) {
        return false;
      }
    }

    return true;
  }

  private async ensureDataFetchedAndCached(
    encodedKey: string,
    cacheKey: string,
    unit: string,
    interval: number,
    toDate: string,
    fromDate: string,
    targetLimit: number,
    isLiveQuery: boolean,
    isDailyBase: boolean,
  ): Promise<void> {
    const inFlightKey = `${cacheKey}:${toDate}:${fromDate}:${isLiveQuery}`;
    const active = this.inFlightFetches.get(inFlightKey);
    if (active) {
      await active;
      return;
    }

    const fetchPromise = (async () => {
      try {
        if (Date.now() < this.rateLimitedUntil) {
          console.warn("[UpstoxDataProvider] Skipping Upstox fetch during rate limit cooldown.");
          return;
        }

        const isDailyOrAbove = unit === "days" || unit === "weeks" || unit === "months";
        const [histResult, liveCandles] = await Promise.all([
          this.fetchV3HistoricalCandles(encodedKey, unit, interval, toDate, fromDate, targetLimit),
          isLiveQuery
            ? (isDailyBase
                ? this.fetchTodayDailyBar(encodedKey).then((b) => (b ? [b] : [])).catch(() => [])
                : this.fetchV3IntradayCandles(encodedKey, unit, interval, false).catch(() => []))
            : Promise.resolve([]),
        ]);

        let entry = this.candleCache.get(cacheKey);
        if (!entry) {
          entry = {
            bars: [],
            oldestDateStr: fromDate,
            newestDateStr: toDate,
            genesisReached: false,
            lastLiveFetchMs: isLiveQuery ? Date.now() : 0,
            lastFetchMs: Date.now(),
          };
          this.candleCache.set(cacheKey, entry);
        }

        entry.lastFetchMs = Date.now();
        if (isLiveQuery) {
          entry.lastLiveFetchMs = Date.now();
        }

        if (histResult.provenGenesis) {
          entry.genesisReached = true;
        }

        const combined = mergeCandles(entry.bars, mergeCandles(histResult.candles, liveCandles));
        entry.bars = combined;

        if (entry.bars.length > 0) {
          const oldestBar = entry.bars[0];
          if (oldestBar) {
            entry.oldestDateStr = formatIstDate(new Date(oldestBar.time));
          }
          const newestBar = entry.bars[entry.bars.length - 1];
          if (newestBar) {
            entry.newestDateStr = formatIstDate(new Date(newestBar.time));
          }
        }

        if (entry.bars.length > 50_000) {
          entry.bars = entry.bars.slice(-50_000);
        }
      } catch (err) {
        console.warn(`[UpstoxDataProvider] ensureDataFetchedAndCached error for ${cacheKey}:`, err);
      } finally {
        this.inFlightFetches.delete(inFlightKey);
      }
    })();

    this.inFlightFetches.set(inFlightKey, fetchPromise);
    await fetchPromise;
  }

  // ── Upstox V3 API Fetchers ─────────────────────────────────────────────────

  /**
   * Fetches historical multi-day candles from Upstox V3.
   * Automatically slices requests spanning more than 25 calendar days for intraday
   * (to prevent Upstox UDAPI1148: Invalid date range error) and multi-year spans for daily.
   * GET /v3/historical-candle/{instrument_key}/{unit}/{interval}/{to_date}/{from_date}
   */
  private async fetchV3HistoricalCandles(
    encodedKey: string,
    unit: string,
    interval: number,
    toDate: string,
    fromDate: string,
    targetLimit?: number,
  ): Promise<{ candles: OHLCV[]; provenGenesis: boolean }> {
    let effectiveTo = toDate;
    let effectiveFrom = fromDate;

    // Upstox requires to_date >= from_date
    if (effectiveTo < effectiveFrom) {
      const tmp = effectiveTo;
      effectiveTo = effectiveFrom;
      effectiveFrom = tmp;
    }

    const isIntraday = unit === "minutes" || unit === "hours";
    const isDailyOrAbove = unit === "days" || unit === "weeks" || unit === "months";
    const maxSpanDays = isIntraday ? 25 : 2500;
    const maxSlices = isIntraday ? 12 : 5;

    const toDateObj = new Date(effectiveTo);
    const fromDateObj = new Date(effectiveFrom);
    const diffDays = Math.ceil((toDateObj.getTime() - fromDateObj.getTime()) / 86_400_000);

    if (diffDays <= maxSpanDays) {
      const slice = await this.fetchV3HistoricalSingleSlice(
        encodedKey,
        unit,
        interval,
        effectiveTo,
        effectiveFrom,
        isDailyOrAbove,
      );
      return {
        candles: slice.candles,
        provenGenesis: slice.emptySuccess && diffDays >= (isIntraday ? 25 : 90),
      };
    }

    // Chunk backwards from effectiveTo to effectiveFrom in slices of maxSpanDays
    const allCandlesMap = new Map<number, OHLCV>();
    let sliceTo = new Date(toDateObj);
    let sliceCount = 0;
    let provenGenesis = false;

    while (sliceTo.getTime() >= fromDateObj.getTime() && sliceCount < maxSlices) {
      sliceCount++;
      const sliceFrom = new Date(sliceTo);
      sliceFrom.setUTCDate(sliceFrom.getUTCDate() - maxSpanDays);
      if (sliceFrom.getTime() < fromDateObj.getTime()) {
        sliceFrom.setTime(fromDateObj.getTime());
      }

      const sliceToStr = formatIstDate(sliceTo);
      const sliceFromStr = formatIstDate(sliceFrom);

      const sliceResult = await this.fetchV3HistoricalSingleSlice(
        encodedKey,
        unit,
        interval,
        sliceToStr,
        sliceFromStr,
        isDailyOrAbove,
      );

      // If Upstox returned rate-limit or HTTP error, stop chunking without marking genesis
      if (!sliceResult.ok) {
        break;
      }

      // If Upstox returned an empty success slice over a full slice span, mark proven genesis
      if (sliceResult.emptySuccess) {
        provenGenesis = true;
        break;
      }

      for (const bar of sliceResult.candles) {
        allCandlesMap.set(bar.time, bar);
      }

      // If target limit is already met, stop further chunking
      if (typeof targetLimit === "number" && targetLimit > 0 && allCandlesMap.size >= targetLimit) {
        break;
      }

      // Step backwards for next slice
      sliceTo.setUTCDate(sliceTo.getUTCDate() - maxSpanDays - 1);
    }

    const merged = Array.from(allCandlesMap.values());
    merged.sort((a, b) => a.time - b.time);
    return { candles: merged, provenGenesis };
  }

  /**
   * Fetches a single bounded slice of historical candles from Upstox V3.
   */
  private async fetchV3HistoricalSingleSlice(
    encodedKey: string,
    unit: string,
    interval: number,
    toDate: string,
    fromDate: string,
    isDailyOrAbove = false,
  ): Promise<{ candles: OHLCV[]; ok: boolean; status: number; emptySuccess: boolean }> {
    const url = `${UPSTOX_V3_HISTORICAL_URL}/${encodedKey}/${unit}/${interval}/${toDate}/${fromDate}`;
    const headers: Record<string, string> = { Accept: "application/json" };
    if (this.token) {
      headers["Authorization"] = `Bearer ${this.token}`;
    }

    const resp = await fetch(url, { headers });
    if (!resp.ok) {
      if (resp.status === 429) {
        this.rateLimitedUntil = Date.now() + 15_000;
        console.warn(`[UpstoxDataProvider] Historical V3 fetch rate-limited (HTTP 429). Cooldown for 15s.`);
      }
      const errText = await resp.text().catch(() => "");
      console.warn(`[UpstoxDataProvider] Historical V3 fetch failed HTTP ${resp.status} (${url}): ${errText}`);
      return { candles: [], ok: false, status: resp.status, emptySuccess: false };
    }

    const json = (await resp.json()) as {
      status?: string;
      data?: { candles?: Array<[string, number, number, number, number, number, number]> };
    };

    const rawCandles = json.data?.candles;
    const candles = this.parseV3Candles(rawCandles, isDailyOrAbove);
    const emptySuccess = Array.isArray(rawCandles) && rawCandles.length === 0 && json.status === "success";

    return { candles, ok: true, status: resp.status, emptySuccess };
  }

  /**
   * Fetches active trading session intraday candles from Upstox V3.
   * GET /v3/historical-candle/intraday/{instrument_key}/{unit}/{interval}
   */
  private async fetchV3IntradayCandles(
    encodedKey: string,
    unit: string,
    interval: number,
    isDailyOrAbove = false,
  ): Promise<OHLCV[]> {
    const url = `${UPSTOX_V3_INTRADAY_URL}/${encodedKey}/${unit}/${interval}`;
    const headers: Record<string, string> = { Accept: "application/json" };
    if (this.token) {
      headers["Authorization"] = `Bearer ${this.token}`;
    }

    const resp = await fetch(url, { headers });
    if (!resp.ok) {
      if (resp.status === 429) {
        this.rateLimitedUntil = Date.now() + 15_000;
        console.warn(`[UpstoxDataProvider] Intraday V3 fetch rate-limited (HTTP 429). Cooldown for 15s.`);
      }
      return [];
    }

    const json = (await resp.json()) as {
      status?: string;
      data?: { candles?: Array<[string, number, number, number, number, number, number]> };
    };

    return this.parseV3Candles(json.data?.candles, isDailyOrAbove);
  }

  /**
   * Fetches or constructs today's live daily candle.
   * Tries intraday days/1 first; falls back to aggregating intraday minutes/1 into a daily candle.
   * Ensures the resulting daily bar's timestamp is normalized to 00:00:00.000 UTC of that session.
   */
  private async fetchTodayDailyBar(encodedKey: string): Promise<OHLCV | null> {
    // 1. Try intraday days/1
    const dayBars = await this.fetchV3IntradayCandles(encodedKey, "days", 1, true);
    if (dayBars.length > 0) {
      const last = dayBars[dayBars.length - 1];
      if (last) {
        return last;
      }
    }

    // 2. Fallback: Aggregate today's intraday 1-minute bars
    const minuteBars = await this.fetchV3IntradayCandles(encodedKey, "minutes", 1, false);
    if (minuteBars.length === 0) return null;

    const first = minuteBars[0];
    const last = minuteBars[minuteBars.length - 1];
    if (!first || !last) return null;

    let high = first.high;
    let low = first.low;
    let volume = 0;

    for (const b of minuteBars) {
      if (b.high > high) high = b.high;
      if (b.low < low) low = b.low;
      volume += b.volume;
    }

    const firstDateStr = formatIstDate(new Date(first.time));
    const parts = firstDateStr.split("-").map(Number);
    const y = parts[0];
    const m = parts[1];
    const d = parts[2];
    const barTime = y !== undefined && m !== undefined && d !== undefined ? Date.UTC(y, m - 1, d) : first.time;

    return {
      time: barTime,
      open: first.open,
      high,
      low,
      close: last.close,
      volume,
    };
  }

  private parseV3Candles(
    rawCandles?: Array<[string, number, number, number, number, number, number]>,
    isDailyOrAbove = false,
  ): OHLCV[] {
    if (!Array.isArray(rawCandles) || rawCandles.length === 0) return [];

    const bars: OHLCV[] = rawCandles.map((c) => ({
      time: normalizeUpstoxCandleTime(c[0], isDailyOrAbove),
      open: Number(c[1]),
      high: Number(c[2]),
      low: Number(c[3]),
      close: Number(c[4]),
      volume: Number(c[5]) || 0,
    }));

    // Upstox returns newest first (descending). Sort ascending for charting.
    bars.sort((a, b) => a.time - b.time);
    return bars;
  }

  private groupMultiCandles(bars: ReadonlyArray<OHLCV>, count: number): OHLCV[] {
    if (bars.length === 0 || count <= 1) return Array.from(bars);
    const result: OHLCV[] = [];

    for (let i = 0; i < bars.length; i += count) {
      const chunk = bars.slice(i, i + count);
      const first = chunk[0];
      const last = chunk[chunk.length - 1];
      if (!first || !last) continue;

      let high = first.high;
      let low = first.low;
      let volume = 0;

      for (const b of chunk) {
        if (b.high > high) high = b.high;
        if (b.low < low) low = b.low;
        volume += b.volume;
      }

      result.push({
        time: first.time,
        open: first.open,
        high,
        low,
        close: last.close,
        volume,
      });
    }

    return result;
  }

  private applyLimit(bars: OHLCV[], limit?: number): OHLCV[] {
    if (typeof limit === "number" && limit > 0 && bars.length > limit) {
      return bars.slice(bars.length - limit);
    }
    return bars;
  }

  private calculateDefaultFromDate(toDateStr: string, plan: V3TimeframePlan): string {
    return calculateLookbackDate(toDateStr, plan, 500);
  }

  // ── Live Subscriptions ─────────────────────────────────────────────────────

  subscribe(symbol: ParsedSymbol, onTick: (tick: UpstreamTick) => void): () => void {
    const instrumentKey = this.resolveInstrumentKey(symbol);
    if (!instrumentKey) {
      console.warn(`[UpstoxDataProvider] Cannot subscribe: unknown instrument key for ${symbol.raw}`);
      return () => {};
    }

    let subs = this.activeSubscribers.get(instrumentKey);
    if (!subs) {
      subs = new Set();
      this.activeSubscribers.set(instrumentKey, subs);
    }
    subs.add(onTick);

    this.ensureWsFeed();
    this.syncWsSubscriptions();

    return () => {
      const currentSubs = this.activeSubscribers.get(instrumentKey);
      if (currentSubs) {
        currentSubs.delete(onTick);
        if (currentSubs.size === 0) {
          this.activeSubscribers.delete(instrumentKey);
          this.syncWsSubscriptions();
        }
      }
    };
  }

  dispose(): void {
    if (this.wsFeed) {
      this.wsFeed.dispose();
      this.wsFeed = null;
    }
    this.activeSubscribers.clear();
  }

  private ensureWsFeed(): void {
    if (this.wsFeed || !this.token) return;

    this.wsFeed = new UpstoxWsFeed({
      onTick: (tick: LtpcTick) => {
        this.handleUpstoxTick(tick);
      },
      onStatus: (status) => {
        console.log(`[UpstoxDataProvider] WS status: ${status}`);
      },
    });

    this.wsFeed.setToken(this.token);
    this.syncWsSubscriptions();
  }

  private syncWsSubscriptions(): void {
    if (!this.wsFeed) return;
    const keys = Array.from(this.activeSubscribers.keys());
    this.wsFeed.subscribe(keys);
  }

  private handleUpstoxTick(tick: LtpcTick): void {
    const subs = this.activeSubscribers.get(tick.instrumentKey);
    if (!subs || subs.size === 0) return;

    const rawSymbol = this.keyToSymbol.get(tick.instrumentKey) || tick.instrumentKey;
    const upstreamTick: UpstreamTick = {
      symbol: rawSymbol,
      price: tick.ltp,
      time: tick.ltt,
      volume: tick.ltq,
    };

    for (const callback of subs) {
      try {
        callback(upstreamTick);
      } catch (err) {
        console.warn("[UpstoxDataProvider] Tick callback error:", err);
      }
    }
  }

  private isMarketOpenNow(
    tz: string,
    openHour: number,
    openMinute: number,
    closeHour: number,
    closeMinute: number,
  ): boolean {
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        hour: "numeric",
        minute: "numeric",
        weekday: "short",
        hour12: false,
      }).formatToParts(new Date());

      let hour = 0;
      let min = 0;
      let weekday = "";
      for (const p of parts) {
        if (p.type === "hour") hour = parseInt(p.value, 10);
        if (p.type === "minute") min = parseInt(p.value, 10);
        if (p.type === "weekday") weekday = p.value;
      }

      if (weekday === "Sat" || weekday === "Sun") return false;
      const currentMins = hour * 60 + min;
      const openMins = openHour * 60 + openMinute;
      const closeMins = closeHour * 60 + closeMinute;

      return currentMins >= openMins && currentMins <= closeMins;
    } catch {
      return false;
    }
  }
}
