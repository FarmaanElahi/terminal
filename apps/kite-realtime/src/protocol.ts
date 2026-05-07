/**
 * Worker-side types and config loading for kite-realtime.
 *
 * Scope is now postback-only: the worker hosts a public URL Kite POSTs
 * order events to, and a WS endpoint that fan-outs those events to
 * connected extension service workers. The extension talks to
 * `api.kite.trade` directly for everything else.
 */

export interface WorkerEnv {
  /** Used by the postback DO to validate WS clients via /user/profile. */
  KITE_REST_BASE?: string;
  KITE_API_VERSION?: string;
  CORS_ALLOW_ORIGIN_PATTERNS?: string;
  /** Durable Object namespace for postback fan-out. Bound in wrangler.toml. */
  KITE_POSTBACK?: DurableObjectNamespace;
}

export interface Config {
  kiteRestBase: string;
  kiteApiVersion: string;
  corsAllowOriginPatterns: string[];
}

export function loadConfig(env: WorkerEnv): Config {
  const list = (v: string | undefined, d: string[]): string[] =>
    v ? v.split(",").map((s) => s.trim()).filter(Boolean) : d;
  return {
    kiteRestBase: env.KITE_REST_BASE ?? "https://api.kite.trade",
    kiteApiVersion: env.KITE_API_VERSION ?? "3",
    corsAllowOriginPatterns: list(env.CORS_ALLOW_ORIGIN_PATTERNS, [
      "chrome-extension://*",
      "http://localhost:*",
      "http://127.0.0.1:*",
    ]),
  };
}
