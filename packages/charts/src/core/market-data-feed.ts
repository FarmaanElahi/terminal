/**
 * Multi-provider data feed.
 *
 * This is the chart-facing connection: charts implement `ChartFeed` against it,
 * while hosts register one or more providers into it. The feed resolves symbols,
 * forwards history and live bars, normalizes bar shape, and owns cancellation.
 *
 * The feed does not learn a global "current" provider. Bare-symbol routing is
 * registration order plus the optional configured default; per-request provider
 * hints remain request-local so sharing one feed across charts is deterministic.
 */

import type {
  BarPage,
  BarRequest,
  BarSubscription,
  ChartFeed,
  ResolvedSymbolInfo,
} from "./feed.js";
import type { FeedTimeframeConfigInput } from "./feed-config.js";
import { normalizeFeedTimeframeConfig } from "./feed-config.js";
import { normalizeBars } from "./data.js";
import type { Bar, Timeframe } from "./types.js";
import { ProviderError } from "./provider.js";
import type {
  MarketDataProvider,
  ProviderInfo,
  SymbolDescriptor,
} from "./provider.js";
import {
  ProviderRegistry,
  type ProviderSummary,
  type ResolvedSymbol,
} from "./provider-registry.js";
import type {
  SymbolSearchOptions,
  SymbolSearchPage,
} from "./symbol-search.js";
import { formatTimeframe } from "./timeframe.js";

export interface MarketDataFeedOptions {
  /** Providers to register at construction, in object insertion order. */
  providers?: Record<string, MarketDataProvider>;
  /** Preferred provider for bare symbols and study requests without a prefix. */
  defaultProvider?: string;
  /** Explicit timeframe capabilities; otherwise derived from provider info. */
  timeframeConfig?: FeedTimeframeConfigInput;
  /** Poll cadence for providers without `subscribe`; 0 disables the fallback. */
  pollIntervalMs?: number;
  /**
   * Leave an unresolved history request pending until a provider registers
   * (Vela-style parking). Defaults to true. Set false for fail-fast hosts/tests.
   */
  parkUnresolved?: boolean;
}

export interface FeedResolveOptions {
  defaultProvider?: string | null;
}

interface FeedRequest {
  controller: AbortController;
  /** True when the caller supplied its own signal and owns cancellation. */
  external: boolean;
}

function uniqueTimeframes(values: readonly Timeframe[]): Timeframe[] {
  const seen = new Set<string>();
  const out: Timeframe[] = [];
  for (const timeframe of values) {
    const key = formatTimeframe(timeframe);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(timeframe);
  }
  return out;
}

function containsTimeframe(values: readonly Timeframe[], target: Timeframe): boolean {
  const key = formatTimeframe(target);
  return values.some((timeframe) => formatTimeframe(timeframe) === key);
}

function abortError(): DOMException {
  return new DOMException("The operation was aborted.", "AbortError");
}

/**
 * Chart-facing feed with a provider registry.
 *
 * Registration is synchronous; symbol indexing is lazy. Explicit
 * `PROVIDER:TICKER` routing works without an index. Bare symbols and
 * `LISTING:TICKER` routing build the required indexes on demand.
 */
export class MarketDataFeed implements ChartFeed {
  private readonly registry = new ProviderRegistry();
  private readonly options: MarketDataFeedOptions;
  private readonly parkUnresolved: boolean;
  /** Numeric request IDs are chart-owned. A set keeps colliding IDs safe. */
  private readonly requests = new Map<number, Set<FeedRequest>>();
  /** Live cleanup functions grouped by the provider that owns them. */
  private readonly liveStops = new Map<string, Set<() => void>>();

  constructor(options: MarketDataFeedOptions = {}) {
    this.options = options;
    this.parkUnresolved = options.parkUnresolved !== false;
    for (const [name, provider] of Object.entries(options.providers ?? {})) {
      this.registry.register(name, provider);
    }
  }

  // ── Provider registration and catalog ────────────────────────────────────

