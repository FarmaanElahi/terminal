/**
 * Typed protocol for the chrome.runtime.Port bus between the sidepanel and
 * the background service worker.
 *
 * Two surfaces:
 *   - `ClientMsg` — sidepanel → SW (subscribe/unsubscribe, chart ops, search).
 *   - `ServerMsg` — SW → sidepanel (quotes, bar results, status, alerts).
 *
 * Wire format is JSON. The `t` discriminator keeps messages small.
 *
 * The SW acts as a typed facade over the trading-ws-proxy's own protocol
 * (see ../../trading-ws-proxy/src/protocol.ts). Shared types from the proxy
 * are re-declared here in the extension's own terms so the sidepanel doesn't
 * depend on the proxy source.
 */

/** `[timestamp_seconds, open, high, low, close, volume]` */
export type Bar = [number, number, number, number, number, number];

export interface QuoteData {
  lp?: number;
  lp_time?: number;
  open_price?: number;
  high_price?: number;
  low_price?: number;
  volume?: number;
  regular_close?: number;
  regular_close_time?: number;
  ch?: number;
  chp?: number;
  short_name?: string;
  description?: string;
  type?: string;
  exchange?: string;
  currency_code?: string;
  /** Any additional fields the proxy surfaces. */
  [key: string]: string | number | null | undefined;
}

export type WsStatus = "connecting" | "connected" | "disconnected";

/** TradingView search hit (proxy passes TV response through). */
export interface SymbolHit {
  symbol: string;
  description?: string;
  type?: string;
  exchange?: string;
  currency_code?: string;
  logoid?: string;
  [key: string]: string | number | null | undefined;
}

/**
 * POST /scan body — passthrough to TradingView's screener. Mirrored from
 * trading-ws-proxy's HTTP docs (see /).
 *
 * `columns` are TV screener field names (e.g. "name", "close", "volume",
 * "market_cap_basic", "sector", "industry"). Field reference:
 *   https://shner-elmo.github.io/TradingView-Screener/fields/stocks.html
 */
export interface ScanQuery {
  /** TV market scopes — e.g. "india", "america", "crypto". */
  markets?: string[];
  /** Optional exchange filter — e.g. "NSE", "BSE", "NASDAQ", "NYSE". */
  exchanges?: string[];
  /**
   * Explicit ticker filter (TV-native). When present, overrides
   * markets/exchanges scoping — useful for snapshotting a known
   * symbol list (e.g. the screener's resolved universe).
   */
  symbols?: { tickers?: string[]; query?: { types?: string[] } };
  /** TV column field names to fetch alongside each symbol. */
  columns?: string[];
  sort_by?: string;
  sort_order?: "asc" | "desc";
  /** [start, end] — 0-indexed, exclusive end. */
  range?: [number, number];
  /** Extra filters in TV's `{ left, operation, right }` shape. */
  filter?: Array<{ left: string; operation: string; right: string | number | boolean }>;
  lang?: string;
}

/**
 * Raw TV scanner response — `s` is the symbol ("EXCHANGE:TICKER"), `d` is
 * an array of values aligned with the `columns` request order.
 *
 * Most fields are scalar (string / number / boolean / null) but a few —
 * notably `indexes` — return arrays of small objects (e.g. `[{name, proname}]`).
 * We widen the cell type to `unknown` and let consumers narrow per column.
 */
export interface ScanResponse {
  totalCount: number;
  data: Array<{ s: string; d: Array<unknown> }>;
}

// ---------------------------------------------------------------------------
// Client → SW
// ---------------------------------------------------------------------------

export type ClientMsg =
  | { t: "sub"; symbols: string[] }
  | { t: "unsub"; symbols: string[] }
  | {
      t: "bars";
      reqId: string;
      symbol: string;
      resolution: string;
      count: number;
    }
  | { t: "more-bars"; reqId: string; chartId: string; count: number }
  | { t: "close-chart"; chartId: string }
  | { t: "search"; reqId: string; query: string; limit?: number }
  | { t: "scan"; reqId: string; query: ScanQuery }
  /**
   * Subscribe to a streaming bar feed for `(symbol, resolution)`. Initial
   * bars are delivered via `bars-result` (matched by `reqId`); subsequent
   * bar updates arrive as `bars-update` messages keyed by `(symbol, resolution)`.
   *
   * Subscriptions are ref-counted in the SW — subscribing the same pair from
   * two widgets opens one upstream chart. The SW closes the chart when ref
   * drops to 0.
   */
  | {
      t: "sub-bars";
      reqId: string;
      symbol: string;
      resolution: string;
      count: number;
    }
  | { t: "unsub-bars"; symbol: string; resolution: string }
  | { t: "ws-status-query" }
  | { t: "set-ws-url"; url: string }
  /**
   * TradingView bridge — sidepanel → SW → all `*://*.tradingview.com/*` tabs.
   * The SW sends a `chrome.tabs.sendMessage` to each matching tab; an
   * isolated-world content script forwards via `window.postMessage` to a
   * MAIN-world content script that calls `TradingViewApi.changeSymbol(...)`.
   */
  | { t: "tv-change-symbol"; symbol: string };

// ---------------------------------------------------------------------------
// SW → Client
// ---------------------------------------------------------------------------

export type ServerMsg =
  | { t: "quote"; symbol: string; data: QuoteData }
  | {
      t: "bars-result";
      reqId: string;
      chartId?: string;
      bars?: Bar[];
      error?: string;
    }
  | {
      t: "search-result";
      reqId: string;
      results?: SymbolHit[];
      error?: string;
    }
  | {
      t: "scan-result";
      reqId: string;
      response?: ScanResponse;
      error?: string;
    }
  /**
   * Streaming bar update for an active `(symbol, resolution)` subscription.
   * `bars` carries one or more bars, in ascending timestamp order. A bar
   * with the same timestamp as the cached last bar is an in-progress
   * update (close/high/low/volume changing); a newer timestamp opens a new
   * bar. Both cases are handled by `OhlcvStore.addRealtime`.
   */
  | { t: "bars-update"; symbol: string; resolution: string; bars: Bar[] }
  | { t: "ws-status"; status: WsStatus }
  | {
      t: "alert-fired";
      alertId: string;
      symbol: string;
      value: number;
      message?: string;
      timestamp: string;
    }
  /**
   * TradingView bridge in the *opposite* direction — the user changed the
   * symbol on tradingview.com (e.g. clicked a different ticker in TV's own
   * watchlist). The MAIN-world content script publishes via window.postMessage
   * → ISOLATED-world content script forwards via chrome.runtime.sendMessage
   * → SW → sidepanel. The sidepanel writes it onto the global channel so
   * every widget follows.
   */
  | { t: "tv-symbol-changed"; symbol: string };

export const PORT_NAME = "terminal";

export const DEFAULT_WS_URL = "wss://tv-realtime.devfarmaan.workers.dev/ws";

/**
 * Derive the HTTP origin from a WebSocket URL so we can call /search, /bars,
 * etc. on the same proxy.
 */
export function httpOriginFromWs(wsUrl: string): string {
  try {
    const u = new URL(wsUrl);
    u.protocol = u.protocol === "wss:" ? "https:" : "http:";
    u.pathname = ""; // drop /ws
    u.search = "";
    u.hash = "";
    return u.toString().replace(/\/$/, "");
  } catch {
    return "";
  }
}
