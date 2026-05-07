/**
 * Direct calls to TradingView's public symbol-search API.
 *
 * Chrome extensions bypass CORS for hosts in `host_permissions`, and we
 * already have `*://*.tradingview.com/*` declared. So instead of routing
 * search through the tv-realtime worker, the sidepanel hits TV directly
 * — one less hop, one less moving part. The worker's `/search` endpoint
 * is left as-is for any non-extension callers (MCP etc.).
 */

import type { SymbolHit } from "./protocol.js";

export interface TvSearchOpts {
  limit?: number;
  /** Restrict to a TV instrument type, e.g. "stock", "futures", "index". */
  type?: string;
  /** Restrict to a TV exchange code, e.g. "NSE", "BSE". */
  exchange?: string;
}

const SEARCH_URL = "https://symbol-search.tradingview.com/symbol_search/v3/";

export async function searchSymbols(
  query: string,
  opts: TvSearchOpts = {},
): Promise<SymbolHit[]> {
  const params = new URLSearchParams({ text: query, lang: "en" });
  if (opts.type !== undefined) params.set("type", opts.type);
  if (opts.exchange !== undefined) params.set("exchange", opts.exchange);
  if (opts.limit !== undefined) params.set("limit", String(opts.limit));

  const resp = await fetch(`${SEARCH_URL}?${params.toString()}`, {
    headers: { Accept: "application/json" },
  });
  if (!resp.ok) {
    throw new Error(`TV search HTTP ${resp.status}`);
  }
  const body = (await resp.json()) as unknown;
  return parseSearchResponse(body);
}

/**
 * TradingView's response shape varies — sometimes it's a bare array,
 * sometimes `{ symbols_remaining, symbols: [...] }`. Normalise to
 * `SymbolHit[]` and ensure each `symbol` is in `EXCHANGE:TICKER` form
 * (TV occasionally returns just the bare ticker with `exchange` in a
 * separate field).
 */
function parseSearchResponse(body: unknown): SymbolHit[] {
  let raw: SymbolHit[];
  if (Array.isArray(body)) {
    raw = body as SymbolHit[];
  } else if (
    body !== null &&
    typeof body === "object" &&
    "symbols" in body
  ) {
    const symbols = (body as { symbols: unknown }).symbols;
    raw = Array.isArray(symbols) ? (symbols as SymbolHit[]) : [];
  } else {
    return [];
  }
  return raw.map((hit) => {
    if (typeof hit.symbol === "string" && hit.symbol.includes(":")) {
      return hit;
    }
    const exchange = typeof hit.exchange === "string" ? hit.exchange : "";
    if (exchange.length === 0 || typeof hit.symbol !== "string") return hit;
    return { ...hit, symbol: `${exchange}:${hit.symbol}` };
  });
}
