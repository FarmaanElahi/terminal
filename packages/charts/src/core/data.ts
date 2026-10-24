/** Deterministic synthetic market data + the data-store contract used by the chart. */

import type { Bar, SessionInfo, SymbolInfo, Timeframe } from "./types.js";
import { zonedParts, zonedTimeToUtc } from "./session.js";
import { buildTradeBars, resampleBars } from "./resample.js";
import type { Trade } from "./resample.js";
import {
  formatTimeframe,
  isCustomTimeframe,
  timeframeUnit,
} from "./timeframe.js";
import {
  normalizeFeedTimeframeConfig,
  validateTimeframe,
} from "./feed-config.js";
import type { FeedTimeframeConfig, FeedTimeframeConfigInput } from "./feed-config.js";
import type { BarPage, BarRequest, ResolvedSymbolInfo } from "./feed.js";

export type { SessionInfo, SymbolInfo } from "./types.js";
export { buildTradeBars, resampleBars } from "./resample.js";
export type { ResampleOptions, Trade } from "./resample.js";
export type { FeedTimeframeConfig, FeedTimeframeConfigInput, FeedTimeframeGroup } from "./feed-config.js";
export {
  canResampleTimeframe,
  normalizeFeedTimeframeConfig,
  resolveFeedTimeframeConfig,
  timeframeConfigEquals,
  validateTimeframe,
} from "./feed-config.js";

interface SymbolSpec {
  seed: number;
  start: number;
  drift: number;
  vol: number;
  baseVolume: number;
}

const NVDA_SPEC: SymbolSpec = { seed: 41, start: 42, drift: 0.0010, vol: 0.026, baseVolume: 42e6 };

const SYMBOL_SPECS: Record<string, SymbolSpec> = {
  NVDA: NVDA_SPEC,
  AAPL: { seed: 87, start: 148, drift: 0.0005, vol: 0.016, baseVolume: 58e6 },
  MSFT: { seed: 19, start: 275, drift: 0.0006, vol: 0.015, baseVolume: 27e6 },
  SPY: { seed: 63, start: 385, drift: 0.0003, vol: 0.009, baseVolume: 78e6 },
};

export const SYMBOLS = Object.keys(SYMBOL_SPECS);

export const SESSION_INFO: SessionInfo = {
  timezone: "America/New_York",
  open: "09:30",
  close: "16:00",
  weekdays: [1, 2, 3, 4, 5],
};

export const SYMBOL_INFO: Record<string, SymbolInfo> = {
  NVDA: {
    symbol: "NVDA",
    name: "NVIDIA Corp.",
    exchange: "NASDAQ",
    exchangeShort: "NASDAQ",
    currency: "USD",
    type: "equity",
    timezone: SESSION_INFO.timezone,
    session: SESSION_INFO,
  },
  AAPL: {
    symbol: "AAPL",
    name: "Apple Inc.",
    exchange: "NASDAQ",
    exchangeShort: "NASDAQ",
    currency: "USD",
    type: "equity",
    timezone: SESSION_INFO.timezone,
    session: SESSION_INFO,
  },
  MSFT: {
    symbol: "MSFT",
    name: "Microsoft Corp.",
    exchange: "NASDAQ",
    exchangeShort: "NASDAQ",
    currency: "USD",
    type: "equity",
    timezone: SESSION_INFO.timezone,
    session: SESSION_INFO,
  },
  SPY: {
    symbol: "SPY",
    name: "SPDR S&P 500 ETF",
    exchange: "NYSE Arca",
    exchangeShort: "NYSE",
    currency: "USD",
    type: "etf",
    timezone: SESSION_INFO.timezone,
    session: SESSION_INFO,
  },
};

/** Consistent symbol metadata for resampling, studies and labels. */
export function symbolSession(symbol: string): SessionInfo {
  return SYMBOL_INFO[symbol]?.session ?? SESSION_INFO;
}

export function symbolTimezone(symbol: string): string {
  return SYMBOL_INFO[symbol]?.timezone ?? SESSION_INFO.timezone;
}

export function symbolExchange(symbol: string): string {
  return SYMBOL_INFO[symbol]?.exchange ?? "SIM";
}

