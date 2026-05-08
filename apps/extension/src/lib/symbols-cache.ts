/**
 * Persistent symbol-universe cache.
 *
 * Each cache file holds the *output of one /scan call* — a flat list of
 * symbols on a given (market, exchange) scope, plus the static metadata
 * fields the screener cares about (name, description, sector, industry,
 * market cap, type). The cache is keyed by a deterministic string derived
 * from a `ScanQuery`, so the same key falls out of:
 *
 *   - the `SyncDialog` runner (writes the cache during full-market sync), and
 *   - the screener data hook (reads the cache before paying for a /scan).
 *
 * On-disk path: `<data-folder>/symbols/{key}.json`
 *
 *   {
 *     "v": 1,
 *     "key": "india_NSE",
 *     "refreshedAt": "2026-04-27T...",
 *     "symbols": [
 *       { "s": "NSE:RELIANCE", "n": "RELIANCE", "d": "Reliance Industries Ltd",
 *         "sec": "Energy", "ind": "Oil & Gas", "mc": 2_000_000_000_000, "t": "stock" },
 *       …
 *     ]
 *   }
 *
 * JSON instead of CSV because descriptions can contain commas and the saving
 * is a one-shot per market (not the per-bar churn of `candles/`). For NSE
 * (~3000 symbols × ~200 bytes) the file is ~600 KB — small enough to load
 * wholesale.
 *
 * Staleness is judged by the caller against a TTL. We don't auto-expire on
 * read because the screener still wants something to show even if the cache
 * is a week old — better than a blank table.
 */

import type { ScanQuery, ScanResponse } from "./protocol.js";
import { getOne, putOne, STORE_SYMBOLS } from "./storage/idb.js";

/** Bumped if the schema changes incompatibly (consumers should ignore older). */
const CACHE_VERSION = 2;

/**
 * The fields we persist per symbol. Two flavours:
 *
 *   - **Structural** (rarely changes): name, description, sector, industry,
 *     market cap, type. The screener column editor exposes these as
 *     scan-column choices; they are the cache's primary value.
 *   - **Snapshot** (stale within a day): close / volume / change. These are
 *     the *fallbacks* the screener shows before the first quote tick has
 *     landed for a row, so the table renders something instead of "—" for a
 *     beat. Once a live quote arrives the snapshot is overridden in-place.
 */
export interface SymbolMeta {
  /** Full TV symbol — `EXCHANGE:TICKER`. */
  s: string;
  /** Short name — usually equals the ticker. */
  n?: string;
  /** Long company name. */
  d?: string;
  /** Sector (e.g. "Energy"). */
  sec?: string;
  /** Industry (e.g. "Oil & Gas Refining/Marketing"). */
  ind?: string;
  /** Market cap in base currency — TV's `market_cap_basic`. */
  mc?: number;
  /** TV type — "stock" / "fund" / etc. */
  t?: string;
  /**
   * TradingView logo slug (e.g. `apple` or `reliance-industries`). Used to
   * build the per-symbol logo URL: `https://s3-symbol-logo.tradingview.com/{logo}.svg`
   */
  logo?: string;
  /**
   * Index memberships — TV's `indexes` field, projected to plain string
   * names (e.g. `["NIFTY 50", "NIFTY 100", "NIFTY BANK"]`). Drives index
   * watchlists (`sys:idx:*`) — the screener filters the cache by
   * `idx.includes("NIFTY 50")` instead of round-tripping `/scan` with a
   * proxy filter the upstream scanner doesn't natively support.
   */
  idx?: string[];
  /** Last close at sync time (snapshot, not live). */
  c?: number;
  /** Volume at sync time (snapshot). */
  v?: number;
  /** Change % at sync time. */
  chp?: number;
  /** Absolute change at sync time. */
  ch?: number;
  /**
   * ISIN (International Securities Identification Number) — TV's `isin`
   * field. Required to build Upstox V3 instrument keys
   * (`NSE_EQ|<ISIN>` / `BSE_EQ|<ISIN>`). Indices and instruments outside
   * NSE/BSE typically lack this.
   */
  isin?: string;
}

/**
 * The TV scanner columns we ask for during sync. Order matters — the proxy
 * returns values as a positional array in the same order, decoded by
 * `metaFromScanRow` below.
 */
export const STATIC_FIELD_ORDER = [
  "name",
  "description",
  "sector",
  "industry",
  "market_cap_basic",
  "type",
  "logoid",
  "indexes",
  "close",
  "volume",
  "change",
  "change_abs",
  "isin",
] as const;

