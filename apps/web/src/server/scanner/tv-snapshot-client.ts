/**
 * Direct 1-call HTTP client to TradingView's bulk screener endpoint.
 * Fetches today's live session OHLCV across all symbols in a single request.
 * Zero non-null assertions (!).
 */

import type { SnapshotBar } from "./types.js";

const DEFAULT_HEADERS = {
  Accept: "application/json",
  "Content-Type": "text/plain;charset=UTF-8",
  Origin: "https://www.tradingview.com",
  Referer: "https://www.tradingview.com/",
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
};

interface TvScanResponse {
  totalCount: number;
  data: Array<{
    s: string;
    d: Array<string | number | null>;
  }>;
}

/**
 * Fetches current day's OHLCV for all primary stocks in the specified market.
 * e.g. market = "india" or "america"
 */
export async function fetchTradingViewSnapshot(
  market = "india",
  exchanges: string[] = market === "india" ? ["NSE"] : [],
): Promise<Map<string, SnapshotBar>> {
  const effectiveExchanges =
    exchanges.length > 0
      ? exchanges
      : market === "india"
        ? ["NSE"]
        : [];

  const filter: Array<{ left: string; operation: string; right: unknown }> = [
    { left: "is_primary", operation: "equal", right: true },
    { left: "type", operation: "equal", right: "stock" },
    { left: "typespecs", operation: "has_none_of", right: ["pref"] },
  ];

  if (effectiveExchanges.length > 0) {
    filter.push({
      left: "exchange",
      operation: "in_range",
      right: effectiveExchanges,
    });
  }

  // Column order: [0: open, 1: high, 2: low, 3: close, 4: volume]
  const columns = ["open", "high", "low", "close", "volume"];

  const payload = {
    filter,
    columns,
    sort: { sortBy: "market_cap_basic", sortOrder: "desc" },
    markets: [market],
  };

  const snapshotMap = new Map<string, SnapshotBar>();

  try {
    const url = `https://scanner.tradingview.com/${market}/scan`;
    const resp = await fetch(url, {
      method: "POST",
      headers: DEFAULT_HEADERS,
      body: JSON.stringify(payload),
    });

    if (!resp.ok) {
      console.warn(`[tv-snapshot-client] TV scan responded with status ${resp.status}`);
      return snapshotMap;
    }

    const json = (await resp.json()) as TvScanResponse;
    if (!json || !Array.isArray(json.data)) return snapshotMap;

    const nowSec = Math.floor(Date.now() / 1000);

    for (const item of json.data) {
      if (!item || typeof item.s !== "string" || !Array.isArray(item.d)) continue;
      const d = item.d;
      const o = typeof d[0] === "number" ? d[0] : Number.NaN;
      const h = typeof d[1] === "number" ? d[1] : Number.NaN;
      const l = typeof d[2] === "number" ? d[2] : Number.NaN;
      const c = typeof d[3] === "number" ? d[3] : Number.NaN;
      const v = typeof d[4] === "number" ? d[4] : 0;

      snapshotMap.set(item.s, {
        symbol: item.s,
        open: o,
        high: h,
        low: l,
        close: c,
        volume: v,
        timestamp: nowSec,
      });
    }
  } catch (err) {
    console.error("[tv-snapshot-client] fetch snapshot error:", err);
  }

  return snapshotMap;
}