/** Explicit capabilities for the deterministic synthetic feed. */
export const MOCK_FEED_TIMEFRAME_CONFIG: FeedTimeframeConfig = normalizeFeedTimeframeConfig({
  supportedTimeframes: [
    "1s", "5s", "15s", "30s",
    "1m", "3m", "5m", "15m", "30m",
    "1h", "2h", "4h",
    "1D", "1W", "1M", "3M", "12M",
    { type: "tick", value: 100 },
    { type: "tick", value: 500 },
  ],
  defaultTimeframe: "1D",
  allowCustomIntervals: true,
  baseTimeframe: "1s",
  supportsTicks: true,
  supportsVolumeBars: false,
  supportsRangeBars: false,
  trades: true,
  groups: [
    { label: "Seconds", timeframes: ["1s", "5s", "15s", "30s"] },
    { label: "Minutes", timeframes: ["1m", "3m", "5m", "15m", "30m"] },
    { label: "Hours", timeframes: ["1h", "2h", "4h"] },
    { label: "Days", timeframes: ["1D"] },
    { label: "Weeks", timeframes: ["1W"] },
    { label: "Months", timeframes: ["1M", "3M", "12M"] },
    { label: "Ticks", timeframes: [{ type: "tick", value: 100 }, { type: "tick", value: 500 }] },
  ],
});

/**
 * Validate/sort bars and repair the OHLC envelope. Duplicate timestamps keep
 * the last supplied bar. Invalid rows are dropped rather than silently painted.
 */
