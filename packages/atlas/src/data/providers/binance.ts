/**
 * Binance Spot market-data provider.
 *
 * Public market data only: no API key, no account endpoints, no trading. The
 * adapter is deliberately venue-specific; chart routing and lifecycle belong to
 * `MarketDataFeed`.
 *
 * Verified public endpoints (2026-10-27):
 *   GET https://data-api.binance.vision/api/v3/exchangeInfo
 *   GET https://data-api.binance.vision/api/v3/klines
 *   WSS wss://data-stream.binance.vision/ws/<symbol>@kline_<interval>
 */

import type { Bar, SessionInfo, Timeframe } from "../../core/types.js";
import type {
  MarketDataProvider,
  ProviderBarRange,
  ProviderInfo,
  ProviderSymbolInfo,
  ProviderUnsubscribe,
  SymbolDescriptor,
} from "../../core/ports/MarketDataProvider.js";
import type { ProviderSubscriptionOptions } from "../../core/ports/MarketDataProvider.js";
import { ProviderError } from "../../core/ports/MarketDataProvider.js";
import { formatTimeframe } from "../../core/timeframe.js";
import { normalizeBars } from "../../core/data/normalize.js";

const REST_BASE = "https://data-api.binance.vision/api/v3";
const WS_BASE = "wss://data-stream.binance.vision/ws";
const MAX_KLINE_LIMIT = 1000;
const DEFAULT_LIMIT = 1000;
const CRYPTO_SESSION: SessionInfo = {
  timezone: "UTC",
  open: "00:00",
  close: "23:59",
  weekdays: [0, 1, 2, 3, 4, 5, 6],
};

const BINANCE_TIMEFRAMES: readonly Timeframe[] = [
  "1s",
  "1m", "3m", "5m", "15m", "30m",
  "1h", "2h", "4h", "6h", "8h", "12h",
  "1D", "3D", "1W", "1M",
];

const INTERVALS: Readonly<Record<string, string>> = {
  "1s": "1s",
  "1m": "1m",
  "3m": "3m",
  "5m": "5m",
  "15m": "15m",
  "30m": "30m",
  "1h": "1h",
  "2h": "2h",
  "4h": "4h",
  "6h": "6h",
  "8h": "8h",
  "12h": "12h",
  "1D": "1d",
  "3D": "3d",
  "1W": "1w",
  "1M": "1M",
};

type RawKline = readonly (string | number)[];

interface BinanceFilter {
  filterType?: string;
  tickSize?: string;
}

interface BinanceSymbol {
  symbol: string;
  status?: string;
  baseAsset: string;
  quoteAsset: string;
  isSpotTradingAllowed?: boolean;
  filters?: readonly BinanceFilter[];
}

interface BinanceExchangeInfo {
  symbols?: readonly BinanceSymbol[];
}

interface BinanceKlineEvent {
  e?: string;
  k?: {
    t: number | string;
    o: number | string;
    h: number | string;
    l: number | string;
    c: number | string;
    v: number | string;
    x?: boolean;
  };
}

/** Minimal structural WebSocket shape, injectable for tests and custom runtimes. */
export interface WebSocketLike {
  onopen?: ((event: unknown) => void) | null;
  onmessage?: ((event: { data: unknown }) => void) | null;
  onerror?: ((event: unknown) => void) | null;
  onclose?: ((event: unknown) => void) | null;
  close(): void;
}

export type WebSocketFactory = (url: string) => WebSocketLike | null;

export interface BinanceProviderOptions {
  /** REST root, normally `https://data-api.binance.vision/api/v3`. */
  restBaseUrl?: string;
  /** WebSocket root, normally `wss://data-stream.binance.vision/ws`. */
  wsBaseUrl?: string;
  fetch?: typeof fetch;
  webSocketFactory?: WebSocketFactory;
  defaultLimit?: number;
  pollIntervalMs?: number;
  stallMs?: number;
  reconnectDelayMs?: number;
  maxReconnectDelayMs?: number;
  maxReconnectAttempts?: number;
}

