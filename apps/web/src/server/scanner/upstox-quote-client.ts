/**
 * Upstox Market Quote V3 REST API Client.
 * Fetches real-time equity quotes with batched chunking and recursive bisection error isolation.
 * Zero non-null assertions (!).
 */

import type { SnapshotBar } from "./types.js";

export interface UpstoxV3Ohlc {
  open?: number;
  high?: number;
  low?: number;
  close?: number;
  volume?: number;
  ts?: number;
}

export interface UpstoxV3QuoteRow {
  ohlc?: UpstoxV3Ohlc;
  timestamp?: string;
  last_trade_time?: string;
  instrument_token?: string;
  symbol?: string;
  last_price?: number;
  prev_close_price?: number;
  net_change?: number;
  volume?: number;
  cp?: number;
  ltq?: number;
}

export interface UpstoxV3QuoteResponse {
  status: string;
  data?: Record<string, UpstoxV3QuoteRow>;
  errors?: Array<{ errorCode: string; message: string; propertyPath?: string }>;
}

export class UpstoxRateLimitError extends Error {
  constructor(message = "Upstox HTTP 429: Too Many Requests") {
    super(message);
    this.name = "UpstoxRateLimitError";
  }
}

const UPSTOX_V3_URL = "https://api.upstox.com/v3/market-quote/quotes";
const BATCH_SIZE = 500; // Upstox max limit

/**
 * Parses an Upstox V3 quote row into a standardized SnapshotBar.
 */
export function parseUpstoxRowToBar(row: UpstoxV3QuoteRow, symbol: string = ""): SnapshotBar {
  const ohlc = row.ohlc;
  const o = typeof ohlc?.open === "number" ? ohlc.open : Number.NaN;
  const h = typeof ohlc?.high === "number" ? ohlc.high : Number.NaN;
  const l = typeof ohlc?.low === "number" ? ohlc.low : Number.NaN;

  // Use live LTP (last_price) as the bar's current close; fallback to ohlc.close
  const c =
    typeof row.last_price === "number"
      ? row.last_price
      : typeof ohlc?.close === "number"
        ? ohlc.close
        : Number.NaN;

  const v =
    typeof row.volume === "number"
      ? row.volume
      : typeof ohlc?.volume === "number"
        ? ohlc.volume
        : 0;

  const prevClose =
    typeof row.cp === "number" && row.cp > 0
      ? row.cp
      : typeof row.prev_close_price === "number" && row.prev_close_price > 0
        ? row.prev_close_price
        : typeof ohlc?.close === "number" && ohlc.close > 0
          ? ohlc.close
          : undefined;

  let ts = Math.floor(Date.now() / 1000);
  if (typeof row.last_trade_time === "string" && !isNaN(Number(row.last_trade_time))) {
    ts = Math.floor(Number(row.last_trade_time) / 1000);
  } else if (typeof ohlc?.ts === "number") {
    ts = Math.floor(ohlc.ts / 1000);
  } else if (row.timestamp) {
    const parsed = new Date(row.timestamp).getTime();
    if (!isNaN(parsed)) ts = Math.floor(parsed / 1000);
  }

  return { symbol, open: o, high: h, low: l, close: c, volume: v, prevClose, timestamp: ts };
}

/**
 * Fetches quotes for a single batch of keys.
 * If HTTP 400 occurs (invalid key in batch), bisects recursively down to the offending key.
 */
export async function fetchUpstoxBatch(
  keys: string[],
  token: string,
): Promise<Map<string, SnapshotBar>> {
  const result = new Map<string, SnapshotBar>();
  if (keys.length === 0) return result;

  try {
    const param = keys.map((k) => encodeURIComponent(k)).join(",");
    const url = `${UPSTOX_V3_URL}?instrument_key=${param}`;
    const resp = await fetch(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
    });

    if (resp.status === 400) {
      // Upstox discards entire request if any key is invalid.
      // Bisect into two halves to isolate and discard the invalid key.
      if (keys.length > 1) {
        const mid = Math.floor(keys.length / 2);
        const [left, right] = await Promise.all([
          fetchUpstoxBatch(keys.slice(0, mid), token),
          fetchUpstoxBatch(keys.slice(mid), token),
        ]);
        for (const [k, v] of left) result.set(k, v);
        for (const [k, v] of right) result.set(k, v);
        return result;
      }
      // Single key failed: discard it
      console.warn(`[upstox-quote-client] Discarded invalid Upstox key: ${keys[0]}`);
      return result;
    }

    if (resp.status === 429) {
      const errText = await resp.text().catch(() => "");
      console.warn(`[upstox-quote-client] Upstox HTTP 429: ${errText}`);
      throw new UpstoxRateLimitError(errText || "Upstox HTTP 429");
    }

    if (!resp.ok) {
      console.warn(`[upstox-quote-client] Upstox HTTP ${resp.status}: ${await resp.text()}`);
      return result;
    }

    const json = (await resp.json()) as UpstoxV3QuoteResponse;
    if (json.status !== "success" || !json.data) {
      return result;
    }

    for (const [keyOrSymbol, row] of Object.entries(json.data)) {
      if (!row) continue;
      // Key may be given in instrument_token (e.g. "NSE_EQ|INE848E01016") or object key
      const tokenKey = row.instrument_token || keyOrSymbol;
      const bar = parseUpstoxRowToBar(row, tokenKey);
      result.set(tokenKey, bar);
    }
  } catch (err) {
    if (err instanceof UpstoxRateLimitError) {
      throw err;
    }
    console.warn(`[upstox-quote-client] Upstox batch fetch error:`, err);
  }

  return result;
}

/**
 * Fetches quotes in parallel batches for the given instrument keys.
 */
export async function fetchUpstoxV3Quotes(
  instrumentKeys: string[],
  token: string,
): Promise<Map<string, SnapshotBar>> {
  const combined = new Map<string, SnapshotBar>();
  if (instrumentKeys.length === 0 || !token) return combined;

  const batches: string[][] = [];
  for (let i = 0; i < instrumentKeys.length; i += BATCH_SIZE) {
    batches.push(instrumentKeys.slice(i, i + BATCH_SIZE));
  }

  for (let i = 0; i < batches.length; i += 2) {
    const chunk = batches.slice(i, i + 2);
    const results = await Promise.all(
      chunk.map((batch) => fetchUpstoxBatch(batch, token)),
    );
    for (const res of results) {
      for (const [k, v] of res) {
        combined.set(k, v);
      }
    }
  }

  return combined;
}