/** On-disk shape. */
interface CacheFile {
  v: number;
  key: string;
  refreshedAt: string;
  symbols: SymbolMeta[];
}

/**
 * Build a stable cache key from a ScanQuery. Two queries that target the
 * same universe produce the same key, regardless of how the caller wrote
 * the markets/exchanges arrays (case-insensitive, sorted).
 *
 *   { markets: ["india"], exchanges: ["NSE"] }       → "india_NSE"
 *   { markets: ["india"] }                            → "india"
 *   { markets: ["america"], exchanges: ["NASDAQ"] }  → "america_NASDAQ"
 *   { markets: ["india","america"] }                  → "america+india"
 */
export function cacheKeyForScanQuery(q: ScanQuery): string {
  const markets = (q.markets ?? []).map((m) => m.toLowerCase()).sort();
  const exchanges = (q.exchanges ?? []).map((e) => e.toUpperCase()).sort();
  const m = markets.join("+");
  const e = exchanges.join("+");
  if (m === "" && e === "") return "all";
  if (e === "") return m;
  if (m === "") return `_${e}`;
  return `${m}_${e}`;
}

// `pathFor` is gone — IDB takes the cache key verbatim, no filesystem
// path mangling needed. Kept the export name `readSymbolCache(key)` so
// the rest of the module + every consumer stays unchanged.

/**
 * Map an `EXCHANGE:TICKER` symbol back to the cache file most likely to
 * contain its metadata. Used by `enrichFromCache` to fill in missing
 * static fields for symbols that came from a user-curated simple/combo
 * list (which carry no metadata of their own).
 *
 * Returns `null` for unknown exchanges — caller treats that as a cache
 * miss and the symbol stays without metadata.
 */
const EXCHANGE_CACHE_KEY: Record<string, string> = {
  NSE: "india_NSE",
  BSE: "india_BSE",
  NASDAQ: "america_NASDAQ",
  NYSE: "america_NYSE",
};

export function cacheKeyForSymbol(symbol: string): string | null {
  const i = symbol.indexOf(":");
  if (i === -1) return null;
  const exch = symbol.slice(0, i).toUpperCase();
  return EXCHANGE_CACHE_KEY[exch] ?? null;
}

// Module-level lazy index of every loaded cache file's symbols, keyed by
// cache-key. Populated on demand by `enrichFromCache`. The hot path of
// the screener doesn't hit disk again once a key is loaded.
const loadedIndex = new Map<string, Map<string, SymbolMeta>>();

async function ensureIndex(key: string): Promise<Map<string, SymbolMeta>> {
  const cached = loadedIndex.get(key);
  if (cached !== undefined) return cached;
  const file = await readSymbolCache(key);
  const idx = new Map<string, SymbolMeta>();
  if (file !== null) {
    for (const meta of file.symbols) {
      idx.set(meta.s, meta);
    }
  }
  loadedIndex.set(key, idx);
  return idx;
}

/**
 * Fill in missing static metadata for `symbols` from any matching cache
 * files on disk. Mutates `staticBySymbol` in place — callers pass the
 * partially-populated map produced by `resolveUniverse` and get back the
 * same map with cached entries merged in.
 *
 * The lookup is cheap (one cache-file read per distinct exchange) and
 * memoised for the lifetime of the SW worker / sidepanel render cycle, so
 * repeated screener loads on the same exchange touch disk at most once.
 */
export async function enrichFromCache(
  symbols: ReadonlyArray<string>,
  staticBySymbol: Map<string, Record<string, string | number | null>>,
): Promise<void> {
  // Group missing symbols by their exchange's cache key so we read each
  // cache file at most once.
  const missingByKey = new Map<string, string[]>();
  for (const s of symbols) {
    if (staticBySymbol.has(s)) continue;
    const key = cacheKeyForSymbol(s);
    if (key === null) continue;
    let bucket = missingByKey.get(key);
    if (bucket === undefined) {
      bucket = [];
      missingByKey.set(key, bucket);
    }
    bucket.push(s);
  }
  if (missingByKey.size === 0) return;

  await Promise.all(
    Array.from(missingByKey, async ([key, syms]) => {
      const idx = await ensureIndex(key);
      if (idx.size === 0) return;
      for (const s of syms) {
        const meta = idx.get(s);
        if (meta === undefined) continue;
        staticBySymbol.set(s, staticBagFromMeta(meta));
      }
    }),
  );
}

/**
 * Read the cached universe for a key. Returns `null` when the file is
 * missing, malformed, or written by an incompatible older version.
 *
 * Callers should be prepared for a no-op (cache miss) and fall back to
 * paying for a live /scan.
 */
