/**
 * Upstox V3 market-data provider.
 *
 * Public historical and intraday candles are normalized for the chart feed:
 * - instrument keys are percent-encoded while symbols stay human-readable;
 * - historical requests use a one-day-ahead `to_date` boundary and chunk long
 *   ranges to respect Upstox's per-interval limits;
 * - the current session is merged from the intraday endpoint (and compounded
 *   into the active weekly/monthly candle);
 * - trading holidays and the 09:15–15:30 IST session drive calendars and live
 *   polling guards;
 * - the instrument master is filtered to equities, ETFs, indices, and futures;
 *   option contracts are excluded until an option-chain surface exists;
 * - live updates are provider-owned polling until a WebSocket mode is enabled.
 */

import type {
  BarRange,
  DataProvider,
  OHLCV,
  ProviderInfo,
  SymbolDescriptor,
  SymbolInfo,
} from "@luxalgo/vela/plugin";
import type {
  Bar,
  SessionInfo,
  Timeframe,
  UpstoxBarRange,
  UpstoxCalendarWindow,
  UpstoxSymbolDescriptor,
} from "./types.js";
import { formatTimeframe } from "./timeframe.js";
import { normalizeBars } from "./normalize.js";

const REST_BASE = "https://api.upstox.com/v3/historical-candle";
const INTRADAY_BASE = "https://api.upstox.com/v3/historical-candle/intraday";
const HOLIDAYS_URL = "https://api.upstox.com/v2/market/holidays";
const DEFAULT_INSTRUMENTS_URL = "https://pub-903efeeb18cf4819819b7391ccfb24b7.r2.dev/complete.json.gz";
const GENESIS_DATE = "2000-01-01";
const DEFAULT_LIMIT = 1000;
const DEFAULT_POLL_INTERVAL_MS = 5000;
const RATE_LIMIT_COOLDOWN_MS = 15_000;
const IST_TIMEZONE = "Asia/Kolkata";

export type UpstoxExchange = "NSE" | "BSE" | "MCX";

const EQUITY_SESSION: SessionInfo = {
  timezone: IST_TIMEZONE,
  open: "09:15",
  close: "15:30",
  weekdays: [1, 2, 3, 4, 5],
};

const MCX_SESSION: SessionInfo = {
  timezone: IST_TIMEZONE,
  open: "09:00",
  close: "23:30",
  weekdays: [1, 2, 3, 4, 5],
};

function sessionFor(exchange: UpstoxExchange): SessionInfo {
  return exchange === "MCX" ? MCX_SESSION : EQUITY_SESSION;
}

const SUPPORTED_TIMEFRAMES: readonly Timeframe[] = [
  "1m", "2m", "3m", "5m", "10m", "15m", "30m", "45m",
  "1h", "2h", "3h", "4h", "5h",
  "1D", "1W", "1M",
];

export interface UpstoxTimeframePlan {
  kind: "intraday" | "daily" | "weekly" | "monthly";
  unit: "minutes" | "hours" | "days" | "weeks" | "months";
  interval: number;
}

export interface UpstoxProviderOptions {
  /** REST root, normally `https://api.upstox.com/v3/historical-candle`. */
  restBaseUrl?: string;
  /** Intraday root, normally `.../v3/historical-candle/intraday`. */
  intradayBaseUrl?: string;
  /** Holiday endpoint; public data is available without a token. */
  holidaysUrl?: string;
  /** Instrument master roots; defaults to the complete NSE/BSE/MCX gzip file. */
  instrumentUrls?: readonly string[];
  /** Exchanges to expose from the instrument master. Defaults to NSE, BSE, and MCX. */
  exchanges?: readonly UpstoxExchange[];
  /** Include indices in symbol discovery. Defaults to true. */
  includeIndices?: boolean;
  /** Optional bearer token. Public candle endpoints currently work without one. */
  accessToken?: string;
  fetch?: typeof fetch;
  defaultLimit?: number;
  lookaheadDays?: number;
  /** Provider-owned polling cadence for live bars. */
  pollIntervalMs?: number;
  /** Clock seam for deterministic tests and host-controlled replay. */
  now?: () => number;
}

export interface UpstoxProviderConfig {
  accessToken?: string | null;
  pollIntervalMs?: number;
}

interface UpstoxInstrument {
  segment?: string;
  name?: string;
  exchange?: string;
  isin?: string;
  instrument_type?: string;
  instrument_key?: string;
  tick_size?: number | string;
  trading_symbol?: string;
  short_name?: string;
  security_type?: string;
  asset_type?: string;
  underlying_type?: string;
  underlying_symbol?: string;
  asset_symbol?: string;
}

interface UpstoxHoliday {
  date?: string;
  description?: string;
  holiday_type?: string;
  closed_exchanges?: readonly string[];
  open_exchanges?: readonly { exchange?: string; start_time?: number; end_time?: number }[];
}

