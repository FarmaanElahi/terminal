/**
 * /proxy/tv/* — Reverse proxies for TradingView CDN assets and symbol logos.
 *
 * Routes:
 *   GET /proxy/tv/logo/*  -> https://s3-symbol-logo.tradingview.com/${slug}.svg
 *   GET /proxy/tv/cl/*    -> https://charting-library.tradingview-widget.com/charting_library/${rest}
 */
import { Hono } from "hono";
import type { Env } from "../env";

const UPSTREAM_CL_BASES = [
  "https://trading-terminal.tradingview-widget.com/charting_library/",
  "https://charting-library.tradingview-widget.com/charting_library/",
];

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Max-Age": "86400",
};

function withCors(headers: Record<string, string> = {}): Record<string, string> {
  return { ...CORS_HEADERS, ...headers };
}

const proxyRoute = new Hono<{ Bindings: Env }>();

// ─── /proxy/tv/logo/* ──────────────────────────────────────────────────────────
proxyRoute.get("/logo/*", async (c) => {
  const path = c.req.path;
  const prefix = "/proxy/tv/logo/";
  const idx = path.indexOf(prefix);
  let logoSlug = idx !== -1 ? path.slice(idx + prefix.length) : "";

  if (!logoSlug) {
    return c.text("Logo slug required", 400);
  }

  if (!logoSlug.endsWith(".svg")) {
    logoSlug += ".svg";
  }

  const upstreamUrl = `https://s3-symbol-logo.tradingview.com/${logoSlug}`;
  try {
    const upstream = await fetch(upstreamUrl);
    if (upstream.ok) {
      return new Response(upstream.body, {
        status: 200,
        headers: withCors({
          "Content-Type": "image/svg+xml",
          "Cache-Control": "public, max-age=604800, immutable",
        }),
      });
    }
    return new Response("Logo not found", {
      status: 404,
      headers: withCors(),
    });
  } catch {
    return new Response("Logo fetch error", {
      status: 502,
      headers: withCors(),
    });
  }
});

// ─── /proxy/tv/cl/* ────────────────────────────────────────────────────────────
proxyRoute.get("/cl/*", async (c) => {
  const path = c.req.path;
  const prefix = "/proxy/tv/cl/";
  const idx = path.indexOf(prefix);
  const rest = idx !== -1 ? path.slice(idx + prefix.length) : "";

  const url = new URL(c.req.url);
  const search = url.search;

  let lastResponse: Response | null = null;

  for (const base of UPSTREAM_CL_BASES) {
    const targetUrl = base + rest + search;

    try {
      const upstream = await fetch(targetUrl, {
        headers: {
          Accept: c.req.header("Accept") || "*/*",
        },
      });

      if (upstream.ok) {
        const isHashedBundle = rest.startsWith("bundles/");
        const cacheControl = isHashedBundle
          ? "public, max-age=604800, immutable"
          : "public, max-age=300, must-revalidate";

        return new Response(upstream.body, {
          status: 200,
          headers: withCors({
            "Content-Type":
              upstream.headers.get("Content-Type") || "application/javascript",
            "Cache-Control": cacheControl,
          }),
        });
      }

      lastResponse = upstream;
    } catch {
      // Continue to fallback upstream
    }
  }

  if (lastResponse) {
    return new Response(lastResponse.body, {
      status: lastResponse.status,
      headers: withCors({
        "Content-Type":
          lastResponse.headers.get("Content-Type") || "text/plain",
      }),
    });
  }

  return new Response("Upstream charting library resource not found", {
    status: 404,
    headers: withCors({ "Content-Type": "text/plain" }),
  });
});

export default proxyRoute;