function normalizeTicker(raw: string): string {
  const trimmed = raw.trim().toUpperCase();
  return trimmed.startsWith("BINANCE:") ? trimmed.slice("BINANCE:".length) : trimmed;
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (typeof error === "object" && error !== null && "name" in error &&
      (error as { name?: unknown }).name === "AbortError")
  );
}

function priceFilterOf(symbol: BinanceSymbol): BinanceFilter | undefined {
  return symbol.filters?.find((filter) => filter.filterType === "PRICE_FILTER");
}

function decimalPlaces(value: string): number {
  const normalized = value.toLowerCase();
  if (normalized.includes("e-")) {
    const exponent = Number(normalized.split("e-")[1]);
    return Number.isFinite(exponent) ? Math.max(0, exponent) : 0;
  }
  const dot = normalized.indexOf(".");
  if (dot < 0) return 0;
  return normalized.slice(dot + 1).replace(/0+$/, "").length;
}

/** Base asset for the provider-owned crypto icon CDN. */
function iconBaseOf(symbol: SymbolDescriptor): string {
  const base = symbol.baseCurrency?.trim();
  if (base) return base;
  const fromDescription = symbol.description?.split("/")[0]?.trim();
  if (fromDescription) return fromDescription.replace(/\s+Perpetual$/i, "");
  return symbol.ticker.replace(/[-_/]?(USDT|USDC|USD1|USDS|BUSD|USD|EUR)$/i, "");
}

function descriptorOf(symbol: BinanceSymbol): SymbolDescriptor {
  const tickSize = priceFilterOf(symbol)?.tickSize;
  const minTick = tickSize != null ? Number(tickSize) : undefined;
  return {
    ticker: symbol.symbol,
    description: `${symbol.baseAsset} / ${symbol.quoteAsset}`,
    name: `${symbol.baseAsset} / ${symbol.quoteAsset}`,
    type: "crypto",
    market: "spot",
    exchange: "BINANCE",
    currency: symbol.quoteAsset,
    baseCurrency: symbol.baseAsset,
    ...(minTick != null && Number.isFinite(minTick) ? { minTick } : {}),
    ...(tickSize != null ? { priceScale: decimalPlaces(tickSize) } : {}),
    timezone: "UTC",
    supportedTimeframes: BINANCE_TIMEFRAMES,
  };
}

function klineToBar(raw: RawKline): Bar {
  return {
    t: Number(raw[0]),
    o: Number(raw[1]),
    h: Number(raw[2]),
    l: Number(raw[3]),
    c: Number(raw[4]),
    v: Number(raw[5]),
  };
}

function klineEventToBar(k: NonNullable<BinanceKlineEvent["k"]>): Bar {
  return {
    t: Number(k.t),
    o: Number(k.o),
    h: Number(k.h),
    l: Number(k.l),
    c: Number(k.c),
    v: Number(k.v),
  };
}

function defaultWebSocketFactory(url: string): WebSocketLike | null {
  if (typeof WebSocket === "undefined") return null;
  return new WebSocket(url) as unknown as WebSocketLike;
}

/**
 * Binance Spot provider.
 *
 * Supports native Binance kline intervals only. The provider returns complete
 * bars, paginates over the 1000-row REST cap, streams native klines over
 * WebSocket, and falls back to polling when a stream is unavailable or silent.
 */
export class BinanceProvider implements MarketDataProvider {
  private readonly restBaseUrl: string;
  private readonly wsBaseUrl: string;
  private readonly fetchImpl: typeof fetch | null;
  private readonly webSocketFactory: WebSocketFactory;
  private readonly defaultLimit: number;
  private readonly pollIntervalMs: number;
  private readonly stallMs: number;
  private readonly reconnectDelayMs: number;
  private readonly maxReconnectDelayMs: number;
  private readonly maxReconnectAttempts: number;