interface UpstoxCandleResponse {
  status?: string;
  data?: { candles?: readonly (readonly [string, number | string, number | string, number | string, number | string, number | string, number | string])[] };
}

type RawCandle = readonly [string, number | string, number | string, number | string, number | string, number | string, number | string];

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (typeof error === "object" && error !== null && "name" in error &&
      (error as { name?: unknown }).name === "AbortError")
  );
}

/** Resolve a provider timeframe to the native Upstox V3 plan. */
export function resolveUpstoxTimeframePlan(timeframe: Timeframe): UpstoxTimeframePlan | null {
  const id = formatTimeframe(timeframe);
  if (id === "1D") return { kind: "daily", unit: "days", interval: 1 };
  if (id === "1W") return { kind: "weekly", unit: "weeks", interval: 1 };
  if (id === "1M") return { kind: "monthly", unit: "months", interval: 1 };
  const minutes = /^([0-9]+)m$/.exec(id);
  if (minutes) {
    const value = Number(minutes[1]);
    if (Number.isSafeInteger(value) && value >= 1 && value <= 300) {
      return { kind: "intraday", unit: "minutes", interval: value };
    }
    return null;
  }
  const hours = /^([0-9]+)h$/.exec(id);
  if (hours) {
    const value = Number(hours[1]);
    if (Number.isSafeInteger(value) && value >= 1 && value <= 5) {
      return { kind: "intraday", unit: "hours", interval: value };
    }
    return null;
  }
  return null;
}

/** Maximum calendar-day span accepted by Upstox V3 for one request. */
export function maxUpstoxSpanDays(unit: UpstoxTimeframePlan["unit"], interval: number): number {
  if (unit === "minutes") return interval <= 15 ? 30 : 90;
  if (unit === "hours") return 90;
  if (unit === "days") return 3650;
  return 7300;
}

function lookbackDaysForLimit(plan: UpstoxTimeframePlan, limit: number): number {
  const max = maxUpstoxSpanDays(plan.unit, plan.interval);
  if (plan.kind === "intraday") {
    const minutes = plan.unit === "hours" ? plan.interval * 60 : plan.interval;
    const barsPerSession = Math.max(1, Math.floor(375 / minutes));
    const sessions = Math.ceil(limit / barsPerSession);
    return Math.min(max, Math.max(3, Math.ceil(sessions * 1.6) + 3));
  }
  if (plan.kind === "daily") return Math.min(max, Math.max(5, Math.ceil(limit * 1.6) + 5));
  if (plan.kind === "weekly") return Math.min(max, Math.max(14, Math.ceil(limit * 7 * 1.5) + 10));
  return Math.min(max, Math.max(31, Math.ceil(limit * 31) + 20));
}

