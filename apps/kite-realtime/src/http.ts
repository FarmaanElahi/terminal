/**
 * HTTP router for kite-realtime.
 *
 * Three responsibilities:
 *   1. OAuth callback redirector (302 to chromiumapp.org).
 *   2. /oauth/exchange: stateless request_token → access_token swap.
 *   3. REST passthrough proxy: extension sends `X-Kite-API-Key` +
 *      `X-Kite-Access-Token`; worker rewrites them into Kite's expected
 *      `Authorization: token <key>:<token>` and forwards body/query as-is.
 *
 * CORS: extension origins are `chrome-extension://<id>`. Browsers reject the
 * literal `chrome-extension://*` in `Access-Control-Allow-Origin`, so we
 * echo the request `Origin` back when it matches one of the configured
 * patterns (default: chrome-extension://*, http://localhost:*,
 * http://127.0.0.1:*).
 */

import {
  buildCallbackRedirect,
  exchangeRequestToken,
  isValidExtensionId,
} from "./oauth";
import { kiteRequest } from "./kite-rest";
import type { Config, OauthExchangeRequest, WorkerEnv } from "./protocol";

export async function handleHttp(
  req: Request,
  env: WorkerEnv,
  cfg: Config,
): Promise<Response> {
  const url = new URL(req.url);
  const reqOrigin = req.headers.get("Origin");
  const cors = corsHeadersFor(cfg, reqOrigin);

  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        ...cors,
        "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
        "Access-Control-Allow-Headers":
          "Content-Type,X-Kite-API-Key,X-Kite-Access-Token",
        "Access-Control-Max-Age": "86400",
      },
    });
  }

  const method = req.method.toUpperCase();
  const path = url.pathname;

  // ── Public pages ────────────────────────────────────────────────────────
  if (path === "/" && method === "GET") {
    return new Response(indexHtml(), {
      headers: { "Content-Type": "text/html; charset=utf-8", ...cors },
    });
  }
  if (path === "/health" && method === "GET") {
    return jsonResp({ ok: true, ts: Date.now() }, 200, cors);
  }

  // ── OAuth ───────────────────────────────────────────────────────────────
  if (path === "/oauth/callback" && method === "GET") {
    return handleOauthCallback(url, cors);
  }
  if (path === "/oauth/exchange" && method === "POST") {
    return handleOauthExchange(req, cfg, cors);
  }

  // ── Postback ────────────────────────────────────────────────────────────
  // Single public URL. Kite POSTs every order state change here; the body's
  // `user_id` field decides which connected WS clients receive the fan-out.
  // Forwarded to the singleton KitePostbackDO via DO RPC.
  if (path === "/postback" && method === "POST") {
    return handlePostback(req, env, cors);
  }

  // ── REST passthrough ────────────────────────────────────────────────────
  if (path.startsWith("/api/")) {
    return handleApiProxy(req, url, path, method, cfg, cors);
  }

  return new Response("not found", { status: 404, headers: cors });
}

// ─────────────────────────────────────────────────────────────────────────
// Handlers
// ─────────────────────────────────────────────────────────────────────────

function handleOauthCallback(
  url: URL,
  cors: Record<string, string>,
): Response {
  const params = url.searchParams;
  const extId = params.get("ext_id") ?? "";
  if (!isValidExtensionId(extId)) {
    return new Response(
      "missing or malformed ext_id — pass it via Kite's `redirect_params`",
      { status: 400, headers: cors },
    );
  }
  const target = buildCallbackRedirect(extId, params);
  return Response.redirect(target, 302);
}

