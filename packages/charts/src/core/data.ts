/** Deterministic synthetic market data + the data-store contract used by the chart. */

import type { Bar, Timeframe } from "./types.js";

export interface SymbolSpec {
  seed: number;
  start: number;
  drift: number;
  vol: number;
  baseVolume: number;
}

export interface SymbolInfo {
  symbol: string;
  name: string;
  exchange: string;
  currency: string;
  type: "equity" | "etf";
}

export interface SessionInfo {
  timezone: string;
  open: string;
  close: string;
  weekdays: number[];
}

const NVDA_SPEC: SymbolSpec = { seed: 41, start: 42, drift: 0.0010, vol: 0.026, baseVolume: 42e6 };

const SYMBOL_SPECS: Record<string, SymbolSpec> = {
  NVDA: NVDA_SPEC,
  AAPL: { seed: 87, start: 148, drift: 0.0005, vol: 0.016, baseVolume: 58e6 },
  MSFT: { seed: 19, start: 275, drift: 0.0006, vol: 0.015, baseVolume: 27e6 },
  SPY: { seed: 63, start: 385, drift: 0.0003, vol: 0.009, baseVolume: 78e6 },
};

export const SYMBOLS = Object.keys(SYMBOL_SPECS);

export const SYMBOL_INFO: Record<string, SymbolInfo> = {
  NVDA: { symbol: "NVDA", name: "NVIDIA Corp.", exchange: "NASDAQ", currency: "USD", type: "equity" },
  AAPL: { symbol: "AAPL", name: "Apple Inc.", exchange: "NASDAQ", currency: "USD", type: "equity" },
  MSFT: { symbol: "MSFT", name: "Microsoft Corp.", exchange: "NASDAQ", currency: "USD", type: "equity" },
  SPY: { symbol: "SPY", name: "SPDR S&P 500 ETF", exchange: "NYSE Arca", currency: "USD", type: "etf" },
};

export const SESSION_INFO: SessionInfo = {
  timezone: "America/New_York",
  open: "09:30",
  close: "16:00",
  weekdays: [1, 2, 3, 4, 5],
};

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

export const TIMEFRAMES: Timeframe[] = ["1D", "1W", "1M"];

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

function bucketKey(ts: number, timeframe: Timeframe): number {
  const date = new Date(ts);
  if (timeframe === "1W") {
    const offset = (date.getUTCDay() + 6) % 7; // Monday = 0
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - offset);
  }
  if (timeframe === "1M") {
    return date.getUTCFullYear() * 100 + date.getUTCMonth();
  }
  return ts;
}

function aggregate(group: readonly Bar[]): Bar {
  let high = -Infinity;
  let low = Infinity;
  let volume = 0;
  for (const bar of group) {
    high = Math.max(high, bar.h);
    low = Math.min(low, bar.l);
    volume += bar.v;
  }
  const first = group[0];
  const last = group[group.length - 1];
  if (!first || !last) {
    throw new Error("Cannot aggregate an empty bar group");
  }
  return {
    t: first.t,
    o: first.o,
    h: high,
    l: low,
    c: last.c,
    v: volume,
  };
}

export function resampleBars(bars: readonly Bar[], timeframe: Timeframe): Bar[] {
  if (timeframe === "1D" || bars.length === 0) return bars.slice();
  const out: Bar[] = [];
  let key: number | null = null;
  let group: Bar[] = [];
  for (const bar of bars) {
    const nextKey = bucketKey(bar.t, timeframe);
    if (key === null) key = nextKey;
    if (nextKey !== key) {
      out.push(aggregate(group));
      group = [];
      key = nextKey;
    }
    group.push(bar);
  }
  if (group.length) out.push(aggregate(group));
  return out;
}

export class MockFeed {
  readonly delay: number;
  readonly count: number;
  private readonly daily = new Map<string, Bar[]>();
  private readonly snapshots = new Map<string, Bar[]>();

  constructor({ delay = 170, count = 2000 }: { delay?: number; count?: number } = {}) {
    this.delay = delay;
    this.count = count;
  }

  dailyFor(symbol: string): Bar[] {
    let bars = this.daily.get(symbol);
    if (!bars) {
      bars = generateDailyBars(symbol, this.count);
      this.daily.set(symbol, bars);
    }
    return bars;
  }

  snapshot(symbol: string, timeframe: Timeframe): Bar[] {
    const key = `${symbol}|${timeframe}|${this.count}`;
    let bars = this.snapshots.get(key);
    if (!bars) {
      bars = resampleBars(this.dailyFor(symbol), timeframe);
      this.snapshots.set(key, bars);
    }
    return bars;
  }

  async load(symbol: string, timeframe: Timeframe): Promise<Bar[]> {
    await new Promise((resolve) => setTimeout(resolve, this.delay));
    return this.snapshot(symbol, timeframe);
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
    if (this.bars.length >= this.maxBars) this.bars.shift();
    this.bars.push(bar);
    this.revision += 1;
  }

  upsertLast(bar: Bar): void {
    const last = this.bars[this.bars.length - 1];
    if (!last) {
      this.append(bar);
      return;
    }
    if (bar.t === last.t) {
      this.bars[this.bars.length - 1] = bar;
    } else if (bar.t > last.t) {
      this.append(bar);
      return;
    }
    this.revision += 1;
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

  updateLast(patch: Partial<Bar>): void {
    const last = this.bars[this.bars.length - 1];
    if (!last) return;
    this.bars[this.bars.length - 1] = { ...last, ...patch };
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
