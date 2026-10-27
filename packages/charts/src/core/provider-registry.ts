/**
 * Provider registry used by `MarketDataFeed`.
 *
 * The registry owns registration order, the lazily built symbol indexes, and
 * symbol resolution. It deliberately does not fetch bars or own subscriptions:
 * those belong to the feed and the providers respectively.
 */

import type {
  MarketDataProvider,
  ProviderCapabilities,
  ProviderInfo,
  SymbolDescriptor,
} from "./provider.js";
import { ProviderError } from "./provider.js";
import {
  createSymbolSearchIndex,
  normalizeSymbolType,
  rankSymbolSearchResults,
  type SymbolSearchOptions,
  type SymbolSearchPage,
  type SymbolSearchResult,
} from "./symbol-search.js";

type IndexState = "idle" | "unsupported" | "loading" | "ready" | "error";

interface RegistryEntry {
  name: string;
  provider: MarketDataProvider;
  info: ProviderInfo;
  descriptors: SymbolDescriptor[];
  byTicker: Map<string, SymbolDescriptor> | null;
  prefixIndex: Map<string, SymbolDescriptor> | null;
  searchIndex: ReturnType<typeof createSymbolSearchIndex> | null;
  indexPromise: Promise<void> | null;
  indexState: IndexState;
  indexError?: unknown;
}

export interface ResolvedSymbol {
  provider: string;
  ticker: string;
  descriptor?: SymbolDescriptor;
}

export interface ProviderSummary extends ProviderInfo {
  /** Normalized registration name. */
  registeredName: string;
  indexState: IndexState;
  symbolCount: number;
  indexError?: string;
}

export interface ResolveOptions {
  /** Provider to try first for a bare symbol, without forcing it. */
  defaultProvider?: string | null;
  /**
   * Allow a lone non-enumerating/unindexable provider to accept a bare symbol.
   * Intended for the primary chart load, never for explicit provider routing.
   */
  lenient?: boolean;
}

function normalizeProviderName(raw: string): string {
  return raw.trim().toLowerCase();
}

function normalizeTicker(raw: string): string {
  return raw.trim().toUpperCase();
}

function isGroupRow(symbol: SymbolDescriptor): boolean {
  return symbol.group != null &&
    normalizeTicker(symbol.ticker) === normalizeTicker(symbol.group);
}

function defaultMemberOf(
  symbols: readonly SymbolDescriptor[],
  group: SymbolDescriptor,
): SymbolDescriptor | undefined {
  const members = symbols.filter((symbol) =>
    symbol.group != null &&
    normalizeTicker(symbol.group) === normalizeTicker(group.group ?? group.ticker) &&
    !isGroupRow(symbol)
  );
  return members.find((symbol) => symbol.default === true) ?? members[0];
}

function indexSymbols(symbols: readonly SymbolDescriptor[]): {
  descriptors: SymbolDescriptor[];
  byTicker: Map<string, SymbolDescriptor>;
  prefixIndex: Map<string, SymbolDescriptor>;
} {
  const descriptors: SymbolDescriptor[] = [];
  const byTicker = new Map<string, SymbolDescriptor>();
  const prefixIndex = new Map<string, SymbolDescriptor>();

  for (const raw of symbols) {
    if (raw == null || typeof raw !== "object") continue;
    const ticker = raw.ticker?.trim();
    if (!ticker) continue;
    const descriptor: SymbolDescriptor = { ...raw, ticker };
    const key = normalizeTicker(ticker);
    if (!byTicker.has(key)) {
      byTicker.set(key, descriptor);
      descriptors.push(descriptor);
    }
    if (descriptor.prefix?.trim()) {
      prefixIndex.set(
        `${normalizeProviderName(descriptor.prefix)}:${key}`,
        descriptor,
      );
    }
  }

  return { descriptors, byTicker, prefixIndex };
}

/**
 * Parse `PROVIDER:TICKER` / `LISTING:TICKER` / `TICKER`. Only the first colon is
 * structural; everything after it is the ticker and may contain further colons.
 */