async function handlePostback(
  req: Request,
  env: WorkerEnv,
  cors: Record<string, string>,
): Promise<Response> {
  if (env.KITE_POSTBACK === undefined) {
    return jsonResp({ error: "KITE_POSTBACK DO not bound" }, 500, cors);
  }
  const stub = env.KITE_POSTBACK.get(env.KITE_POSTBACK.idFromName("global"));
  // Forward the original body verbatim — DO does the JSON parsing and
  // user_id-based fan-out, returning `{ ok, delivered }`.
  const body = await req.text();
  const upstream = await stub.fetch("https://do/_/postback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
  const text = await upstream.text();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...cors,
  };
  return new Response(text, { status: upstream.status, headers });
}

async function handleOauthExchange(
  req: Request,
  cfg: Config,
  cors: Record<string, string>,
): Promise<Response> {
  let body: Partial<OauthExchangeRequest>;
  try {
    body = (await req.json()) as Partial<OauthExchangeRequest>;
  } catch {
    return jsonResp({ error: "invalid json" }, 400, cors);
  }
  if (
    typeof body.api_key !== "string" ||
    typeof body.api_secret !== "string" ||
    typeof body.request_token !== "string" ||
    body.api_key === "" ||
    body.api_secret === "" ||
    body.request_token === ""
  ) {
    return jsonResp(
      { error: "api_key, api_secret, request_token are required" },
      400,
      cors,
    );
  }
  try {
    const out = await exchangeRequestToken(cfg, body as OauthExchangeRequest);
    const extra: Record<string, string> = {};
    if (out.retryAfter !== undefined) extra["Retry-After"] = out.retryAfter;
    return jsonResp(out.body, out.status, { ...cors, ...extra });
  } catch (err) {
    return jsonResp(
      { error: err instanceof Error ? err.message : "exchange failed" },
      502,
      cors,
    );
  }
}

