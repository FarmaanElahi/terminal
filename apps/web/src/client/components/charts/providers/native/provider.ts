/**
 * Vela-facing local provider.
 *
 * Symbols/instrument keys come from the existing Upstox instrument master
 * (cached by UpstoxProvider); historical/intraday bars and ticks come directly
 * from Upstox V3 in the browser. No Worker, ChartDO or scanner is involved.
 *
 * The access token is read from the temporary localStorage key in token.ts
 * until the Worker token hand-off is designed.
 */

import type {
  BarRange,
  DataProvider,
  OHLCV,
  ProviderInfo,
  SymbolDescriptor,
  SymbolInfo,
} from "@luxalgo/vela/plugin";
import type { Bar, LoadedBars, NativeSymbol } from "./types.js";
import { NATIVE_TIMEFRAMES } from "./types.js";
import type { NativeCatalogCache, NativeCatalogSnapshot } from "./catalog-cache.js";
import {
  idbNativeCatalogCache,
  idbNativeCatalogCacheFor,
  isCatalogFresh,
} from "./catalog-cache.js";
import type { RichSymbolDescriptor, SymbolCatalog } from "./catalog-source.js";
import { buildNativeCatalog, getSharedSymbolCatalog } from "./catalog-source.js";

import { CandleEngine } from "./candle-engine.js";
import { parseTimeframe, toVelaTimeframe } from "./timeframe.js";
import { readStoredUpstoxToken } from "./token.js";
import { UpstoxV3Adapter } from "./upstox/adapter.js";

const DEFAULT_BARS = 1_500;
const LIVE_POLL_MS = 15_000;
const LOAD_CACHE_MS = 20_000;

export interface NativeProviderOptions {
  /** Vela registration name; defaults to `native`. */
  name?: string;
  /** Restrict the provider to one listing exchange (NSE/BSE/MCX). */
  exchange?: string;
  token?: string | null;
  now?: () => number;
  livePollMs?: number;
  adapter?: UpstoxV3Adapter;
  engine?: CandleEngine;
  /** Catalog loader; defaults to the shared authenticated /api/symbols fetch. */
  catalogLoader?: () => Promise<SymbolCatalog>;
  /** Persistent catalog cache; pass null to disable (tests/offline diagnostics). */
  catalogCache?: NativeCatalogCache | null;
}

function normalizeTicker(ticker: string): string {
  const trimmed = ticker.trim();
  const colon = trimmed.indexOf(":");
  if (colon > 0) {
    const prefix = trimmed.slice(0, colon).toUpperCase();
    if (prefix === "NSE" || prefix === "BSE" || prefix === "MCX") {
      return trimmed.slice(colon + 1).trim().toUpperCase();
    }
  }
  return trimmed.toUpperCase();
}

function toVelaBar(bar: Bar): OHLCV {
  return {
    time: bar.time,
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    volume: bar.volume,
  };
}

interface CachedLoad {
  loaded: LoadedBars;
  at: number;
}

export class NativeProvider implements DataProvider {
  private readonly name: string;
  private readonly exchange: string | null;
  private readonly adapter: UpstoxV3Adapter;
  private readonly engine: CandleEngine;
  private readonly now: () => number;
  private readonly livePollMs: number;
  private readonly catalogCache: NativeCatalogCache | null;
  private readonly catalogLoader: () => Promise<SymbolCatalog>;

  private token: string | null;
  private symbolsPromise: Promise<void> | null = null;
  private descriptors: SymbolDescriptor[] = [];
  private descriptorByTicker = new Map<string, SymbolDescriptor>();
  private nativeByTicker = new Map<string, NativeSymbol>();
  private readonly loadCache = new Map<string, CachedLoad>();

