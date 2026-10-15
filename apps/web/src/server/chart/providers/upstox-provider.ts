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

// ─── Timeframe & Calendar Helper Utilities ───────────────────────────────────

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
      curWeek = { ...bar };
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
      curMonth = { ...bar };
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

  private isHydrated = false;
  private hydratePromise: Promise<void> | null = null;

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
   */
  async getBars(symbol: ParsedSymbol, timeframe: string, range: BarRange): Promise<OHLCV[]> {
    await this.ensureHydrated();
    const instrumentKey = this.resolveInstrumentKey(symbol);
    if (!instrumentKey) {
      throw new Error(`[UpstoxDataProvider] Unknown instrument key for symbol: ${symbol.raw}`);
    }

    const plan = resolveV3TimeframePlan(timeframe);
    const toDate = range.to ? formatIstDate(new Date(range.to)) : formatIstDate(new Date());
    const fromDate = range.from ? formatIstDate(new Date(range.from)) : this.calculateDefaultFromDate(toDate, plan);

    const encodedKey = encodeURIComponent(instrumentKey);

    // ── Weekly Candles ───────────────────────────────────────────────────────
    if (plan.kind === "weekly") {
      // Fetch daily bars (historical + live intraday today) and aggregate to ISO weeks
      const [histDaily, todayBar] = await Promise.all([
        this.fetchV3HistoricalCandles(encodedKey, "days", 1, toDate, fromDate),
        this.fetchTodayDailyBar(encodedKey).catch(() => null),
      ]);

      const dailyMerged = mergeCandles(histDaily, todayBar ? [todayBar] : []);
      let weekly = aggregateDailyToWeekly(dailyMerged);

      if (plan.multiplier && plan.multiplier > 1) {
        weekly = this.groupMultiCandles(weekly, plan.multiplier);
      }
      return this.applyLimit(weekly, range.limit);
    }

    // ── Monthly Candles ──────────────────────────────────────────────────────
    if (plan.kind === "monthly") {
      // Fetch daily bars (historical + live intraday today) and aggregate to calendar months
      const [histDaily, todayBar] = await Promise.all([
        this.fetchV3HistoricalCandles(encodedKey, "days", 1, toDate, fromDate),
        this.fetchTodayDailyBar(encodedKey).catch(() => null),
      ]);

      const dailyMerged = mergeCandles(histDaily, todayBar ? [todayBar] : []);
      let monthly = aggregateDailyToMonthly(dailyMerged);

      if (plan.multiplier && plan.multiplier > 1) {
        monthly = this.groupMultiCandles(monthly, plan.multiplier);
      }
      return this.applyLimit(monthly, range.limit);
    }

    // ── Daily Candles ────────────────────────────────────────────────────────
    if (plan.kind === "daily") {
      const [histDaily, todayBar] = await Promise.all([
        this.fetchV3HistoricalCandles(encodedKey, "days", 1, toDate, fromDate),
        this.fetchTodayDailyBar(encodedKey).catch(() => null),
      ]);

      let dailyMerged = mergeCandles(histDaily, todayBar ? [todayBar] : []);
      if (plan.aggregateIntervalMs && plan.aggregateIntervalMs > 0) {
        dailyMerged = aggregateToCustomInterval(dailyMerged, plan.aggregateIntervalMs);
      }
      return this.applyLimit(dailyMerged, range.limit);
    }

    // ── Intraday Candles (Minutes / Hours) ────────────────────────────────────
    const [histBars, intraBars] = await Promise.all([
      this.fetchV3HistoricalCandles(encodedKey, plan.v3Unit, plan.v3Interval, toDate, fromDate),
      this.fetchV3IntradayCandles(encodedKey, plan.v3Unit, plan.v3Interval).catch(() => []),
    ]);

    let merged = mergeCandles(histBars, intraBars);

    if (plan.aggregateIntervalMs && plan.aggregateIntervalMs > 0) {
      merged = aggregateToCustomInterval(merged, plan.aggregateIntervalMs);
    }

    return this.applyLimit(merged, range.limit);
  }

  // ── Upstox V3 API Fetchers ─────────────────────────────────────────────────

  /**
   * Fetches historical multi-day candles from Upstox V3.
   * GET /v3/historical-candle/{instrument_key}/{unit}/{interval}/{to_date}/{from_date}
   */
  private async fetchV3HistoricalCandles(
    encodedKey: string,
    unit: string,
    interval: number,
    toDate: string,
    fromDate: string,
  ): Promise<OHLCV[]> {
    const url = `${UPSTOX_V3_HISTORICAL_URL}/${encodedKey}/${unit}/${interval}/${toDate}/${fromDate}`;
    const headers: Record<string, string> = { Accept: "application/json" };
    if (this.token) {
      headers["Authorization"] = `Bearer ${this.token}`;
    }

    const resp = await fetch(url, { headers });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      console.warn(`[UpstoxDataProvider] Historical V3 fetch failed HTTP ${resp.status} (${url}): ${errText}`);
      return [];
    }

    const json = (await resp.json()) as {
      status?: string;
      data?: { candles?: Array<[string, number, number, number, number, number, number]> };
    };

    return this.parseV3Candles(json.data?.candles);
  }

  /**
   * Fetches active trading session intraday candles from Upstox V3.
   * GET /v3/historical-candle/intraday/{instrument_key}/{unit}/{interval}
   */
  private async fetchV3IntradayCandles(
    encodedKey: string,
    unit: string,
    interval: number,
  ): Promise<OHLCV[]> {
    const url = `${UPSTOX_V3_INTRADAY_URL}/${encodedKey}/${unit}/${interval}`;
    const headers: Record<string, string> = { Accept: "application/json" };
    if (this.token) {
      headers["Authorization"] = `Bearer ${this.token}`;
    }

    const resp = await fetch(url, { headers });
    if (!resp.ok) {
      return [];
    }

    const json = (await resp.json()) as {
      status?: string;
      data?: { candles?: Array<[string, number, number, number, number, number, number]> };
    };

    return this.parseV3Candles(json.data?.candles);
  }

  /**
   * Fetches or constructs today's live daily candle.
   * Tries intraday days/1 first; falls back to aggregating intraday minutes/1 into a daily candle.
   */
  private async fetchTodayDailyBar(encodedKey: string): Promise<OHLCV | null> {
    // 1. Try intraday days/1
    const dayBars = await this.fetchV3IntradayCandles(encodedKey, "days", 1);
    if (dayBars.length > 0) {
      return dayBars[dayBars.length - 1] || null;
    }

    // 2. Fallback: Aggregate today's intraday 1-minute bars
    const minuteBars = await this.fetchV3IntradayCandles(encodedKey, "minutes", 1);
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

    return {
      time: first.time,
      open: first.open,
      high,
      low,
      close: last.close,
      volume,
    };
  }

  private parseV3Candles(
    rawCandles?: Array<[string, number, number, number, number, number, number]>,
  ): OHLCV[] {
    if (!Array.isArray(rawCandles) || rawCandles.length === 0) return [];

    const bars: OHLCV[] = rawCandles.map((c) => ({
      time: new Date(c[0]).getTime(),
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
    const to = new Date(toDateStr);
    let daysBack = 7;

    switch (plan.kind) {
      case "intraday":
        daysBack = plan.v3Interval <= 5 ? 7 : 30;
        break;
      case "daily":
        daysBack = 365;
        break;
      case "weekly":
        daysBack = 365 * 3;
        break;
      case "monthly":
        daysBack = 365 * 5;
        break;
    }

    to.setUTCDate(to.getUTCDate() - daysBack);
    return formatIstDate(to);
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
