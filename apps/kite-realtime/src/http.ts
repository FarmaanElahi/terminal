/**
 * HTTP router for kite-realtime — postback receiver only.
 *
 * Chrome extensions can hit `api.kite.trade` directly (CORS bypass via
 * host_permissions) and OAuth uses `chrome.identity.launchWebAuthFlow`
 * with chromiumapp.org redirects, so the worker is no longer in the
 * REST or token-exchange path. The only thing it still does is host
 * the public postback URL Kite needs for order events.
 */

import type { Config, WorkerEnv } from "./protocol";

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
        "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "86400",
      },
    });
  }

  const method = req.method.toUpperCase();
  const path = url.pathname;

  if (path === "/" && method === "GET") {
    return new Response(indexHtml(), {
      headers: { "Content-Type": "text/html; charset=utf-8", ...cors },
    });
  }
  if (path === "/health" && method === "GET") {
    return jsonResp({ ok: true, ts: Date.now() }, 200, cors);
  }

  // Single public URL Kite POSTs to. The body's `user_id` field decides
  // which connected WS clients receive the fan-out. Forwarded to the
  // singleton KitePostbackDO via DO RPC.
  if (path === "/postback" && method === "POST") {
    return handlePostback(req, env, cors);
  }

  return new Response("not found", { status: 404, headers: cors });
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
  .pill{display:inline-block;font-size:11px;font-weight:600;padding:1px 7px;border-radius:3px;letter-spacing:.04em}
  .post{background:rgba(154,91,0,.14);color:#9a5b00}
  .get{background:rgba(10,127,46,.12);color:#0a7f2e}
  .ws{background:rgba(11,102,194,.12);color:var(--accent)}
  .changelog li{margin-bottom:.25rem}
  .changelog .ver{font-family:ui-monospace,monospace;font-weight:600;margin-right:.5rem}
  .footer{color:var(--muted);font-size:12px;margin-top:3rem}
  .sub{color:var(--muted)}
</style>
</head>
<body>
<div class="wrap">

<h1>kite-realtime</h1>
<p class="sub">Stateless Cloudflare Worker for Kite Connect v3. The extension talks to <code>api.kite.trade</code> directly (CORS bypassed via <code>host_permissions</code>); this worker only relays Kite's order postbacks down to connected extension service workers.</p>

<h2>Endpoints</h2>

<h3><span class="pill post">POST</span> /postback</h3>
<p class="sub">Registered as the postback URL on each Kite Connect app. Body is Kite's standard JSON payload; the <code>user_id</code> field decides which extension WS clients receive the event.</p>
<pre><code>POST /postback
{ "user_id": "AB1234", "order_id": "&hellip;", "status": "COMPLETE", &hellip; }
&rarr; { "ok": true, "delivered": &lt;n&gt; }</code></pre>

<h3><span class="pill ws">WSS</span> /ws/orders</h3>
<p class="sub">Extension service workers connect here, send <code>{type:"auth", api_key, access_token}</code> as the first frame, and receive <code>{type:"order_update", order:{&hellip;}}</code> for every postback whose <code>user_id</code> matches the authed user. The worker authenticates by calling Kite's <code>/user/profile</code> with the supplied credentials.</p>

<h3><span class="pill get">GET</span> /health</h3>
<pre><code>{ "ok": true, "ts": 1778157200000 }</code></pre>

<h2>Configuration</h2>
<p>Env vars (set in <code>wrangler.toml</code> [vars]):</p>
<ul>
  <li><code>KITE_REST_BASE</code> &mdash; default <code>https://api.kite.trade</code></li>
  <li><code>KITE_API_VERSION</code> &mdash; default <code>3</code></li>
  <li><code>CORS_ALLOW_ORIGIN_PATTERNS</code> &mdash; default <code>chrome-extension://*,http://localhost:*,http://127.0.0.1:*</code></li>
</ul>

<h2>Changelog</h2>
<ul class="changelog">
  <li><span class="ver">2026-05-08</span>Removed <code>/api/*</code> REST proxy and <code>/oauth/*</code> routes. The Chrome extension now calls Kite directly via <code>host_permissions</code>; the worker only fan-outs postback events.</li>
  <li><span class="ver">2026-05-08</span>Added postback fan-out: <code>POST /postback</code> + <code>WSS /ws/orders</code> (auth via first message, close 4xxx for permanent / 1013 for transient).</li>
  <li><span class="ver">2026-05-07</span>Initial: OAuth callback redirector, <code>/oauth/exchange</code> token swap, REST passthrough proxy with whitelist.</li>
</ul>

<p class="footer">This page is served from <code>src/http.ts</code>.</p>

</div>
</body>
</html>
`;
}
