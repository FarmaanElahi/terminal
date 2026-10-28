/**
 * Upstox V3 adapter for the local candle engine.
 *
 * Only V3 endpoints are used:
 * - /v3/historical-candle/...        completed historical bars
 * - /v3/historical-candle/intraday/... current-session bars
 * - /v3/feed/market-data-feed/authorize (via the WS client) for ticks
 *
 * The adapter never fetches the instrument master. The provider resolves the
 * instrument key from the cached symbol catalog / existing Upstox descriptor
 * map and passes it in `NativeSymbol.instrumentKey`.
 */

import type {
  Bar,
  BarRange,
  BrokerAdapter,
  NativeSymbol,
  Tick,
  TimeframePlan,
} from "../types.js";
import {
  lookbackDaysFor,
  sourceLimitFor,
  utcDateBucket,
} from "../timeframe.js";
import type { LtpcTick } from "./feed-decoder.js";
import { UpstoxWsFeed } from "./upstox-ws-feed.js";

const REST_BASE = "https://api.upstox.com/v3/historical-candle";
const INTRADAY_BASE = "https://api.upstox.com/v3/historical-candle/intraday";
const GENESIS_DATE = "2000-01-01";
const DEFAULT_LIMIT = 500;
const MAX_CHUNKS = 50;
const IST_TIMEZONE = "Asia/Kolkata";

type CandleTuple = readonly [
  timestamp: string,
  open: number | string,
  high: number | string,
  low: number | string,
  close: number | string,
  volume: number | string,
  openInterest?: number | string,
];

interface CandleResponse {
  status?: string;
  data?: { candles?: readonly CandleTuple[] };
}

export interface UpstoxV3AdapterOptions {
  token?: string | null;
  fetchImpl?: typeof fetch;
  now?: () => number;
  restBaseUrl?: string;
  intradayBaseUrl?: string;
}