  registerProvider(name: string, provider: MarketDataProvider): this {
    const normalized = name.trim().toLowerCase();
    // A replacement is a new provider instance; old sockets/pollers must not
    // keep delivering bars from the previous instance.
    if (this.registry.has(normalized)) this.stopLiveFor(normalized);
    this.registry.register(name, provider);
    return this;
  }

  unregisterProvider(name: string): boolean {
    const normalized = name.trim().toLowerCase();
    const removed = this.registry.unregister(name);
    if (removed) this.stopLiveFor(normalized);
    return removed;
  }

  hasProvider(name: string): boolean {
    return this.registry.has(name);
  }

  getProvider(name: string): MarketDataProvider | undefined {
    return this.registry.get(name);
  }

  providers(): ProviderSummary[] {
    return this.registry.summaries();
  }

  /** Wait for every registered provider's symbol index to settle. */
  ready(): Promise<void> {
    return this.registry.ready();
  }

  /** All indexed symbols, or one provider's symbols. Builds indexes on demand. */
  symbols(provider?: string): Promise<SymbolDescriptor[]> {
    return this.registry.symbols(provider);
  }

  /** Symbols already available without starting index work. */
  symbolsNow(provider?: string): SymbolDescriptor[] {
    return this.registry.symbolsSync(provider);
  }

  /** Search the provider catalogs after ensuring the required indexes exist. */
  searchSymbols(
    query: string,
    options: SymbolSearchOptions = {},
  ): Promise<SymbolSearchPage> {
    return this.registry.search(query, options);
  }

  /** Search already-indexed catalogs without starting index work. */
  searchSymbolsNow(
    query: string,
    options: SymbolSearchOptions = {},
  ): SymbolSearchPage {
    return this.registry.searchNow(query, options);
  }

  /** Resolve a symbol after building the index needed by its form. */
  async resolve(symbol: string, options: FeedResolveOptions = {}): Promise<ResolvedSymbol | null> {
    return this.registry.resolveAsync(symbol, {
      defaultProvider: options.defaultProvider ?? this.options.defaultProvider,
    });
  }

  /** Resolve against indexes already built. */
  resolveNow(symbol: string, options: FeedResolveOptions = {}): ResolvedSymbol | null {
    return this.registry.resolve(symbol, {
      defaultProvider: options.defaultProvider ?? this.options.defaultProvider,
    });
  }

  canonicalSymbol(symbol: string): string | null {
    const resolved = this.resolveNow(symbol);
    return resolved ? this.registry.canonicalSymbol(resolved) : null;
  }

  displayPrefix(symbol: string): string | null {
    const resolved = this.resolveNow(symbol);
    return resolved ? this.registry.displayPrefix(resolved) : null;
  }

  onProvidersChanged(listener: () => void): () => void {
    return this.registry.onChange(listener);
  }

  // ── ChartFeed ────────────────────────────────────────────────────────────

  async resolveSymbol(symbol: string, signal?: AbortSignal): Promise<ResolvedSymbolInfo> {
    const resolved = await this.resolve(symbol);
    if (!resolved) {
      throw new ProviderError(`No registered provider serves "${symbol}".`, {
        code: "unknown-symbol",
      });
    }
    const provider = this.registry.instanceOf(resolved);
    const info = provider.info?.();
    const detail = resolved.descriptor ??
      await provider.getSymbolInfo?.(resolved.ticker, signal);
    const timeframes = uniqueTimeframes(
      detail?.supportedTimeframes ??
      info?.supportedTimeframes ??
      [],
    );
    const priceFormat = detail?.minTick != null && detail.minTick > 0
      ? { pricescale: Math.max(1, Math.round(1 / detail.minTick)), minmov: 1 }
      : detail?.priceScale != null
        ? { pricescale: Math.round(10 ** detail.priceScale), minmov: 1 }
        : undefined;
    const canonical = this.registry.canonicalSymbol(resolved);
    return {
      symbol: canonical,
      ticker: resolved.ticker,
      name: detail?.name ?? detail?.description ?? resolved.ticker,
      exchange: detail?.exchange ??
        (detail?.prefix ?? this.registry.displayPrefix(resolved)).toUpperCase(),
      timezone: detail?.timezone ?? "UTC",
      ...(detail?.currency ? { currency: detail.currency } : {}),
      ...(detail?.type ? { type: detail.type } : {}),
      ...(detail?.session ? { session: detail.session } : {}),
      ...(priceFormat ? { priceFormat } : {}),
      ...(timeframes.length ? { supportedTimeframes: timeframes } : {}),
      dataStatus: detail?.dataStatus ??
        info?.dataStatus ??
        (info?.capabilities.stream ? "streaming" : "snapshot"),
      hasEmptyBars: detail?.hasEmptyBars ?? false,
    };
  }

