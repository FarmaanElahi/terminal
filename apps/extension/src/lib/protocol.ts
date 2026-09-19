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

// ---------------------------------------------------------------------------
// Kite (Zerodha)
// ---------------------------------------------------------------------------

/**
 * Subset of Kite's order schema. The wire shape mirrors what `GET /orders`
 * returns and what `wss://ws.kite.trade` pushes on `{type:"order"}` text
 * frames — order_update events.
 */
export interface KiteOrder {
  order_id: string;
  parent_order_id?: string | null;
  exchange_order_id?: string | null;
  placed_by?: string;
  variety: string;
  status:
    | "PUT ORDER REQ RECEIVED"
    | "VALIDATION PENDING"
    | "OPEN PENDING"
    | "OPEN"
    | "COMPLETE"
    | "CANCELLED"
    | "REJECTED"
    | "TRIGGER PENDING"
    | "MODIFY PENDING"
    | "MODIFIED"
    | string;
  status_message?: string | null;
  status_message_raw?: string | null;
  order_timestamp?: string;
  exchange_timestamp?: string | null;
  exchange_update_timestamp?: string | null;
  tradingsymbol: string;
  exchange: string;
  instrument_token: number;
  transaction_type: "BUY" | "SELL";
  order_type: "MARKET" | "LIMIT" | "SL" | "SL-M";
  product: "CNC" | "NRML" | "MIS" | "MTF" | string;
  validity: "DAY" | "IOC" | "TTL" | string;
  validity_ttl?: number;
  quantity: number;
  filled_quantity: number;
  pending_quantity: number;
  cancelled_quantity?: number;
  disclosed_quantity?: number;
  average_price: number;
  price: number;
  trigger_price: number;
  market_protection?: number;
  meta?: Record<string, unknown>;
  tag?: string | null;
  guid?: string;
  [k: string]: unknown;
}

/**
 * The whitelisted REST surface the SW exposes to the sidepanel. Each op maps
 * to a specific Kite endpoint; the worker enforces the same whitelist.
 */
export type KiteRestOp =
  | "orders.list"
  | "orders.history"
  | "orders.place"
  | "orders.modify"
  | "orders.cancel"
  | "margins.orders"
  | "gtt.list"
  | "gtt.get"
  | "gtt.place"
  | "gtt.modify"
  | "gtt.cancel"
  | "positions.get"
  | "holdings.get"
  | "profile.get"
  | "margins.get"
  | "quote.ohlc"
  | "quote.ltp"
  | "alerts.place";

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

/**
 * One filed NSE board-meeting notice that includes results — i.e. a date a
 * company told the exchange it will report on. Never an estimate.
 *
 * Sourced and cached by `background/earnings-calendar.ts`; consumed by the
 * earnings widget and the chart's earnings markers.
 */
export interface EarningsEvent {
  /** Channel-linkable form, `NSE:RELIANCE`. */
  symbol: string;
  /** Bare NSE ticker, `RELIANCE`. */
  ticker: string;
  company: string;
  /** IST calendar date, `YYYY-MM-DD`. No intraday component is published. */
  date: string;
  /**
   * Other purposes filed for the same meeting, e.g. `["Dividend"]` when the
   * board is considering results *and* a dividend. Empty for plain results.
   */
  extras: string[];
  /** The verbatim `bm_desc` NSE published, shown as a row tooltip. */
  note: string;
}

