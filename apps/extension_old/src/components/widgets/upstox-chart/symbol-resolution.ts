/**
 * Look up symbol metadata for the Upstox chart.
 *
 * Pipeline:
 *   1. In-memory memo (per-process) — already-resolved symbols return
 *      synchronously after the first hit.
 *   2. Local IDB symbols-cache (populated by full-market sync). Has ISIN
 *      since the worker's /scan default columns include `isin`.
 *   3. One-shot /scan filtered to this exact symbol — handles symbols the
 *      user has not synced yet (e.g. just typed into the screener).
 *
 * Returns `null` only when /scan also has nothing — the caller falls
 * back to `minimalResolved` so the chart still loads (TradingView
 * serves the bars regardless of whether the scanner has a row).
 */

import { getBusClient } from "../../../lib/bus-client.js";
import type { ScanQuery, ScanResponse } from "../../../lib/protocol.js";
import {
  cacheKeyForSymbol,
  metaFromScanRow,
  readSymbolCache,
  STATIC_FIELD_ORDER,
  type SymbolMeta,
} from "../../../lib/symbols-cache.js";
import type { ResolvedSymbol } from "./chart-protocol.js";

const memo = new Map<string, SymbolMeta | null>();
const inflight = new Map<string, Promise<SymbolMeta | null>>();

export async function ensureSymbolMeta(
  symbol: string,
): Promise<SymbolMeta | null> {
  if (memo.has(symbol)) return memo.get(symbol) ?? null;
  const pending = inflight.get(symbol);
  if (pending !== undefined) return pending;

  const p = (async (): Promise<SymbolMeta | null> => {
    try {
      const cacheKey = cacheKeyForSymbol(symbol);
      if (cacheKey !== null) {
        const cached = await readSymbolCache(cacheKey);
        const hit = cached?.symbols.find((sm) => sm.s === symbol) ?? null;
        if (hit !== null) {
          memo.set(symbol, hit);
          return hit;
        }
      }

      const colon = symbol.indexOf(":");
      if (colon === -1) {
        memo.set(symbol, null);
        return null;
      }
      const exchange = symbol.slice(0, colon).toUpperCase();
      if (exchange !== "NSE" && exchange !== "BSE") {
        memo.set(symbol, null);
        return null;
      }
      const ticker = symbol.slice(colon + 1);
      const query: ScanQuery = {
        markets: ["india"],
        exchanges: [exchange],
        columns: [...STATIC_FIELD_ORDER],
        filter: [{ left: "name", operation: "match", right: ticker }],
        range: [0, 5],
      };
      const response: ScanResponse = await getBusClient().scan(query);
      const row =
        response.data.find((r) => r.s === symbol) ?? response.data[0];
      if (row === undefined) {
        memo.set(symbol, null);
        return null;
      }
      const meta = metaFromScanRow(row);
      memo.set(symbol, meta);
      return meta;
    } catch (err) {
      console.warn("[upstox-chart] ensureSymbolMeta failed for", symbol, err);
      memo.set(symbol, null);
      return null;
    } finally {
      inflight.delete(symbol);
    }
  })();
  inflight.set(symbol, p);
  return p;
}

export function metaToResolved(
  symbol: string,
  meta: SymbolMeta,
): ResolvedSymbol {
  const colon = symbol.indexOf(":");
  const exchange = colon === -1 ? "" : symbol.slice(0, colon);
  const ticker = colon === -1 ? symbol : symbol.slice(colon + 1);
  return {
    symbol,
    ticker: meta.n ?? ticker,
    name: meta.n ?? ticker,
    description: meta.d ?? meta.n ?? ticker,
    type: meta.t ?? "stock",
    exchange,
    pricescale: 100,
    logoUrls:
      typeof meta.logo === "string" && meta.logo.length > 0
        ? [`https://s3-symbol-logo.tradingview.com/${meta.logo}.svg`]
        : undefined,
  };
}

/**
 * Build a minimal `ResolvedSymbol` purely from the `EXCHANGE:TICKER`
 * string, with no scanner metadata. Used as the fallback when
 * `ensureSymbolMeta` returns null: TradingView serves the bars
 * regardless of whether our scanner has a row for the symbol, so the
 * chart should still load rather than show an "unsupported" overlay.
 * The cosmetic fields (name/description/logo) degrade to the ticker;
 * `pricescale` keeps the NSE/BSE 2-dp default.
 */
export function minimalResolved(symbol: string): ResolvedSymbol {
  const colon = symbol.indexOf(":");
  const exchange = colon === -1 ? "" : symbol.slice(0, colon);
  const ticker = colon === -1 ? symbol : symbol.slice(colon + 1);
  return {
    symbol,
    ticker,
    name: ticker,
    description: ticker,
    type: "stock",
    exchange,
    pricescale: 100,
  };
}
