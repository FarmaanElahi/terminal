/**
 * Built-in (system) list catalog — `sys:*` virtual lists that live in code,
 * not in `prefs.json`. Naming follows the same convention as the original
 * terminal-data webapp:
 *
 *   sys:mkt:<market>      — every stock in a market scope (e.g. "india")
 *   sys:exc:<exchange>    — every stock on an exchange (e.g. "NSE")
 *   sys:idx:<index>       — every stock that's a member of an index
 *
 * Each system list resolves to a TradingView scanner query. Universes are
 * **uncapped** — `use-screener-data` paginates `/scan` until `totalCount`
 * is exhausted, so picking "NSE Stock" actually returns ALL ~3,000 NSE
 * tickers, not the top 100.
 *
 * Index filtering (`sys:idx:*`) is not yet implemented — the TV scanner's
 * filter syntax for the `indexes` column hasn't been confirmed. The catalog
 * still exposes the well-known indexes so the dialog UI shows them; picking
 * one returns 0 rows and falls through to the "empty" state for now.
 */

import type { List, ScanQuery } from "@terminal/shared";

interface SystemListSpec {
  id: string;
  name: string;
  category: "market" | "exchange" | "index" | "combo" | "color" | "simple";
  scanQuery: ScanQuery;
  /**
   * For `category: "index"` only — the human-readable index name that
   * appears in TV's `indexes` field (e.g. "NIFTY 50"). The screener's
   * resolveUniverse uses this to filter the local symbol cache instead
   * of asking the proxy for an index-membership scan, which TV doesn't
   * expose as a first-class filter.
   */
  indexFilter?: string;
  /** Cache key whose contents to filter when `indexFilter` is set. */
  indexCacheKey?: string;
}

/**
 * Hardcoded catalog. Easy to extend. The `name` matches what the original
 * webapp shows ("NSE Stock", "India Stock") so users moving between the two
 * see the same labels.
 */
const SYSTEM_LISTS: SystemListSpec[] = [
  // ── Market scopes ───────────────────────────────────────────────
  {
    id: "sys:mkt:india",
    name: "India Stock",
    category: "market",
    scanQuery: {
      markets: ["india"],
      sort_by: "market_cap_basic",
      sort_order: "desc",
    },
  },
  {
    id: "sys:mkt:america",
    name: "America Stock",
    category: "market",
    scanQuery: {
      markets: ["america"],
      sort_by: "market_cap_basic",
      sort_order: "desc",
    },
  },

  // ── Specific exchanges ──────────────────────────────────────────
  {
    id: "sys:exc:NSE",
    name: "NSE Stock",
    category: "exchange",
    scanQuery: {
      markets: ["india"],
      exchanges: ["NSE"],
      sort_by: "market_cap_basic",
      sort_order: "desc",
    },
  },
  {
    id: "sys:exc:BSE",
    name: "BSE Stock",
    category: "exchange",
    scanQuery: {
      markets: ["india"],
      exchanges: ["BSE"],
      sort_by: "market_cap_basic",
      sort_order: "desc",
    },
  },
  {
    id: "sys:exc:NASDAQ",
    name: "NASDAQ Stock",
    category: "exchange",
    scanQuery: {
      markets: ["america"],
      exchanges: ["NASDAQ"],
      sort_by: "market_cap_basic",
      sort_order: "desc",
    },
  },
  {
    id: "sys:exc:NYSE",
    name: "NYSE Stock",
    category: "exchange",
    scanQuery: {
      markets: ["america"],
      exchanges: ["NYSE"],
      sort_by: "market_cap_basic",
      sort_order: "desc",
    },
  },

  // ── Indexes — resolved against the local symbol cache ──────────────
  // We don't ask TV to filter by index membership (the proxy / scanner
  // can't do that natively). Instead, the SyncDialog persists each
  // symbol's `indexes[]` membership into `symbols/<cacheKey>.json`, and
  // the screener's resolveUniverse loads that cache + filters by name.
  // No cache → empty universe + a hint to sync first.
  {
    id: "sys:idx:NIFTY 50",
    name: "NIFTY 50",
    category: "index",
    indexFilter: "NIFTY 50",
    indexCacheKey: "india_NSE",
    scanQuery: {
      markets: ["india"],
      exchanges: ["NSE"],
      sort_by: "market_cap_basic",
      sort_order: "desc",
    },
  },
  {
    id: "sys:idx:NIFTY 100",
    name: "NIFTY 100",
    category: "index",
    indexFilter: "NIFTY 100",
    indexCacheKey: "india_NSE",
    scanQuery: {
      markets: ["india"],
      exchanges: ["NSE"],
      sort_by: "market_cap_basic",
      sort_order: "desc",
    },
  },
  {
    id: "sys:idx:NIFTY 500",
    name: "NIFTY 500",
    category: "index",
    indexFilter: "NIFTY 500",
    indexCacheKey: "india_NSE",
    scanQuery: {
      markets: ["india"],
      exchanges: ["NSE"],
      sort_by: "market_cap_basic",
      sort_order: "desc",
    },
  },
];

export type SystemListCategory = SystemListSpec["category"];

/** Return all system Lists. */
export function getBuiltInLists(): List[] {
  return SYSTEM_LISTS.map((s) => ({
    id: s.id,
    name: s.name,
    type: "system",
    symbols: [],
    scanQuery: s.scanQuery,
    ...(s.indexFilter !== undefined ? { indexFilter: s.indexFilter } : {}),
    ...(s.indexCacheKey !== undefined
      ? { indexCacheKey: s.indexCacheKey }
      : {}),
  }));
}

/** Lookup a single system List by id. */
export function getBuiltInList(id: string): List | undefined {
  return getBuiltInLists().find((l) => l.id === id);
}

/** True if the id refers to a system list (vs user-defined). */
export function isBuiltInListId(id: string): boolean {
  return id.startsWith("sys:");
}

/** Categorise a system list by id prefix — used for tabbing in the dialog. */
export function systemListCategory(id: string): SystemListCategory | null {
  if (id.startsWith("sys:mkt:")) return "market";
  if (id.startsWith("sys:exc:")) return "exchange";
  if (id.startsWith("sys:idx:")) return "index";
  return null;
}

/**
 * True if this index id can be resolved client-side. We resolve all of
 * `sys:idx:*` from the local FSA cache now (sync writes the membership
 * info), so this is always `true`. Kept as a function rather than a
 * constant `true` so we can lock down individual indexes later if
 * needed (e.g. an index whose membership we don't yet sync).
 */
export function isIndexFilterSupported(id: string): boolean {
  if (!id.startsWith("sys:idx:")) return false;
  const spec = SYSTEM_LISTS.find((s) => s.id === id);
  return spec?.indexFilter !== undefined;
}
