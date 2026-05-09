/**
 * Chart-widget hosting on the worker.
 *
 *   GET /widget         → small HTML shell that loads the (proxied)
 *                         TradingView Charting Library and the
 *                         postMessage bridge below.
 *   GET /widget.js      → the bridge JS (datafeed proxy + widget
 *                         mount + symbol/interval echo).
 *   GET /cl/<rest>      → reverse proxy to
 *                         `https://charting-library.tradingview-widget.com/charting_library/<rest>`
 *                         with `Access-Control-Allow-Origin: *`
 *                         added (the upstream CDN does not send CORS,
 *                         so direct cross-origin imports from the
 *                         chart page would fail).
 *
 * The page exists here because MV3 sandbox pages can't run TradingView:
 * the library needs same-origin child iframes, but Chrome forbids
 * `allow-same-origin` in extension sandbox CSPs. Hosting it on a real
 * HTTPS origin sidesteps both constraints.
 *
 * `/widget.js` is the concatenation of `custom-indicators.txt`
 * (Smart Candle Classifier + RMV registered onto
 * `window.__terminalCustomIndicators`) followed by `bridge.txt` (the
 * datafeed proxy + widget mount). They're kept as separate source
 * files for readability and joined at serve time so the chart page
 * needs only one `<script src="/widget.js">` tag.
 */

import bridgeJs from "./bridge.txt";
import brokerJs from "./broker.txt";
import customIndicatorsJs from "./custom-indicators.txt";

// Order matters: broker.txt registers `window.makeKiteBroker`, which
// bridge.txt then uses inside its `broker_factory`. The custom
// indicators file is order-independent (it only registers via
// `window.__terminalCustomIndicators`).
const WIDGET_JS =
  customIndicatorsJs + "\n" + brokerJs + "\n" + bridgeJs;

// We host the Trading Terminal flavour, not the plain Charting Library:
// same `new TradingView.widget(...)` constructor + everything CL has,
// plus multi-pane layouts, watchlist / details / news / DOM widgets,
// and broker hooks for inline order placement (`broker_factory` /
// `broker_config`). The two distributions live at sibling CDNs that
// share the `/charting_library/<file>` URL shape; the runtime / library
// chunk hashes differ, but everything else proxies the same way.
const UPSTREAM_BASE =
  "https://trading-terminal.tradingview-widget.com/charting_library/";

// Cache-busting tag baked into the `<script src>` URL of the widget
// HTML. Bump this whenever `UPSTREAM_BASE` changes — different `v`
// means a different URL, which forces every browser (even one that
// cached the previous bootstrap as `immutable`) to fetch the new
// entry on next page load.
const LIBRARY_VERSION = "tt-1";

const HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Chart</title>
    <style>
      html, body { margin:0; padding:0; height:100%; background:#0a0a0a; color:#cbd5f5; font-family:ui-sans-serif,system-ui,sans-serif; }
      body { display:flex; flex-direction:column; height:100vh; }
      #chart { flex:1; min-height:0; }
      #status { position:fixed; inset:0; display:none; align-items:center; justify-content:center; font-size:12px; color:#94a3b8; }
      #status[data-visible="true"] { display:flex; }
    </style>
    <script src="/cl/charting_library.standalone.js?v=${LIBRARY_VERSION}"></script>
  </head>
  <body>
    <div id="chart"></div>
    <div id="status">Loading…</div>
    <script src="/widget.js"></script>
  </body>
</html>`;

function withCors(headers: Record<string, string>, cors: Record<string, string>): Headers {
  const h = new Headers(headers);
  for (const [k, v] of Object.entries(cors)) h.set(k, v);
  return h;
}

export function handleChartWidget(
  url: URL,
  cors: Record<string, string>,
): Response {
  if (url.pathname === "/widget") {
    return new Response(HTML, {
      headers: withCors(
        {
          "Content-Type": "text/html; charset=utf-8",
          // Short TTL so a `LIBRARY_VERSION` bump (or any other HTML
          // change) propagates to clients within a minute.
          "Cache-Control": "public, max-age=60",
          // Lock down framing — the extension sidepanel is the only
          // expected embedder. (Chrome enforces this via CSP frame-src
          // on the parent side too.)
          "Content-Security-Policy":
            "default-src 'self' blob: data: https:; " +
            "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; " +
            "style-src 'self' 'unsafe-inline'; " +
            "img-src 'self' data: blob: https:; " +
            "connect-src 'self' https: wss: data: blob:; " +
            "font-src 'self' data:; " +
            "frame-src 'self' blob: data:; " +
            "frame-ancestors 'self' chrome-extension:;",
        },
        cors,
      ),
    });
  }

  if (url.pathname === "/widget.js") {
    return new Response(WIDGET_JS, {
      headers: withCors(
        {
          "Content-Type": "application/javascript; charset=utf-8",
          // Match /widget HTML's TTL so a bridge change propagates to
          // clients within a minute alongside any HTML changes.
          "Cache-Control": "public, max-age=60",
        },
        cors,
      ),
    });
  }

  return new Response("not found", { status: 404 });
}

/**
 * Reverse-proxy `/cl/<rest>` to the public TradingView demo CDN, adding
 * permissive CORS so the chart iframe (and any subsequent dynamic
 * `import()` chunks it issues) can pull files cross-origin.
 *
 * The upstream serves all chart-library files. We pass the request
 * through verbatim — no rewrites — and forward Content-Type plus a
 * generous browser cache. Failures are surfaced as-is so the chart
 * shows a clear error instead of hanging.
 */
export async function handleChartingLibProxy(
  url: URL,
  cors: Record<string, string>,
): Promise<Response> {
  const rest = url.pathname.replace(/^\/cl\//, "");
  if (rest === "" || rest.includes("..")) {
    return new Response("invalid path", { status: 400 });
  }
  // Hashed chunk filenames (`<id>.<20+ hex>.<ext>`) are content-
  // immutable and safe to cache forever. The unhashed entry file
  // (`charting_library.standalone.js`) is the bootstrap that points at
  // those hashes, so a short TTL there is what lets a CDN swap (or
  // upstream re-build) propagate to clients within minutes instead of
  // a day.
  const isHashed = /\.[0-9a-f]{16,}\./.test(rest);
  const edgeTtl = isHashed ? 86400 : 60;

  const upstreamUrl = UPSTREAM_BASE + rest;
  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl, {
      cf: {
        cacheTtl: edgeTtl,
        cacheEverything: true,
      } as RequestInitCfProperties,
    });
  } catch (err) {
    return new Response(
      `upstream fetch failed: ${err instanceof Error ? err.message : String(err)}`,
      { status: 502 },
    );
  }
  const headers = new Headers();
  const passThrough = ["content-type", "content-length", "etag", "last-modified"];
  for (const k of passThrough) {
    const v = upstream.headers.get(k);
    if (v !== null) headers.set(k, v);
  }
  headers.set(
    "Cache-Control",
    isHashed ? "public, max-age=86400, immutable" : "public, max-age=60",
  );
  for (const [k, v] of Object.entries(cors)) headers.set(k, v);
  return new Response(upstream.body, { status: upstream.status, headers });
}
