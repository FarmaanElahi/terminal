/**
 * /api/search?q=:query — proxies to TradingView symbol search API.
 * This is a pure pass-through; no client-side trie needed.
 */
import { Hono } from "hono";
import type { Env } from "../env";

const TV_SEARCH_URL =
  "https://symbol-search.tradingview.com/symbol_search/v3/";

const searchRoute = new Hono<{ Bindings: Env }>();

searchRoute.get("/", async (c) => {
  const q = c.req.query("q") || "";

  const params = new URLSearchParams({
    text: q,
    hl: "1",
    exchange: "",
    lang: "en",
    search_type: "undefined",
    domain: "production",
    sort_by_country: "US",
  });

  const upstream = await fetch(`${TV_SEARCH_URL}?${params.toString()}`, {
    headers: {
      Accept: "application/json",
      Origin: "https://www.tradingview.com",
      Referer: "https://www.tradingview.com/",
      "User-Agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    },
  });

  if (!upstream.ok) {
    return c.json({ error: "Search upstream error", symbols: [] }, 502);
  }

  const data = await upstream.json();
  return c.json(data, 200, {
    "Cache-Control": "no-cache",
  });
});

export default searchRoute;
