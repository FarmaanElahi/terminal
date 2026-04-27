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

  // ── Indexes (filter syntax TBD — currently shown but not resolvable) ─
  // These are visible in the dialog under the "Index" tab. Picking one
  // produces an empty universe today; once we crack the `indexes` column
  // filter syntax (or add an explicit index→members mapping), they'll
  // resolve correctly. Left here so the UI matches terminal-data 1:1.
  {
    id: "sys:idx:NIFTY 50",
    name: "NIFTY 50 Stock",
    category: "index",
    scanQuery: {
      markets: ["india"],
      exchanges: ["NSE"],
      sort_by: "market_cap_basic",
      sort_order: "desc",
      // TODO: filter on indexes column once syntax is known.
    },
  },
  {
    id: "sys:idx:NIFTY 100",
    name: "NIFTY 100 Stock",
    category: "index",
    scanQuery: {
      markets: ["india"],
      exchanges: ["NSE"],
      sort_by: "market_cap_basic",
      sort_order: "desc",
    },
  },
  {
    id: "sys:idx:NIFTY 500",
    name: "NIFTY 500 Stock",
    category: "index",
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
 * True if this index id has a working filter syntax. Used by the dialog to
 * show a "coming soon" indicator on the row. Today: false for all `sys:idx:`.
 */
export function isIndexFilterSupported(_id: string): boolean {
  return false;
}