  private readonly descriptors = new Map<string, SymbolDescriptor>();
  private symbolsPromise: Promise<readonly SymbolDescriptor[]> | null = null;

  constructor(options: BinanceProviderOptions = {}) {
    this.restBaseUrl = (options.restBaseUrl ?? REST_BASE).replace(/\/+$/, "");
    this.wsBaseUrl = (options.wsBaseUrl ?? WS_BASE).replace(/\/+$/, "");
    this.fetchImpl = options.fetch ?? (typeof fetch === "function" ? fetch.bind(globalThis) : null);
    this.webSocketFactory = options.webSocketFactory ?? defaultWebSocketFactory;
    this.defaultLimit = Math.max(1, Math.floor(options.defaultLimit ?? DEFAULT_LIMIT));
    this.pollIntervalMs = Math.max(250, options.pollIntervalMs ?? 3000);
    this.stallMs = Math.max(0, options.stallMs ?? 15_000);
    this.reconnectDelayMs = Math.max(0, options.reconnectDelayMs ?? 2000);
    this.maxReconnectDelayMs = Math.max(
      this.reconnectDelayMs,
      options.maxReconnectDelayMs ?? 30_000,
    );
    this.maxReconnectAttempts = Math.max(1, options.maxReconnectAttempts ?? 5);
  }

  info(): ProviderInfo {
    return {
      name: "binance",
      displayName: "Binance",
      requiresApiKey: false,
      supportedTimeframes: BINANCE_TIMEFRAMES,
      defaultTimeframe: "1h",
      dataStatus: "streaming",
      capabilities: {
        enumerate: true,
        stream: true,
        symbolInfo: true,
      },
    };
  }

  async getBars(
    ticker: string,
    timeframe: Timeframe,
    range: ProviderBarRange,
  ): Promise<readonly Bar[]> {
    const symbol = normalizeTicker(ticker);
    if (!symbol) {
      throw new ProviderError("Binance ticker must not be empty.", {
        code: "unsupported",
        provider: "binance",
      });
    }
    if (symbol.endsWith(".P")) {
      throw new ProviderError(
        "Perpetual futures are not part of the Binance Spot sample provider.",
        { code: "unsupported", provider: "binance" },
      );
    }
    const interval = INTERVALS[formatTimeframe(timeframe)];
    if (!interval) {
      throw new ProviderError(
        `Binance does not serve ${formatTimeframe(timeframe)}.`,
        { code: "unsupported", provider: "binance" },
      );
    }

    const from = range.from != null && Number.isFinite(range.from) ? range.from : undefined;
    const to = range.to != null && Number.isFinite(range.to) ? range.to : undefined;
    if (from != null && to != null && to <= from) return [];
    const limit = Math.max(1, Math.floor(range.limit ?? this.defaultLimit));

    const raw = from != null
      ? await this.fetchForward(symbol, interval, from, to, limit, range.signal)
      : await this.fetchBackward(symbol, interval, to, limit, range.signal);

    return normalizeBars(
      raw
        .filter((row) => Array.isArray(row) && row.length >= 6)
        .map(klineToBar)
        .filter((bar) => (from == null || bar.t >= from) && (to == null || bar.t < to)),
    );
  }

  async listSymbols(): Promise<readonly SymbolDescriptor[]> {
    if (!this.symbolsPromise) {
      this.symbolsPromise = this.fetchSymbols().catch((error: unknown) => {
        this.symbolsPromise = null;
        throw error;
      });
    }
    return this.symbolsPromise;
  }