export function parseProviderSymbol(raw: string): {
  prefix: string | null;
  ticker: string;
} {
  const trimmed = raw.trim();
  const colon = trimmed.indexOf(":");
  if (colon <= 0 || colon === trimmed.length - 1) {
    return { prefix: null, ticker: trimmed };
  }
  return {
    prefix: trimmed.slice(0, colon),
    ticker: trimmed.slice(colon + 1).trim(),
  };
}

/** Index of registered providers, including provider-qualified symbol routing. */
export class ProviderRegistry {
  private readonly entries = new Map<string, RegistryEntry>();
  private readonly changeListeners = new Set<() => void>();

  /** Register or replace a provider while preserving its registration position. */
  register(rawName: string, provider: MarketDataProvider): this {
    const name = normalizeProviderName(rawName);
    if (!name) {
      throw new ProviderError("Provider name must not be empty.", {
        code: "unknown-provider",
      });
    }
    const supplied = provider.info?.();
    const capabilities: ProviderCapabilities = supplied?.capabilities ?? {
      enumerate: typeof provider.listSymbols === "function",
      stream: typeof provider.subscribe === "function",
      symbolInfo: typeof provider.getSymbolInfo === "function",
    };
    const info: ProviderInfo = {
      ...(supplied ?? {}),
      name,
      ...(supplied?.displayName ? { displayName: supplied.displayName } : {}),
      capabilities,
    };
    const entry: RegistryEntry = {
      name,
      provider,
      info,
      descriptors: [],
      byTicker: null,
      prefixIndex: null,
      searchIndex: null,
      indexPromise: null,
      indexState: typeof provider.listSymbols === "function" ? "loading" : "unsupported",
    };
    // `Map.set` keeps the original position when the key already exists.
    this.entries.set(name, entry);
    if (typeof provider.listSymbols === "function") {
      // One complete venue index per registration, searched locally afterwards.
      void this.ensureIndex(entry);
    }
    this.notify();
    return this;
  }

  unregister(rawName: string): boolean {
    const removed = this.entries.delete(normalizeProviderName(rawName));
    if (removed) this.notify();
    return removed;
  }

  has(rawName: string): boolean {
    return this.entries.has(normalizeProviderName(rawName));
  }

  get(rawName: string): MarketDataProvider | undefined {
    return this.entries.get(normalizeProviderName(rawName))?.provider;
  }

  names(): string[] {
    return [...this.entries.keys()];
  }

  infoOf(rawName: string): ProviderInfo | null {
    return this.entries.get(normalizeProviderName(rawName))?.info ?? null;
  }

  summaries(): ProviderSummary[] {
    return [...this.entries.values()].map((entry) => ({
      ...entry.info,
      registeredName: entry.name,
      indexState: entry.indexState,
      symbolCount: entry.descriptors.length,
      ...(entry.indexError
        ? { indexError: entry.indexError instanceof Error ? entry.indexError.message : String(entry.indexError) }
        : {}),
    }));
  }

  /** Load every provider index. Explicit-prefix routing does not require this. */
  async ready(): Promise<void> {
    await Promise.all([...this.entries.values()].map((entry) => this.ensureIndex(entry)));
  }

  async indexProvider(rawName: string): Promise<void> {
    const entry = this.entries.get(normalizeProviderName(rawName));
    if (!entry) {
      throw new ProviderError(`Provider "${rawName}" is not registered.`, {
        code: "unknown-provider",
      });
    }
    await this.ensureIndex(entry);
  }

  /** Indexed symbols; awaits the relevant index builds. */
  async symbols(rawName?: string): Promise<SymbolDescriptor[]> {
    if (rawName != null) {
      const entry = this.entries.get(normalizeProviderName(rawName));
      if (!entry) return [];
      await this.ensureIndex(entry);
      return entry.descriptors.map((symbol) => this.annotateSymbol(entry, symbol));
    }
    await this.ready();
    return [...this.entries.values()].flatMap((entry) =>
      entry.descriptors.map((symbol) => this.annotateSymbol(entry, symbol))
    );
  }

  /** Symbols already indexed, without starting any new index work. */
  symbolsSync(rawName?: string): SymbolDescriptor[] {
    const entries = rawName == null
      ? [...this.entries.values()]
      : [this.entries.get(normalizeProviderName(rawName))].filter(
          (entry): entry is RegistryEntry => entry != null,
        );
    return entries.flatMap((entry) =>
      entry.descriptors.map((symbol) => this.annotateSymbol(entry, symbol))
    );
  }

