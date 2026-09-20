/**
 * Upstox V2 full-market-quote fetcher — circuit limits + previous
 * close for the DOM/depth widget.
 *
 * (Chart bar data no longer comes from Upstox; it streams from
 * TradingView via the tv-realtime worker. This module used to also
 * fetch historical / intraday candles for the chart — those paths were
 * removed. Only the one-shot quote-details fetch the DOM widget uses
 * for UC / LC / previous-close remains.)
 */

/** V2 base — the full-market-quote endpoint we use for circuit limits
 *  lives on V2 (V3 returns a different shape). */
const BASE_URL_V2 = "https://api.upstox.com/v2";

// ── Global token-bucket rate limiter ──────────────────────────────
//
// Upstox V2/V3 "other standard APIs" caps us at 50 req/sec. We share
// 40 req/sec across every HTTP request out of this SW (today just the
// quote-details fetch); every fetch awaits one token before going out.
const BUCKET_CAPACITY = 40;
const TOKENS_PER_SEC = 40;
let rateTokens = BUCKET_CAPACITY;
let rateLastRefill = Date.now();

async function acquireToken(): Promise<void> {
  for (;;) {
    const now = Date.now();
    const elapsed = now - rateLastRefill;
    if (elapsed > 0) {
      rateTokens = Math.min(
        BUCKET_CAPACITY,
        rateTokens + (elapsed * TOKENS_PER_SEC) / 1000,
      );
      rateLastRefill = now;
    }
    if (rateTokens >= 1) {
      rateTokens -= 1;
      return;
    }
    // Time until the next token is available — sleep at least that
    // long. Tokens refill continuously, so this resolves promptly.
    const waitMs = Math.max(5, Math.ceil(((1 - rateTokens) * 1000) / TOKENS_PER_SEC));
    await new Promise<void>((r) => setTimeout(r, waitMs));
  }
}

// ── Full market quote (UC / LC + previous close) ──────────────────────
//
// One-shot fetch from Upstox V2's `/market-quote/quotes`. Circuit limits
// are fixed for the trading day, so a long settled-TTL is correct — the
// widget asks once per symbol selection and gets a cached value back
// across rapid re-selects of the same key.
//
// Auth: requires the same Bearer token the WS feed uses. On 401/403 we
// return `null` rather than throwing — the widget already handles the
// "token expired" empty state separately, and a thrown error would
// pollute its console for users who simply haven't logged into Upstox.

export interface UpstoxMarketQuoteDetails {
  /** Upper circuit limit (price). */
  ucl: number;
  /** Lower circuit limit (price). */
  lcl: number;
  /** Previous-day close — the divisor for UC% / LC%. Mirrors `cp` on
   *  the WS depth snapshot; surfaced here so the widget can render
   *  circuit % even before the first WS depth frame lands. */
  prevClose: number;
}

const QUOTE_SETTLED_TTL_MS = 60 * 60 * 1000; // 1 hour — UC/LC static intraday.
interface QuoteEntry {
  promise: Promise<UpstoxMarketQuoteDetails | null>;
  settledAt: number | null;
}
const quoteInflight = new Map<string, QuoteEntry>();

export function fetchUpstoxMarketQuote(
  instrumentKey: string,
  accessToken: string,
): Promise<UpstoxMarketQuoteDetails | null> {
  const key = instrumentKey;
  const existing = quoteInflight.get(key);
  if (existing !== undefined) {
    const fresh =
      existing.settledAt === null ||
      Date.now() - existing.settledAt < QUOTE_SETTLED_TTL_MS;
    if (fresh) return existing.promise;
    quoteInflight.delete(key);
  }
  const entry: QuoteEntry = {
    promise: (async () => {
      try {
        return await fetchUpstoxMarketQuoteUncached(instrumentKey, accessToken);
      } finally {
        const cur = quoteInflight.get(key);
        if (cur !== undefined) {
          cur.settledAt = Date.now();
          setTimeout(() => {
            const stale = quoteInflight.get(key);
            if (stale === cur) quoteInflight.delete(key);
          }, QUOTE_SETTLED_TTL_MS);
        }
      }
    })(),
    settledAt: null,
  };
  quoteInflight.set(key, entry);
  return entry.promise;
}

async function fetchUpstoxMarketQuoteUncached(
  instrumentKey: string,
  accessToken: string,
): Promise<UpstoxMarketQuoteDetails | null> {
  const url =
    `${BASE_URL_V2}/market-quote/quotes` +
    `?instrument_key=${encodeURIComponent(instrumentKey)}`;
  await acquireToken();
  let resp: Response;
  try {
    resp = await fetch(url, {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch (err) {
    console.warn(`[upstox-rest] fetchUpstoxMarketQuote ${instrumentKey} network failed:`, err);
    return null;
  }
  if (resp.status === 401 || resp.status === 403) {
    console.warn(`[upstox-rest] fetchUpstoxMarketQuote ${instrumentKey} auth failed (${resp.status})`);
    return null;
  }
  if (!resp.ok) {
    const body = await resp.text().catch(() => "");
    console.warn(
      `[upstox-rest] fetchUpstoxMarketQuote ${instrumentKey} HTTP ${resp.status}: ${body.slice(0, 200)}`,
    );
    return null;
  }
  const data = (await resp.json().catch(() => null)) as {
    status?: string;
    data?: Record<string, unknown>;
  } | null;
  if (data === null || data.status !== "success" || data.data === undefined) {
    console.warn(`[upstox-rest] fetchUpstoxMarketQuote ${instrumentKey} non-success body`);
    return null;
  }
  // `data.data` is keyed by exchange symbol ("NSE_EQ:NHPC"), not by the
  // instrument key we sent in. There's only one entry — take its value.
  const firstKey = Object.keys(data.data)[0];
  if (firstKey === undefined) return null;
  const row = data.data[firstKey] as {
    upper_circuit_limit?: number;
    lower_circuit_limit?: number;
    ohlc?: { close?: number };
  };
  const ucl = typeof row.upper_circuit_limit === "number" ? row.upper_circuit_limit : 0;
  const lcl = typeof row.lower_circuit_limit === "number" ? row.lower_circuit_limit : 0;
  // `ohlc.close` on the full-quote response is the previous-day close.
  const prevClose = typeof row.ohlc?.close === "number" ? row.ohlc.close : 0;
  if (ucl <= 0 && lcl <= 0 && prevClose <= 0) {
    console.warn(`[upstox-rest] fetchUpstoxMarketQuote ${instrumentKey} returned empty values`);
    return null;
  }
  return { ucl, lcl, prevClose };
}
