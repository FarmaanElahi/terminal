/**
 * apps/web — Hono server entry point.
 * Handles API routes, TradingView proxies, WebSocket feed, scheduled cron syncs,
 * and falls through to ASSETS for the React SPA.
 * Zero non-null assertions (!).
 */
import { Hono } from "hono";
import { cors } from "hono/cors";
import type { Env } from "./env";
import { syncSymbolsToR2 } from "./scanner/sync-symbols";

import symbolsRoute from "./routes/symbols";
import feedRoute from "./routes/feed";
import proxyRoute from "./routes/proxy";
import scanRoute from "./routes/scan";
import kiteRoute from "./routes/kite";
import screenerRoute from "./routes/screener";

// Re-export DO for wrangler to pick up
export { FeedDO } from "./feed/FeedDO";
export { ScannerDO } from "./scanner/ScannerDO";

const app = new Hono<{ Bindings: Env }>();

// ─── Global CORS for API & Proxies ─────────────────────────────────────────────
app.use(
  "*",
  cors({
    origin: "*",
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowHeaders: ["*"],
  }),
);

// ─── Health check ──────────────────────────────────────────────────────────────
app.get("/api/health", async (c) => {
  let secretType = typeof c.env?.UPSTOX_SECRET;
  let hasGet = typeof c.env?.UPSTOX_SECRET?.get === "function";
  let tokenLength = 0;
  let secretError = null;
  if (hasGet && c.env?.UPSTOX_SECRET) {
    try {
      const val = await c.env.UPSTOX_SECRET.get();
      tokenLength = typeof val === "string" ? val.trim().length : 0;
    } catch (err: any) {
      secretError = err?.message || String(err);
    }
  }
  const rawEnv = c.env as unknown as Record<string, unknown>;
  const rawKeys = Object.keys(c.env || {});
  return c.json({
    status: "ok",
    service: "terminal-web",
    secretType,
    hasGet,
    tokenLength,
    secretError,
    rawKeys,
  });
});

// ─── API routes ────────────────────────────────────────────────────────────────
app.route("/api/symbols", symbolsRoute);
app.route("/api/scan", scanRoute);
app.route("/scan", scanRoute);
app.route("/api/screener", screenerRoute);
app.route("/api/kite", kiteRoute);

// ─── TradingView proxy routes (/proxy/tv/logo/*, /proxy/tv/cl/*) ───────────────
app.route("/proxy/tv", proxyRoute);

// ─── WebSocket feed ────────────────────────────────────────────────────────────
app.route("/feed", feedRoute);

// ─── SPA fallthrough ──────────────────────────────────────────────────────────
// Static assets + React client are served from ASSETS binding
app.all("*", async (c) => {
  if (c.env?.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.text("Not found", 404);
});

export default {
  fetch: app.fetch,
  async scheduled(
    _event: ScheduledEvent,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(
      Promise.all([
        syncSymbolsToR2(env),
        (async () => {
          try {
            const doId = env.SCANNER_DO.idFromName("market:india");
            const stub = env.SCANNER_DO.get(doId);
            const res = await stub.bootstrap(undefined, "india", ["NSE", "BSE"]);
            console.log(
              `[scheduled] Off-market bootstrap completed: ${res.succeeded}/${res.total} succeeded, ${res.failed} failed, ${res.prunedCount ?? 0} pruned in ${res.durationMs}ms`,
            );
          } catch (err) {
            console.error("[scheduled] ScannerDO bootstrap failed:", err);
          }
        })(),
      ]),
    );
  },
};