  async getSymbolInfo(
    ticker: string,
    signal?: AbortSignal,
  ): Promise<ProviderSymbolInfo | undefined> {
    const symbol = normalizeTicker(ticker);
    if (!symbol || symbol.endsWith(".P")) return undefined;
    let descriptor = this.descriptors.get(symbol);
    if (!descriptor) {
      const data = await this.requestJson<BinanceExchangeInfo>(
        `${this.restBaseUrl}/exchangeInfo?symbol=${encodeURIComponent(symbol)}`,
        signal,
      );
      const raw = data.symbols?.find((entry) => entry.symbol === symbol);
      if (!raw) return undefined;
      descriptor = descriptorOf(raw);
      this.descriptors.set(symbol, descriptor);
    }
    return {
      ticker: descriptor.ticker,
      description: descriptor.description,
      name: descriptor.name,
      type: descriptor.type,
      exchange: descriptor.exchange,
      currency: descriptor.currency,
      baseCurrency: descriptor.baseCurrency,
      ...(descriptor.minTick !== undefined ? { minTick: descriptor.minTick } : {}),
      ...(descriptor.priceScale !== undefined ? { priceScale: descriptor.priceScale } : {}),
      timezone: descriptor.timezone,
      session: CRYPTO_SESSION,
      supportedTimeframes: descriptor.supportedTimeframes,
      dataStatus: "streaming",
    };
  }

  resolveSymbolIcon(symbol: SymbolDescriptor): string | undefined {
    const base = iconBaseOf(symbol).trim().toUpperCase();
    return base ? `https://crypto-icons.ledger.com/${encodeURIComponent(base)}.png` : undefined;
  }

  subscribe(
    ticker: string,
    timeframe: Timeframe,
    onBar: (bar: Bar) => void,
    options?: ProviderSubscriptionOptions,
  ): ProviderUnsubscribe {
    const symbol = normalizeTicker(ticker);
    const interval = INTERVALS[formatTimeframe(timeframe)];
    if (!symbol) {
      throw new ProviderError("Binance ticker must not be empty.", {
        code: "unsupported",
        provider: "binance",
      });
    }
    if (symbol.endsWith(".P")) {
      throw new ProviderError(
        "Perpetual futures are not part of the Binance Spot sample provider.",
        { code: "unsupported", provider: "binance" },
      );
    }
    if (!interval) {
      throw new ProviderError(
        `Binance does not stream ${formatTimeframe(timeframe)}.`,
        { code: "unsupported", provider: "binance" },
      );
    }
    if (options?.signal?.aborted) return () => {};
    return this.streamKlines(
      ticker,
      timeframe,
      `${this.wsBaseUrl}/${symbol.toLowerCase()}@kline_${interval}`,
      onBar,
      options,
    );
  }

  // ── REST ─────────────────────────────────────────────────────────────────

  private async fetchSymbols(): Promise<readonly SymbolDescriptor[]> {
    const data = await this.requestJson<BinanceExchangeInfo>(
      `${this.restBaseUrl}/exchangeInfo`,
    );
    const descriptors: SymbolDescriptor[] = [];
    for (const symbol of data.symbols ?? []) {
      if (symbol.status !== "TRADING" || symbol.isSpotTradingAllowed === false) continue;
      const descriptor = descriptorOf(symbol);
      this.descriptors.set(descriptor.ticker, descriptor);
      descriptors.push(descriptor);
    }
    // Preserve Binance's venue order: major pairs lead the index and search
    // results, while the full 1,300+ Spot universe remains available.
    return descriptors;
  }

  private async fetchForward(
    symbol: string,
    interval: string,
    from: number,
    to: number | undefined,
    limit: number,
    signal?: AbortSignal,
  ): Promise<RawKline[]> {
    const out: RawKline[] = [];
    let cursor = from;
    const end = to != null ? to - 1 : undefined;
    const guard = Math.ceil(limit / MAX_KLINE_LIMIT) + 4;

    for (let page = 0; page < guard && out.length < limit; page += 1) {
      const size = Math.min(MAX_KLINE_LIMIT, limit - out.length);
      const chunk = await this.fetchKlineChunk(symbol, interval, {
        limit: size,
        startTime: cursor,
        ...(end !== undefined ? { endTime: end } : {}),
      }, signal);
      if (!chunk.length) break;
      out.push(...chunk);
      const last = chunk[chunk.length - 1];
      const next = Number(last?.[6]) + 1;
      if (!Number.isFinite(next) || next <= cursor) break;
      cursor = next;
      if (end !== undefined && cursor > end) break;
      if (chunk.length < size) break;
    }
    return out.slice(0, limit);
  }

