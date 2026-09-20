/**
 * Built-in (system) list catalog — `sys:*` virtual lists.
 * Zero non-null assertions (!).
 */

import type { List, ScanQuery } from "@terminal/shared";

interface SystemListSpec {
  id: string;
  name: string;
  category: "market" | "exchange" | "index" | "combo" | "color" | "simple";
  scanQuery: ScanQuery;
  indexFilter?: string;
  indexCacheKey?: string;
}

const SYSTEM_LISTS: SystemListSpec[] = [
  // ── Market scopes ───────────────────────────────────────────────
  {
    id: "sys:mkt:india",
    name: "India Stock",
    category: "market",
    scanQuery: {
      markets: ["india"],
      sort_by: "volume",
      sort_order: "desc",
    },
  },
  {
    id: "sys:mkt:america",
    name: "America Stock",
    category: "market",
    scanQuery: {
      markets: ["america"],
      sort_by: "volume",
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
      sort_by: "volume",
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
      sort_by: "volume",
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
      sort_by: "volume",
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
      sort_by: "volume",
      sort_order: "desc",
    },
  },

  // ── Indexes ──────────────────────────────────────────────────────
  {
    id: "sys:idx:NIFTY 50",
    name: "NIFTY 50",
    category: "index",
    indexFilter: "NIFTY 50",
    indexCacheKey: "india_NSE",
    scanQuery: {
      markets: ["india"],
      exchanges: ["NSE"],
      sort_by: "volume",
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
      sort_by: "volume",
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
      sort_by: "volume",
      sort_order: "desc",
    },
  },
];

export type SystemListCategory = SystemListSpec["category"];

export function getBuiltInLists(): List[] {
  return SYSTEM_LISTS.map((s) => ({
    id: s.id,
    name: s.name,
    type: "system",
    symbols: [],
    scanQuery: s.scanQuery,
    ...(s.indexFilter !== undefined ? { indexFilter: s.indexFilter } : {}),
    ...(s.indexCacheKey !== undefined ? { indexCacheKey: s.indexCacheKey } : {}),
  }));
}

export function getBuiltInList(id: string): List | undefined {
  return getBuiltInLists().find((l) => l.id === id);
}

export function isBuiltInListId(id: string): boolean {
  return id.startsWith("sys:");
}

export function systemListCategory(id: string): SystemListCategory | null {
  if (id.startsWith("sys:mkt:")) return "market";
  if (id.startsWith("sys:exc:")) return "exchange";
  if (id.startsWith("sys:idx:")) return "index";
  return null;
}

export function isIndexFilterSupported(id: string): boolean {
  if (!id.startsWith("sys:idx:")) return false;
  const spec = SYSTEM_LISTS.find((s) => s.id === id);
  return spec?.indexFilter !== undefined;
}
