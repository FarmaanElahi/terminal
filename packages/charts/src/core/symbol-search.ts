import type { SymbolDescriptor } from "./provider.js";

/**
 * Provider-neutral symbol search.
 *
 * The feed builds one immutable search index per provider when its symbol
 * catalog settles. Queries then run against pre-normalized records and a
 * trigram posting list instead of re-normalizing and scanning the raw catalog
 * on every keystroke. Short tokens fall back to a bounded linear pass.
 */

export interface SymbolSearchResult {
  symbol: SymbolDescriptor;
  score: number;
}

export interface SymbolSearchPage {
  /** Ranked results, truncated to the requested limit. */
  results: readonly SymbolSearchResult[];
  /** Number of matches before the limit was applied. */
  total: number;
}

export interface SymbolSearchOptions {
  /** Restrict search to one registered provider. */
  provider?: string;
  /** Restrict results to these provider types (for example `equity`, `etf`). */
  types?: readonly string[];
  /**
   * Tie-break order for provider types. Defaults to stocks, ETFs, crypto,
   * indices, futures, forex, and commodities.
   */
  typePriority?: readonly string[];
  /** Maximum results to return. Defaults to 50; the total still reports all matches. */
  limit?: number;
}

export const DEFAULT_SYMBOL_TYPE_PRIORITY: readonly string[] = Object.freeze([
  "equity",
  "etf",
  "crypto",
  "index",
  "future",
  "forex",
  "commodity",
]);

const DEFAULT_SEARCH_LIMIT = 50;

const TYPE_ALIASES = new Map<string, string>([
  ["stock", "equity"],
  ["stocks", "equity"],
  ["share", "equity"],
  ["shares", "equity"],
  ["equities", "equity"],
  ["etfs", "etf"],
  ["fund", "etf"],
  ["funds", "etf"],
  ["exchange-traded-fund", "etf"],
  ["exchange-traded-funds", "etf"],
  ["cryptos", "crypto"],
  ["cryptocurrency", "crypto"],
  ["cryptocurrencies", "crypto"],
  ["indices", "index"],
  ["futures", "future"],
  ["future-contract", "future"],
  ["future-contracts", "future"],
  ["fx", "forex"],
  ["currency", "forex"],
  ["currencies", "forex"],
  ["forex-pair", "forex"],
  ["forex-pairs", "forex"],
  ["commodities", "commodity"],
  ["commodity-future", "commodity"],
  ["commodity-futures", "commodity"],
]);

/** Normalize a provider's free-form type for filtering and priority ordering. */
export function normalizeSymbolType(value: unknown): string {
  if (value == null) return "";
  const key = String(value)
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-");
  return TYPE_ALIASES.get(key) ?? key;
}

function text(value: unknown): string {
  if (value == null) return "";
  return String(value).trim();
}

function normalizeText(value: unknown): string {
  return text(value)
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase();
}

function compactText(value: unknown): string {
  return normalizeText(value).replace(/[^\p{L}\p{N}]/gu, "");
}

interface SearchRecord {
  symbol: SymbolDescriptor;
  index: number;
  ticker: string;
  tickerCompact: string;
  name: string;
  nameWords: readonly string[];
  keywords: readonly string[];
  venues: readonly string[];
}

function tokenScore(record: SearchRecord, token: string): number {
  if (!token) return 0;
  const compact = compactText(token);
  if (record.ticker === token) return 1200;
  if (compact.length >= 2 && record.tickerCompact === compact) return 1180;
  if (record.ticker.startsWith(token)) return 1000;
  if (compact.length >= 2 && record.tickerCompact.startsWith(compact)) return 980;
  if (record.name === token) return 920;
  if (record.name.startsWith(token)) return 880;
  if (record.nameWords.some((word) => word === token)) return 850;
  if (record.nameWords.some((word) => word.startsWith(token))) return 820;
  if (record.keywords.some((keyword) => keyword === token)) return 790;
  if (record.keywords.some((keyword) => keyword.startsWith(token))) return 760;
  if (record.ticker.includes(token)) return 700;
  if (compact.length >= 2 && record.tickerCompact.includes(compact)) return 680;
  if (record.name.includes(token)) return 620;
  if (record.keywords.some((keyword) => keyword.includes(token))) return 540;
  if (record.venues.some((venue) => venue === token)) return 520;
  if (record.venues.some((venue) => venue.startsWith(token))) return 480;
  if (record.venues.some((venue) => venue.includes(token))) return 360;
  return 0;
}

function trigramsOf(value: string): string[] {
  const compact = value.replace(/[^\p{L}\p{N}]+/gu, "");
  if (compact.length < 3) return [];
  const out: string[] = [];
  for (let index = 0; index <= compact.length - 3; index += 1) {
    out.push(compact.slice(index, index + 3));
  }
  return out;
}

function addPosting(
  postings: Map<string, Set<number>>,
  trigram: string,
  recordIndex: number,
): void {
  let records = postings.get(trigram);
  if (!records) {
    records = new Set();
    postings.set(trigram, records);
  }
  records.add(recordIndex);
}

function intersects(
  current: ReadonlySet<number> | null,
  next: ReadonlySet<number>,
): Set<number> {
  if (!current) return new Set(next);
  const out = new Set<number>();
  const [small, large] = current.size <= next.size
    ? [current, next]
    : [next, current];
  for (const value of small) {
    if (large.has(value)) out.add(value);
  }
  return out;
}