// ---------------------------------------------------------------------------
// Client → SW
// ---------------------------------------------------------------------------
export type ClientMsg =
  | {
      t: "sub";
      symbols: string[];
      hints?: Record<
        string,
        { isin?: string | null; type?: string | null; ticker?: string | null }
      >;
    }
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
   * Read the cached NSE earnings calendar. The SW owns the fetch and the
   * daily refresh; this only reads what it holds. `force` bypasses the
   * once-per-IST-day gate for an explicit user refresh.
   */
  | { t: "earnings-calendar"; reqId: string; force?: boolean }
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
  | { t: "tv-change-symbol"; symbol: string }
  // ── Kite ────────────────────────────────────────────────────────────────
  | { t: "kite-sub-orders"; accountId: string }
  | { t: "kite-unsub-orders"; accountId: string }
  | {
      t: "kite-rest";
      reqId: string;
      accountId: string;
      op: KiteRestOp;
      /** Op-specific payload (form fields for orders, query for margins, …). */
      payload?: unknown;
    }
  /** Probe `/user/profile` to confirm the access token still works. */
  | { t: "kite-verify"; reqId: string; accountId: string }
  /**
   * Re-read kite-credentials state from chrome.storage.local — used after
   * the sidepanel mutates accounts (label rename, secret update). The hub
   * already listens on `chrome.storage.onChanged`; this is an explicit
   * fallback the UI can trigger.
   */
  | { t: "kite-refresh-accounts" }
  // ── Upstox (DOM/depth widget only) ───────────────────────────────────────
  /**
   * Sub/unsub the depth + LTPC stream for the DOM widget. NSE_EQ /
   * BSE_EQ keys get 30-level depth (`full_d30`); others get `full`
   * (5 levels). Ref-counted per instrument.
   */
  | { t: "upstox-sub-depth"; instrumentKeys: string[] }
  | { t: "upstox-unsub-depth"; instrumentKeys: string[] }
  /**
   * Hand the SW the access token to use for the realtime depth WS.
   * Passing `null` (or empty string) tears down the feed.
   */
  | { t: "upstox-set-token"; token: string | null }
  /**
   * One-shot fetch of the day-fixed quote details (upper / lower
   * circuit limits + previous close) from Upstox's V2
   * `/market-quote/quotes`. Reuses the same access token that
   * `upstox-set-token` plumbs in. Result is heavily cached SW-side
   * since circuit limits don't change intraday.
   */
  | { t: "fetch-upstox-quote-details"; reqId: string; instrumentKey: string };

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
  | {
      t: "earnings-calendar-result";
      reqId: string;
      events?: EarningsEvent[];
      /** Epoch ms the cached copy was fetched — drives "last refreshed". */
      fetchedAt?: number;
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
  | { t: "tv-symbol-changed"; symbol: string }
  // ── Kite ────────────────────────────────────────────────────────────────
  | { t: "kite-order-update"; accountId: string; order: KiteOrder }
  | {
      t: "kite-rest-result";
      reqId: string;
      ok: boolean;
      /** Parsed JSON body when ok; raw error message otherwise. */
      data?: unknown;
      status?: number;
      error?: string;
    }
  /** SW signals that an account's access_token failed (403 TokenException). */
  | { t: "kite-auth-required"; accountId: string }
  /**
   * Per-account live-data stream status. Today the source is the SW's
   * `KiteOrderPoller` (the `WsStatus` shape is reused for back-compat;
   * "connected" means the most recent /orders poll succeeded,
   * "disconnected" means consecutive failures).
   */
  | {
      t: "kite-stream-status";
      accountId: string;
      status: WsStatus;
    }
  // ── Upstox (DOM/depth widget only) ───────────────────────────────────────
  /**
   * Depth book + last-traded price snapshot for an instrument. `depth`
   * is 5 levels by default (or 30 with `full_d30`); `ltp` / `cp` give
   * the snapshot quote the DOM widget needs.
   */
  | {
      t: "upstox-depth-tick";
      instrumentKey: string;
      depth: Array<{
        bidQ: number;
        bidP: number;
        askQ: number;
        askP: number;
      }>;
      ltp?: number;
      ltt?: number;
      ltq?: number;
      /** Previous-day close — `cp` in the Upstox proto. */
      cp?: number;
    }
  /** Connection state of the singleton Upstox feed. */
  | { t: "upstox-feed-status"; status: WsStatus }
  /**
   * Reply to `fetch-upstox-quote-details`. Fields are absent when the
   * SW could not resolve them (no token configured, upstream auth
   * failed, instrument key unsupported). The widget renders "—" in
   * those cases — see [upstox-dom-widget.tsx] for the empty-state
   * handling. */
  | {
      t: "upstox-quote-details-result";
      reqId: string;
      ucl?: number;
      lcl?: number;
      prevClose?: number;
      error?: string;
    };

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
