/**
 * Provider-neutral symbol catalog, filtering, and ranking.
 *
 * `SymbolSearchItem` is intentionally small and DOM-free:
 *
 *   {
 *     ticker: "BTCUSD",                  // the symbol the chart loads
 *     name: "Bitcoin / US Dollar",       // display description
 *     exchange: "Binance",               // listing venue, when known
 *     type: "crypto",                    // free-form provider type
 *     category: "crypto",                // optional explicit category override
 *     provider: "binance",               // owning data provider, when known
 *     iconUrl: "https://…/BTC.png",     // provider-owned logo, optional
 *     keywords: ["btc", "bitcoin"]       // extra search terms
 *   }
 *
 * Future feed adapters can map `MarketDataFeed.symbols()` descriptors through
 * `symbolItemsFromDescriptors()` and pass the result to the same search UI.
 * This module never talks to a feed, never fetches prices, and never touches
 * the DOM, so it stays cheap to unit test.
 */

const CATEGORY_DEFINITIONS = [
  { id: "all", label: "All" },
  { id: "stocks", label: "Stocks" },
  { id: "etfs", label: "ETFs" },
  { id: "crypto", label: "Crypto" },
  { id: "indices", label: "Indices" },
  { id: "futures", label: "Futures" },
  { id: "forex", label: "Forex" },
  { id: "commodities", label: "Commodities" },
];

export const SYMBOL_SEARCH_CATEGORIES = Object.freeze(
  CATEGORY_DEFINITIONS.map((definition) => Object.freeze({ ...definition })),
);

const CATEGORY_IDS = new Set(SYMBOL_SEARCH_CATEGORIES.map((definition) => definition.id));

const CATEGORY_BY_TYPE = Object.freeze({
  stock: "stocks",
  stocks: "stocks",
  equity: "stocks",
  equities: "stocks",
  share: "stocks",
  shares: "stocks",
  etf: "etfs",
  etfs: "etfs",
  fund: "etfs",
  funds: "etfs",
  "exchange-traded-fund": "etfs",
  "exchange-traded-funds": "etfs",
  crypto: "crypto",
  cryptos: "crypto",
  cryptocurrency: "crypto",
  cryptocurrencies: "crypto",
  index: "indices",
  indices: "indices",
  future: "futures",
  futures: "futures",
  "future-contract": "futures",
  "future-contracts": "futures",
  forex: "forex",
  fx: "forex",
  currency: "forex",
  currencies: "forex",
  "forex-pair": "forex",
  "forex-pairs": "forex",
  commodity: "commodities",
  commodities: "commodities",
  "commodity-future": "commodities",
  "commodity-futures": "commodities",
});

const BADGE_LABELS = Object.freeze({
  stocks: "Stock",
  etfs: "ETF",
  crypto: "Crypto",
  indices: "Index",
  futures: "Futures",
  forex: "Forex",
  commodities: "Commodity",
});

const OPTION_TYPES = new Set(["option", "options", "call", "put", "ce", "pe"]);

const CATEGORY_PRIORITY = new Map(
  CATEGORY_DEFINITIONS.map((definition, index) => [definition.id, index]),
);

function text(value) {
  if (value == null) return "";
  return String(value).trim();
}

function normalizeText(value) {
  return text(value)
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase();
}

function compactText(value) {
  return normalizeText(value).replace(/[^\p{L}\p{N}]/gu, "");
}

function normalizeTypeKey(value) {
  return normalizeText(value).replace(/[\s_]+/g, "-");
}

function keywordList(value) {
  const source = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/[,;]/)
      : [];
  const seen = new Set();
  const keywords = [];
  for (const entry of source) {
    const keyword = text(entry);
    if (!keyword) continue;
    const key = normalizeText(keyword);
    if (seen.has(key)) continue;
    seen.add(key);
    keywords.push(keyword);
  }
  return keywords;
}

function humanizeType(value) {
  const raw = text(value).replace(/[-_]+/g, " ");
  if (!raw) return "Symbol";
  return raw.replace(/\b[\p{L}\p{N}]/gu, (character) => character.toUpperCase());
}

