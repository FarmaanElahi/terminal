/**
 * Market Data Worker.
 *
 * Responsibilities:
 *   1. GET /symbols: Serves the rich symbol catalog with ETag conditional loading.
 *   2. GET /cl/*: Reverse proxies to TradingView Charting Library CDN with CORS.
 */

import { harvestAllSymbols } from "./scanner/tv-scanner";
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
  "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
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

export interface SecretStoreSecret {
  get(): Promise<string>;
}

export interface Env {
  ASSETS?: Fetcher;
  CHART_HUB: DurableObjectNamespace;
  SYMBOLS_BUCKET?: R2Bucket;
  UPSTOX_SECRET?: SecretStoreSecret;
  upstock_read_token?: string;
  UPSTOX_READ_TOKEN?: string;
  TICK_THROTTLE_MS?: string | number;
}

export async function resolveUpstoxToken(env: Env): Promise<string | null> {
  if (!env) return null;

  if (env.UPSTOX_SECRET && typeof env.UPSTOX_SECRET.get === "function") {
    try {
      const val = await env.UPSTOX_SECRET.get();
      if (typeof val === "string" && val.trim().length > 0) {
        return val.trim();
      }
    } catch (err) {
      console.warn("[resolveUpstoxToken] UPSTOX_SECRET.get() error:", err);
    }
  }

  if (typeof env.upstock_read_token === "string" && env.upstock_read_token.trim().length > 0) {
    return env.upstock_read_token.trim();
  }

  if (typeof env.UPSTOX_READ_TOKEN === "string" && env.UPSTOX_READ_TOKEN.trim().length > 0) {
    return env.UPSTOX_READ_TOKEN.trim();
  }

  return null;
}

interface CachedSymbols {
  json: string;
  etag: string;
  loadedAt: number;
}

let isolateSymbolsCache: CachedSymbols | null = null;

export async function syncSymbolsToR2(
  env: Env,
): Promise<{ count: number; etag: string }> {
  if (!env.SYMBOLS_BUCKET) {
    throw new Error("SYMBOLS_BUCKET binding is missing");
  }

  const { backendCatalog, clientCatalog, compactLookup } =
    await harvestAllSymbols();
  const clientJson = JSON.stringify(clientCatalog);
  const clientEtag = generateETag(clientJson);

  // 1. Write client catalog
  await env.SYMBOLS_BUCKET.put("symbols.json", clientJson, {
    httpMetadata: {
      contentType: "application/json",
      cacheControl: "public, max-age=300",
    },
  });

  // 2. Write backend catalog (with providers)
  await env.SYMBOLS_BUCKET.put(
    "symbols-backend.json",
    JSON.stringify(backendCatalog),
    {
      httpMetadata: { contentType: "application/json" },
    },
  );

  // 3. Write compact lookup for Durable Object fast O(1) in-memory routing
  await env.SYMBOLS_BUCKET.put(
    "symbols-compact.json",
    JSON.stringify(compactLookup),
    {
      httpMetadata: { contentType: "application/json" },
    },
  );

  // 4. Update worker isolate cache
  isolateSymbolsCache = {
    json: clientJson,
    etag: clientEtag,
    loadedAt: Date.now(),
  };

  // 5. Notify ChartHubDO to reload compact symbols
  try {
    const hubId = env.CHART_HUB.idFromName("global_hub");
    const stub = env.CHART_HUB.get(hubId);
    await stub.fetch(new Request("https://internal/internal/reload-symbols"));
  } catch (err) {
    console.warn("[syncSymbolsToR2] notify ChartHubDO failed:", err);
  }

  return { count: clientCatalog.symbols.length, etag: clientEtag };
}

export default {
  async scheduled(
    _event: ScheduledEvent,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(syncSymbolsToR2(env));
  },

  async fetch(
    request: Request,
    env: Env,
    _ctx: ExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);

    // Universal preflight
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: withCors() });
    }

    // ── Route -1: /api/symbols/sync (Manual sync trigger) ──
    if (
      (url.pathname === "/api/symbols/sync" ||
        url.pathname === "/symbols/sync") &&
      (request.method === "POST" || request.method === "GET")
    ) {
      try {
        const res = await syncSymbolsToR2(env);
        return new Response(
          JSON.stringify({ success: true, count: res.count, etag: res.etag }),
          {
            status: 200,
            headers: withCors({ "Content-Type": "application/json" }),
          },
        );
      } catch (err) {
        return new Response(
          JSON.stringify({ success: false, error: String(err) }),
          {
            status: 500,
            headers: withCors({ "Content-Type": "application/json" }),
          },
        );
      }
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", {
        status: 405,
        headers: withCors(),
      });
    }

    // ── Route 0: /ws WebSocket to ChartHub Durable Object ──
    if (
      url.pathname === "/ws" ||
      request.headers.get("Upgrade")?.toLowerCase() === "websocket"
    ) {
      const token = await resolveUpstoxToken(env);
      const id = env.CHART_HUB.idFromName("global_hub");
      const stub = env.CHART_HUB.get(id);

      if (token) {
        const headers = new Headers(request.headers);
        headers.set("x-upstox-token", token);
        const wsUrl = new URL(request.url);
        wsUrl.searchParams.set("upstox_token", token);
        const reqWithToken = new Request(wsUrl.toString(), {
          method: request.method,
          headers,
          body: request.body,
        });
        return stub.fetch(reqWithToken);
      }

      return stub.fetch(request);
    }

    // ── Route 1: /symbols (or /api/symbols) ──
    if (url.pathname === "/symbols" || url.pathname === "/api/symbols") {
      // 1. Check isolate memory cache (refresh every 60s)
      const now = Date.now();
      if (!isolateSymbolsCache || now - isolateSymbolsCache.loadedAt > 60000) {
        if (env.SYMBOLS_BUCKET) {
          try {
            const obj = await env.SYMBOLS_BUCKET.get("symbols.json");
            if (obj) {
              const text = await obj.text();
              const etag = obj.httpEtag || generateETag(text);
              isolateSymbolsCache = { json: text, etag, loadedAt: now };
            }
          } catch (err) {
            console.warn(
              "[symbols] failed to read symbols.json from R2:",
              err,
            );
          }
        }
      }

      const activeJson = isolateSymbolsCache
        ? isolateSymbolsCache.json
        : CLIENT_SYMBOLS_JSON;
      const activeEtag = isolateSymbolsCache
        ? isolateSymbolsCache.etag
        : SYMBOLS_ETAG;

      const ifNoneMatch = request.headers.get("If-None-Match");
      if (ifNoneMatch === activeEtag) {
        return new Response(null, {
          status: 304,
          headers: withCors({
            ETag: activeEtag,
            "Cache-Control": "public, max-age=300",
          }),
        });
      }

      return new Response(request.method === "HEAD" ? null : activeJson, {
        status: 200,
        headers: withCors({
          "Content-Type": "application/json; charset=utf-8",
          ETag: activeEtag,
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
        const token = await resolveUpstoxToken(env);
        const upstreamHeaders: Record<string, string> = {
          Accept: "application/json",
        };
        const clientAuth = request.headers.get("Authorization");
        if (clientAuth) {
          upstreamHeaders["Authorization"] = clientAuth;
        } else if (token) {
          upstreamHeaders["Authorization"] = `Bearer ${token}`;
        }

        const upstream = await fetch(targetUrl, {
          headers: upstreamHeaders,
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