  private async fetchBackward(
    symbol: string,
    interval: string,
    to: number | undefined,
    limit: number,
    signal?: AbortSignal,
  ): Promise<RawKline[]> {
    let out: RawKline[] = [];
    let remaining = limit;
    let cursor = to != null ? to - 1 : undefined;
    const guard = Math.ceil(limit / MAX_KLINE_LIMIT) + 4;

    for (let page = 0; page < guard && remaining > 0; page += 1) {
      const size = Math.min(MAX_KLINE_LIMIT, remaining);
      const chunk = await this.fetchKlineChunk(symbol, interval, {
        limit: size,
        ...(cursor !== undefined ? { endTime: cursor } : {}),
      }, signal);
      if (!chunk.length) break;
      out = [...chunk, ...out];
      remaining -= chunk.length;
      const first = chunk[0];
      const firstOpen = Number(first?.[0]);
      if (!Number.isFinite(firstOpen)) break;
      const next = firstOpen - 1;
      if (cursor !== undefined && next >= cursor) break;
      cursor = next;
      if (chunk.length < size) break;
    }
    return out.slice(-limit);
  }

  private async fetchKlineChunk(
    symbol: string,
    interval: string,
    params: { limit: number; startTime?: number; endTime?: number },
    signal?: AbortSignal,
  ): Promise<RawKline[]> {
    const url = new URL(`${this.restBaseUrl}/klines`);
    url.searchParams.set("symbol", symbol);
    url.searchParams.set("interval", interval);
    url.searchParams.set("limit", String(Math.min(MAX_KLINE_LIMIT, params.limit)));
    if (params.startTime !== undefined) {
      url.searchParams.set("startTime", String(params.startTime));
    }
    if (params.endTime !== undefined) {
      url.searchParams.set("endTime", String(params.endTime));
    }
    const data = await this.requestJson<unknown>(url.toString(), signal);
    if (!Array.isArray(data)) return [];
    return data.filter((row): row is RawKline => Array.isArray(row));
  }

  private async requestJson<T>(url: string, signal?: AbortSignal): Promise<T> {
    if (!this.fetchImpl) {
      throw new ProviderError("Binance provider requires fetch.", {
        code: "network",
        provider: "binance",
      });
    }
    let response: Response;
    try {
      response = await this.fetchImpl(url, signal ? { signal } : undefined);
    } catch (error) {
      if (isAbortError(error)) {
        throw new ProviderError("Binance request aborted.", {
          code: "aborted",
          provider: "binance",
          cause: error,
        });
      }
      throw new ProviderError("Binance network request failed.", {
        code: "network",
        provider: "binance",
        cause: error,
      });
    }

    if (!response.ok) {
      let detail = "";
      try {
        const body = await response.json() as { msg?: unknown };
        if (typeof body.msg === "string") detail = `: ${body.msg}`;
      } catch {
        // The HTTP status is the useful part when the body is not JSON.
      }
      const rateLimited = response.status === 418 || response.status === 429;
      throw new ProviderError(
        `Binance HTTP ${response.status}${detail}`,
        {
          code: rateLimited ? "rate-limit" : "http",
          provider: "binance",
          status: response.status,
        },
      );
    }

    try {
      return await response.json() as T;
    } catch (error) {
      throw new ProviderError("Binance returned invalid JSON.", {
        code: "parse",
        provider: "binance",
        cause: error,
      });
    }
  }

  // ── WebSocket and polling ────────────────────────────────────────────────

