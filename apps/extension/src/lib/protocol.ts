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

/**
 * Upstox V3 candle bar surfaced over the bus. Timestamps are epoch ms
 * (UTC); volume / oi are integers from Upstox. Wire shape kept flat so
 * the chart-side datafeed can `.map()` directly into TV's bar object.
 */
export interface UpstoxBar {
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  oi: number;
}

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
  | "quote.ltp";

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
  // ── Upstox ──────────────────────────────────────────────────────────────
  /**
   * One-shot historical / intraday candle fetch from Upstox V3 (public, no
   * auth required). The SW uses an internal 60s cache + in-flight dedup so
   * many simultaneous opens of the same chart share one HTTP fan-out.
   */
  | {
      t: "upstox-bars";
      reqId: string;
      instrumentKey: string;
      resolution: string;
      fromSec?: number;
      toSec?: number;
    }
  /**
   * Subscribe / unsubscribe for live ticks via the singleton Upstox
   * WebSocket feed. Requires `upstox-set-token` to have been called with
   * a valid access token; otherwise the feed stays closed and no ticks
   * are delivered (the chart's history still loads via REST).
   */
  | { t: "upstox-sub-bars"; instrumentKeys: string[] }
  | { t: "upstox-unsub-bars"; instrumentKeys: string[] }
  /**
   * Phase B: sub/unsub the depth + LTPC stream. Shares the upstream
   * `mode: "full"` connection with bar ticks; ref-counted independently
   * so widgets can opt into depth without also paying for bar ticks.
   */
  | { t: "upstox-sub-depth"; instrumentKeys: string[] }
  | { t: "upstox-unsub-depth"; instrumentKeys: string[] }
  /**
   * Live 1m series + today's 1d bar for an instrument. The SW hub
   * maintains state per instrument (seeded once from intraday
   * REST, kept up-to-date by the WS feed) and broadcasts deltas
   * to subscribers. State is dropped on last unsubscribe.
   */
  | { t: "upstox-sub-live-series"; instrumentKeys: string[] }
  | { t: "upstox-unsub-live-series"; instrumentKeys: string[] }
  /**
   * Seed-bar fetch — pull the base bars
   * (`today-minutes` = today's 1m intraday,
   *  `today-daily`   = today's in-progress 1d,
   *  `daily-bucket`  = daily bars from `bucketStartMs` through today)
   * used to prime `LiveBucketBuilder` on `subscribeBars` open. Public
   * Upstox endpoints, no token needed.
   */
  | {
      t: "upstox-seed";
      reqId: string;
      instrumentKey: string;
      kind: "today-minutes" | "today-daily" | "daily-bucket";
      /** Required for `kind: "daily-bucket"`; ignored otherwise. */
      bucketStartMs?: number;
    }
  /**
   * Hand the SW the access token to use for the realtime WS. Passing
   * `null` (or empty string) tears down the feed.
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
  // ── Upstox ──────────────────────────────────────────────────────────────
  | {
      t: "upstox-bars-result";
      reqId: string;
      bars?: UpstoxBar[];
      /**
       * `true` when the SW determined that no data exists before the
       * earliest bar in `bars` for this resolution — the chart should
       * stop scrolling back. See `upstox-rest.ts:fetchBarsUncached`
       * for the heuristic (oldest historical chunk came back empty).
       */
      endOfData?: boolean;
      error?: string;
    }
  | {
      t: "upstox-seed-result";
      reqId: string;
      bars?: UpstoxBar[];
      error?: string;
    }
  /**
   * Live-series wire shape — `LiveBarFrame` from the SW hub. Same
   * fields as `UpstoxBar` minus `oi`; kept inline so the protocol
   * doesn't import from the SW-only `upstox-bars-hub.ts`.
   */
  | {
      t: "upstox-live-snapshot";
      instrumentKey: string;
      minuteBars: Array<{
        ts: number;
        open: number;
        high: number;
        low: number;
        close: number;
        volume: number;
      }>;
      dailyBar:
        | {
            ts: number;
            open: number;
            high: number;
            low: number;
            close: number;
            volume: number;
          }
        | null;
    }
  | {
      t: "upstox-live-minute";
      instrumentKey: string;
      bar: {
        ts: number;
        open: number;
        high: number;
        low: number;
        close: number;
        volume: number;
      };
    }
  | {
      t: "upstox-live-daily";
      instrumentKey: string;
      bar: {
        ts: number;
        open: number;
        high: number;
        low: number;
        close: number;
        volume: number;
      };
    }
  /** Streaming bar tick from the Upstox WS. `interval` is the Upstox
   *  feed-side string ("I1", "1d", …) — consumers map it back to their
   *  own resolution if needed. */
  | {
      t: "upstox-bar-tick";
      instrumentKey: string;
      interval: string;
      ts: number;
      open: number;
      high: number;
      low: number;
      close: number;
      volume: number;
    }
  /**
   * Phase B: depth book + last-traded price snapshot for an instrument.
   * The same `mode: "full"` upstream subscription that drives bar
   * ticks also delivers depth — we just decode and fan it out as a
   * separate event so subscribers can opt in independently. `depth`
   * is 5 levels by default (or 30 with `full_d30`); `ltp` / `cp`
   * give the snapshot quote TT's order ticket needs.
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