  async loadBars(request: BarRequest): Promise<BarPage> {
    const controller = new AbortController();
    const abort = (): void => controller.abort();
    if (request.signal?.aborted) controller.abort();
    else request.signal?.addEventListener("abort", abort, { once: true });
    const tracked: FeedRequest = {
      controller,
      external: request.signal != null,
    };
    this.trackRequest(request.requestId, tracked);

    try {
      if (controller.signal.aborted) throw abortError();
      let resolved = await this.resolveForRequest(
        request.symbol,
        request.provider,
        controller.signal,
      );
      if (controller.signal.aborted) throw abortError();
      if (!resolved && this.parkUnresolved) {
        resolved = await this.waitForResolvable(
          request.symbol,
          request.provider,
          controller.signal,
        );
      }
      if (!resolved) {
        throw new ProviderError(
          `No registered provider serves "${request.symbol}".`,
          { code: "unknown-symbol" },
        );
      }

      const provider = this.registry.instanceOf(resolved);
      if (controller.signal.aborted) throw abortError();
      const bars = await provider.getBars(resolved.ticker, request.timeframe, {
        ...(request.from !== undefined ? { from: request.from } : {}),
        ...(request.to !== undefined ? { to: request.to } : {}),
        ...(request.countBack !== undefined ? { limit: request.countBack } : {}),
        ...(request.session !== undefined ? { session: request.session } : {}),
        ...(request.adjustments !== undefined ? { adjustments: request.adjustments } : {}),
        ...(request.fields !== undefined ? { fields: request.fields } : {}),
        signal: controller.signal,
      });
      if (controller.signal.aborted) throw abortError();
      if (!Array.isArray(bars)) {
        throw new ProviderError(`Provider "${resolved.provider}" returned a non-array bar payload.`, {
          code: "parse",
          provider: resolved.provider,
        });
      }
      const normalized = normalizeBars(bars);
      return {
        bars: normalized,
        requestId: request.requestId,
        ...(normalized.length === 0 ? { metadata: { noData: true } } : {}),
      };
    } finally {
      request.signal?.removeEventListener("abort", abort);
      this.untrackRequest(request.requestId, tracked);
    }
  }

  subscribeBars(subscription: BarSubscription): () => void {
    const resolved = this.registry.resolve(subscription.symbol, {
      defaultProvider: this.options.defaultProvider,
      lenient: true,
    });
    if (!resolved) {
      throw new ProviderError(
        `No registered provider serves "${subscription.symbol}".`,
        { code: "unknown-symbol" },
      );
    }

    const provider = this.registry.instanceOf(resolved);
    const lastFingerprints = new Map<number, string>();
    const emit = (bar: Bar): void => {
      const normalized = normalizeBars([bar])[0];
      if (!normalized) return;
      const fingerprint = [
        normalized.o,
        normalized.h,
        normalized.l,
        normalized.c,
        normalized.v,
      ].join(":");
      if (lastFingerprints.get(normalized.t) === fingerprint) return;
      lastFingerprints.set(normalized.t, fingerprint);
      while (lastFingerprints.size > 8) {
        const oldest = lastFingerprints.keys().next().value;
        if (oldest === undefined) break;
        lastFingerprints.delete(oldest);
      }
      subscription.onBar(normalized);
    };

    if (provider.subscribe) {
      try {
        const unsubscribe = provider.subscribe(resolved.ticker, subscription.timeframe, emit);
        if (typeof unsubscribe === "function") {
          return this.trackLive(resolved.provider, unsubscribe);
        }
      } catch (error) {
        if (error instanceof ProviderError && error.code === "unsupported") throw error;
        // Other provider stream failures degrade to feed polling.
      }
    }
    return this.trackLive(
      resolved.provider,
      this.pollBars(resolved, provider, subscription.timeframe, emit),
    );
  }