  private streamKlines(
    ticker: string,
    timeframe: Timeframe,
    url: string,
    onBar: (bar: Bar) => void,
    options?: ProviderSubscriptionOptions,
  ): ProviderUnsubscribe {
    let stopped = false;
    let socket: WebSocketLike | null = null;
    let reconnect: ReturnType<typeof setTimeout> | null = null;
    let stall: ReturnType<typeof setTimeout> | null = null;
    let polling: ProviderUnsubscribe | null = null;
    let failures = 0;

    const clearTimers = (): void => {
      if (reconnect) {
        clearTimeout(reconnect);
        reconnect = null;
      }
      if (stall) {
        clearTimeout(stall);
        stall = null;
      }
    };

    const closeSocket = (): void => {
      const current = socket;
      socket = null;
      if (!current) return;
      current.onopen = null;
      current.onmessage = null;
      current.onerror = null;
      current.onclose = null;
      try {
        current.close();
      } catch {
        // A socket may already be closing.
      }
    };

    const fallbackToPolling = (): void => {
      if (stopped || polling) return;
      clearTimers();
      closeSocket();
      polling = this.pollBars(ticker, timeframe, onBar, options);
    };

    const scheduleReconnect = (): void => {
      if (stopped || polling || reconnect) return;
      failures += 1;
      if (failures >= this.maxReconnectAttempts) {
        fallbackToPolling();
        return;
      }
      const delay = Math.min(
        this.reconnectDelayMs * 2 ** Math.max(0, failures - 1),
        this.maxReconnectDelayMs,
      );
      reconnect = setTimeout(() => {
        reconnect = null;
        connect();
      }, delay);
    };

    const connect = (): void => {
      if (stopped || polling) return;
      if (stall) {
        clearTimeout(stall);
        stall = null;
      }
      let next: WebSocketLike | null = null;
      try {
        next = this.webSocketFactory(url);
      } catch {
        fallbackToPolling();
        return;
      }
      if (!next) {
        fallbackToPolling();
        return;
      }
      socket = next;
      if (this.stallMs > 0) {
        stall = setTimeout(fallbackToPolling, this.stallMs);
      }
      next.onmessage = (event: { data: unknown }) => {
        if (stopped || polling) return;
        try {
          const message = JSON.parse(String(event.data)) as BinanceKlineEvent;
          if (!message.k) return;
          if (stall) {
            clearTimeout(stall);
            stall = null;
          }
          failures = 0;
          onBar(klineEventToBar(message.k));
        } catch {
          // Ignore non-JSON control frames.
        }
      };
      next.onerror = () => {
        if (stopped || polling) return;
        closeSocket();
        scheduleReconnect();
      };
      next.onclose = () => {
        if (stopped || polling) return;
        socket = null;
        scheduleReconnect();
      };
    };

    const cleanup = (): void => {
      if (stopped) return;
      stopped = true;
      clearTimers();
      polling?.();
      polling = null;
      closeSocket();
      options?.signal?.removeEventListener("abort", cleanup);
    };

    options?.signal?.addEventListener("abort", cleanup, { once: true });
    connect();
    return cleanup;
  }

  private pollBars(
    ticker: string,
    timeframe: Timeframe,
    onBar: (bar: Bar) => void,
    options?: ProviderSubscriptionOptions,
  ): ProviderUnsubscribe {
    if (options?.signal?.aborted) return () => {};
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const controller = new AbortController();
    const abort = (): void => cleanup();
    const cleanup = (): void => {
      if (stopped) return;
      stopped = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      controller.abort();
      options?.signal?.removeEventListener("abort", abort);
    };

    const poll = async (): Promise<void> => {
      if (stopped) return;
      try {
        const bars = await this.getBars(ticker, timeframe, {
          limit: 2,
          signal: controller.signal,
        });
        if (!stopped) {
          for (const bar of bars) onBar(bar);
        }
      } catch {
        // A transient poll failure must not kill the subscription.
      }
      if (!stopped) timer = setTimeout(() => void poll(), this.pollIntervalMs);
    };

    options?.signal?.addEventListener("abort", abort, { once: true });
    void poll();
    return cleanup;
  }
}