  constructor(options: NativeProviderOptions = {}) {
    this.name = options.name ?? "native";
    this.exchange = options.exchange?.trim().toUpperCase() || null;
    this.token = options.token?.trim() ?? readStoredUpstoxToken();
    this.now = options.now ?? (() => Date.now());
    this.livePollMs = Math.max(0, Math.floor(options.livePollMs ?? LIVE_POLL_MS));
    this.catalogCache = options.catalogCache === null
      ? null
      : options.catalogCache
        ?? (this.exchange
          ? idbNativeCatalogCacheFor(this.exchange)
          : idbNativeCatalogCache);
    this.catalogLoader = options.catalogLoader ?? getSharedSymbolCatalog;

    this.adapter = options.adapter ?? new UpstoxV3Adapter({
      token: this.token,
      now: this.now,
    });
    this.engine = options.engine ?? new CandleEngine(this.adapter);
  }

  info(): ProviderInfo {
    return {
      name: this.name,
      displayName: this.exchange
        ? `Upstox ${this.exchange} (local)`
        : "Upstox (local)",
      requiresApiKey: false,
      supportedTimeframes: NATIVE_TIMEFRAMES.map(toVelaTimeframe),
      capabilities: {
        enumerate: true,
        stream: true,
        symbolInfo: true,
      },
    };
  }

  /** Updates the token for the current provider instance (console/testing). */
  setToken(token: string | null): void {
    this.token = token?.trim() || null;
    this.adapter.setToken(this.token);
    this.loadCache.clear();
  }

  configure(config: unknown): void {
    if (!config || typeof config !== "object") return;
    const next = config as { accessToken?: string | null };
    if (next.accessToken !== undefined) {
      this.setToken(next.accessToken);
    }
  }

  async listSymbols(): Promise<SymbolDescriptor[]> {
    await this.ensureSymbols();
    return [...this.descriptors];
  }

  async getSymbolInfo(ticker: string): Promise<SymbolInfo | undefined> {
    await this.ensureSymbols();
    const descriptor = this.descriptorByTicker.get(normalizeTicker(ticker)) as
      | RichSymbolDescriptor
      | undefined;
    if (!descriptor) return undefined;
    return {
      ticker: descriptor.ticker,
      name: descriptor.name ?? descriptor.description,
      description: descriptor.description,
      type: descriptor.type,
      prefix: descriptor.prefix,
      exchange: descriptor.exchange ?? descriptor.prefix,
      ...(descriptor.currency ? { currency: descriptor.currency } : {}),
      ...(descriptor.timezone ? { timezone: descriptor.timezone } : {}),
      ...(descriptor.session ? { session: descriptor.session } : {}),
      ...(descriptor.minTick !== undefined ? { minTick: descriptor.minTick } : {}),
      ...(descriptor.priceScale !== undefined ? { priceScale: descriptor.priceScale } : {}),
      supportedTimeframes: NATIVE_TIMEFRAMES.map(toVelaTimeframe),
      dataStatus: this.token ? "streaming" : "polling",
    };
  }

  async getBars(
    ticker: string,
    timeframe: string,
    range: BarRange,
  ): Promise<OHLCV[]> {
    const native = await this.resolveNative(ticker);
    if (!native) throw new Error(`Unknown symbol: ${ticker}`);
    const loaded = await this.engine.load(native, timeframe, {
      from: range.from,
      to: range.to,
      limit: range.limit && range.limit > 0 ? range.limit : DEFAULT_BARS,
    });
    const isLiveRange =
      range.to === undefined || range.to >= this.now() - 5 * 60_000;
    if (isLiveRange) this.cacheLoad(native, timeframe, loaded);
    return loaded.bars.map(toVelaBar);
  }