function candidateRecords(
  tokens: readonly string[],
  postings: ReadonlyMap<string, ReadonlySet<number>>,
  size: number,
): ReadonlySet<number> | null {
  let candidates: ReadonlySet<number> | null = null;
  for (const token of tokens) {
    const trigrams = trigramsOf(token);
    if (!trigrams.length) continue;
    let tokenCandidates: ReadonlySet<number> | null = null;
    for (const trigram of trigrams) {
      const records = postings.get(trigram);
      if (!records) return new Set();
      tokenCandidates = intersects(tokenCandidates, records);
      if (!tokenCandidates.size) return tokenCandidates;
    }
    if (tokenCandidates) {
      candidates = candidates ? intersects(candidates, tokenCandidates) : tokenCandidates;
      if (!candidates.size) return candidates;
    }
  }
  if (candidates) return candidates;
  // One- or two-character queries have no trigrams; they are cheap enough to
  // resolve directly against the pre-normalized records.
  return size > 0 ? null : new Set();
}

function createSearchRecord(symbol: SymbolDescriptor, index: number): SearchRecord {
  const ticker = normalizeText(symbol.ticker);
  const tickerCompact = compactText(symbol.ticker);
  const name = normalizeText(symbol.name ?? symbol.description ?? symbol.ticker);
  const keywords = [
    symbol.group,
    symbol.market,
    symbol.currency,
    symbol.baseCurrency,
    symbol.prefix,
    symbol.exchange,
    symbol.provider,
  ]
    .map(normalizeText)
    .filter(Boolean);
  const venues = [symbol.exchange, symbol.prefix, symbol.provider]
    .map(normalizeText)
    .filter(Boolean);
  return {
    symbol,
    index,
    ticker,
    tickerCompact,
    name,
    nameWords: name.split(/[^\p{L}\p{N}]+/u).filter(Boolean),
    keywords: [...new Set(keywords)],
    venues: [...new Set(venues)],
  };
}

/**
 * Build a reusable search index for one provider's symbols. The index owns
 * normalized copies of the descriptors; callers should rebuild it whenever the
 * provider catalog changes.
 */
export function createSymbolSearchIndex(
  symbols: readonly SymbolDescriptor[],
): {
  readonly size: number;
  search(query?: string): SymbolSearchResult[];
} {
  const records: SearchRecord[] = [];
  const postings = new Map<string, Set<number>>();
  const seen = new Set<string>();
  for (const symbol of symbols) {
    if (!symbol || typeof symbol !== "object") continue;
    const ticker = text(symbol.ticker);
    if (!ticker) continue;
    const key = `${normalizeText(symbol.provider)}\u0000${normalizeText(symbol.prefix)}\u0000${ticker.toUpperCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const record = createSearchRecord({ ...symbol, ticker }, records.length);
    records.push(record);
    const searchable = [
      record.ticker,
      record.tickerCompact,
      record.name,
      record.keywords.join(" "),
      record.venues.join(" "),
    ].join(" ");
    for (const trigram of new Set(trigramsOf(searchable))) {
      addPosting(postings, trigram, record.index);
    }
  }

  return {
    size: records.length,
    search(query = ""): SymbolSearchResult[] {
      const tokens = normalizeText(query).split(/\s+/).filter(Boolean);
      if (!tokens.length) {
        return records.map((record) => ({ symbol: record.symbol, score: 0 }));
      }
      const candidates = candidateRecords(tokens, postings, records.length);
      const matches: Array<{ symbol: SymbolDescriptor; score: number; index: number }> = [];
      const visit = (record: SearchRecord): void => {
        let score = 0;
        for (const token of tokens) {
          const tokenMatch = tokenScore(record, token);
          if (!tokenMatch) {
            score = 0;
            break;
          }
          score += tokenMatch;
        }
        if (score > 0) matches.push({ symbol: record.symbol, score, index: record.index });
      };
      if (candidates) {
        for (const index of candidates) {
          const record = records[index];
          if (record) visit(record);
        }
      } else {
        for (const record of records) visit(record);
      }
      matches.sort((left, right) => right.score - left.score || left.index - right.index);
      return matches.map(({ symbol, score }) => ({ symbol, score }));
    },
  };
}

/**
 * Apply a type filter and stable priority ordering across provider result sets.
 * This is exported for tests and host-side custom registries; `MarketDataFeed`
 * uses it internally.
 */
export function rankSymbolSearchResults(
  results: readonly SymbolSearchResult[],
  options: Pick<SymbolSearchOptions, "typePriority" | "limit"> = {},
): SymbolSearchPage {
  const priority = options.typePriority?.length
    ? options.typePriority
    : DEFAULT_SYMBOL_TYPE_PRIORITY;
  const priorityByType = new Map<string, number>();
  for (const [index, type] of priority.entries()) {
    priorityByType.set(normalizeSymbolType(type), index);
  }
  const limit = options.limit == null
    ? DEFAULT_SEARCH_LIMIT
    : Math.max(0, Math.floor(options.limit));
  const ranked = results
    .map((result, index) => ({
      result,
      index,
      priority: priorityByType.get(normalizeSymbolType(result.symbol.type)) ?? priority.length,
    }))
    .sort((left, right) =>
      right.result.score - left.result.score ||
      left.priority - right.priority ||
      left.index - right.index
    );
  return {
    results: ranked.slice(0, limit).map((entry) => entry.result),
    total: ranked.length,
  };
}