async function handleApiProxy(
  req: Request,
  url: URL,
  path: string,
  method: string,
  cfg: Config,
  cors: Record<string, string>,
): Promise<Response> {
  const apiKey = req.headers.get("X-Kite-API-Key") ?? "";
  const accessToken = req.headers.get("X-Kite-Access-Token") ?? "";
  if (apiKey === "" || accessToken === "") {
    return jsonResp(
      { error: "X-Kite-API-Key and X-Kite-Access-Token headers required" },
      401,
      cors,
    );
  }

  // Drop the `/api` prefix to land on Kite's path. Whitelist endpoints so
  // the worker can't be used as an open proxy to arbitrary Kite routes.
  const subPath = path.slice("/api".length); // e.g. "/orders/regular"
  if (!isAllowedKitePath(subPath, method)) {
    return jsonResp({ error: `endpoint not allowed: ${method} ${subPath}` }, 403, cors);
  }

  const body =
    method === "GET" || method === "HEAD" || method === "DELETE"
      ? null
      : await req.text();

  try {
    const out = await kiteRequest({
      cfg,
      apiKey,
      accessToken,
      method,
      path: subPath,
      query: url.searchParams.toString(),
      body,
      contentType: req.headers.get("Content-Type") ?? "application/x-www-form-urlencoded",
    });
    const headers: Record<string, string> = { ...cors, ...out.headers };
    return new Response(out.body, { status: out.status, headers });
  } catch (err) {
    return jsonResp(
      { error: err instanceof Error ? err.message : "upstream fetch failed" },
      502,
      cors,
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────
// Whitelist
// ─────────────────────────────────────────────────────────────────────────

const ALLOW_PATTERNS: Array<{ method: string; pattern: RegExp }> = [
  { method: "GET", pattern: /^\/orders$/ },
  { method: "GET", pattern: /^\/orders\/[^/]+$/ },
  { method: "POST", pattern: /^\/orders\/(regular|amo|co|iceberg|auction)$/ },
  { method: "PUT", pattern: /^\/orders\/(regular|amo|co|iceberg|auction)\/[^/]+$/ },
  { method: "DELETE", pattern: /^\/orders\/(regular|amo|co|iceberg|auction)\/[^/]+$/ },
  { method: "POST", pattern: /^\/margins\/orders$/ },
  { method: "GET", pattern: /^\/gtt\/triggers$/ },
  { method: "GET", pattern: /^\/gtt\/triggers\/[^/]+$/ },
  { method: "POST", pattern: /^\/gtt\/triggers$/ },
  { method: "PUT", pattern: /^\/gtt\/triggers\/[^/]+$/ },
  { method: "DELETE", pattern: /^\/gtt\/triggers\/[^/]+$/ },
  { method: "GET", pattern: /^\/portfolio\/positions$/ },
  { method: "GET", pattern: /^\/portfolio\/holdings$/ },
  { method: "GET", pattern: /^\/user\/profile$/ },
  { method: "GET", pattern: /^\/user\/margins$/ },
  { method: "GET", pattern: /^\/user\/margins\/(equity|commodity)$/ },
  { method: "GET", pattern: /^\/quote$/ },
  { method: "GET", pattern: /^\/quote\/ohlc$/ },
  { method: "GET", pattern: /^\/quote\/ltp$/ },
  { method: "GET", pattern: /^\/instruments(\/[^/]+)?$/ },
];

function isAllowedKitePath(path: string, method: string): boolean {
  return ALLOW_PATTERNS.some(
    (a) => a.method === method && a.pattern.test(path),
  );
}

// ─────────────────────────────────────────────────────────────────────────
// CORS
// ─────────────────────────────────────────────────────────────────────────

function corsHeadersFor(
  cfg: Config,
  reqOrigin: string | null,
): Record<string, string> {
  const allow = pickAllowedOrigin(cfg, reqOrigin);
  const out: Record<string, string> = { Vary: "Origin" };
  if (allow !== null) {
    out["Access-Control-Allow-Origin"] = allow;
  }
  return out;
}

function pickAllowedOrigin(cfg: Config, reqOrigin: string | null): string | null {
  if (reqOrigin === null || reqOrigin === "") return null;
  for (const pat of cfg.corsAllowOriginPatterns) {
    if (originMatches(reqOrigin, pat)) return reqOrigin;
  }
  return null;
}

function originMatches(origin: string, pattern: string): boolean {
  if (pattern === "*") return true;
  if (pattern === origin) return true;
  // Convert glob `*` → `.*`, escape the rest.
  const re = new RegExp(
    "^" +
      pattern
        .split("*")
        .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
        .join(".*") +
      "$",
  );
  return re.test(origin);
}

function jsonResp(
  body: unknown,
  status: number,
  cors: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...cors },
  });
}

// ─────────────────────────────────────────────────────────────────────────
// Live doc
// ─────────────────────────────────────────────────────────────────────────

function indexHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>kite-realtime — live docs</title>
<style>
  :root { --fg:#1a1a1a; --muted:#666; --bg:#fff; --panel:#f6f7f8; --border:#e3e5e8; --accent:#0b66c2; --code:#f4f4f5; }
  @media (prefers-color-scheme: dark) {
    :root { --fg:#e8e8e8; --muted:#9aa0a6; --bg:#111214; --panel:#191b1f; --border:#2a2d32; --accent:#6ab0ff; --code:#1d2024; }
  }
  *{box-sizing:border-box}
  body{font:14px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:var(--fg);background:var(--bg);margin:0}
  .wrap{max-width:920px;margin:0 auto;padding:2rem 1.5rem 6rem}
  h1{font-size:1.8rem;margin:0 0 .25rem}
  h2{font-size:1.25rem;margin:2.5rem 0 .5rem;padding-bottom:.3rem;border-bottom:1px solid var(--border)}
  h3{font-size:1rem;margin:1.5rem 0 .5rem}
  p,li{color:var(--fg)}
  a{color:var(--accent);text-decoration:none}
  a:hover{text-decoration:underline}
  code,pre{font-family:ui-monospace,SF Mono,Menlo,Consolas,monospace;font-size:12.5px}
  code{background:var(--code);padding:1px 5px;border-radius:3px}
  pre{background:var(--panel);padding:.9rem 1rem;border-radius:6px;border:1px solid var(--border);overflow-x:auto;line-height:1.45}
  pre code{background:transparent;padding:0}
  table{border-collapse:collapse;width:100%;margin:.5rem 0 1rem;font-size:13px}
  th,td{text-align:left;padding:.4rem .6rem;border-bottom:1px solid var(--border);vertical-align:top}
  th{font-weight:600;color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.03em}
  .sub{color:var(--muted)}
  .pill{display:inline-block;font-size:11px;font-weight:600;padding:1px 7px;border-radius:3px;letter-spacing:.04em}
  .get{background:rgba(10,127,46,.12);color:#0a7f2e}
  .post{background:rgba(154,91,0,.14);color:#9a5b00}
  .put{background:rgba(11,102,194,.12);color:var(--accent)}
  .del{background:rgba(176,0,32,.12);color:#b00020}
  .changelog li{margin-bottom:.25rem}
  .changelog .ver{font-family:ui-monospace,monospace;font-weight:600;margin-right:.5rem}
  .footer{color:var(--muted);font-size:12px;margin-top:3rem}
</style>
</head>
<body>
<div class="wrap">

<h1>kite-realtime</h1>
<p class="sub">Stateless Cloudflare Worker for Kite Connect v3 — OAuth callback redirector and REST CORS proxy. The Kite WebSocket is opened directly from the extension service worker; this worker has no DO and holds no per-user state.</p>

<h2>OAuth</h2>

<h3><span class="pill get">GET</span> /oauth/callback</h3>
<p class="sub">Registered as the redirect URL on the Kite app. Kite hits us with <code>?request_token=&hellip;&action=login&status=success</code>; the extension id arrives via Kite's echoed <code>redirect_params=ext_id%3D&lt;chromeId&gt;</code>. We 302 to <code>https://&lt;extId&gt;.chromiumapp.org/?request_token=&hellip;</code> so <code>chrome.identity.launchWebAuthFlow</code> resolves.</p>

<h3><span class="pill post">POST</span> /oauth/exchange</h3>
<pre><code>POST /oauth/exchange
{ "api_key": "&hellip;", "api_secret": "&hellip;", "request_token": "&hellip;" }
&rarr; { "access_token": "&hellip;", "user_id": "&hellip;", "login_time": "&hellip;", &hellip; }</code></pre>
<p class="sub">Computes <code>sha256(api_key + request_token + api_secret)</code> and POSTs form-urlencoded to Kite's <code>/session/token</code>. Returns the unwrapped <code>data</code> object. The api_secret never leaves the worker.</p>

<h2>REST proxy <code>/api/*</code></h2>
<p>Drop the <code>/api</code> prefix to land on Kite. Auth headers from the client are rewritten:</p>
<pre><code>X-Kite-API-Key: &lt;key&gt;
X-Kite-Access-Token: &lt;token&gt;
↓
Authorization: token &lt;key&gt;:&lt;token&gt;
X-Kite-Version: 3</code></pre>
<table>
  <thead><tr><th>Method &amp; Path</th><th>Maps to Kite</th><th>Use</th></tr></thead>
  <tbody>
    <tr><td><span class="pill get">GET</span> /api/orders</td><td>/orders</td><td>List today's orders.</td></tr>
    <tr><td><span class="pill get">GET</span> /api/orders/&#123;id&#125;</td><td>/orders/&#123;id&#125;</td><td>Order history.</td></tr>
    <tr><td><span class="pill post">POST</span> /api/orders/&#123;variety&#125;</td><td>/orders/&#123;variety&#125;</td><td>Place. <code>regular</code>, <code>amo</code>, <code>co</code>, <code>iceberg</code>, <code>auction</code>.</td></tr>
    <tr><td><span class="pill put">PUT</span> /api/orders/&#123;variety&#125;/&#123;id&#125;</td><td>/orders/&#123;variety&#125;/&#123;id&#125;</td><td>Modify.</td></tr>
    <tr><td><span class="pill del">DELETE</span> /api/orders/&#123;variety&#125;/&#123;id&#125;</td><td>/orders/&#123;variety&#125;/&#123;id&#125;</td><td>Cancel.</td></tr>
    <tr><td><span class="pill post">POST</span> /api/margins/orders</td><td>/margins/orders</td><td>Pre-trade margin check.</td></tr>
    <tr><td><span class="pill get">GET</span> /api/gtt/triggers</td><td>/gtt/triggers</td><td>List GTTs.</td></tr>
    <tr><td><span class="pill post">POST</span> /api/gtt/triggers</td><td>/gtt/triggers</td><td>Place GTT (single or OCO).</td></tr>
    <tr><td><span class="pill put">PUT</span> /api/gtt/triggers/&#123;id&#125;</td><td>/gtt/triggers/&#123;id&#125;</td><td>Modify GTT.</td></tr>
    <tr><td><span class="pill del">DELETE</span> /api/gtt/triggers/&#123;id&#125;</td><td>/gtt/triggers/&#123;id&#125;</td><td>Cancel GTT.</td></tr>
    <tr><td><span class="pill get">GET</span> /api/portfolio/positions</td><td>/portfolio/positions</td><td>Positions.</td></tr>
    <tr><td><span class="pill get">GET</span> /api/portfolio/holdings</td><td>/portfolio/holdings</td><td>Holdings.</td></tr>
    <tr><td><span class="pill get">GET</span> /api/user/profile</td><td>/user/profile</td><td>Token-validity probe.</td></tr>
    <tr><td><span class="pill get">GET</span> /api/user/margins</td><td>/user/margins</td><td>Funds &amp; margins.</td></tr>
    <tr><td><span class="pill get">GET</span> /api/quote, /api/quote/ohlc, /api/quote/ltp</td><td>/quote*</td><td>REST quote fallback.</td></tr>
  </tbody>
</table>
<p class="sub">All other Kite endpoints are blocked at the whitelist. <code>403 TokenException</code> from Kite passes through unchanged so the extension can detect daily token expiry (06:00 IST).</p>

<h2>CORS</h2>
<p>Configured via <code>CORS_ALLOW_ORIGIN_PATTERNS</code> (comma-separated, supports <code>*</code> globs). Default: <code>chrome-extension://*, http://localhost:*, http://127.0.0.1:*</code>. The request <code>Origin</code> is echoed back when it matches a pattern (browsers reject literal globs in <code>Access-Control-Allow-Origin</code>).</p>

<h2>Configuration</h2>
<table>
  <thead><tr><th>Variable</th><th>Default</th></tr></thead>
  <tbody>
    <tr><td><code>KITE_REST_BASE</code></td><td><code>https://api.kite.trade</code></td></tr>
    <tr><td><code>KITE_LOGIN_BASE</code></td><td><code>https://kite.zerodha.com/connect/login</code></td></tr>
    <tr><td><code>KITE_API_VERSION</code></td><td><code>3</code></td></tr>
    <tr><td><code>CORS_ALLOW_ORIGIN_PATTERNS</code></td><td><code>chrome-extension://*,http://localhost:*,http://127.0.0.1:*</code></td></tr>
  </tbody>
</table>

<h2>Changelog</h2>
<ul class="changelog">
  <li><span class="ver">2026-05-07</span>Initial: OAuth callback redirector, <code>/oauth/exchange</code> token swap, REST passthrough proxy with whitelist (orders, margins, GTT, portfolio, user, quotes).</li>
</ul>

<p class="footer">This page is served from <code>src/http.ts</code>. See <code>src/oauth.ts</code> and <code>src/kite-rest.ts</code>.</p>

</div>
</body>
</html>
`;
}
