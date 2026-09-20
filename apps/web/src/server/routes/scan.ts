/**
 * /api/scan & /scan — Reverse proxy for TradingView scanner requests.
 * Used for materialising symbol universes (NSE, BSE, NASDAQ, NYSE, NIFTY 50, etc.)
 * and periodic 1D snapshot polls.
 * Zero non-null assertions (!).
 */
import { Hono } from "hono";
import type { Env } from "../env";

export interface ScanQueryParams {
  markets?: string[];
  exchanges?: string[];
  symbols?: { tickers?: string[]; query?: { types?: string[] } };
  columns?: string[];
  sort_by?: string;
  sort_order?: "asc" | "desc";
  range?: [number, number];
  filter?: Array<{ left: string; operation: string; right: unknown }>;
  lang?: string;
}

const DEFAULT_SCAN_COLUMNS = [
  "name",
  "description",
  "logoid",
  "type",
  "typespecs",
  "close",
  "open",
  "high",
  "low",
  "volume",
  "change",
  "change_percent",
  "isin",
];

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Max-Age": "86400",
};

export async function handleScanRequest(c: any): Promise<Response> {
  const body = (await c.req.json().catch(() => ({}))) as Partial<ScanQueryParams>;

  const isTickersQuery =
    Array.isArray(body.symbols?.tickers) && body.symbols.tickers.length > 0;

  const markets =
    Array.isArray(body.markets) && body.markets.length > 0
      ? body.markets.map(String)
      : isTickersQuery
        ? ["america", "india"]
        : ["america"];

  const columns =
    Array.isArray(body.columns) && body.columns.length > 0
      ? body.columns.map(String)
      : DEFAULT_SCAN_COLUMNS;

  const sortBy = body.sort_by ? String(body.sort_by) : "volume";
  const sortOrder = body.sort_order === "asc" ? "asc" : "desc";
  const lang = body.lang ? String(body.lang) : "en";

  const filter: Array<{ left: string; operation: string; right: unknown }> = [];

  if (!isTickersQuery) {
    filter.push({ left: "is_primary", operation: "equal", right: true });
  }

  if (Array.isArray(body.exchanges) && body.exchanges.length > 0) {
    filter.push({
      left: "exchange",
      operation: "in_range",
      right: body.exchanges.map(String),
    });
  }

  if (Array.isArray(body.filter)) {
    for (const f of body.filter) {
      if (f && typeof f === "object" && typeof f.left === "string" && f.left !== "is_primary") {
        filter.push(f);
      }
    }
  }

  const tvPayload: Record<string, unknown> = {
    columns,
    filter,
    ignore_unknown_fields: false,
    options: { lang },
    range: Array.isArray(body.range) && body.range.length === 2 ? body.range : [],
    sort: { sortBy, sortOrder },
    symbols: body.symbols ?? {},
    markets,
  };

  try {
    const tvResp = await fetch(
      "https://scanner.tradingview.com/global/scan?label-product=popup-screener-stock",
      {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "text/plain;charset=UTF-8",
          Origin: "https://www.tradingview.com",
          Referer: "https://www.tradingview.com/",
          "User-Agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        },
        body: JSON.stringify(tvPayload),
      },
    );

    const data = await tvResp.text();
    const headers = new Headers({
      "Content-Type": "application/json",
      ...CORS_HEADERS,
    });
    return new Response(data, { status: tvResp.status, headers });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Scan request failed" }),
      { status: 502, headers: { "Content-Type": "application/json", ...CORS_HEADERS } },
    );
  }
}

const scanRoute = new Hono<{ Bindings: Env }>();

scanRoute.post("/", handleScanRequest);
scanRoute.options("/", () => new Response(null, { status: 204, headers: CORS_HEADERS }));

export default scanRoute;