export function normalizeBars(bars: readonly Bar[]): Bar[] {
  const byTime = new Map<number, Bar>();
  for (const bar of bars) {
    if (
      !Number.isFinite(bar.t) ||
      !Number.isFinite(bar.o) ||
      !Number.isFinite(bar.h) ||
      !Number.isFinite(bar.l) ||
      !Number.isFinite(bar.c)
    ) {
      continue;
    }
    const high = Math.max(bar.o, bar.h, bar.c);
    const low = Math.min(bar.o, bar.l, bar.c);
    byTime.set(bar.t, {
      t: bar.t,
      o: bar.o,
      h: high,
      l: low,
      c: bar.c,
      v: Number.isFinite(bar.v) ? Math.max(0, bar.v) : 0,
    });
  }
  return [...byTime.values()].sort((a, b) => a.t - b.t);
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function random(): number {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function makeBar(t: number, o: number, h: number, l: number, c: number, v: number): Bar {
  const open = round2(o);
  const close = round2(c);
  return {
    t,
    o: open,
    h: round2(Math.max(open, close, h)),
    l: round2(Math.min(open, close, l)),
    c: close,
    v: Math.max(0, Math.round(v)),
  };
}

/** Daily bars on weekdays, seeded per symbol. */
export function generateDailyBars(symbol = "NVDA", count = 2000): Bar[] {
  const spec = SYMBOL_SPECS[symbol] ?? NVDA_SPEC;
  const random = mulberry32(spec.seed);
  const bars: Bar[] = [];
  let price = spec.start;
  const cursor = new Date(Date.UTC(2019, 0, 2, 14, 30));

  while (bars.length < count) {
    const day = cursor.getUTCDay();
    if (day === 0 || day === 6) {
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      continue;
    }
    const shock = (random() + random() + random() - 1.5) * 2;
    const gap = spec.vol * (random() - 0.5) * 0.7;
    const open = Math.max(1, price * (1 + gap));
    const close = Math.max(1, open * (1 + spec.drift + spec.vol * shock));
    const high = Math.max(open, close) * (1 + random() * spec.vol * 0.65);
    const low = Math.min(open, close) * (1 - random() * spec.vol * 0.65);
    const volume = Math.round(
      spec.baseVolume * (0.55 + random() * 0.9) * (1 + (Math.abs(close / open - 1) / spec.vol) * 0.45),
    );
    bars.push({
      t: Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), cursor.getUTCDate(), 14, 30),
      o: round2(open),
      h: round2(high),
      l: round2(low),
      c: round2(close),
      v: volume,
    });
    price = close;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return bars;
}

const MINUTES_PER_SESSION = 390;
const SECOND_SOURCE_BARS = 7200;
const TRADES_PER_MINUTE = 8;
const MAX_MINUTE_SOURCE = 5000;

/**
 * Deterministic 1-minute bars, subdividing the supplied daily bars (or the
 * generated daily series) so the intraday and daily feeds stay coherent.
 * Timestamps are anchored to the exchange session open in New York time.
 */
export function generateIntradayBars(
  symbol = "NVDA",
  count = 2000,
  dailySource?: readonly Bar[],
): Bar[] {
  const spec = SYMBOL_SPECS[symbol] ?? NVDA_SPEC;
  const total = Math.max(1, Math.floor(count));
  const sessionsNeeded = Math.max(1, Math.ceil(total / MINUTES_PER_SESSION));
  let daily = (dailySource?.length ? dailySource : generateDailyBars(symbol, sessionsNeeded + 1)).slice(
    -sessionsNeeded,
  );
  if (daily.length < sessionsNeeded) {
    daily = generateDailyBars(symbol, sessionsNeeded + 1).slice(-sessionsNeeded);
  }
  const random = mulberry32(spec.seed + 0x51ed);
  const bars: Bar[] = [];

  for (const day of daily) {
    const parts = zonedParts(day.t, SESSION_INFO.timezone);
    const openTs = zonedTimeToUtc(
      Date.UTC(parts.year, parts.month - 1, parts.day, 9, 30),
      SESSION_INFO.timezone,
    );
    const dayRange = Math.max(0.01, day.h - day.l);
    let price = day.o;
    for (let minute = 0; minute < MINUTES_PER_SESSION; minute += 1) {
      const progress = (minute + 1) / MINUTES_PER_SESSION;
      const target = day.o + (day.c - day.o) * progress;
      const noise = (random() - 0.5) * dayRange * 0.35;
      const close =
        minute === MINUTES_PER_SESSION - 1
          ? day.c
          : clamp(target + noise, day.l, day.h);
      const open = price;
      const high = Math.min(day.h, Math.max(open, close) + random() * dayRange * 0.12);
      const low = Math.max(day.l, Math.min(open, close) - random() * dayRange * 0.12);
      const volume = (day.v / MINUTES_PER_SESSION) * (0.55 + random() * 0.9);
      bars.push(makeBar(openTs + minute * 60_000, open, high, low, close, volume));
      price = close;
    }
  }
  return bars.slice(-total);
}

/** Deterministic 1-second bars derived from the 1-minute source. */
export function generateSecondBars(
  symbol = "NVDA",
  count = SECOND_SOURCE_BARS,
  minuteSource?: readonly Bar[],
): Bar[] {
  const spec = SYMBOL_SPECS[symbol] ?? NVDA_SPEC;
  const total = Math.max(1, Math.floor(count));
  const minutesNeeded = Math.max(1, Math.ceil(total / 60));
  let minutes = (minuteSource?.length
    ? minuteSource
    : generateIntradayBars(symbol, minutesNeeded + 1)
  ).slice(-minutesNeeded);
  if (minutes.length < minutesNeeded) {
    minutes = generateIntradayBars(symbol, minutesNeeded + 1).slice(-minutesNeeded);
  }
  const random = mulberry32(spec.seed + 0x9e37);
  const bars: Bar[] = [];

  for (const minute of minutes) {
    const range = Math.max(0.01, minute.h - minute.l);
    let price = minute.o;
    for (let second = 0; second < 60; second += 1) {
      const progress = (second + 1) / 60;
      const target = minute.o + (minute.c - minute.o) * progress;
      const noise = (random() - 0.5) * range * 0.3;
      const close = second === 59 ? minute.c : clamp(target + noise, minute.l, minute.h);
      const open = price;
      const high = Math.min(minute.h, Math.max(open, close) + random() * range * 0.1);
      const low = Math.max(minute.l, Math.min(open, close) - random() * range * 0.1);
      const volume = (minute.v / 60) * (0.5 + random());
      bars.push(makeBar(minute.t + second * 1000, open, high, low, close, volume));
      price = close;
    }
  }
  return bars.slice(-total);
}

/**
 * Deterministic synthetic trade stream derived from the 1-minute source. Each
 * minute is split into a small OHLC path so tick/volume/range bars have a
 * realistic intra-minute range while remaining reproducible.
 */
export function generateTradeStream(
  symbol = "NVDA",
  count = 16_000,
  minuteSource?: readonly Bar[],
): Trade[] {
  const spec = SYMBOL_SPECS[symbol] ?? NVDA_SPEC;
  const total = Math.max(1, Math.floor(count));
  const minutesNeeded = Math.max(1, Math.ceil(total / TRADES_PER_MINUTE));
  let minutes = (minuteSource?.length
    ? minuteSource
    : generateIntradayBars(symbol, minutesNeeded + 1)
  ).slice(-minutesNeeded);
  if (minutes.length < minutesNeeded) {
    minutes = generateIntradayBars(symbol, minutesNeeded + 1).slice(-minutesNeeded);
  }
  const random = mulberry32(spec.seed + 0x1d2f);
  const trades: Trade[] = [];

  for (const minute of minutes) {
    const range = Math.max(0.01, minute.h - minute.l);
    const path = [
      minute.o,
      minute.o + (minute.h - minute.o) * 0.6,
      minute.h,
      minute.h - range * 0.35,
      minute.l + range * 0.2,
      minute.l,
      minute.c + (minute.h - minute.c) * 0.4,
      minute.c,
    ];
    const weights = path.map(() => 0.4 + random());
    const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
    for (let index = 0; index < TRADES_PER_MINUTE; index += 1) {
      const price = round2(clamp(path[index] ?? minute.c, minute.l, minute.h));
      const volume = Math.max(1, Math.round((minute.v * (weights[index] ?? 1)) / weightSum));
      trades.push({
        t: minute.t + Math.floor((index * 60_000) / TRADES_PER_MINUTE),
        price,
        volume,
      });
    }
  }
  return trades.slice(-total);
}

/** One deterministic synthetic tick, used by the append/streaming path. */
export function nextStreamingBar(previous: Bar, random: () => number = Math.random): Bar {
  const spread = Math.max(0.01, previous.c * 0.0008);
  const close = Math.max(0.01, previous.c + (random() - 0.5) * spread * 2);
  const open = previous.c;
  return {
    t: previous.t + 60_000,
    o: open,
    h: Math.max(open, close) + random() * spread,
    l: Math.min(open, close) - random() * spread,
    c: close,
    v: Math.max(1, Math.round(previous.v * (0.2 + random() * 0.3))),
  };
}

export class MockFeed {
  readonly delay: number;
  readonly count: number;
  readonly timeframeConfig: FeedTimeframeConfig;
  private readonly daily = new Map<string, Bar[]>();
  private readonly minutes = new Map<string, Bar[]>();
  private readonly seconds = new Map<string, Bar[]>();
  private readonly trades = new Map<string, Trade[]>();
  private readonly snapshots = new Map<string, Bar[]>();
  private readonly inflight = new Map<string, Promise<Bar[]>>();

  constructor({
    delay = 170,
    count = 2000,
    timeframeConfig,
  }: {
    delay?: number;
    count?: number;
    timeframeConfig?: FeedTimeframeConfigInput;
  } = {}) {
    this.delay = delay;
    this.count = count;
    this.timeframeConfig = timeframeConfig
      ? normalizeFeedTimeframeConfig(timeframeConfig)
      : MOCK_FEED_TIMEFRAME_CONFIG;
  }

  dailyFor(symbol: string): Bar[] {
    let bars = this.daily.get(symbol);
    if (!bars) {
      bars = generateDailyBars(symbol, this.count);
      this.daily.set(symbol, bars);
    }
    return bars;
  }

  minuteFor(symbol: string): Bar[] {
    let bars = this.minutes.get(symbol);
    if (!bars) {
      const count = Math.min(MAX_MINUTE_SOURCE, Math.max(MINUTES_PER_SESSION, Math.floor(this.count)));
      bars = generateIntradayBars(symbol, count, this.dailyFor(symbol));
      this.minutes.set(symbol, bars);
    }
    return bars;
  }

  secondFor(symbol: string): Bar[] {
    let bars = this.seconds.get(symbol);
    if (!bars) {
      bars = generateSecondBars(symbol, SECOND_SOURCE_BARS, this.minuteFor(symbol));
      this.seconds.set(symbol, bars);
    }
    return bars;
  }

  tradesFor(symbol: string): Trade[] {
    let trades = this.trades.get(symbol);
    if (!trades) {
      const minutes = this.minuteFor(symbol);
      trades = generateTradeStream(symbol, minutes.length * TRADES_PER_MINUTE, minutes);
      this.trades.set(symbol, trades);
    }
    return trades;
  }

  snapshot(symbol: string, timeframe: Timeframe): Bar[] {
    const validation = validateTimeframe(this.timeframeConfig, timeframe);
    if (!validation.ok || !validation.timeframe) {
      throw new Error(validation.reason ?? "Timeframe is not available for this feed.");
    }
    const parsed = validation.timeframe;
    const key = `${symbol}|${formatTimeframe(parsed)}|${this.count}`;
    let bars = this.snapshots.get(key);
    if (!bars) {
      const session = symbolSession(symbol);
      if (isCustomTimeframe(parsed)) {
        bars = buildTradeBars(this.tradesFor(symbol), parsed);
      } else {
        const unit = timeframeUnit(parsed);
        if (unit === "s") {
          bars = resampleBars(this.secondFor(symbol), parsed, { session });
        } else if (unit === "m" || unit === "h") {
          bars = resampleBars(this.minuteFor(symbol), parsed, { session });
        } else {
          bars = resampleBars(this.dailyFor(symbol), parsed, { session });
        }
      }
      this.snapshots.set(key, bars);
    }
    return bars;
  }

  resolveSymbol(symbol: string): ResolvedSymbolInfo {
    const info = SYMBOL_INFO[symbol];
    return {
      symbol,
      ticker: info?.symbol ?? symbol,
      name: info?.name ?? symbol,
      exchange: info?.exchange ?? "SIM",
      timezone: info?.timezone ?? SESSION_INFO.timezone,
      session: info?.session ?? SESSION_INFO,
      supportedTimeframes: this.timeframeConfig.supportedTimeframes,
      dataStatus: "streaming",
      hasEmptyBars: false,
    };
  }

  async loadBars(request: BarRequest): Promise<BarPage> {
    const bars = await this.load(request.symbol, request.timeframe);
    if (request.signal?.aborted) {
      throw new DOMException("The operation was aborted.", "AbortError");
    }
    return { bars, requestId: request.requestId };
  }

  async load(symbol: string, timeframe: Timeframe): Promise<Bar[]> {
    const validation = validateTimeframe(this.timeframeConfig, timeframe);
    if (!validation.ok || !validation.timeframe) {
      throw new Error(validation.reason ?? "Timeframe is not available for this feed.");
    }
    const parsed = validation.timeframe;
    const key = `${symbol}|${formatTimeframe(parsed)}|${this.count}`;
    const existing = this.inflight.get(key);
    if (existing) return existing;
    const request = (async () => {
      if (this.delay > 0) await new Promise((resolve) => setTimeout(resolve, this.delay));
      return this.snapshot(symbol, parsed);
    })();
    this.inflight.set(key, request);
    try {
      return await request;
    } finally {
      if (this.inflight.get(key) === request) this.inflight.delete(key);
    }
  }
}

/**
 * Small bounded cache for historical range requests. Keys are supplied by the
 * adapter (symbol/timeframe/range) so this stays independent of a feed vendor.
 */
export class BarRangeCache<T> {
  readonly maxEntries: number;
  private readonly entries = new Map<string, T>();

  constructor({ maxEntries = 128 }: { maxEntries?: number } = {}) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  get size(): number {
    return this.entries.size;
  }

  get(key: string): T | undefined {
    const value = this.entries.get(key);
    if (value !== undefined) {
      this.entries.delete(key);
      this.entries.set(key, value);
    }
    return value;
  }

  set(key: string, value: T): void {
    if (this.entries.has(key)) this.entries.delete(key);
    this.entries.set(key, value);
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  clear(): void {
    this.entries.clear();
  }
}

/** Coalesces concurrent range loads with the same key. */
export class FeedRequestManager<T> {
  private readonly inflight = new Map<string, Promise<T>>();

  get size(): number {
    return this.inflight.size;
  }

  run(key: string, load: () => Promise<T>): Promise<T> {
    const existing = this.inflight.get(key);
    if (existing) return existing;
    const request = load().finally(() => {
      if (this.inflight.get(key) === request) this.inflight.delete(key);
    });
    this.inflight.set(key, request);
    return request;
  }

  clear(): void {
    this.inflight.clear();
  }
}

/**
 * Insertion-ordered bars with a hard cap. The production store adds chunked
 * pagination, leases and a request pipeline; this is the Phase 1 contract.
 */
export type BarMergeResult = "replaced" | "appended" | "rejected-older" | "invalid";

function isValidBar(bar: Bar): boolean {
  return (
    Number.isFinite(bar.t) &&
    Number.isFinite(bar.o) &&
    Number.isFinite(bar.h) &&
    Number.isFinite(bar.l) &&
    Number.isFinite(bar.c) &&
    Number.isFinite(bar.v) &&
    bar.h >= bar.l
  );
}

export class DataStore {
  readonly maxBars: number;
  bars: Bar[] = [];
  revision = 0;

  constructor({ maxBars = 50000 }: { maxBars?: number } = {}) {
    this.maxBars = maxBars;
  }

  get length(): number {
    return this.bars.length;
  }

  setBars(bars: readonly Bar[]): void {
    this.bars = bars.slice(-this.maxBars);
    this.revision += 1;
  }

  append(bar: Bar): void {
    if (!isValidBar(bar)) return;
    if (this.bars.length >= this.maxBars) this.bars.shift();
    this.bars.push(bar);
    this.revision += 1;
  }

  /**
   * Apply one streaming bar. The revision changes only for an effective
   * replace/append; stale and malformed bars are explicit no-ops.
   */
  mergeBar(bar: Bar): BarMergeResult {
    if (!isValidBar(bar)) return "invalid";
    const last = this.bars[this.bars.length - 1];
    if (!last) {
      this.append(bar);
      return "appended";
    }
    if (bar.t === last.t) {
      this.bars[this.bars.length - 1] = { ...bar };
      this.revision += 1;
      return "replaced";
    }
    if (bar.t > last.t) {
      this.append(bar);
      return "appended";
    }
    return "rejected-older";
  }

  upsertLast(bar: Bar): BarMergeResult {
    return this.mergeBar(bar);
  }

  prepend(bars: readonly Bar[]): number {
    if (!bars.length) return 0;
    const first = this.bars[0];
    const firstTime = first ? first.t : Infinity;
    const older = bars.filter((bar) => bar.t < firstTime);
    if (!older.length) return 0;
    this.bars = [...older, ...this.bars].slice(-this.maxBars);
    this.revision += 1;
    return older.length;
  }

  at(index: number): Bar | null {
    return this.bars[index] ?? null;
  }

  first(): Bar | null {
    return this.bars[0] ?? null;
  }

  last(): Bar | null {
    return this.bars[this.bars.length - 1] ?? null;
  }

  slice(from: number, to: number): Bar[] {
    return this.bars.slice(from, to);
  }

  updateLast(patch: Partial<Bar>): boolean {
    const last = this.bars[this.bars.length - 1];
    if (!last) return false;
    const next = { ...last, ...patch };
    if (!isValidBar(next)) return false;
    const changed =
      next.t !== last.t ||
      next.o !== last.o ||
      next.h !== last.h ||
      next.l !== last.l ||
      next.c !== last.c ||
      next.v !== last.v;
    if (!changed) return false;
    this.bars[this.bars.length - 1] = next;
    this.revision += 1;
    return true;
  }

  /** Nearest index for a timestamp; used to anchor drawings in data space. */
  indexForTime(ts: number): number {
    const bars = this.bars;
    if (!bars.length) return -1;
    let lo = 0;
    let hi = bars.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const bar = bars[mid];
      if (!bar) break;
      if (bar.t === ts) return mid;
      if (bar.t < ts) lo = mid + 1;
      else hi = mid - 1;
    }
    if (hi < 0) return 0;
    if (lo >= bars.length) return bars.length - 1;
    const before = bars[hi];
    const after = bars[lo];
    if (!before || !after) return lo;
    return ts - before.t <= after.t - ts ? hi : lo;
  }
}