  /**
   * Search indexed symbols after building the requested provider index (or all
   * indexes when no provider is specified). Results are ranked and truncated by
   * `options.limit`; `total` always reports the full match count.
   */
  async search(
    query: string,
    options: SymbolSearchOptions = {},
  ): Promise<SymbolSearchPage> {
    if (options.provider != null) {
      const entry = this.entries.get(normalizeProviderName(options.provider));
      if (!entry) return { results: [], total: 0 };
      await this.ensureIndex(entry);
      return this.searchNow(query, options);
    }
    await this.ready();
    return this.searchNow(query, options);
  }

  /** Search without starting index work; useful for per-keystroke UI queries. */
  searchNow(query: string, options: SymbolSearchOptions = {}): SymbolSearchPage {
    const provider = options.provider == null
      ? null
      : normalizeProviderName(options.provider);
    const types = options.types?.length
      ? new Set(options.types.map(normalizeSymbolType).filter(Boolean))
      : null;
    const entries = provider == null
      ? [...this.entries.values()]
      : [this.entries.get(provider)].filter(
          (entry): entry is RegistryEntry => entry != null,
        );
    const matches: SymbolSearchResult[] = [];
    for (const entry of entries) {
      if (!entry.searchIndex) continue;
      for (const result of entry.searchIndex.search(query)) {
        if (types && !types.has(normalizeSymbolType(result.symbol.type))) continue;
        matches.push(result);
      }
    }
    return rankSymbolSearchResults(matches, {
      ...(options.typePriority ? { typePriority: options.typePriority } : {}),
      ...(options.limit !== undefined ? { limit: options.limit } : {}),
    });
  }

  /** Synchronous resolution against indexes already built. */
  resolve(raw: string, options: ResolveOptions = {}): ResolvedSymbol | null {
    const { prefix, ticker } = parseProviderSymbol(raw);
    if (!ticker) return null;

    if (prefix) {
      const explicit = this.entries.get(normalizeProviderName(prefix));
      if (explicit) {
        return this.route(explicit, ticker, true);
      }

      const key = `${normalizeProviderName(prefix)}:${normalizeTicker(ticker)}`;
      for (const name of this.candidateOrder(options.defaultProvider)) {
        const entry = this.entries.get(name);
        const descriptor = entry?.prefixIndex?.get(key);
        if (entry && descriptor) {
          return {
            provider: entry.name,
            ticker: this.loadableTicker(entry, descriptor),
            descriptor,
          };
        }
      }
      return null;
    }

    const key = normalizeTicker(ticker);
    for (const name of this.candidateOrder(options.defaultProvider)) {
      const entry = this.entries.get(name);
      const descriptor = entry?.byTicker?.get(key);
      if (entry && descriptor) {
        return {
          provider: entry.name,
          ticker: this.loadableTicker(entry, descriptor),
          descriptor,
        };
      }
    }

    if (options.lenient && this.entries.size === 1) {
      const only = [...this.entries.values()][0];
      if (
        only &&
        (only.indexState === "unsupported" || only.indexState === "error") &&
        !only.byTicker
      ) {
        return { provider: only.name, ticker };
      }
    }
    return null;
  }

  /** Resolve after building only the indexes needed to reach the first match. */
  async resolveAsync(raw: string, options: ResolveOptions = {}): Promise<ResolvedSymbol | null> {
    const { prefix } = parseProviderSymbol(raw);
    if (prefix && this.entries.has(normalizeProviderName(prefix))) {
      return this.resolve(raw, options);
    }
    // Bare and listing-prefix symbols build indexes in candidate order and stop
    // at the first provider that can serve the symbol. A low-priority venue
    // with a huge symbol universe must not delay the primary provider's load.
    for (const name of this.candidateOrder(options.defaultProvider)) {
      const entry = this.entries.get(name);
      if (!entry) continue;
      await this.ensureIndex(entry);
      const resolved = this.resolve(raw, options);
      if (resolved) return resolved;
    }
    return this.resolve(raw, options);
  }

  /** Registered provider instance for a resolved route. */
  instanceOf(resolved: ResolvedSymbol): MarketDataProvider {
    return this.entries.get(resolved.provider)!.provider;
  }