  subscribe(
    ticker: string,
    timeframe: string,
    onBar: (bar: OHLCV) => void,
    _options?: { session?: string },
  ): () => void {
    let stopped = false;
    let cleanup: (() => void) | null = null;

    void (async () => {
      const native = await this.resolveNative(ticker);
      if (!native) throw new Error(`Unknown symbol: ${ticker}`);
      const plan = parseTimeframe(timeframe);
      if (!plan) throw new Error(`Unsupported timeframe: ${timeframe}`);

      const cached = this.loadCache.get(this.cacheKey(native, timeframe));
      const loaded = cached && this.now() - cached.at < LOAD_CACHE_MS
        ? cached.loaded
        : await this.engine.load(native, timeframe, { limit: DEFAULT_BARS });
      if (stopped) return;

      this.cacheLoad(native, timeframe, loaded);

      let stream: ReturnType<CandleEngine["createStream"]> | null = null;
      const tickUnsubscribe = this.adapter.subscribeTicks([native], (tick) => {
        if (tick.symbol === native.symbol) stream?.applyTick(tick);
      });

      cleanup = () => {
        tickUnsubscribe();
        stream?.stop();
        stream = null;
      };

      if (stopped) {
        cleanup();
        cleanup = null;
        return;
      }

      stream = this.engine.createStream(
        native,
        plan,
        loaded.sourceBars,
        (bar) => {
          if (!stopped) onBar(toVelaBar(bar));
        },
        {
          fetchLiveBar: () => this.adapter.fetchLiveBar(native, plan),
          livePollMs: this.livePollMs,
          now: this.now,
          onError: (error) => {
            console.warn("[native-provider] live reconciliation failed:", error);
          },
        },
      );
      stream.start();
    })().catch((error) => {
      console.warn("[native-provider] subscribe failed:", error);
    });

    return () => {
      stopped = true;
      cleanup?.();
      cleanup = null;
    };
  }

  private async ensureSymbols(): Promise<void> {
    if (this.symbolsPromise) return this.symbolsPromise;
    this.symbolsPromise = (async () => {
      const cached = await this.catalogCache?.load() ?? null;
      if (cached && isCatalogFresh(cached, this.now())) {
        this.applyCatalog(cached.descriptors, cached.symbols);
        return;
      }

      try {
        const catalog = await this.catalogLoader();
        const built = buildNativeCatalog(catalog, this.exchange ?? undefined);
        if (built.descriptors.length === 0) {
          throw new Error(
            `Symbol catalog has no Upstox symbols${this.exchange ? ` for ${this.exchange}` : ""}.`,
          );
        }

        this.applyCatalog(built.descriptors, built.symbols);
        if (this.catalogCache) {
          await this.catalogCache.save({
            version: 2,
            updatedAt: this.now(),
            descriptors: built.descriptors,
            symbols: built.symbols,
          });
        }
      } catch (error) {
        if (cached) {
          this.applyCatalog(cached.descriptors, cached.symbols);
          return;
        }
        throw error;
      }
    })().catch((error) => {
      this.symbolsPromise = null;
      throw error;
    });
    return this.symbolsPromise;
  }

  private applyCatalog(
    descriptors: SymbolDescriptor[],
    symbols: NativeSymbol[],
  ): void {
    this.descriptors = descriptors;
    this.descriptorByTicker = new Map(
      descriptors.map((descriptor) => [
        descriptor.ticker.trim().toUpperCase(),
        descriptor,
      ]),
    );
    this.nativeByTicker = new Map(
      symbols.map((symbol) => [symbol.ticker.trim().toUpperCase(), symbol]),
    );
  }

  private async resolveNative(ticker: string): Promise<NativeSymbol | null> {
    await this.ensureSymbols();
    const key = normalizeTicker(ticker);
    return this.nativeByTicker.get(key) ?? null;
  }

  private cacheKey(symbol: NativeSymbol, timeframe: string): string {
    return `${symbol.symbol}:${timeframe}`;
  }

  private cacheLoad(symbol: NativeSymbol, timeframe: string, loaded: LoadedBars): void {
    this.loadCache.set(this.cacheKey(symbol, timeframe), {
      loaded,
      at: this.now(),
    });
  }
}