  cancelBars(requestId: number): void {
    const requests = this.requests.get(requestId);
    if (!requests) return;
    // Numeric request IDs are chart-local. A shared feed can therefore see the
    // same ID from several charts. Callers that supplied an AbortSignal own
    // cancellation; only a single feed-owned (signal-less) request is safe to
    // abort by numeric ID alone.
    const owned = [...requests].filter((request) => !request.external);
    if (owned.length !== 1) return;
    owned[0]?.controller.abort();
  }

  get timeframeConfig(): FeedTimeframeConfigInput {
    if (this.options.timeframeConfig) return this.options.timeframeConfig;
    const infos = this.registry.summaries();
    return this.configFromProviders(infos);
  }

  timeframeConfigForSymbol(symbol: string): FeedTimeframeConfigInput {
    if (this.options.timeframeConfig) return this.options.timeframeConfig;
    const resolved = this.registry.resolve(symbol, {
      defaultProvider: this.options.defaultProvider,
    });
    if (resolved) {
      const info = this.registry.infoOf(resolved.provider);
      if (info) return this.configFromProvider(info);
    }

    const preferred = this.options.defaultProvider
      ? this.registry.infoOf(this.options.defaultProvider)
      : null;
    if (preferred) return this.configFromProvider(preferred);

    const infos = this.registry.summaries();
    if (infos.length <= 1) return this.configFromProvider(infos[0]);
    const lists = infos.map((info) => info.supportedTimeframes ?? []);
    if (lists.some((list) => list.length === 0)) {
      // An undeclared provider could support anything; do not advertise the
      // declared providers' rich interval set for a symbol that may route to it.
      return this.configFromTimeframes(["1D"], infos);
    }
    if (!lists.length) return this.configFromProviders(infos);
    let intersection = [...(lists[0] ?? [])];
    for (const list of lists.slice(1)) {
      intersection = intersection.filter((timeframe) => containsTimeframe(list, timeframe));
    }
    return this.configFromTimeframes(intersection, infos);
  }

  /** Abort feed-owned requests and stop every live subscription/poller. */
  destroy(): void {
    for (const requests of this.requests.values()) {
      for (const request of requests) request.controller.abort();
    }
    this.requests.clear();
    for (const stops of this.liveStops.values()) {
      for (const stop of [...stops]) stop();
    }
    this.liveStops.clear();
  }

  private async resolveForRequest(
    symbol: string,
    provider: string | undefined,
    signal: AbortSignal,
  ): Promise<ResolvedSymbol | null> {
    if (signal.aborted) throw abortError();
    const resolution = this.registry.resolveAsync(symbol, {
      defaultProvider: provider?.trim() || this.options.defaultProvider,
      lenient: true,
    });
    let onAbort: (() => void) | null = null;
    const aborted = new Promise<never>((_resolve, reject) => {
      onAbort = () => reject(abortError());
      signal.addEventListener("abort", onAbort, { once: true });
    });
    try {
      return await Promise.race([resolution, aborted]);
    } finally {
      if (onAbort) signal.removeEventListener("abort", onAbort);
    }
  }

  private async waitForResolvable(
    symbol: string,
    provider: string | undefined,
    signal: AbortSignal,
  ): Promise<ResolvedSymbol> {
    for (;;) {
      if (signal.aborted) throw abortError();
      const resolved = await this.resolveForRequest(symbol, provider, signal);
      if (resolved) return resolved;
      await this.waitForRegistryChange(signal);
    }
  }

