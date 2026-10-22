/** Deterministic synthetic market data + the data-store contract used by the chart. */

import type { Bar, Timeframe } from "./types.js";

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
  private readonly daily = new Map<string, Bar[]>();

  constructor({ delay = 170 }: { delay?: number } = {}) {
    this.delay = delay;
  }

  dailyFor(symbol: string): Bar[] {
    let bars = this.daily.get(symbol);
    if (!bars) {
      bars = generateDailyBars(symbol);
      this.daily.set(symbol, bars);
    }
    return bars;
  }

  snapshot(symbol: string, timeframe: Timeframe): Bar[] {
    return resampleBars(this.dailyFor(symbol), timeframe);
  }

  async load(symbol: string, timeframe: Timeframe): Promise<Bar[]> {
    await new Promise((resolve) => setTimeout(resolve, this.delay));
    return this.snapshot(symbol, timeframe);
  }
}

/**
 * Insertion-ordered bars with a hard cap. The production store adds chunked
 * pagination, leases and a request pipeline; this is the Phase 1 contract.
 */
export class DataStore {
  readonly maxBars: number;
  bars: Bar[] = [];

  constructor({ maxBars = 50000 }: { maxBars?: number } = {}) {
    this.maxBars = maxBars;
  }

  get length(): number {
    return this.bars.length;
  }

  setBars(bars: readonly Bar[]): void {
    this.bars = bars.slice(-this.maxBars);
  }

  prepend(bars: readonly Bar[]): number {
    if (!bars.length) return 0;
    const first = this.bars[0];
    const firstTime = first ? first.t : Infinity;
    const older = bars.filter((bar) => bar.t < firstTime);
    if (!older.length) return 0;
    this.bars = [...older, ...this.bars].slice(-this.maxBars);
    return older.length;
  }

  at(index: number): Bar | null {
    return this.bars[index] ?? null;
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
