/**
 * Worker-side types and config loading for kite-realtime.
 *
 * The Kite WebSocket is opened directly from the extension service worker —
 * this worker does not handle WS at all. Only HTTP (OAuth callback,
 * /oauth/exchange, REST passthrough proxy).
 */

export interface WorkerEnv {
  KITE_REST_BASE?: string;
  KITE_LOGIN_BASE?: string;
  KITE_API_VERSION?: string;
  CORS_ALLOW_ORIGIN_PATTERNS?: string;
  /** Durable Object namespace for postback fan-out. Bound in wrangler.toml. */
  KITE_POSTBACK?: DurableObjectNamespace;
}

export interface Config {
  kiteRestBase: string;
  kiteLoginBase: string;
  kiteApiVersion: string;
  corsAllowOriginPatterns: string[];
}

export function loadConfig(env: WorkerEnv): Config {
  const list = (v: string | undefined, d: string[]): string[] =>
    v ? v.split(",").map((s) => s.trim()).filter(Boolean) : d;
  return {
    kiteRestBase: env.KITE_REST_BASE ?? "https://api.kite.trade",
    kiteLoginBase: env.KITE_LOGIN_BASE ?? "https://kite.zerodha.com/connect/login",
    kiteApiVersion: env.KITE_API_VERSION ?? "3",
    corsAllowOriginPatterns: list(env.CORS_ALLOW_ORIGIN_PATTERNS, [
      "chrome-extension://*",
      "http://localhost:*",
      "http://127.0.0.1:*",
    ]),
  };
}

export interface OauthExchangeRequest {
  api_key: string;
  api_secret: string;
  request_token: string;
}

export interface OauthExchangeResponse {
  access_token: string;
  public_token?: string;
  user_id?: string;
  user_name?: string;
  user_shortname?: string;
  email?: string;
  user_type?: string;
  broker?: string;
  exchanges?: string[];
  products?: string[];
  order_types?: string[];
  login_time?: string;
  meta?: Record<string, unknown>;
  refresh_token?: string;
  enctoken?: string;
  silo?: string;
  avatar_url?: string | null;
  api_key?: string;
}

/**
 * Kite REST error envelope. Surfaced verbatim to clients with the original
 * status code so they can detect `TokenException` (403 → re-login).
 */
export interface KiteErrorEnvelope {
  status: "error";
  message: string;
  error_type?: string;
  data?: unknown;
}
