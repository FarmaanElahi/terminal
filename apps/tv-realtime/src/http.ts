import {
  handleChartWidget,
  handleChartingLibProxy,
} from "./chart-widget/index";
import { handleMcp } from "./mcp";
import type { Config, WorkerEnv } from "./protocol";

/**
 * Thin HTTP router — translates public-facing URLs into internal DO RPC calls
 * and adds CORS. The DO itself reads requests at `/_/<op>`.
 */
export async function handleHttp(
  req: Request,
  env: WorkerEnv,
  cfg: Config,
): Promise<Response> {
  const url = new URL(req.url);
  const cors = corsHeaders(cfg);

  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        ...cors,
        "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type,Mcp-Session-Id",
        "Access-Control-Expose-Headers": "Mcp-Session-Id",
        "Access-Control-Max-Age": "86400",
      },
    });
  }

  if (url.pathname === "/mcp") {
    return handleMcp(req, env, cfg);
  }

  // Chart-widget hosting: serves the iframe HTML + bridge JS + custom
  // indicators registry, plus a CORS-enabled reverse proxy of the TV
  // charting-library CDN. Everything is on this origin so the chart
  // (which uses inline scripts and same-origin child iframes) can run
  // without the MV3 sandbox restrictions on the extension side.
  if (
    req.method === "GET" &&
    (url.pathname === "/widget" || url.pathname === "/widget.js")
  ) {
    return handleChartWidget(url, cors);
  }
  if (req.method === "GET" && url.pathname.startsWith("/cl/")) {
    return handleChartingLibProxy(url, cors);
  }

  const stub = env.TV_PROXY.get(env.TV_PROXY.idFromName("global"));
  const rpc = (path: string, init?: RequestInit) =>
    stub.fetch(`https://do/_/${path}`, init);

  const method = req.method.toUpperCase();
  const path = url.pathname;

  // Match `/chart/{id}/more` and `/chart/{id}` dynamically.
  const chartMoreMatch = path.match(/^\/chart\/([^/]+)\/more$/);
  const chartIdMatch = path.match(/^\/chart\/([^/]+)$/);

  let upstream: Response | null = null;

  if (path === "/health" && method === "GET") {
    upstream = await rpc("health");
  } else if (path === "/bars" && method === "GET") {
    upstream = await rpc(`bars?${url.searchParams.toString()}`);
  } else if (path === "/chart" && method === "POST") {
    upstream = await rpc("chart/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: await req.text(),
    });
  } else if (chartMoreMatch && method === "POST") {
    const body = await req.json().catch(() => ({}));
    upstream = await rpc("chart/more", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...(body as object), chart_id: chartMoreMatch[1] }),
    });
  } else if (chartIdMatch && method === "DELETE") {
    upstream = await rpc("chart/close", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chart_id: chartIdMatch[1] }),
    });
  } else if (path === "/search" && method === "GET") {
    const q = url.searchParams.get("q") ?? url.searchParams.get("query") ?? "";
    if (!q.trim()) {
      return new Response(JSON.stringify({ error: "missing q" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      });
    }
    const tv = await searchSymbols({
      q,
      type: url.searchParams.get("type"),
      exchange: url.searchParams.get("exchange"),
      limit: url.searchParams.get("limit"),
    });
    const headers = new Headers({ "Content-Type": "application/json" });
    for (const [k, v] of Object.entries(cors)) headers.set(k, v);
    return new Response(tv.body, { status: tv.status, headers });
  } else if (path === "/quote" && method === "GET") {
    upstream = await rpc(`quote?${url.searchParams.toString()}`);
  } else if (path === "/quotes" && method === "GET") {
    upstream = await rpc(`quotes?${url.searchParams.toString()}`);
  } else if (path === "/scan" && method === "POST") {
    const body = (await req.json().catch(() => ({}))) as Partial<ScanParams>;
    const tv = await scanSymbols(body);
    const headers = new Headers({ "Content-Type": "application/json" });
    for (const [k, v] of Object.entries(cors)) headers.set(k, v);
    return new Response(tv.body, { status: tv.status, headers });
  } else if (path === "/") {
    return new Response(indexHtml(), {
      headers: { "Content-Type": "text/html; charset=utf-8", ...cors },
    });
  } else {
    return new Response("not found", { status: 404, headers: cors });
  }

  // Pass DO response through with CORS added.
  const body = await upstream.text();
  const headers = new Headers(upstream.headers);
  for (const [k, v] of Object.entries(cors)) headers.set(k, v);
  return new Response(body, { status: upstream.status, headers });
}

export type SearchParams = {
  q: string;
  type?: string | null;
  exchange?: string | null;
  limit?: string | number | null;
};