/**
 * Trim, validate, and de-duplicate catalog rows. Invalid rows are dropped
 * rather than rendered as broken options. Rows with the same venue + ticker
 * collapse to the first entry, preserving catalog order.
 */
export function normalizeSymbolSearchItems(items) {
  if (!Array.isArray(items)) return [];
  const seen = new Set();
  const normalized = [];
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const ticker = text(raw.ticker ?? raw.symbol);
    if (!ticker) continue;
    const type = text(raw.type) || "unknown";
    const rawCategory = text(raw.category);
    if (
      OPTION_TYPES.has(normalizeTypeKey(type)) ||
      OPTION_TYPES.has(normalizeTypeKey(rawCategory))
    ) continue;
    const exchange = text(raw.exchange);
    const provider = text(raw.provider ?? raw.venue);
    const key = `${normalizeText(provider)}\u0000${normalizeText(exchange)}\u0000${normalizeText(ticker)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const explicitCategory = normalizeText(raw.category);
    const iconUrl = text(raw.iconUrl ?? raw.icon ?? raw.logoUrl);
    const item = {
      ticker,
      name: text(raw.name ?? raw.description) || ticker,
      exchange,
      type,
      provider,
      ...(iconUrl ? { iconUrl } : {}),
      keywords: keywordList(raw.keywords),
    };
    if (CATEGORY_IDS.has(explicitCategory) && explicitCategory !== "all") {
      item.category = explicitCategory;
    }
    normalized.push(item);
  }
  return normalized;
}

/** Resolve an item to one of the catalog's category ids. */
export function symbolSearchCategory(item) {
  if (!item || typeof item !== "object") return "other";
  const explicit = normalizeText(item.category);
  if (CATEGORY_IDS.has(explicit) && explicit !== "all") return explicit;
  const type = normalizeTypeKey(item.type || item.category);
  return CATEGORY_BY_TYPE[type] ?? "other";
}

/** Provider-neutral types accepted by the feed search for a category. */
export function symbolSearchCategoryTypes(category) {
  const id = normalizeText(category);
  if (!id || id === "all") return undefined;
  const types = [];
  for (const [type, targetCategory] of Object.entries(CATEGORY_BY_TYPE)) {
    if (targetCategory === id) types.push(type);
  }
  return types.length ? types : [];
}

/** Stable type order used by feed search and local demo search. */
export const SYMBOL_SEARCH_TYPE_PRIORITY = Object.freeze([
  "equity",
  "etf",
  "crypto",
  "index",
  "future",
  "forex",
  "commodity",
]);

/** Human label for a category id, e.g. `commodities` → `Commodities`. */
export function categoryLabel(category) {
  const id = normalizeText(category);
  return SYMBOL_SEARCH_CATEGORIES.find((definition) => definition.id === id)?.label
    ?? humanizeType(id);
}

/** Compact type badge label, e.g. `Stock`, `ETF`, or a provider's raw type. */
export function symbolBadgeLabel(item) {
  const category = symbolSearchCategory(item);
  if (BADGE_LABELS[category]) return BADGE_LABELS[category];
  return humanizeType(item?.type);
}

/**
 * Categories that can actually produce results, in the fixed product order.
 * `All` is present only when the catalog has at least one row.
 */
export function availableSymbolCategories(items) {
  const normalized = normalizeSymbolSearchItems(items);
  const counts = new Map();
  for (const item of normalized) {
    const category = symbolSearchCategory(item);
    counts.set(category, (counts.get(category) ?? 0) + 1);
  }
  const available = [];
  if (normalized.length) {
    available.push({ ...SYMBOL_SEARCH_CATEGORIES[0], count: normalized.length });
  }
  for (const definition of SYMBOL_SEARCH_CATEGORIES.slice(1)) {
    const count = counts.get(definition.id) ?? 0;
    if (count > 0) available.push({ ...definition, count });
  }
  return available;
}

function buildSearchRecord(item, index) {
  const ticker = normalizeText(item.ticker);
  const name = normalizeText(item.name);
  const keywords = item.keywords.map(normalizeText);
  const venues = [normalizeText(item.exchange), normalizeText(item.provider)].filter(Boolean);
  const category = symbolSearchCategory(item);
  return {
    item,
    index,
    category,
    categoryPriority: CATEGORY_PRIORITY.get(category) ?? CATEGORY_PRIORITY.size,
    ticker,
    tickerCompact: compactText(item.ticker),
    name,
    nameWords: name.split(/[^\p{L}\p{N}]+/u).filter(Boolean),
    keywords,
    venues,
  };
}

function tokenScore(record, token) {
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

function searchRecords(records, filter = {}) {
  const tokens = normalizeText(filter.query ?? "").split(/\s+/).filter(Boolean);
  const category = normalizeText(filter.category);
  const scoped = !category || category === "all"
    ? records
    : records.filter((record) => record.category === category);
  if (!tokens.length) {
    const ordered = [...scoped].sort((left, right) =>
      left.categoryPriority - right.categoryPriority || left.index - right.index
    );
    return {
      items: ordered.map((record) => record.item),
      total: ordered.length,
    };
  }
  const matches = [];
  for (const record of scoped) {
    let score = 0;
    for (const token of tokens) {
      const tokenMatch = tokenScore(record, token);
      if (!tokenMatch) {
        score = 0;
        break;
      }
      score += tokenMatch;
    }
    if (score > 0) {
      matches.push({
        item: record.item,
        score,
        index: record.index,
        categoryPriority: record.categoryPriority,
      });
    }
  }
  matches.sort((left, right) =>
    right.score - left.score ||
    left.categoryPriority - right.categoryPriority ||
    left.index - right.index
  );
  return {
    items: matches.map((match) => match.item),
    total: matches.length,
  };
}

function rankNormalized(items, query) {
  return searchRecords(items.map((item, index) => buildSearchRecord(item, index)), { query }).items;
}

/** Rank an item list by ticker, name, keyword, and venue relevance. */
export function rankSymbolSearchItems(items, query = "") {
  return rankNormalized(normalizeSymbolSearchItems(items), query);
}

/**
 * Prepare a reusable search index. The UI uses this for the deterministic demo
 * and the feed owns the equivalent index for live provider catalogs.
 */
export function createSymbolSearchIndex(items) {
  const normalized = normalizeSymbolSearchItems(items);
  const records = normalized.map((item, index) => buildSearchRecord(item, index));
  return {
    items: normalized,
    search(filter = {}) {
      const { items: matched, total } = searchRecords(records, filter);
      const limit = Number.isFinite(filter.limit) && filter.limit >= 0
        ? Math.floor(filter.limit)
        : Number.POSITIVE_INFINITY;
      return {
        items: matched.slice(0, limit),
        total,
      };
    },
  };
}

/**
 * Apply a category filter, then rank. An empty/`all` category keeps every row;
 * an unknown category simply yields no results.
 */
export function filterSymbolSearchItems(items, filter = {}) {
  return createSymbolSearchIndex(items).search(filter).items;
}

/**
 * Map provider/feed descriptors into the neutral catalog shape. The mapping is
 * structural on purpose so it can consume `MarketDataFeed.symbols()` output
 * without importing the feed or provider layer.
 */
export function symbolItemsFromDescriptors(descriptors, providerFallback = "") {
  if (!Array.isArray(descriptors)) return [];
  const items = [];
  for (const descriptor of descriptors) {
    if (!descriptor || typeof descriptor !== "object") continue;
    const ticker = text(descriptor.ticker ?? descriptor.symbol);
    if (!ticker) continue;
    const provider = text(descriptor.provider ?? providerFallback);
    const exchange = text(descriptor.exchange ?? descriptor.prefix);
    const category = text(descriptor.category);
    items.push({
      ticker,
      name: text(descriptor.description ?? descriptor.name) || ticker,
      exchange,
      type: text(descriptor.type ?? descriptor.market) || "unknown",
      category: category || undefined,
      provider,
      ...(text(descriptor.iconUrl) ? { iconUrl: text(descriptor.iconUrl) } : {}),
      keywords: [
        descriptor.group,
        descriptor.market,
        descriptor.currency,
        descriptor.baseCurrency,
        descriptor.prefix,
      ].map(text).filter(Boolean),
    });
  }
  return normalizeSymbolSearchItems(items);
}
