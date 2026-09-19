/**
 * Market Data Worker.
 *
 * Responsibilities:
 *   1. GET /symbols: Serves the rich symbol catalog with ETag conditional loading.
 *   2. GET /cl/*: Reverse proxies to TradingView Charting Library CDN with CORS.
 */

import symbolsCatalog from "./symbols.json";
export { ChartHubDO } from "./durable-objects/chart-hub-do";

const UPSTREAM_CL_BASE =
  "https://charting-library.tradingview-widget.com/charting_library/";

// Strip provider mappings for client-facing /symbols (opaque backend routing)
const CLIENT_SYMBOLS_JSON = JSON.stringify({
  exchanges: symbolsCatalog.exchanges,
  symbols: (symbolsCatalog.symbols || []).map((item: any) => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { providers, ...clientFields } = item;
    return clientFields;
  }),
});

// Simple deterministic hash for ETag
function generateETag(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
  }
  return `W/"${Math.abs(hash).toString(16)}-${str.length}"`;
}

const SYMBOLS_ETAG = generateETag(CLIENT_SYMBOLS_JSON);

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Max-Age": "86400",
};

function withCors(headers: HeadersInit = {}): Headers {
  const h = new Headers(headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) {
    h.set(k, v);
  }
  return h;
}

export interface Env {
  ASSETS?: Fetcher;
  CHART_HUB: DurableObjectNamespace;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Universal preflight
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: withCors() });
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405, headers: withCors() });
    }

    // ── Route 0: /ws WebSocket to ChartHub Durable Object ──
    if (url.pathname === "/ws" || request.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      const id = env.CHART_HUB.idFromName("global_hub");
      const stub = env.CHART_HUB.get(id);
      return stub.fetch(request);
    }

    // ── Route 1: /symbols (or /api/symbols) ──
    if (url.pathname === "/symbols" || url.pathname === "/api/symbols") {
      const ifNoneMatch = request.headers.get("If-None-Match");
      if (ifNoneMatch === SYMBOLS_ETAG) {
        return new Response(null, {
          status: 304,
          headers: withCors({
            ETag: SYMBOLS_ETAG,
            "Cache-Control": "public, max-age=300",
          }),
        });
      }

      return new Response(request.method === "HEAD" ? null : CLIENT_SYMBOLS_JSON, {
        status: 200,
        headers: withCors({
          "Content-Type": "application/json; charset=utf-8",
          ETag: SYMBOLS_ETAG,
          "Cache-Control": "public, max-age=300",
        }),
      });
    }

    // ── Route 1.5: /logo/* reverse proxy to TradingView S3 Logos ──
    if (url.pathname.startsWith("/logo/")) {
      let logoSlug = url.pathname.slice("/logo/".length);
      if (!logoSlug.endsWith(".svg")) {
        logoSlug += ".svg";
      }
      const upstreamUrl = `https://s3-symbol-logo.tradingview.com/${logoSlug}`;
      try {
        const upstream = await fetch(upstreamUrl);
        if (upstream.ok) {
          const headers = withCors({
            "Content-Type": "image/svg+xml",
            "Cache-Control": "public, max-age=604800, immutable",
          });
          return new Response(upstream.body, { status: 200, headers });
        }
        return new Response("Logo not found", { status: 404, headers: withCors() });
      } catch (err) {
        return new Response("Logo fetch error", { status: 502, headers: withCors() });
      }
    }

    // ── Route 2: /cl/* reverse proxy to TradingView CDN ──
    if (url.pathname.startsWith("/cl/")) {
      const rest = url.pathname.slice("/cl/".length);
      const targetUrl = UPSTREAM_CL_BASE + rest + url.search;

      try {
        const upstream = await fetch(targetUrl, {
          headers: {
            // Drop client origin to ensure upstream CDN serves the asset cleanly
            Accept: request.headers.get("Accept") || "*/*",
          },
        });

        const headers = withCors({
          "Content-Type":
            upstream.headers.get("Content-Type") || "application/javascript",
          "Cache-Control": "public, max-age=86400, immutable",
        });

        return new Response(upstream.body, {
          status: upstream.status,
          headers,
        });
      } catch (err) {
        return new Response(`Proxy error: ${String(err)}`, {
          status: 502,
          headers: withCors({ "Content-Type": "text/plain" }),
        });
      }
    }

    // ── Route 3: /upstox/* reverse proxy to Upstox API with Edge Caching & CORS ──
    if (url.pathname.startsWith("/upstox/")) {
      const rest = url.pathname.slice("/upstox/".length);
      const targetUrl = "https://api.upstox.com/v3/" + rest + url.search;

      try {
        const upstream = await fetch(targetUrl, {
          headers: {
            Accept: "application/json",
          },
        });

        const isHistorical =
          targetUrl.includes("/historical-candle/") &&
          !targetUrl.includes("/intraday/");
        const cacheControl = isHistorical
          ? "public, max-age=86400, s-maxage=86400"
          : "public, max-age=15, s-maxage=15";

        const headers = withCors({
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": cacheControl,
        });

        return new Response(upstream.body, {
          status: upstream.status,
          headers,
        });
      } catch (err) {
        return new Response(
          JSON.stringify({ status: "error", message: String(err) }),
          {
            status: 502,
            headers: withCors({ "Content-Type": "application/json" }),
          },
        );
      }
    }

    // ── Route 4: Fall back to static assets (index.html, chart.html, assets/...) ──
    if (env.ASSETS) {
      const assetResp = await env.ASSETS.fetch(request);
      if (assetResp.status !== 404) {
        return assetResp;
      }
    }

    return new Response("Not found", { status: 404, headers: withCors() });
  },
};