  private waitForRegistryChange(signal: AbortSignal): Promise<void> {
    if (signal.aborted) return Promise.reject(abortError());
    return new Promise<void>((resolve, reject) => {
      const off = this.registry.onChange(() => {
        cleanup();
        resolve();
      });
      const onAbort = (): void => {
        cleanup();
        reject(abortError());
      };
      const cleanup = (): void => {
        off();
        signal.removeEventListener("abort", onAbort);
      };
      signal.addEventListener("abort", onAbort, { once: true });
      if (signal.aborted) onAbort();
    });
  }

  private configFromProvider(info: ProviderInfo | undefined): FeedTimeframeConfigInput {
    if (this.options.timeframeConfig) return this.options.timeframeConfig;
    if (!info) return this.configFromTimeframes(["1D"], []);
    if (info.timeframeConfig) return info.timeframeConfig;
    const timeframes = info.supportedTimeframes ?? [];
    return this.configFromTimeframes(timeframes.length ? timeframes : ["1D"], [info]);
  }

  private configFromProviders(infos: readonly ProviderInfo[]): FeedTimeframeConfigInput {
    const supported = uniqueTimeframes(
      infos.flatMap((entry) => entry.supportedTimeframes ?? []),
    );
    return this.configFromTimeframes(supported.length ? supported : ["1D"], infos);
  }

  private configFromTimeframes(
    timeframes: readonly Timeframe[],
    infos: readonly ProviderInfo[],
  ): FeedTimeframeConfigInput {
    const supported = uniqueTimeframes(timeframes.length ? timeframes : ["1D"]);
    const preferred = infos.find((entry) => entry.defaultTimeframe)?.defaultTimeframe;
    const defaultTimeframe = preferred && containsTimeframe(supported, preferred)
      ? preferred
      : supported[0] ?? "1D";
    const base = supported.find((timeframe) => formatTimeframe(timeframe) === "1m") ??
      supported[0] ??
      "1D";
    return normalizeFeedTimeframeConfig({
      supportedTimeframes: supported,
      defaultTimeframe,
      allowCustomIntervals: false,
      baseTimeframe: base,
      supportsTicks: false,
      supportsVolumeBars: false,
      supportsRangeBars: false,
      trades: false,
    });
  }

  private trackRequest(requestId: number, request: FeedRequest): void {
    let requests = this.requests.get(requestId);
    if (!requests) {
      requests = new Set();
      this.requests.set(requestId, requests);
    }
    requests.add(request);
  }

  private untrackRequest(requestId: number, request: FeedRequest): void {
    const requests = this.requests.get(requestId);
    if (!requests) return;
    requests.delete(request);
    if (requests.size === 0) this.requests.delete(requestId);
  }

  private trackLive(providerName: string, stop: () => void): () => void {
    let stops = this.liveStops.get(providerName);
    if (!stops) {
      stops = new Set();
      this.liveStops.set(providerName, stops);
    }
    let active = true;
    const tracked = (): void => {
      if (!active) return;
      active = false;
      stops?.delete(tracked);
      if (stops?.size === 0) this.liveStops.delete(providerName);
      stop();
    };
    stops.add(tracked);
    return tracked;
  }

  private stopLiveFor(providerName: string): void {
    const stops = this.liveStops.get(providerName);
    if (!stops) return;
    for (const stop of [...stops]) stop();
    this.liveStops.delete(providerName);
  }

  private pollBars(
    resolved: ResolvedSymbol,
    provider: MarketDataProvider,
    timeframe: Timeframe,
    emit: (bar: Bar) => void,
  ): () => void {
    const interval = this.options.pollIntervalMs ?? 3000;
    if (!(interval > 0)) return () => {};
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const controller = new AbortController();

    const poll = async (): Promise<void> => {
      if (stopped) return;
      try {
        const bars = await provider.getBars(resolved.ticker, timeframe, {
          limit: 2,
          signal: controller.signal,
        });
        if (!stopped) {
          for (const bar of bars) emit(bar);
        }
      } catch {
        // A transient live poll failure must not tear down the chart.
      }
      if (!stopped) timer = setTimeout(() => void poll(), interval);
    };

    void poll();
    return () => {
      if (stopped) return;
      stopped = true;
      controller.abort();
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };
  }
}
