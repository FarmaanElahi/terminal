/**
 * App symbol catalog source for the native provider.
 *
 * The chart must enumerate the terminal's own symbol catalog, not the broker's
 * instrument master. The catalog carries ISINs and (after sync) explicit
 * `providers.upstox` keys; the native provider only needs the subset Upstox can
 * actually serve.
 */

import type { SymbolDescriptor } from "@luxalgo/vela/plugin";
import type { NativeSymbol } from "./types.js";
import { NATIVE_TIMEFRAMES } from "./types.js";

export interface CatalogSymbolItem {
  s: string;
  n: string;
  d: string;
  type: string;
  exch: string;
  isin?: string;
  logoid?: string;
  session?: string;
  pricescale?: number;
  minmov?: number;
  providers?: Record<string, string>;
  external_kite_symbol?: string;
}

export interface SymbolCatalog {
  exchanges: Record<string, { name: string; timezone: string; currency: string }>;
  symbols: CatalogSymbolItem[];
}

export interface RichSymbolDescriptor extends SymbolDescriptor {
  name?: string;
  exchange?: string;
  currency?: string;
  timezone?: string;
  session?: {
    timezone: string;
    open: string;
    close: string;
    weekdays: readonly number[];
  };
  minTick?: number;
  priceScale?: number;
  logoid?: string;
  supportedTimeframes?: readonly string[];
}

export interface NativeCatalog {
  descriptors: RichSymbolDescriptor[];
  symbols: NativeSymbol[];
}

const CATALOG_URL = "/api/symbols";
const ISIN_REGEX = /^[A-Z]{2}[A-Z0-9]{9}\d$/;

/** Curated index keys used before the next symbol sync writes them into the catalog. */
const CURATED_INDEX_KEYS: Record<string, string> = {
  "NSE:NIFTY": "NSE_INDEX|Nifty 50",
  "NSE:BANKNIFTY": "NSE_INDEX|Nifty Bank",
  "BSE:SENSEX": "BSE_INDEX|SENSEX",
  "NSE:FINNIFTY": "NSE_INDEX|Nifty Fin Service",
  "NSE:MIDCPNIFTY": "NSE_INDEX|NIFTY MID SELECT",
  "NSE:CNXIT": "NSE_INDEX|Nifty IT",
  "BSE:BANKEX": "BSE_INDEX|BANKEX",
};

let sharedCatalogPromise: Promise<SymbolCatalog> | null = null;

export async function fetchSymbolCatalog(
  fetchImpl: typeof fetch = fetch,
  url = CATALOG_URL,
): Promise<SymbolCatalog> {
  const response = await fetchImpl(url, {
    headers: { Accept: "application/json" },
    credentials: "include",
  });
  if (!response.ok) {
    throw new Error(`Symbol catalog HTTP ${response.status}`);
  }
  const payload = (await response.json()) as Partial<SymbolCatalog>;
  if (!payload || !Array.isArray(payload.symbols)) {
    throw new Error("Symbol catalog response is missing symbols");
  }
  return {
    exchanges: payload.exchanges ?? {},
    symbols: payload.symbols,
  };
}

/** One catalog fetch shared by all exchange-scoped providers in this page. */
export function getSharedSymbolCatalog(): Promise<SymbolCatalog> {
  if (!sharedCatalogPromise) {
    sharedCatalogPromise = fetchSymbolCatalog().catch((error) => {
      sharedCatalogPromise = null;
      throw error;
    });
  }
  return sharedCatalogPromise;
}

function tickerFromSymbol(symbol: string): string {
  const colon = symbol.indexOf(":");
  return (colon > 0 ? symbol.slice(colon + 1) : symbol).trim();
}