export async function searchSymbols(
  params: SearchParams,
): Promise<{ status: number; body: string }> {
  const tvParams = new URLSearchParams({ text: params.q, lang: "en" });
  if (params.type) tvParams.set("type", String(params.type));
  if (params.exchange) tvParams.set("exchange", String(params.exchange));
  if (params.limit != null && params.limit !== "")
    tvParams.set("limit", String(params.limit));

  const tvResp = await fetch(
    `https://symbol-search.tradingview.com/symbol_search/v3/?${tvParams}`,
    {
      headers: {
        Accept: "application/json",
        Origin: "https://www.tradingview.com",
        Referer: "https://www.tradingview.com/",
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      },
    },
  );

  return { status: tvResp.status, body: await tvResp.text() };
}

export type ScanParams = {
  markets?: string[];
  exchanges?: string[];
  columns?: string[];
  sort_by?: string;
  sort_order?: "asc" | "desc";
  range?: [number, number];
  filter?: Array<{ left: string; operation: string; right: unknown }>;
  lang?: string;
};

const DEFAULT_SCAN_COLUMNS = [
  "name",
  "description",
  "logoid",
  "type",
  "typespecs",
  "close",
  "open",
  "high",
  "low",
  "volume",
  "market_cap_basic",
  "isin",
];

export async function scanSymbols(
  params: Partial<ScanParams>,
): Promise<{ status: number; body: string }> {
  const markets =
    Array.isArray(params.markets) && params.markets.length > 0
      ? params.markets.map(String)
      : ["america"];
  const columns =
    Array.isArray(params.columns) && params.columns.length > 0
      ? params.columns.map(String)
      : DEFAULT_SCAN_COLUMNS;
  const sortBy = params.sort_by ? String(params.sort_by) : "market_cap_basic";
  const sortOrder = params.sort_order === "asc" ? "asc" : "desc";
  const lang = params.lang ? String(params.lang) : "en";

  const filter: Array<{ left: string; operation: string; right: unknown }> = [
    { left: "is_primary", operation: "equal", right: true },
  ];
  if (Array.isArray(params.exchanges) && params.exchanges.length > 0) {
    filter.push({
      left: "exchange",
      operation: "in_range",
      right: params.exchanges.map(String),
    });
  }
  if (Array.isArray(params.filter)) {
    for (const f of params.filter) {
      if (f && typeof f === "object" && typeof f.left === "string" && f.left !== "is_primary") {
        filter.push(f);
      }
    }
  }

  const body: Record<string, unknown> = {
    columns,
    filter,
    ignore_unknown_fields: false,
    options: { lang },
    range: Array.isArray(params.range) && params.range.length === 2 ? params.range : [],
    sort: { sortBy, sortOrder },
    symbols: {},
    markets,
  };

  const tvResp = await fetch(
    "https://scanner.tradingview.com/global/scan?label-product=popup-screener-stock",
    {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "text/plain;charset=UTF-8",
        Origin: "https://www.tradingview.com",
        Referer: "https://www.tradingview.com/",
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      },
      body: JSON.stringify(body),
    },
  );

  return { status: tvResp.status, body: await tvResp.text() };
}

function corsHeaders(cfg: Config): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": cfg.corsAllowOrigin,
    Vary: "Origin",
  };
}

function indexHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>trading-ws-proxy — live docs</title>
<style>
  :root {
    --fg: #1a1a1a; --muted: #666; --bg: #fff; --panel: #f6f7f8; --border: #e3e5e8;
    --accent: #0b66c2; --method-get: #0a7f2e; --method-post: #9a5b00; --method-del: #b00020;
    --code: #f4f4f5;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --fg: #e8e8e8; --muted: #9aa0a6; --bg: #111214; --panel: #191b1f; --border: #2a2d32;
      --accent: #6ab0ff; --method-get: #6ad27a; --method-post: #e0a96d; --method-del: #ff6b6b;
      --code: #1d2024;
    }
  }
  * { box-sizing: border-box; }
  body { font: 14px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: var(--fg); background: var(--bg); margin: 0; padding: 0; }
  .wrap { max-width: 920px; margin: 0 auto; padding: 2rem 1.5rem 6rem; }
  h1 { font-size: 1.8rem; margin: 0 0 .25rem; }
  h2 { font-size: 1.25rem; margin: 2.5rem 0 .5rem; padding-bottom: .3rem; border-bottom: 1px solid var(--border); }
  h3 { font-size: 1rem; margin: 1.75rem 0 .5rem; }
  h4 { font-size: .9rem; margin: 1.25rem 0 .35rem; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
  p, li { color: var(--fg); }
  a { color: var(--accent); text-decoration: none; }
  a:hover { text-decoration: underline; }
  code, pre, kbd { font-family: ui-monospace, SF Mono, Menlo, Consolas, monospace; font-size: 12.5px; }
  code { background: var(--code); padding: 1px 5px; border-radius: 3px; }
  pre { background: var(--panel); padding: .9rem 1rem; border-radius: 6px; border: 1px solid var(--border); overflow-x: auto; line-height: 1.45; }
  pre code { background: transparent; padding: 0; }
  table { border-collapse: collapse; width: 100%; margin: .5rem 0 1rem; font-size: 13px; }
  th, td { text-align: left; padding: .4rem .6rem; border-bottom: 1px solid var(--border); vertical-align: top; }
  th { font-weight: 600; color: var(--muted); font-size: 12px; text-transform: uppercase; letter-spacing: .03em; }
  .sub { color: var(--muted); }
  .pill { display: inline-block; font-size: 11px; font-weight: 600; padding: 1px 7px; border-radius: 3px; letter-spacing: .04em; }
  .get { background: rgba(10,127,46,.12); color: var(--method-get); }
  .post { background: rgba(154,91,0,.14); color: var(--method-post); }
  .del { background: rgba(176,0,32,.12); color: var(--method-del); }
  .ws { background: rgba(11,102,194,.12); color: var(--accent); }
  .toc { background: var(--panel); border: 1px solid var(--border); border-radius: 6px; padding: .75rem 1rem; margin: 1rem 0 2rem; font-size: 13px; }
  .toc ul { margin: .25rem 0; padding-left: 1.25rem; }
  .toc li { margin: .1rem 0; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; }
  @media (max-width: 640px) { .grid { grid-template-columns: 1fr; } }
  details { margin: .5rem 0; }
  details summary { cursor: pointer; font-weight: 500; }
  .tag { display: inline-block; font-size: 11px; padding: 1px 6px; border: 1px solid var(--border); border-radius: 3px; color: var(--muted); margin-left: .3rem; }
  .changelog li { margin-bottom: .25rem; }
  .changelog .ver { font-family: ui-monospace, monospace; font-weight: 600; margin-right: .5rem; }
  hr { border: none; border-top: 1px solid var(--border); margin: 2rem 0; }
  .footer { color: var(--muted); font-size: 12px; margin-top: 3rem; }
</style>
</head>
<body>
<div class="wrap">

<h1>trading-ws-proxy</h1>
<p class="sub">TradingView proxy on Cloudflare Workers + Durable Objects. One upstream WebSocket, multiplexed across many clients, with ref-counted subscriptions. Exposes three parallel surfaces: <strong>WebSocket</strong>, <strong>HTTP</strong>, and <strong>MCP</strong>.</p>

<div class="toc">
  <strong>Contents</strong>
  <ul>
    <li><a href="#overview">Overview</a> · <a href="#symbols">Symbol format</a></li>
    <li><a href="#ws">WebSocket API</a> — subscribe, unsubscribe, create_chart, load_more_bars, close_chart, ping; server pushes bar_update for live bar changes</li>
    <li><a href="#http">HTTP API</a> — /search, /bars, /chart, /quote, /quotes, /scan, /widget, /widget.js, /cl/*, /health</li>
    <li><a href="#mcp">MCP server</a> — search_symbols, get_bars, get_quote, get_quotes, scan_symbols</li>
    <li><a href="#fields">Quote fields</a> · <a href="#bars-format">Bar format</a> · <a href="#errors">Errors</a></li>
    <li><a href="#config">Configuration</a> · <a href="#changelog">Changelog</a></li>
  </ul>
</div>

<h2 id="overview">Overview</h2>
<ul>
  <li><strong>Real-time quotes</strong> — subscribe over WS and receive live updates as prices change.</li>
  <li><strong>Historical bars</strong> — fetch OHLCV candles for any symbol/resolution; paginate further back with <code>load_more_bars</code>.</li>
  <li><strong>Symbol search</strong> — passthrough to TradingView's symbol search.</li>
  <li><strong>Multiplexed upstream</strong> — one TradingView WebSocket serves all connected clients; ref-counted subscriptions with a grace period prevent thrash on reconnects.</li>
  <li><strong>MCP server</strong> — read-only, one-shot tools exposed to LLM agents at <code>POST /mcp</code> (Streamable HTTP, stateless).</li>
</ul>

<h2 id="symbols">Symbol format</h2>
<p>Symbols follow <code>EXCHANGE:TICKER</code> as used by TradingView.</p>
<table>
  <thead><tr><th>Exchange</th><th>Example</th></tr></thead>
  <tbody>
    <tr><td>NSE (India)</td><td><code>NSE:RELIANCE</code>, <code>NSE:TCS</code>, <code>NSE:INFY</code></td></tr>
    <tr><td>BSE (India)</td><td><code>BSE:500325</code></td></tr>
    <tr><td>NASDAQ</td><td><code>NASDAQ:AAPL</code>, <code>NASDAQ:TSLA</code></td></tr>
    <tr><td>NYSE</td><td><code>NYSE:JPM</code></td></tr>
    <tr><td>Any other TV exchange</td><td><code>EXCHANGE:TICKER</code></td></tr>
  </tbody>
</table>

<h2 id="ws">WebSocket API <span class="tag">stateful · push</span></h2>
<p>Connect to <code><span class="pill ws">WS</span> /ws</code> (Upgrade: websocket). All messages are JSON, one per frame. Chart sessions and subscriptions auto-close on disconnect.</p>

<h3>Client → Server messages</h3>

<h4>subscribe</h4>
<pre><code>{ "type": "subscribe", "symbols": ["NSE:RELIANCE","NSE:TCS"], "fields": ["lp","lp_time","volume"] }</code></pre>
<p class="sub"><code>fields</code> optional — subset of quote fields (see <a href="#fields">Quote fields</a>). Omit to receive all default fields. Server replies with <code>subscribed</code> and begins streaming <code>quote</code> events; any cached quote is flushed immediately.</p>

<h4>unsubscribe</h4>
<pre><code>{ "type": "unsubscribe", "symbols": ["NSE:RELIANCE"] }</code></pre>

<h4>create_chart</h4>
<pre><code>{ "type": "create_chart", "req_id": "r1", "symbol": "NSE:RELIANCE", "resolution": "1D", "initial_count": 100 }</code></pre>
<table>
  <thead><tr><th>Field</th><th>Type</th><th>Req.</th><th>Notes</th></tr></thead>
  <tbody>
    <tr><td><code>req_id</code></td><td>string</td><td>Yes</td><td>Echoed back for correlation.</td></tr>
    <tr><td><code>symbol</code></td><td>string</td><td>Yes</td><td><code>EXCHANGE:TICKER</code>.</td></tr>
    <tr><td><code>resolution</code></td><td>string</td><td>Yes</td><td><code>1</code>, <code>5</code>, <code>15</code>, <code>30</code>, <code>60</code>, <code>1D</code>, <code>1W</code>, <code>1M</code>, …</td></tr>
    <tr><td><code>initial_count</code></td><td>number</td><td>No</td><td>Default <code>500</code>.</td></tr>
  </tbody>
</table>

<h4>load_more_bars</h4>
<pre><code>{ "type": "load_more_bars", "req_id": "r2", "chart_id": "ch_1", "count": 100 }</code></pre>
<p class="sub">Extends history further back. Returns only new bars — overlapping timestamps deduplicated.</p>

<h4>close_chart</h4>
<pre><code>{ "type": "close_chart", "chart_id": "ch_1" }</code></pre>

<h4>ping</h4>
<pre><code>{ "type": "ping" }</code></pre>

<h3>Server → Client messages</h3>

<h4>welcome</h4>
<pre><code>{ "type": "welcome", "client_id": "…", "default_fields": ["lp","lp_time","open_price", …] }</code></pre>

<h4>subscribed / unsubscribed</h4>
<pre><code>{ "type": "subscribed",   "symbols": [...] }
{ "type": "unsubscribed", "symbols": [...] }</code></pre>

<h4>quote</h4>
<pre><code>{ "type": "quote", "symbol": "NSE:RELIANCE", "data": { "lp": 1365.0, "lp_time": 1776421744, … } }</code></pre>

<h4>chart_created</h4>
<pre><code>{ "type": "chart_created", "req_id": "r1", "chart_id": "ch_1",
  "symbol": "NSE:RELIANCE", "resolution": "1D",
  "bars": [ [1776051900, 1321.2, 1327.6, 1310.0, 1315.1, 28753269], … ] }</code></pre>

<h4>more_bars</h4>
<pre><code>{ "type": "more_bars", "req_id": "r2", "chart_id": "ch_1", "bars": [...] }</code></pre>

<h4>bar_update</h4>
<pre><code>{ "type": "bar_update", "chart_id": "ch_1", "bar": [1776051900, 1321.2, 1327.6, 1310.0, 1315.1, 28753269] }</code></pre>
<p class="sub">Pushed whenever the current (forming) bar changes. Only sent to the WS client that owns the chart, and only after <code>chart_created</code> resolves. Bar format: <code>[timestamp, open, high, low, close, volume]</code>. Not sent for HTTP-owned charts.</p>

<h4>chart_closed / error / pong</h4>
<pre><code>{ "type": "chart_closed", "chart_id": "ch_1", "reason": "…" }
{ "type": "error", "req_id": "r1", "code": "symbol_error:invalid_symbol", "message": "…" }
{ "type": "pong" }</code></pre>

<details>
  <summary>Full end-to-end example</summary>
<pre><code>const ws = new WebSocket('wss://&lt;host&gt;/ws');
let chartId = null;

ws.onmessage = ({ data }) =&gt; {
  const msg = JSON.parse(data);
  switch (msg.type) {
    case 'welcome':
      ws.send(JSON.stringify({ type: 'subscribe', symbols: ['NSE:RELIANCE'], fields: ['lp','lp_time','ch','chp'] }));
      ws.send(JSON.stringify({ type: 'create_chart', req_id: 'init', symbol: 'NSE:RELIANCE', resolution: '1D', initial_count: 50 }));
      break;
    case 'quote':          console.log(msg.symbol, msg.data.lp); break;
    case 'chart_created':  chartId = msg.chart_id; break;
    case 'more_bars':      ws.send(JSON.stringify({ type: 'close_chart', chart_id: chartId })); break;
  }
};</code></pre>
</details>

<h2 id="http">HTTP API <span class="tag">one-shot · stateless</span></h2>

<h3><span class="pill get">GET</span> /search</h3>
<pre><code>/search?q=AAPL[&amp;type=stock][&amp;exchange=NASDAQ][&amp;limit=30]</code></pre>
<p class="sub">Passthrough to TradingView's symbol search. Returns raw TV response JSON.</p>

<h3><span class="pill get">GET</span> /bars</h3>
<pre><code>/bars?symbol=NSE:RELIANCE&amp;resolution=1D&amp;count=10</code></pre>
<table>
  <thead><tr><th>Param</th><th>Req.</th><th>Default</th><th>Notes</th></tr></thead>
  <tbody>
    <tr><td><code>symbol</code></td><td>Yes</td><td>—</td><td><code>EXCHANGE:TICKER</code>.</td></tr>
    <tr><td><code>resolution</code></td><td>No</td><td><code>1D</code></td><td>Any TV resolution.</td></tr>
    <tr><td><code>count</code></td><td>No</td><td><code>500</code></td><td>Number of bars.</td></tr>
  </tbody>
</table>
<pre><code>{ "symbol": "NSE:RELIANCE", "resolution": "1D",
  "bars": [[ts, o, h, l, c, v], …] }</code></pre>

<h3><span class="pill post">POST</span> /chart &nbsp; <span class="pill post">POST</span> /chart/{id}/more &nbsp; <span class="pill del">DELETE</span> /chart/{id}</h3>
<pre><code>POST   /chart              { "symbol": "NSE:RELIANCE", "resolution": "1D", "count": 10 }
       ↳ { "chart_id": "ch_1", "bars": [...] }
POST   /chart/ch_1/more    { "count": 10 }
       ↳ { "bars": [...] }   // only new, non-overlapping bars
DELETE /chart/ch_1</code></pre>
<p class="sub">Persistent chart session for paginated history from HTTP. Auto-closes after <code>HTTP_CHART_IDLE_TTL_MS</code> (default 3 min) of inactivity.</p>

<h3><span class="pill get">GET</span> /quote</h3>
<pre><code>/quote?symbol=NSE:RELIANCE</code></pre>
<p class="sub">Last known cached quote. Returns <code>404</code> if the symbol has not been subscribed since the server started.</p>

<h3><span class="pill get">GET</span> /quotes</h3>
<pre><code>/quotes?symbols=NSE:RELIANCE,NSE:TCS,NASDAQ:AAPL
↳ { "NSE:RELIANCE": { … }, "NSE:TCS": { … }, "NASDAQ:AAPL": null }</code></pre>
<p class="sub">Batch quotes. Uncached symbols are briefly subscribed and awaited for up to <code>HTTP_QUOTE_WAIT_MS</code> (default 5 s). Timed-out entries come back as <code>null</code>.</p>

<h3><span class="pill post">POST</span> /scan</h3>
<pre><code>POST /scan
{
  "markets": ["india", "america"],
  "exchanges": ["NSE","BSE","NASDAQ","NYSE"],
  "columns": ["name","description","close","volume","market_cap_basic","isin"],
  "sort_by": "market_cap_basic",
  "sort_order": "desc",
  "range": [0, 50]
}</code></pre>
<p class="sub">Proxies TradingView's screener at <code>scanner.tradingview.com/global/scan</code>. Response is the raw TV scanner JSON (<code>{ totalCount, data: [{ s, d: [...] }] }</code>). <code>is_primary=true</code> is always applied internally and cannot be overridden.</p>
<table>
  <thead><tr><th>Param</th><th>Req.</th><th>Default</th><th>Notes</th></tr></thead>
  <tbody>
    <tr><td><code>markets</code></td><td>No</td><td><code>["america"]</code></td><td>TV market scopes, e.g. <code>india</code>, <code>america</code>, <code>crypto</code>.</td></tr>
    <tr><td><code>exchanges</code></td><td>No</td><td>—</td><td>Optional exchange filter. Omit for no filter.</td></tr>
    <tr><td><code>columns</code></td><td>No</td><td><em>basic set</em></td><td>Any TradingView screener field name is allowed. See <a href="https://shner-elmo.github.io/TradingView-Screener/fields/stocks.html">field reference</a>.</td></tr>
    <tr><td><code>sort_by</code></td><td>No</td><td><code>market_cap_basic</code></td><td>Column to sort by.</td></tr>
    <tr><td><code>sort_order</code></td><td>No</td><td><code>desc</code></td><td><code>asc</code> or <code>desc</code>.</td></tr>
    <tr><td><code>range</code></td><td>No</td><td><code>[]</code></td><td>Pagination <code>[start, end]</code> (0-indexed, exclusive end).</td></tr>
    <tr><td><code>filter</code></td><td>No</td><td>—</td><td>Extra filters: <code>[{ left, operation, right }, …]</code>. <code>is_primary</code> entries are dropped.</td></tr>
    <tr><td><code>lang</code></td><td>No</td><td><code>en</code></td><td>Locale for descriptions.</td></tr>
  </tbody>
</table>

<h3><span class="pill get">GET</span> /widget</h3>
<p class="sub">Returns a small HTML page that hosts the proprietary TradingView Charting Library at this origin (so it can run with the same-origin guarantees the library needs — Chrome's MV3 sandbox CSP forbids <code>allow-same-origin</code>, which makes the library impossible to host inside an extension sandbox page). The page loads <code>/cl/charting_library.standalone.js</code> from the proxy (below), <code>/widget-indicators.js</code> for the in-house custom indicators (Smart Candle Classifier + RMV), and <code>/widget.js</code> for the postMessage bridge that proxies datafeed calls to the parent (the extension sidepanel).</p>
<p class="sub">The page is intended to be embedded as an iframe by the terminal Chrome extension. Frame-ancestors is restricted to <code>'self'</code> and <code>chrome-extension:</code>.</p>

<h3><span class="pill get">GET</span> /widget.js · /widget-indicators.js</h3>
<p class="sub">Companion JS bundles for <code>/widget</code>. <code>/widget.js</code> hosts the datafeed bridge, widget mount, and symbol/interval echo. <code>/widget-indicators.js</code> registers the in-house custom indicators on <code>window.__terminalCustomIndicators</code> for the chart's <code>custom_indicators_getter</code>.</p>

<h3><span class="pill get">GET</span> /cl/&lt;path&gt;</h3>
<p class="sub">Reverse-proxy to <code>https://trading-terminal.tradingview-widget.com/charting_library/&lt;path&gt;</code> (the TradingView <em>Trading Terminal</em> distribution — same widget API as the Charting Library plus multi-pane layouts, watchlist / details / news / DOM widgets, and broker hooks). The upstream CDN does not send CORS headers; we add <code>Access-Control-Allow-Origin: *</code>. Hashed chunk filenames (<code>&lt;id&gt;.&lt;20+ hex&gt;.&lt;ext&gt;</code>) are cached 24h immutable; the unhashed bootstrap entry (<code>charting_library.standalone.js</code>) caches 60s so re-deploys / CDN swaps propagate in minutes.</p>

<h3><span class="pill get">GET</span> /health</h3>
<pre><code>{ "upstream": "ready", "clients": 2, "subs": 3,
  "quote_sessions": [{ "id": "qs_1", "count": 3 }],
  "chart_sessions": 1, "cached_quotes": 3 }</code></pre>

<h2 id="mcp">MCP server <span class="tag">POST /mcp · Streamable HTTP · stateless</span></h2>
<p>Exposes read-only, one-shot capabilities as <a href="https://modelcontextprotocol.io">MCP</a> tools. Every request is a self-contained JSON-RPC 2.0 call — no <code>Mcp-Session-Id</code> required. Stateful flows (WS subscriptions, chart pagination) are intentionally <em>not</em> exposed.</p>

<table>
  <thead><tr><th>Tool</th><th>Input</th><th>Description</th></tr></thead>
  <tbody>
    <tr><td><code>search_symbols</code></td><td><code>{ q, type?, exchange?, limit? }</code></td><td>Search TV by free-text (company name or ticker).</td></tr>
    <tr><td><code>get_bars</code></td><td><code>{ symbol, resolution?, count? }</code></td><td>Historical OHLCV bars (one-shot).</td></tr>
    <tr><td><code>get_quote</code></td><td><code>{ symbol }</code></td><td>Last cached quote for a single symbol.</td></tr>
    <tr><td><code>get_quotes</code></td><td><code>{ symbols: string[] }</code></td><td>Batch quotes — briefly subscribes for uncached symbols (~5 s wait).</td></tr>
    <tr><td><code>scan_symbols</code></td><td><code>{ markets?, exchanges?, columns?, sort_by?, sort_order?, range?, filter?, lang? }</code></td><td>Run TradingView screener. Any field name allowed in <code>columns</code>/<code>sort_by</code>; <code>is_primary=true</code> applied internally.</td></tr>
  </tbody>
</table>

<h4>Claude Code</h4>
<pre><code>claude mcp add --transport http tradingview https://&lt;host&gt;/mcp</code></pre>

<h4>Claude Desktop (<code>claude_desktop_config.json</code>)</h4>
<pre><code>{ "mcpServers": { "tradingview": {
  "command": "npx", "args": ["-y", "mcp-remote", "https://&lt;host&gt;/mcp"]
} } }</code></pre>

<h4>Sanity-check</h4>
<pre><code>curl -s -X POST https://&lt;host&gt;/mcp -H 'Content-Type: application/json' \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | jq</code></pre>

<h2 id="fields">Quote fields</h2>
<p>The default field set returned in <code>quote</code> events (also echoed in <code>welcome.default_fields</code>). Override with <code>DEFAULT_QUOTE_FIELDS</code> env var; clients can request a subset via <code>subscribe.fields</code>.</p>
<div class="grid">
<table>
  <thead><tr><th>Field</th><th>Meaning</th></tr></thead>
  <tbody>
    <tr><td><code>lp</code></td><td>Last price</td></tr>
    <tr><td><code>lp_time</code></td><td>Last price timestamp (Unix s)</td></tr>
    <tr><td><code>open_price</code></td><td>Day open</td></tr>
    <tr><td><code>high_price</code></td><td>Day high</td></tr>
    <tr><td><code>low_price</code></td><td>Day low</td></tr>
    <tr><td><code>volume</code></td><td>Day volume</td></tr>
    <tr><td><code>regular_close</code></td><td>Previous regular close</td></tr>
    <tr><td><code>regular_close_time</code></td><td>Previous close timestamp</td></tr>
  </tbody>
</table>
<table>
  <thead><tr><th>Field</th><th>Meaning</th></tr></thead>
  <tbody>
    <tr><td><code>ch</code></td><td>Change (absolute)</td></tr>
    <tr><td><code>chp</code></td><td>Change (percent)</td></tr>
    <tr><td><code>short_name</code></td><td>Ticker short name</td></tr>
    <tr><td><code>description</code></td><td>Full instrument name</td></tr>
    <tr><td><code>type</code></td><td>Instrument type (<code>stock</code>, …)</td></tr>
    <tr><td><code>exchange</code></td><td>Exchange code</td></tr>
    <tr><td><code>currency_code</code></td><td>Quote currency</td></tr>
  </tbody>
</table>
</div>

<h2 id="bars-format">Bar format</h2>
<pre><code>[ timestamp_seconds, open, high, low, close, volume ]</code></pre>

<h2 id="errors">Errors</h2>
<p>WebSocket errors arrive as <code>{ type: "error", req_id?, code, message }</code>. HTTP errors return JSON <code>{ "error": "…" }</code> with a non-2xx status. Common codes:</p>
<table>
  <thead><tr><th>Code / Status</th><th>Meaning</th></tr></thead>
  <tbody>
    <tr><td><code>symbol_error:*</code></td><td>Upstream couldn't resolve the symbol.</td></tr>
    <tr><td><code>series_error</code></td><td>Bar series failed upstream.</td></tr>
    <tr><td><code>400 missing q</code></td><td><code>/search</code> called without a query.</td></tr>
    <tr><td><code>404</code></td><td>Unknown route, or <code>/quote</code> for a symbol that's never been subscribed.</td></tr>
  </tbody>
</table>

<h2 id="config">Configuration</h2>
<p>Behavior is controlled by env vars (set in <code>wrangler.toml</code> <code>[vars]</code> or via <code>wrangler secret put</code>).</p>
<table>
  <thead><tr><th>Variable</th><th>Default</th><th>Description</th></tr></thead>
  <tbody>
    <tr><td><code>QUOTE_SESSION_MAX_SYMBOLS</code></td><td><code>300</code></td><td>Max tickers per upstream session.</td></tr>
    <tr><td><code>UNSUBSCRIBE_GRACE_MS</code></td><td><code>30000</code></td><td>Grace period before releasing an upstream subscription after the last client leaves.</td></tr>
    <tr><td><code>DEFAULT_QUOTE_FIELDS</code></td><td><em>(all)</em></td><td>Comma-separated fields fetched from upstream.</td></tr>
    <tr><td><code>UPSTREAM_TIMEZONE</code></td><td><code>Asia/Kolkata</code></td><td>Timezone for bar timestamps.</td></tr>
    <tr><td><code>RECONNECT_MIN_MS</code> / <code>_MAX_MS</code></td><td><code>500</code> / <code>10000</code></td><td>Upstream reconnect backoff bounds.</td></tr>
    <tr><td><code>HTTP_CHART_IDLE_TTL_MS</code></td><td><code>180000</code></td><td>Idle TTL for HTTP-owned chart sessions.</td></tr>
    <tr><td><code>HTTP_QUOTE_WAIT_MS</code></td><td><code>5000</code></td><td>How long <code>/quotes</code> waits for an uncached symbol.</td></tr>
    <tr><td><code>UPSTREAM_READY_TIMEOUT_MS</code></td><td><code>10000</code></td><td>How long request handlers wait for the upstream WebSocket to finish handshaking before erroring.</td></tr>
    <tr><td><code>CORS_ALLOW_ORIGIN</code></td><td><code>*</code></td><td>Value for <code>Access-Control-Allow-Origin</code>.</td></tr>
  </tbody>
</table>

<h2 id="changelog">Changelog</h2>
<ul class="changelog">
  <li><span class="ver">2026-05-09</span>Switched <code>/cl/&lt;path&gt;</code> upstream from the TradingView Charting Library CDN to the Trading Terminal CDN — same widget API, plus multi-pane layouts, watchlist / details / news / DOM widgets, and <code>broker_factory</code> hooks for inline trading. Cache TTL on the unhashed bootstrap shortened to 60s (chunks remain 24h immutable) so future upstream changes propagate quickly.</li>
  <li><span class="ver">2026-05-08</span>Added the chart-widget host: <code>GET /widget</code> serves the iframe HTML, <code>GET /widget.js</code> + <code>/widget-indicators.js</code> serve the postMessage bridge and in-house custom indicators, and <code>GET /cl/&lt;path&gt;</code> reverse-proxies the TradingView Charting Library CDN with CORS. Hosts the chart at a real same-origin so the extension can iframe it instead of running TradingView inside an MV3 sandbox page (which forbids <code>allow-same-origin</code>).</li>
  <li><span class="ver">2026-05-08</span>Added <code>isin</code> to <code>POST /scan</code> default columns. Lets clients map TradingView symbols to Upstox V3 instrument keys (<code>NSE_EQ|&lt;ISIN&gt;</code>) without an extra round-trip.</li>
  <li><span class="ver">2026-04-28</span>WS chart sessions now push <code>bar_update</code> messages in real time as the current forming bar changes (<code>du</code> frames from TradingView upstream).</li>
  <li><span class="ver">2026-04-25</span>Added <code>POST /scan</code> HTTP endpoint and <code>scan_symbols</code> MCP tool — proxies TradingView's screener with configurable markets, exchanges, columns, sort, and pagination. <code>is_primary=true</code> is always applied internally.</li>
  <li><span class="ver">2026-04-23</span>HTTP and MCP handlers now await the upstream WebSocket handshake (up to <code>UPSTREAM_READY_TIMEOUT_MS</code>, default 10 s) before starting chart/quote RPCs — fixes cold-start <code>upstream_not_ready</code> errors on <code>/bars</code>, <code>/chart</code>, and <code>/quotes</code>.</li>
  <li><span class="ver">2026-04-23</span>Home page rewritten as a live, single-page reference covering WS, HTTP, MCP, quote fields, config, and changelog.</li>
  <li><span class="ver">2026-04-23</span>MCP protocol version now negotiates against the client's requested version (supported: <code>2024-11-05</code>, <code>2025-03-26</code>, <code>2025-06-18</code>).</li>
  <li><span class="ver">2026-04-23</span>Added MCP server at <code>POST /mcp</code> with tools: <code>search_symbols</code>, <code>get_bars</code>, <code>get_quote</code>, <code>get_quotes</code>.</li>
  <li><span class="ver">2026-04-17</span>Initial: TradingView WebSocket proxy with multiplexed upstream, quote streaming, and paginated bars.</li>
</ul>

<hr>
<p class="footer">This page is served from <code>src/http.ts</code> and is the canonical live doc. See also <a href="https://github.com/">README</a> · <code>src/protocol.ts</code> for wire types · <code>src/mcp.ts</code> for the MCP tool registry.</p>

</div>
</body>
</html>
`;
}