/**
 * Filter the symbols in a cache file by index membership. Returns only
 * those whose `idx` array (TV's `indexes` projected to names) contains
 * `indexName`. Returns `null` when the cache file is missing — callers
 * should surface a useful "Sync the market first" empty state.
 */
export async function readSymbolCacheByIndex(
  cacheKey: string,
  indexName: string,
): Promise<SymbolMeta[] | null> {
  const file = await readSymbolCache(cacheKey);
  if (file === null) return null;
  return file.symbols.filter((m) => m.idx?.includes(indexName) === true);
}

export async function readSymbolCache(key: string): Promise<CacheFile | null> {
  try {
    const rec = await getOne<CacheFile>(STORE_SYMBOLS, key);
    if (rec === null) return null;
    if (
      rec.v !== CACHE_VERSION ||
      typeof rec.key !== "string" ||
      typeof rec.refreshedAt !== "string" ||
      !Array.isArray(rec.symbols)
    ) {
      return null;
    }
    return rec;
  } catch (err) {
    console.warn("[terminal:symbols-cache] read failed:", err);
    return null;
  }
}

/**
 * Write a freshly-fetched universe to IDB under `key`. Replaces any
 * existing record for that key in a single transaction — IDB's `put`
 * is atomic, so callers don't need to worry about partial writes.
 */
export async function writeSymbolCache(
  key: string,
  symbols: SymbolMeta[],
): Promise<void> {
  const file: CacheFile = {
    v: CACHE_VERSION,
    key,
    refreshedAt: new Date().toISOString(),
    symbols,
  };
  try {
    await putOne(STORE_SYMBOLS, file);
  } catch (err) {
    console.warn("[terminal:symbols-cache] write failed:", err);
  }
}

/**
 * Convenience: project a `ScanResponse` row into our compact `SymbolMeta`,
 * given that the scan was made with `STATIC_FIELD_ORDER`. Returns null when
 * the row's symbol field is missing/empty.
 */
export function metaFromScanRow(
  row: ScanResponse["data"][number],
): SymbolMeta | null {
  if (typeof row.s !== "string" || row.s.length === 0) return null;
  const meta: SymbolMeta = { s: row.s };
  const [
    name,
    desc,
    sector,
    industry,
    mcap,
    type,
    logo,
    indexes,
    close,
    volume,
    chp,
    ch,
    isin,
  ] = row.d;
  if (typeof name === "string" && name.length > 0) meta.n = name;
  if (typeof desc === "string" && desc.length > 0) meta.d = desc;
  if (typeof sector === "string" && sector.length > 0) meta.sec = sector;
  if (typeof industry === "string" && industry.length > 0) meta.ind = industry;
  if (typeof mcap === "number" && Number.isFinite(mcap)) meta.mc = mcap;
  if (typeof type === "string" && type.length > 0) meta.t = type;
  if (typeof logo === "string" && logo.length > 0) meta.logo = logo;
  // TV returns `indexes` as `[{name, proname}, …]`. We strip to just the
  // human-readable names — that's what the UI filters on.
  if (Array.isArray(indexes)) {
    const idx: string[] = [];
    for (const entry of indexes) {
      if (entry === null || typeof entry !== "object") continue;
      const n = (entry as { name?: unknown }).name;
      if (typeof n === "string" && n.length > 0) idx.push(n);
    }
    if (idx.length > 0) meta.idx = idx;
  }
  if (typeof close === "number" && Number.isFinite(close)) meta.c = close;
  if (typeof volume === "number" && Number.isFinite(volume)) meta.v = volume;
  if (typeof chp === "number" && Number.isFinite(chp)) meta.chp = chp;
  if (typeof ch === "number" && Number.isFinite(ch)) meta.ch = ch;
  if (typeof isin === "string" && isin.length > 0) meta.isin = isin;
  return meta;
}

/**
 * Map a `SymbolMeta` back into the per-symbol static bag the screener feeds
 * into rows (same shape the live /scan path produces). Keeps the screener
 * unchanged regardless of whether the data came from cache or network.
 */
export function staticBagFromMeta(
  meta: SymbolMeta,
): Record<string, string | number | null> {
  return {
    name: meta.n ?? null,
    description: meta.d ?? null,
    sector: meta.sec ?? null,
    industry: meta.ind ?? null,
    market_cap_basic: meta.mc ?? null,
    type: meta.t ?? null,
    logoid: meta.logo ?? null,
    close: meta.c ?? null,
    volume: meta.v ?? null,
    change: meta.chp ?? null,
    change_abs: meta.ch ?? null,
    isin: meta.isin ?? null,
  };
}
