// TradingView upstream wire types (subset — see streamer2.py reference).

export type TvFrame = {
  m: string;
  p: unknown[];
};

export type QuoteFields = Record<string, number | string | null>;

export type QsdFrame = {
  m: "qsd";
  p: [string, { n: string; v?: QuoteFields; s?: string }];
};

export type TimescaleBar = {
  v: [number, number, number, number, number, number];
};

export type TimescaleUpdateFrame = {
  m: "timescale_update";
  p: [string, Record<string, { s?: TimescaleBar[] }>];
};

export type SeriesCompletedFrame = {
  m: "series_completed";
  p: [string, string /* sds_1 */, string /* update_mode: streaming, cache etc */, unknown];
};

export type SymbolResolvedFrame = {
  m: "symbol_resolved";
  p: [string, string /* sds_sym_1 */, Record<string, unknown>];
};

export type SymbolErrorFrame = {
  m: "symbol_error";
  p: [string, string, string];
};

export type SeriesErrorFrame = {
  m: "series_error";
  p: [string, ...unknown[]];
};

export type DuFrame = {
  m: "du";
  p: [string, Record<string, { s?: TimescaleBar[] }>];
};

// Client-facing JSON API.

export type ClientMessage =
  | { type: "subscribe"; symbols: string[]; fields?: string[] }
  | { type: "unsubscribe"; symbols: string[] }
  | {
      type: "create_chart";
      req_id: string;
      symbol: string;
      resolution: string;
      initial_count?: number;
    }
  | { type: "load_more_bars"; req_id: string; chart_id: string; count: number }
  | { type: "close_chart"; chart_id: string }
  | { type: "ping" };

export type Bar = [number, number, number, number, number, number]; // t, o, h, l, c, v

export type ServerMessage =
  | { type: "welcome"; client_id: string; default_fields: string[] }
  | { type: "subscribed"; symbols: string[] }
  | { type: "unsubscribed"; symbols: string[] }
  | { type: "quote"; symbol: string; data: QuoteFields }
  | {
      type: "chart_created";
      req_id: string;
      chart_id: string;
      symbol: string;
      resolution: string;
      bars: Bar[];
    }
  | { type: "more_bars"; req_id: string; chart_id: string; bars: Bar[] }
  | { type: "chart_closed"; chart_id: string; reason?: string }
  | { type: "bar_update"; chart_id: string; bar: Bar }
  | { type: "error"; req_id?: string; code: string; message: string }
  | { type: "pong" };

// Env config loaded once per DO instance.

export interface WorkerEnv {
  TV_PROXY: DurableObjectNamespace;
  QUOTE_SESSION_MAX_SYMBOLS?: string;
  UNSUBSCRIBE_GRACE_MS?: string;
  DEFAULT_QUOTE_FIELDS?: string;
  UPSTREAM_URL?: string;
  UPSTREAM_ORIGIN?: string;
  UPSTREAM_USER_AGENT?: string;
  UPSTREAM_AUTH_TOKEN?: string;
  UPSTREAM_LOCALE?: string;
  UPSTREAM_TIMEZONE?: string;
  RECONNECT_MIN_MS?: string;
  RECONNECT_MAX_MS?: string;
  HTTP_CHART_IDLE_TTL_MS?: string;
  HTTP_QUOTE_WAIT_MS?: string;
  UPSTREAM_READY_TIMEOUT_MS?: string;
  CORS_ALLOW_ORIGIN?: string;
}

export interface Config {
  maxSessionSymbols: number;
  unsubscribeGraceMs: number;
  defaultFields: string[];
  upstreamUrl: string;
  upstreamOrigin: string;
  upstreamUserAgent: string;
  upstreamAuthToken: string;
  upstreamLocale: string[];
  upstreamTimezone: string;
  reconnectMinMs: number;
  reconnectMaxMs: number;
  httpChartIdleTtlMs: number;
  httpQuoteWaitMs: number;
  upstreamReadyTimeoutMs: number;
  corsAllowOrigin: string;
}

export function loadConfig(env: WorkerEnv): Config {
  const num = (v: string | undefined, d: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : d;
  };
  const list = (v: string | undefined, d: string[]) =>
    v ? v.split(",").map((s) => s.trim()).filter(Boolean) : d;
  return {
    maxSessionSymbols: num(env.QUOTE_SESSION_MAX_SYMBOLS, 300),
    unsubscribeGraceMs: num(env.UNSUBSCRIBE_GRACE_MS, 30_000),
    defaultFields: list(env.DEFAULT_QUOTE_FIELDS, [
      "lp",
      "lp_time",
      "open_price",
      "high_price",
      "low_price",
      "volume",
      "regular_close",
      "regular_close_time",
      "ch",
      "chp",
      "short_name",
      "description",
      "type",
      "exchange",
      "currency_code",
    ]),
    upstreamUrl:
      env.UPSTREAM_URL ??
      "wss://data.tradingview.com/socket.io/websocket?from=chart%2F&type=chart",
    upstreamOrigin: env.UPSTREAM_ORIGIN ?? "https://in.tradingview.com",
    upstreamUserAgent:
      env.UPSTREAM_USER_AGENT ??
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36",
    upstreamAuthToken: env.UPSTREAM_AUTH_TOKEN ?? "unauthorized_user_token",
    upstreamLocale: list(env.UPSTREAM_LOCALE, ["en", "IN"]),
    upstreamTimezone: env.UPSTREAM_TIMEZONE ?? "Asia/Kolkata",
    reconnectMinMs: num(env.RECONNECT_MIN_MS, 500),
    reconnectMaxMs: num(env.RECONNECT_MAX_MS, 10_000),
    httpChartIdleTtlMs: num(env.HTTP_CHART_IDLE_TTL_MS, 180_000),
    httpQuoteWaitMs: num(env.HTTP_QUOTE_WAIT_MS, 5_000),
    upstreamReadyTimeoutMs: num(env.UPSTREAM_READY_TIMEOUT_MS, 10_000),
    corsAllowOrigin: env.CORS_ALLOW_ORIGIN ?? "*",
  };
}