  /** Provider registration name for a route. */
  displayPrefix(resolved: ResolvedSymbol): string {
    const entry = this.entries.get(resolved.provider);
    const descriptor = resolved.descriptor ??
      entry?.byTicker?.get(normalizeTicker(resolved.ticker));
    return descriptor?.prefix ?? resolved.provider;
  }

  /** Canonical `PREFIX:TICKER` form using descriptor spellings where available. */
  canonicalSymbol(resolved: ResolvedSymbol): string {
    const entry = this.entries.get(resolved.provider);
    const descriptor = resolved.descriptor ??
      entry?.byTicker?.get(normalizeTicker(resolved.ticker));
    return `${descriptor?.prefix ?? resolved.provider}:${descriptor?.ticker ?? resolved.ticker}`;
  }

  /** Fires after registration/unregistration and when an index settles. */
  onChange(listener: () => void): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  private annotateSymbol(entry: RegistryEntry, symbol: SymbolDescriptor): SymbolDescriptor {
    const descriptor: SymbolDescriptor = { ...symbol, provider: entry.name };
    try {
      const iconUrl = entry.provider.resolveSymbolIcon?.(descriptor);
      if (iconUrl) descriptor.iconUrl = iconUrl;
    } catch {
      // Icons are decorative; a provider resolver must never break search.
    }
    return descriptor;
  }

  private candidateOrder(defaultProvider?: string | null): string[] {
    const names = this.names();
    if (!defaultProvider) return names;
    const preferred = normalizeProviderName(defaultProvider);
    if (!this.entries.has(preferred)) return names;
    return [preferred, ...names.filter((name) => name !== preferred)];
  }

  private loadableTicker(entry: RegistryEntry, descriptor: SymbolDescriptor): string {
    if (!isGroupRow(descriptor)) return descriptor.ticker;
    return defaultMemberOf(entry.descriptors, descriptor)?.ticker ?? descriptor.ticker;
  }

  private route(entry: RegistryEntry, ticker: string, explicit: boolean): ResolvedSymbol {
    const descriptor = explicit
      ? entry.byTicker?.get(normalizeTicker(ticker))
      : undefined;
    return {
      provider: entry.name,
      ticker: descriptor ? this.loadableTicker(entry, descriptor) : ticker,
      ...(descriptor ? { descriptor } : {}),
    };
  }

  private ensureIndex(entry: RegistryEntry): Promise<void> {
    if (entry.indexState === "unsupported") return Promise.resolve();
    if (entry.indexPromise) return entry.indexPromise;
    entry.indexState = "loading";
    entry.indexPromise = this.buildIndex(entry);
    return entry.indexPromise;
  }

  private async buildIndex(entry: RegistryEntry): Promise<void> {
    try {
      const symbols = entry.provider.listSymbols
        ? await entry.provider.listSymbols()
        : [];
      if (!Array.isArray(symbols)) {
        throw new ProviderError("Provider listSymbols() must return an array.", {
          code: "parse",
          provider: entry.name,
        });
      }
      const indexed = indexSymbols(symbols);
      entry.descriptors = indexed.descriptors;
      entry.byTicker = indexed.byTicker;
      entry.prefixIndex = indexed.prefixIndex;
      entry.searchIndex = createSymbolSearchIndex(
        indexed.descriptors.map((descriptor) => this.annotateSymbol(entry, descriptor)),
      );
      entry.indexError = undefined;
      entry.indexState = "ready";
    } catch (error) {
      entry.indexError = error;
      entry.descriptors = [];
      entry.byTicker = null;
      entry.prefixIndex = null;
      entry.searchIndex = null;
      entry.indexState = "error";
      // A transient enumeration failure must not poison the provider for the
      // feed's lifetime. Clearing the promise makes the next ensureIndex()
      // attempt a fresh request; explicit routing remains available throughout.
      entry.indexPromise = null;
    } finally {
      this.notify();
    }
  }

  private notify(): void {
    for (const listener of [...this.changeListeners]) {
      try {
        listener();
      } catch {
        // Registry listeners are host conveniences; one failure must not poison
        // registration or index settlement.
      }
    }
  }
}