function formatIstDate(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year ?? "1970"}-${values.month ?? "01"}-${values.day ?? "01"}`;
}

function stepDate(date: string, days: number): string {
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime())) return date;
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return formatIstDate(parsed);
}

function maxSpanDays(unit: string, interval: number): number {
  if (unit === "minutes") return interval <= 15 ? 30 : 90;
  if (unit === "hours") return 90;
  return 3_650;
}

function normalizeCandleTime(raw: string, dailyOrAbove: boolean): number {
  if (dailyOrAbove) {
    const datePart = raw.slice(0, 10);
    const parts = datePart.split("-").map(Number);
    const year = parts[0];
    const month = parts[1];
    const day = parts[2];
    if (
      year !== undefined &&
      month !== undefined &&
      day !== undefined &&
      Number.isFinite(year) &&
      Number.isFinite(month) &&
      Number.isFinite(day)
    ) {
      return Date.UTC(year, month - 1, day);
    }
  }
  return Date.parse(raw);
}

function numberOrZero(value: number | string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseCandles(
  raw: readonly CandleTuple[] | undefined,
  dailyOrAbove: boolean,
): Bar[] {
  if (!Array.isArray(raw)) return [];
  const bars: Bar[] = [];
  for (const entry of raw) {
    if (!Array.isArray(entry) || entry.length < 6) continue;
    const time = normalizeCandleTime(entry[0], dailyOrAbove);
    const open = Number(entry[1]);
    const high = Number(entry[2]);
    const low = Number(entry[3]);
    const close = Number(entry[4]);
    const volume = numberOrZero(entry[5]);
    if (
      !Number.isFinite(time) ||
      time <= 0 ||
      !Number.isFinite(open) ||
      !Number.isFinite(high) ||
      !Number.isFinite(low) ||
      !Number.isFinite(close) ||
      open <= 0 ||
      close <= 0
    ) {
      continue;
    }
    bars.push({
      time,
      open,
      high: Math.max(high, open, close),
      low: Math.min(low, open, close),
      close,
      volume: volume > 0 ? volume : 0,
    });
  }
  return bars.sort((left, right) => left.time - right.time);
}

/** Converts an Upstox LTPC tick to the engine's normalized tick shape. */
export function normalizeUpstoxTick(
  symbol: NativeSymbol,
  tick: LtpcTick,
  now = Date.now(),
): Tick {
  const time =
    tick.ltt > 0
      ? tick.ltt > 1e11
        ? tick.ltt
        : tick.ltt * 1_000
      : now;
  return {
    symbol: symbol.symbol,
    time,
    price: tick.ltp,
    lastQty: tick.ltq,
  };
}

function aggregateIntradayToDaily(bars: readonly Bar[]): Bar | null {
  const first = bars[0];
  const last = bars[bars.length - 1];
  if (!first || !last) return null;
  let high = first.high;
  let low = first.low;
  let volume = 0;
  for (const bar of bars) {
    if (bar.high > high) high = bar.high;
    if (bar.low < low) low = bar.low;
    volume += bar.volume;
  }
  return {
    time: utcDateBucket(first.time),
    open: first.open,
    high,
    low,
    close: last.close,
    volume,
  };
}

export class UpstoxV3Adapter implements BrokerAdapter {
  private readonly fetchImpl: typeof fetch;
  private readonly restBaseUrl: string;
  private readonly intradayBaseUrl: string;
  private readonly now: () => number;
  private token: string | null;

  private feed: UpstoxWsFeed | null = null;
  private readonly tickSubscriptions = new Set<{
    symbols: readonly NativeSymbol[];
    onTick: (tick: Tick) => void;
  }>();
  private keyToSymbol = new Map<string, NativeSymbol>();

  constructor(options: UpstoxV3AdapterOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? (typeof fetch === "function" ? fetch.bind(globalThis) : fetch);
    this.restBaseUrl = (options.restBaseUrl ?? REST_BASE).replace(/\/+$/, "");
    this.intradayBaseUrl = (options.intradayBaseUrl ?? INTRADAY_BASE).replace(/\/+$/, "");
    this.now = options.now ?? (() => Date.now());
    this.token = options.token?.trim() || null;
  }

  setToken(token: string | null): void {
    const clean = token?.trim() || null;
    if (clean === this.token) return;
    this.token = clean;
    if (this.feed) {
      if (clean) {
        this.feed.setToken(clean);
      } else {
        this.feed.dispose();
        this.feed = null;
      }
    }
    this.syncTickFeed();
  }

  async fetchHistorical(
    symbol: NativeSymbol,
    plan: TimeframePlan,
    range: BarRange,
  ): Promise<Bar[]> {
    const unit = plan.sourceUnit;
    const interval = plan.sourceInterval;
    const limit = range.limit && range.limit > 0 ? Math.floor(range.limit) : DEFAULT_LIMIT;
    const sourceLimit = sourceLimitFor(plan, limit);
    const toDate = stepDate(
      formatIstDate(new Date(range.to ?? this.now())),
      1,
    );
    const lookback = lookbackDaysFor(plan, limit);
    const lookbackFrom = stepDate(toDate, -lookback);
    const explicitFrom = range.from
      ? formatIstDate(new Date(range.from))
      : null;
    const fromDate = explicitFrom && explicitFrom < lookbackFrom
      ? explicitFrom
      : lookbackFrom;
    const safeFrom = fromDate < GENESIS_DATE ? GENESIS_DATE : fromDate;
    const dailyOrAbove = unit === "days";

    return this.fetchHistoricalChunked(
      symbol.instrumentKey,
      unit,
      interval,
      safeFrom,
      toDate,
      sourceLimit,
      dailyOrAbove,
    );
  }

  async fetchIntraday(
    symbol: NativeSymbol,
    plan: TimeframePlan,
  ): Promise<Bar[]> {
    const dailyOrAbove = plan.sourceUnit === "days";
    const bars = await this.fetchIntradayBars(
      symbol.instrumentKey,
      plan.sourceUnit,
      plan.sourceInterval,
      dailyOrAbove,
    );
    if (bars.length > 0 || !dailyOrAbove) return bars;

    // Some instruments don't expose intraday days/1. Build today's daily bar
    // from the current session's 1-minute candles instead.
    const minuteBars = await this.fetchIntradayBars(
      symbol.instrumentKey,
      "minutes",
      1,
      false,
    );
    const daily = aggregateIntradayToDaily(minuteBars);
    return daily ? [daily] : [];
  }

  async fetchLiveBar(
    symbol: NativeSymbol,
    plan: TimeframePlan,
  ): Promise<Bar | null> {
    const bars = await this.fetchIntraday(symbol, plan);
    return bars[bars.length - 1] ?? null;
  }

  subscribeTicks(
    symbols: readonly NativeSymbol[],
    onTick: (tick: Tick) => void,
  ): () => void {
    const entry = { symbols, onTick };
    this.tickSubscriptions.add(entry);
    this.syncTickFeed();
    return () => {
      this.tickSubscriptions.delete(entry);
      this.syncTickFeed();
    };
  }

  dispose(): void {
    this.tickSubscriptions.clear();
    this.feed?.dispose();
    this.feed = null;
    this.keyToSymbol.clear();
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    return headers;
  }

  private async requestCandles(url: string): Promise<Bar[]> {
    const response = await this.fetchImpl(url, {
      headers: this.headers(),
    });
    if (!response.ok) {
      throw new Error(`Upstox HTTP ${response.status}`);
    }
    const body = (await response.json()) as CandleResponse;
    const dailyOrAbove = url.includes("/days/");
    return parseCandles(body.data?.candles, dailyOrAbove);
  }

  private async fetchHistoricalChunked(
    instrumentKey: string,
    unit: string,
    interval: number,
    fromDate: string,
    toDate: string,
    targetLimit: number,
    dailyOrAbove: boolean,
  ): Promise<Bar[]> {
    const map = new Map<number, Bar>();
    const span = maxSpanDays(unit, interval);
    let sliceTo = toDate;
    let chunks = 0;

    while (sliceTo >= fromDate && chunks < MAX_CHUNKS) {
      chunks += 1;
      const candidateFrom = stepDate(sliceTo, -span);
      const sliceFrom = candidateFrom < fromDate ? fromDate : candidateFrom;
      const url = `${this.restBaseUrl}/${encodeURIComponent(instrumentKey)}/${unit}/${interval}/${sliceTo}/${sliceFrom}`;
      let bars: Bar[];
      try {
        bars = await this.requestCandles(url);
      } catch (error) {
        if (map.size > 0) break;
        throw error;
      }
      for (const bar of bars) map.set(bar.time, bar);
      if (map.size >= targetLimit) break;
      if (sliceFrom <= fromDate) break;
      sliceTo = stepDate(sliceFrom, -1);
    }

    return [...map.values()].sort((left, right) => left.time - right.time);
  }

  private async fetchIntradayBars(
    instrumentKey: string,
    unit: string,
    interval: number,
    dailyOrAbove: boolean,
  ): Promise<Bar[]> {
    const url = `${this.intradayBaseUrl}/${encodeURIComponent(instrumentKey)}/${unit}/${interval}`;
    const response = await this.fetchImpl(url, { headers: this.headers() });
    if (!response.ok) {
      if (response.status === 404) return [];
      throw new Error(`Upstox HTTP ${response.status}`);
    }
    const body = (await response.json()) as CandleResponse;
    return parseCandles(body.data?.candles, dailyOrAbove);
  }

  private syncTickFeed(): void {
    const entries = [...this.tickSubscriptions];
    if (!this.token || entries.length === 0) {
      this.feed?.dispose();
      this.feed = null;
      this.keyToSymbol.clear();
      return;
    }

    const keyToSymbol = new Map<string, NativeSymbol>();
    for (const entry of entries) {
      for (const symbol of entry.symbols) {
        if (!symbol.instrumentKey) continue;
        keyToSymbol.set(symbol.instrumentKey, symbol);
      }
    }
    if (keyToSymbol.size === 0) {
      this.feed?.dispose();
      this.feed = null;
      this.keyToSymbol.clear();
      return;
    }

    this.keyToSymbol = keyToSymbol;

    if (!this.feed) {
      this.feed = new UpstoxWsFeed({
        onTick: (tick) => this.handleTick(tick),
      });
    }
    this.feed.setToken(this.token);
    this.feed.subscribe([...keyToSymbol.keys()]);
  }

  private handleTick(tick: LtpcTick): void {
    const symbol = this.keyToSymbol.get(tick.instrumentKey);
    if (!symbol) return;
    const normalized = normalizeUpstoxTick(symbol, tick, this.now());
    for (const entry of this.tickSubscriptions) {
      if (entry.symbols.some((candidate) => candidate.symbol === symbol.symbol)) {
        entry.onTick(normalized);
      }
    }
  }
}