function positiveNumber(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

function decimalPlaces(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const text = value.toString();
  const dot = text.indexOf(".");
  return dot < 0 ? 0 : text.slice(dot + 1).replace(/0+$/, "").length;
}

function parseSession(
  raw: string | undefined,
  timezone: string,
): RichSymbolDescriptor["session"] {
  const match = /^(\d{2})(\d{2})-(\d{2})(\d{2})$/.exec(raw ?? "");
  if (!match) {
    return {
      timezone,
      open: "09:15",
      close: "15:30",
      weekdays: [1, 2, 3, 4, 5],
    };
  }
  return {
    timezone,
    open: `${match[1] ?? "09"}:${match[2] ?? "15"}`,
    close: `${match[3] ?? "15"}:${match[4] ?? "30"}`,
    weekdays: [1, 2, 3, 4, 5],
  };
}

export function upstoxKeyFor(
  item: CatalogSymbolItem,
  exchange: string,
): string | null {
  const explicit = item.providers?.upstox?.trim();
  if (explicit) return explicit;

  const curated = CURATED_INDEX_KEYS[item.s];
  if (curated) return curated;

  if (
    item.type !== "index" &&
    item.isin &&
    (exchange === "NSE" || exchange === "BSE")
  ) {
    const isin = item.isin.trim().toUpperCase();
    if (ISIN_REGEX.test(isin)) return `${exchange}_EQ|${isin}`;
  }
  return null;
}

const EXCHANGE_PRIORITY: Record<string, number> = {
  NSE: 0,
  BSE: 1,
  MCX: 2,
};

/**
 * Builds the Vela descriptors + native routing rows.
 *
 * With `exchange` set, only that exchange is included. Without it, the catalog
 * is one provider across NSE/BSE/MCX. Tickers are unique per provider because
 * Vela only passes the bare ticker to `getBars`; when the same ticker exists on
 * multiple exchanges, the higher-priority listing (NSE first) wins and the
 * duplicate is omitted rather than silently loading the wrong exchange.
 */
export function buildNativeCatalog(
  catalog: SymbolCatalog,
  exchange?: string,
): NativeCatalog {
  const target = exchange?.trim().toUpperCase() || null;
  const ordered = [...catalog.symbols].sort((left, right) => {
    const leftExchange = (left.exch ?? "").toUpperCase();
    const rightExchange = (right.exch ?? "").toUpperCase();
    return (
      (EXCHANGE_PRIORITY[leftExchange] ?? 99) -
        (EXCHANGE_PRIORITY[rightExchange] ?? 99) ||
      left.s.localeCompare(right.s)
    );
  });

  const byTicker = new Map<string, { descriptor: RichSymbolDescriptor; symbol: NativeSymbol }>();

  for (const item of ordered) {
    if (!item?.s || !item.n) continue;
    const itemExchange = (item.exch ?? "").toUpperCase();
    if (target && itemExchange !== target) continue;
    if (!(itemExchange in EXCHANGE_PRIORITY)) continue;

    const ticker = tickerFromSymbol(item.s);
    if (!ticker) continue;
    const key = ticker.toUpperCase();
    if (byTicker.has(key)) continue;

    const instrumentKey = upstoxKeyFor(item, itemExchange);
    if (!instrumentKey) continue;

    const meta = catalog.exchanges[itemExchange];
    const currency = meta?.currency ?? "INR";
    const timezone = meta?.timezone ?? "Asia/Kolkata";
    const pricescale = positiveNumber(item.pricescale, 100);
    const minmov = positiveNumber(item.minmov, 1);
    const minTick = minmov / pricescale;
    const descriptor: RichSymbolDescriptor = {
      ticker,
      description: item.d || item.n || ticker,
      type: item.type === "index" ? "index" : "equity",
      prefix: itemExchange,
      exchange: itemExchange,
      name: item.n || ticker,
      currency,
      timezone,
      session: parseSession(item.session, timezone),
      minTick,
      priceScale: decimalPlaces(minTick),
      ...(item.logoid ? { logoid: item.logoid } : {}),
      supportedTimeframes: [...NATIVE_TIMEFRAMES],
    };
    const symbol: NativeSymbol = {
      symbol: item.s,
      ticker,
      exchange: itemExchange,
      instrumentKey,
    };
    byTicker.set(key, { descriptor, symbol });
  }

  const entries = [...byTicker.values()].sort((left, right) => {
    const leftExchange = left.descriptor.exchange ?? "";
    const rightExchange = right.descriptor.exchange ?? "";
    return (
      (EXCHANGE_PRIORITY[leftExchange] ?? 99) -
        (EXCHANGE_PRIORITY[rightExchange] ?? 99) ||
      left.descriptor.ticker.localeCompare(right.descriptor.ticker)
    );
  });

  return {
    descriptors: entries.map((entry) => entry.descriptor),
    symbols: entries.map((entry) => entry.symbol),
  };
}