export function formatUpstoxIstDate(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${value.year ?? "1970"}-${value.month ?? "01"}-${value.day ?? "01"}`;
}

export function stepUpstoxDate(date: string, days: number): string {
  const parsed = new Date(`${date}T00:00:00Z`);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return formatUpstoxIstDate(parsed);
}

function startOfIstDate(date: string): number {
  return new Date(`${date}T00:00:00+05:30`).getTime();
}

function utcDateFromIst(time: number): number {
  const date = formatUpstoxIstDate(new Date(time));
  const [year, month, day] = date.split("-").map(Number);
  return Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1);
}

function mondayOfWeek(time: number): number {
  const date = new Date(time);
  const day = date.getUTCDay();
  const diff = date.getUTCDate() - day + (day === 0 ? -6 : 1);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), diff);
}

function firstOfMonth(time: number): number {
  const date = new Date(time);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
}

export function normalizeUpstoxCandleTime(raw: string, plan: UpstoxTimeframePlan): number {
  if (plan.kind === "daily" || plan.kind === "weekly" || plan.kind === "monthly") {
    const date = raw.slice(0, 10);
    const [year, month, day] = date.split("-").map(Number);
    const anchor = Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1);
    if (plan.kind === "weekly") return mondayOfWeek(anchor);
    if (plan.kind === "monthly") return firstOfMonth(anchor);
    return anchor;
  }
  return Date.parse(raw);
}

function rawCandleToBar(raw: RawCandle, plan: UpstoxTimeframePlan): Bar | null {
  const t = normalizeUpstoxCandleTime(raw[0], plan);
  const o = Number(raw[1]);
  const h = Number(raw[2]);
  const l = Number(raw[3]);
  const c = Number(raw[4]);
  const v = Number(raw[5]);
  if (!Number.isFinite(t) || !Number.isFinite(o) || !Number.isFinite(h) || !Number.isFinite(l) || !Number.isFinite(c)) {
    return null;
  }
  return { t, o, h, l, c, v: Number.isFinite(v) ? v : 0 };
}

function parseCandles(data: UpstoxCandleResponse | null, plan: UpstoxTimeframePlan): Bar[] {
  const raw = data?.data?.candles;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((entry): entry is RawCandle => Array.isArray(entry) && entry.length >= 6)
    .map((entry) => rawCandleToBar(entry, plan))
    .filter((bar): bar is Bar => bar !== null)
    .sort((left, right) => left.t - right.t);
}

export function mergeUpstoxCandles(historical: readonly Bar[], live: readonly Bar[]): Bar[] {
  const map = new Map<number, Bar>();
  for (const bar of historical) map.set(bar.t, bar);
  for (const bar of live) map.set(bar.t, bar);
  return [...map.values()].sort((left, right) => left.t - right.t);
}

function decimalPlaces(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const text = value.toString();
  const dot = text.indexOf(".");
  return dot < 0 ? 0 : text.slice(dot + 1).replace(/0+$/, "").length;
}

const NSE_EQUITY_SERIES = new Set(["EQ", "BE", "SM", "ST", "BZ", "IT", "SZ"]);
const BSE_EQUITY_SERIES = new Set(["A", "B", "X", "XT", "T", "MT", "Z", "ZP", "M", "P", "MS", "TS"]);
const OPTION_TYPES = new Set(["CE", "PE"]);

function isEtfInstrument(
  instrument: UpstoxInstrument,
  segment: string,
  isin: string,
): boolean {
  const instrumentType = (instrument.instrument_type ?? "").toUpperCase();
  if (segment === "NSE_EQ" && isin.startsWith("INF")) return true;
  if (segment === "BSE_EQ" && instrumentType === "E") return true;
  const haystack = [
    instrument.name,
    instrument.trading_symbol,
    instrument.short_name,
  ]
    .filter(Boolean)
    .join(" ")
    .toUpperCase();
  return /\bETF\b/.test(haystack) || /\bBEES\b/.test(haystack);
}

function descriptorFor(instrument: UpstoxInstrument): UpstoxSymbolDescriptor | null {
  const instrumentKey = instrument.instrument_key?.trim();
  const ticker = (instrument.trading_symbol || instrument.name || instrumentKey)?.trim();
  if (!instrumentKey || !ticker) return null;
  const segment = instrument.segment ?? "";
  const exchange = (instrument.exchange || segment.split("_")[0] || "").toUpperCase();
  if (exchange !== "NSE" && exchange !== "BSE" && exchange !== "MCX") return null;
  const instrumentType = (instrument.instrument_type ?? "").toUpperCase();
  const isin = (instrument.isin ?? "").toUpperCase();
  const isIndex = segment.endsWith("_INDEX") || instrumentType === "INDEX";
  const isFuture = segment.endsWith("_FO") && instrumentType === "FUT";
  const isEtf = isEtfInstrument(instrument, segment, isin);
  const type = isIndex
    ? "index"
    : isFuture
      ? exchange === "MCX" ? "commodity" : "future"
      : isEtf ? "etf" : "equity";
  const underlying = (instrument.underlying_symbol || instrument.asset_symbol)?.trim();
  const tickSize = Number(instrument.tick_size);
  return {
    ticker,
    description: instrument.name || ticker,
    name: instrument.name || ticker,
    type,
    ...(isFuture && underlying ? { group: underlying } : {}),
    market: segment,
    exchange,
    prefix: exchange,
    currency: "INR",
    timezone: IST_TIMEZONE,
    session: sessionFor(exchange),
    ...(Number.isFinite(tickSize) ? { minTick: tickSize, priceScale: decimalPlaces(tickSize) } : {}),
    supportedTimeframes: SUPPORTED_TIMEFRAMES,
  };
}

async function decodeInstrumentResponse(response: Response): Promise<unknown> {
  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const gzip = bytes[0] === 0x1f && bytes[1] === 0x8b;
  if (!gzip) {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  }
  if (typeof DecompressionStream !== "function") {
    throw new UpstoxError("Upstox instrument files require gzip decompression support.", {
      code: "parse",
      provider: "upstox",
    });
  }
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream("gzip"));
  return JSON.parse(await new Response(stream).text()) as unknown;
}

const LISTING_PREFIXES = new Set(["NSE", "BSE", "MCX"]);

function toVenueTicker(ticker: string): string {
  const colon = ticker.indexOf(":");
  if (colon <= 0) return ticker;
  const prefix = ticker.slice(0, colon).toUpperCase();
  return LISTING_PREFIXES.has(prefix) ? ticker.slice(colon + 1) : ticker;
}

function toProviderTimeframe(timeframe: string): Timeframe {
  const raw = timeframe.trim();
  if (raw === "D") return "1D";
  if (raw === "W") return "1W";
  if (raw === "M") return "1M";
  if (/^\d+$/.test(raw)) return `${raw}m` as Timeframe;
  if (/^\d+[smhDWM]$/.test(raw)) return raw as Timeframe;
  throw new UpstoxError(`Upstox does not serve ${timeframe}.`, {
    code: "unsupported",
    provider: "upstox",
  });
}

function toVelaTimeframe(timeframe: string): string {
  const minutes = /^(\d+)m$/.exec(timeframe);
  if (minutes?.[1]) return minutes[1];
  const hours = /^(\d+)h$/.exec(timeframe);
  if (hours?.[1]) return String(Number(hours[1]) * 60);
  return timeframe;
}

function toVelaBar(bar: Bar): OHLCV {
  return {
    time: bar.t,
    open: bar.o,
    high: bar.h,
    low: bar.l,
    close: bar.c,
    volume: bar.v,
  };
}

class UpstoxError extends Error {
  readonly code: "unsupported" | "network" | "http" | "rate-limit" | "parse" | "aborted" | "unknown-symbol";
  readonly provider: string;
  readonly status?: number;

  constructor(message: string, options: { code: UpstoxError["code"]; provider?: string; status?: number; cause?: unknown }) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "UpstoxError";
    this.code = options.code;
    this.provider = options.provider ?? "upstox";
    if (options.status !== undefined) this.status = options.status;
  }
}

/**
 * Upstox provider. Live subscriptions use provider-owned polling; `pollIntervalMs`
 * can be configured while a future WebSocket mode is added without changing the
 * feed contract.
 */
export class UpstoxProvider implements DataProvider {
  private readonly restBaseUrl: string;
  private readonly intradayBaseUrl: string;
  private readonly holidaysUrl: string;
  private readonly instrumentUrls: readonly string[];
  private readonly exchanges: readonly UpstoxExchange[];
  private readonly includeIndices: boolean;
  private readonly fetchImpl: typeof fetch | null;
  private readonly defaultLimit: number;
  private readonly lookaheadDays: number;
  private readonly now: () => number;
  private accessToken: string | null;
  private pollIntervalMs: number;

  private readonly descriptors: UpstoxSymbolDescriptor[] = [];
  private readonly byTicker = new Map<string, UpstoxSymbolDescriptor>();
  private readonly keyByTicker = new Map<string, string>();
  private readonly descriptorByKey = new Map<string, UpstoxSymbolDescriptor>();
  private symbolsPromise: Promise<readonly UpstoxSymbolDescriptor[]> | null = null;
  private holidays: readonly UpstoxHoliday[] | null = null;
  private holidaysPromise: Promise<readonly UpstoxHoliday[]> | null = null;
  private rateLimitedUntil = 0;

  constructor(options: UpstoxProviderOptions = {}) {
    this.restBaseUrl = (options.restBaseUrl ?? REST_BASE).replace(/\/+$/, "");
    this.intradayBaseUrl = (options.intradayBaseUrl ?? INTRADAY_BASE).replace(/\/+$/, "");
    this.holidaysUrl = options.holidaysUrl ?? HOLIDAYS_URL;
    this.exchanges = options.exchanges?.length ? [...options.exchanges] : ["NSE", "BSE", "MCX"];
    this.instrumentUrls = options.instrumentUrls?.length
      ? [...options.instrumentUrls]
      : [DEFAULT_INSTRUMENTS_URL];
    this.includeIndices = options.includeIndices ?? true;
    this.fetchImpl = options.fetch ?? (typeof fetch === "function" ? fetch.bind(globalThis) : null);
    this.defaultLimit = Math.max(1, Math.floor(options.defaultLimit ?? DEFAULT_LIMIT));
    this.lookaheadDays = Math.max(0, Math.floor(options.lookaheadDays ?? 1));
    this.accessToken = options.accessToken?.trim() || null;
    this.pollIntervalMs = Math.max(250, options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS);
    this.now = options.now ?? (() => Date.now());
  }

  configure(config: unknown): void {
    if (!config || typeof config !== "object") return;
    const next = config as UpstoxProviderConfig;
    if (next.accessToken !== undefined) {
      this.accessToken = next.accessToken?.trim() || null;
    }
    if (next.pollIntervalMs !== undefined) {
      this.pollIntervalMs = Math.max(250, next.pollIntervalMs);
    }
  }

  info(): ProviderInfo {
    return {
      name: "upstox",
      displayName: "Upstox",
      requiresApiKey: false,
      supportedTimeframes: SUPPORTED_TIMEFRAMES.map(toVelaTimeframe),
      capabilities: {
        enumerate: true,
        stream: true,
        symbolInfo: true,
      },
    };
  }

  async listSymbols(): Promise<SymbolDescriptor[]> {
    if (!this.symbolsPromise) {
      this.symbolsPromise = this.fetchSymbols().catch((error: unknown) => {
        this.symbolsPromise = null;
        throw error;
      });
    }
    return [...(await this.symbolsPromise)];
  }

  async getSymbolInfo(ticker: string): Promise<SymbolInfo | undefined> {
    await this.listSymbols();
    const clean = toVenueTicker(ticker);
    const descriptor = this.byTicker.get(clean.toUpperCase())
      ?? this.descriptorByKey.get(clean);
    if (!descriptor) return undefined;
    return {
      ticker: descriptor.ticker,
      description: descriptor.description,
      name: descriptor.name,
      type: descriptor.type,
      prefix: descriptor.prefix,
      exchange: descriptor.exchange,
      currency: descriptor.currency,
      timezone: descriptor.timezone,
      session: descriptor.session,
      ...(descriptor.minTick !== undefined ? { minTick: descriptor.minTick } : {}),
      ...(descriptor.priceScale !== undefined ? { priceScale: descriptor.priceScale } : {}),
      supportedTimeframes: descriptor.supportedTimeframes,
      dataStatus: "polling",
    };
  }

  async getBars(ticker: string, timeframe: string, range: BarRange): Promise<OHLCV[]> {
    const bars = await this.fetchBars(toVenueTicker(ticker), toProviderTimeframe(timeframe), range);
    return bars.map(toVelaBar);
  }

  private async fetchBars(ticker: string, timeframe: Timeframe, range: UpstoxBarRange): Promise<readonly Bar[]> {
    if (range.signal?.aborted) throw new UpstoxError("Upstox request aborted.", {
      code: "aborted",
      provider: "upstox",
    });
    const plan = resolveUpstoxTimeframePlan(timeframe);
    if (!plan) {
      throw new UpstoxError(`Upstox does not serve ${formatTimeframe(timeframe)}.`, {
        code: "unsupported",
        provider: "upstox",
      });
    }
    const instrumentKey = await this.instrumentKeyFor(ticker);
    const limit = Math.max(1, Math.floor(range.limit ?? this.defaultLimit));
    const nominalTo = range.to != null && Number.isFinite(range.to) ? new Date(range.to - 1) : new Date(this.now());
    const today = formatUpstoxIstDate(new Date(this.now()));
    const toDate = stepUpstoxDate(formatUpstoxIstDate(nominalTo), this.lookaheadDays);
    const lookback = lookbackDaysForLimit(plan, limit);
    const defaultFrom = stepUpstoxDate(toDate, -(lookback - 1));
    const explicitFrom = range.from != null && Number.isFinite(range.from)
      ? formatUpstoxIstDate(new Date(range.from))
      : defaultFrom;
    const fromDate = explicitFrom < defaultFrom ? explicitFrom : defaultFrom;

    const historical = await this.fetchHistorical(instrumentKey, plan, fromDate, toDate, limit, range.signal);
    const liveQuery = range.to == null || range.to >= startOfIstDate(today);
    let bars = historical;
    if (liveQuery) {
      const exchange: UpstoxExchange = instrumentKey.startsWith("MCX_")
        ? "MCX"
        : instrumentKey.startsWith("BSE_")
          ? "BSE"
          : "NSE";
      const tradingDay = await this.isTradingDay(today, exchange);
      const coversToday = historical.some((bar) => formatUpstoxIstDate(new Date(bar.t)) >= today);
      const needsLive = tradingDay && (plan.kind === "weekly" || plan.kind === "monthly" || !coversToday);
      if (needsLive) {
        bars = await this.mergeLive(instrumentKey, plan, historical, range.signal);
      }
    }

    let result = mergeUpstoxCandles(bars, []);
    if (range.from != null) result = result.filter((bar) => bar.t >= range.from!);
    if (range.to != null) result = result.filter((bar) => bar.t < range.to!);
    if (result.length > limit) result = result.slice(-limit);
    return normalizeBars(result);
  }

  subscribe(
    ticker: string,
    timeframe: string,
    onBar: (bar: OHLCV) => void,
    options?: { session?: string; signal?: AbortSignal },
  ): () => void {
    if (options?.signal?.aborted) return () => {};
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const controller = new AbortController();
    const cleanup = (): void => {
      if (stopped) return;
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
      controller.abort();
      options?.signal?.removeEventListener("abort", cleanup);
    };
    const poll = async (): Promise<void> => {
      if (stopped) return;
      try {
        const bars = await this.fetchBars(toVenueTicker(ticker), toProviderTimeframe(timeframe), {
          limit: 2,
          signal: controller.signal,
        });
        if (!stopped) {
          for (const bar of bars) onBar(toVelaBar(bar));
        }
      } catch {
        // A transient poll failure must not tear down the subscription.
      }
      if (!stopped) timer = setTimeout(() => void poll(), this.pollIntervalMs);
    };
    options?.signal?.addEventListener("abort", cleanup, { once: true });
    void poll();
    return cleanup;
  }

  async getCalendar(
    ticker: string,
    range: { from: number; to: number; session?: string },
  ): Promise<ReadonlyArray<UpstoxCalendarWindow>> {
    const exchange = await this.exchangeFor(toVenueTicker(ticker));
    const fromDate = formatUpstoxIstDate(new Date(range.from));
    const toDate = formatUpstoxIstDate(new Date(range.to));
    const windows: UpstoxCalendarWindow[] = [];
    let cursor = fromDate;
    let guard = 0;
    while (cursor <= toDate && guard < 370) {
      guard += 1;
      if (await this.isTradingDay(cursor, exchange)) {
        const session = sessionFor(exchange);
        const open = new Date(`${cursor}T${session.open}:00+05:30`).getTime();
        const close = new Date(`${cursor}T${session.close}:00+05:30`).getTime();
        if (Number.isFinite(open) && Number.isFinite(close) && close > open) windows.push([open, close]);
      }
      cursor = stepUpstoxDate(cursor, 1);
    }
    return windows;
  }

  // ── Instrument master ─────────────────────────────────────────────────────

  private async instrumentKeyFor(ticker: string): Promise<string> {
    const clean = ticker.trim();
    if (clean.includes("|")) return clean;
    await this.listSymbols();
    const key = this.keyByTicker.get(clean.toUpperCase());
    if (!key) {
      throw new UpstoxError(`Unknown Upstox instrument "${ticker}".`, {
        code: "unknown-symbol",
        provider: "upstox",
      });
    }
    return key;
  }

  private async exchangeFor(ticker: string): Promise<UpstoxExchange> {
    await this.listSymbols();
    const descriptor = this.byTicker.get(ticker.trim().toUpperCase())
      ?? this.descriptorByKey.get(ticker.trim());
    return descriptor?.exchange === "BSE" ? "BSE" : descriptor?.exchange === "MCX" ? "MCX" : "NSE";
  }

  private async fetchSymbols(): Promise<readonly UpstoxSymbolDescriptor[]> {
    const seen = new Set<string>();
    let failures = 0;
    for (const url of this.instrumentUrls) {
      try {
        const response = await this.request(url);
        if (!response.ok) {
          failures += 1;
          continue;
        }
        const data = await decodeInstrumentResponse(response);
        if (!Array.isArray(data)) continue;
        const priority = new Map(this.exchanges.map((exchange, index) => [exchange, index]));
        const ordered = [...data].sort((left, right) => {
          const leftExchange = left && typeof left === "object" ? String((left as UpstoxInstrument).exchange ?? "").toUpperCase() : "";
          const rightExchange = right && typeof right === "object" ? String((right as UpstoxInstrument).exchange ?? "").toUpperCase() : "";
          return (priority.get(leftExchange as UpstoxExchange) ?? 99) - (priority.get(rightExchange as UpstoxExchange) ?? 99);
        });
        for (const raw of ordered) {
          if (raw === null || typeof raw !== "object") continue;
          const instrument = raw as UpstoxInstrument;
          const segment = instrument.segment ?? "";
          const exchange = (instrument.exchange ?? "").toUpperCase();
          if (!this.exchanges.includes(exchange as UpstoxExchange)) continue;
          const instrumentType = (instrument.instrument_type ?? "").toUpperCase();
          const isin = (instrument.isin ?? "").toUpperCase();
          const isEquity = (segment === "NSE_EQ" && NSE_EQUITY_SERIES.has(instrumentType))
            || (segment === "BSE_EQ" && BSE_EQUITY_SERIES.has(instrumentType));
          const isEtf = (segment === "NSE_EQ" || segment === "BSE_EQ")
            && !OPTION_TYPES.has(instrumentType)
            && isEtfInstrument(instrument, segment, isin);
          const isIndex = segment === "NSE_INDEX" || segment === "BSE_INDEX";
          const isFuture = (segment === "NSE_FO" || segment === "BSE_FO" || segment === "MCX_FO")
            && instrumentType === "FUT";
          if (!isEquity && !isEtf && !(this.includeIndices && isIndex) && !isFuture) continue;
          // BSE puts mutual-fund units in the equity segment and marks them as
          // B. Their INF ISINs keep them out of the stock autocomplete unless
          // the name/short name is unambiguously an ETF.
          if (isin.startsWith("INF") && !isEtf) continue;
          const descriptor = descriptorFor(instrument);
          if (!descriptor) continue;
          const key = descriptor.ticker.toUpperCase();
          if (seen.has(key)) continue;
          seen.add(key);
          this.descriptors.push(descriptor);
          this.byTicker.set(key, descriptor);
          if (instrument.instrument_key) {
            this.keyByTicker.set(key, instrument.instrument_key);
            this.descriptorByKey.set(instrument.instrument_key, descriptor);
          }
        }
      } catch {
        failures += 1;
      }
    }
    if (this.descriptors.length === 0 && failures > 0) {
      throw new UpstoxError("Upstox instrument master could not be loaded.", {
        code: "network",
        provider: "upstox",
      });
    }
    const exchangePriority = new Map(this.exchanges.map((exchange, index) => [exchange, index]));
    this.descriptors.sort((left, right) => {
      const leftPriority = exchangePriority.get(left.exchange as UpstoxExchange) ?? 99;
      const rightPriority = exchangePriority.get(right.exchange as UpstoxExchange) ?? 99;
      return leftPriority - rightPriority || left.ticker.localeCompare(right.ticker);
    });
    return this.descriptors;
  }

  // ── Historical and intraday requests ─────────────────────────────────────

  private async fetchHistorical(
    instrumentKey: string,
    plan: UpstoxTimeframePlan,
    fromDate: string,
    toDate: string,
    limit: number,
    signal?: AbortSignal,
  ): Promise<Bar[]> {
    if (toDate < GENESIS_DATE || fromDate > toDate) return [];
    const maxSpan = maxUpstoxSpanDays(plan.unit, plan.interval);
    const bars = new Map<number, Bar>();
    let cursor = toDate;
    let guard = 0;
    let safeFrom = fromDate < GENESIS_DATE ? GENESIS_DATE : fromDate;
    if (safeFrom > cursor) return [];
    while (cursor >= safeFrom && guard < 50) {
      guard += 1;
      const candidate = stepUpstoxDate(cursor, -maxSpan + 1);
      const sliceFrom = candidate < safeFrom ? safeFrom : candidate;
      try {
        const result = await this.fetchHistoricalSlice(instrumentKey, plan, sliceFrom, cursor, signal);
        for (const bar of result) bars.set(bar.t, bar);
      } catch (error) {
        if (error instanceof UpstoxError && (error.code === "rate-limit" || error.code === "aborted")) break;
        throw error;
      }
      if (bars.size >= limit * 2 && sliceFrom === safeFrom) break;
      cursor = stepUpstoxDate(sliceFrom, -1);
      if (cursor < GENESIS_DATE) break;
    }
    return [...bars.values()].sort((left, right) => left.t - right.t);
  }

  private async fetchHistoricalSlice(
    instrumentKey: string,
    plan: UpstoxTimeframePlan,
    fromDate: string,
    toDate: string,
    signal?: AbortSignal,
  ): Promise<Bar[]> {
    const url = `${this.restBaseUrl}/${encodeURIComponent(instrumentKey)}/${plan.unit}/${plan.interval}/${toDate}/${fromDate}`;
    const response = await this.requestJson<UpstoxCandleResponse>(url, signal);
    return parseCandles(response, plan);
  }

  private async mergeLive(
    instrumentKey: string,
    plan: UpstoxTimeframePlan,
    historical: readonly Bar[],
    signal?: AbortSignal,
  ): Promise<Bar[]> {
    try {
      if (plan.kind === "weekly" || plan.kind === "monthly") {
        const daily = await this.fetchTodayDaily(instrumentKey, signal);
        if (!daily) return [...historical];
        if (plan.kind === "weekly") return mergeWeeklyLive(historical, daily);
        return mergeMonthlyLive(historical, daily);
      }
      if (plan.kind === "daily") {
        const daily = await this.fetchTodayDaily(instrumentKey, signal);
        return daily ? mergeUpstoxCandles(historical, [daily]) : [...historical];
      }
      const live = await this.fetchIntraday(instrumentKey, plan, signal);
      return mergeUpstoxCandles(historical, live);
    } catch {
      return [...historical];
    }
  }

  private async fetchIntraday(
    instrumentKey: string,
    plan: UpstoxTimeframePlan,
    signal?: AbortSignal,
  ): Promise<Bar[]> {
    const url = `${this.intradayBaseUrl}/${encodeURIComponent(instrumentKey)}/${plan.unit}/${plan.interval}`;
    const response = await this.requestJson<UpstoxCandleResponse>(url, signal);
    return parseCandles(response, plan);
  }

  private async fetchTodayDaily(instrumentKey: string, signal?: AbortSignal): Promise<Bar | null> {
    const dailyPlan: UpstoxTimeframePlan = { kind: "daily", unit: "days", interval: 1 };
    const dayBars = await this.fetchIntraday(instrumentKey, dailyPlan, signal);
    if (dayBars.length > 0) return dayBars[dayBars.length - 1] ?? null;
    const minutePlan: UpstoxTimeframePlan = { kind: "intraday", unit: "minutes", interval: 1 };
    const minutes = await this.fetchIntraday(instrumentKey, minutePlan, signal);
    if (minutes.length === 0) return null;
    const first = minutes[0];
    const last = minutes[minutes.length - 1];
    if (!first || !last) return null;
    let high = first.h;
    let low = first.l;
    let volume = 0;
    for (const bar of minutes) {
      if (bar.h > high) high = bar.h;
      if (bar.l < low) low = bar.l;
      volume += bar.v;
    }
    return { t: utcDateFromIst(first.t), o: first.o, h: high, l: low, c: last.c, v: volume };
  }

  // ── Holidays and HTTP ─────────────────────────────────────────────────────

  private async isTradingDay(date: string, exchange: UpstoxExchange = "NSE"): Promise<boolean> {
    const day = new Date(`${date}T12:00:00+05:30`).getUTCDay();
    if (day === 0 || day === 6) return false;
    const holidays = await this.loadHolidays();
    for (const holiday of holidays) {
      if (holiday.date !== date) continue;
      if (holiday.open_exchanges?.some((item) => item.exchange === exchange)) return true;
      if (holiday.closed_exchanges?.includes(exchange)) return false;
    }
    return true;
  }

  private async loadHolidays(): Promise<readonly UpstoxHoliday[]> {
    if (this.holidays) return this.holidays;
    if (this.holidaysPromise) return this.holidaysPromise;
    this.holidaysPromise = (async () => {
      try {
        const response = await this.request(this.holidaysUrl);
        if (!response.ok) return [];
        const body = await response.json() as { data?: readonly UpstoxHoliday[] };
        return Array.isArray(body.data) ? body.data : [];
      } catch {
        return [];
      } finally {
        this.holidaysPromise = null;
      }
    })();
    this.holidays = await this.holidaysPromise;
    return this.holidays;
  }

  private async request(url: string, signal?: AbortSignal): Promise<Response> {
    if (!this.fetchImpl) {
      throw new UpstoxError("Upstox provider requires fetch.", {
        code: "network",
        provider: "upstox",
      });
    }
    try {
      return await this.fetchImpl(url, {
        ...(signal ? { signal } : {}),
        headers: this.headers(),
      });
    } catch (error) {
      if (isAbortError(error)) {
        throw new UpstoxError("Upstox request aborted.", {
          code: "aborted",
          provider: "upstox",
          cause: error,
        });
      }
      throw new UpstoxError("Upstox network request failed.", {
        code: "network",
        provider: "upstox",
        cause: error,
      });
    }
  }

  private async requestJson<T>(url: string, signal?: AbortSignal): Promise<T> {
    if (this.now() < this.rateLimitedUntil) {
      throw new UpstoxError("Upstox rate limit cooldown is active.", {
        code: "rate-limit",
        provider: "upstox",
      });
    }
    const response = await this.request(url, signal);
    if (!response.ok) {
      if (response.status === 429) {
        this.rateLimitedUntil = this.now() + RATE_LIMIT_COOLDOWN_MS;
      }
      throw new UpstoxError(`Upstox HTTP ${response.status}.`, {
        code: response.status === 429 ? "rate-limit" : "http",
        provider: "upstox",
        status: response.status,
      });
    }
    try {
      return await response.json() as T;
    } catch (error) {
      throw new UpstoxError("Upstox returned invalid JSON.", {
        code: "parse",
        provider: "upstox",
        cause: error,
      });
    }
  }

  private headers(): HeadersInit {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (this.accessToken) headers.Authorization = `Bearer ${this.accessToken}`;
    return headers;
  }
}

function mergeWeeklyLive(historical: readonly Bar[], liveDaily: Bar): Bar[] {
  const monday = mondayOfWeek(liveDaily.t);
  const bars = historical.map((bar) => ({ ...bar }));
  const existing = bars.find((bar) => bar.t === monday);
  if (existing) {
    existing.h = Math.max(existing.h, liveDaily.h);
    existing.l = Math.min(existing.l, liveDaily.l);
    existing.c = liveDaily.c;
    existing.v += liveDaily.v;
  } else {
    bars.push({ t: monday, o: liveDaily.o, h: liveDaily.h, l: liveDaily.l, c: liveDaily.c, v: liveDaily.v });
    bars.sort((left, right) => left.t - right.t);
  }
  return bars;
}

function mergeMonthlyLive(historical: readonly Bar[], liveDaily: Bar): Bar[] {
  const first = firstOfMonth(liveDaily.t);
  const bars = historical.map((bar) => ({ ...bar }));
  const existing = bars.find((bar) => bar.t === first);
  if (existing) {
    existing.h = Math.max(existing.h, liveDaily.h);
    existing.l = Math.min(existing.l, liveDaily.l);
    existing.c = liveDaily.c;
    existing.v += liveDaily.v;
  } else {
    bars.push({ t: first, o: liveDaily.o, h: liveDaily.h, l: liveDaily.l, c: liveDaily.c, v: liveDaily.v });
    bars.sort((left, right) => left.t - right.t);
  }
  return bars;
}
