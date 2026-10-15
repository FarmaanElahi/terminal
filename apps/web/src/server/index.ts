/**
 * apps/web — Hono server entry point.
 * Handles API routes, TradingView proxies, WebSocket feed, scheduled cron syncs,
 * and falls through to ASSETS for the React SPA.
 * Zero non-null assertions (!).
 */
import { Hono } from "hono";
import { cors } from "hono/cors";
import type { Env } from "./env";

import symbolsRoute from "./routes/symbols";
import proxyRoute from "./routes/proxy";
import kiteRoute from "./routes/kite";
import screenerRoute from "./routes/screener";
import alertsRoute from "./routes/alerts";
import userDataRoute from "./routes/user-data";
import brokerRoute from "./routes/broker";
import journalRoute from "./routes/journal";
import earningsRoute from "./routes/earnings";
import chartRoute from "./routes/chart";
import { getAuth } from "./auth/auth";
import { authRoutes, adminRoutes } from "./auth/routes";
import { requireAuth } from "./auth/middleware";
import { syncSymbolsToR2 } from "./scanner/sync-symbols";
import { getDb } from "./db/client";
import { syncAllActiveBrokerAccounts } from "./journal/zerodha-sync";
import { syncEarningsCalendar } from "./earnings/earnings-service";

// Re-export DOs for wrangler to pick up
export { ScannerDO } from "./scanner/ScannerDO";
export { AlertsDO } from "./alerts/AlertsDO";
export { ChartDO } from "./chart/ChartDO";

const app = new Hono<{ Bindings: Env }>();

// ─── Global CORS for API & Proxies ─────────────────────────────────────────────
app.use(
  "*",
  cors({
    origin: (origin) => origin || "*",
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowHeaders: ["*"],
    credentials: true,
  }),
);

// ─── Health check ──────────────────────────────────────────────────────────────
app.get("/api/health", async (c) => {
  let scannerStatus = null;
  let testScan = null;
  if (c.env?.SCANNER_DO) {
    try {
      const doId = c.env.SCANNER_DO.idFromName("market:india");
      const stub = c.env.SCANNER_DO.get(doId);
      if (c.req.query("reset") === "true") {
        try { await stub.fetch(new Request("http://internal/reset")); } catch {}
      }
      if (c.req.query("refresh") === "true") {
        testScan = await stub.scan({
          market: "india",
          symbols: ["NSE:HCLTECH"],
          columns: [
            { id: "c", formula: "close" },
            { id: "v", formula: "volume" },
            { id: "chg%", formula: "change_percent" },
          ],
        });
      }
      scannerStatus = await stub.getStatus();
    } catch (err: any) {
      scannerStatus = { error: err?.message || String(err) };
    }
  }
  return c.json({
    status: "ok",
    service: "terminal-web",
    scannerStatus,
    testScan,
  });
});

// ─── Public / Auth status & Better Auth Endpoints ─────────────────────────────
app.route("/api/auth", authRoutes);
app.on(["POST", "GET"], "/api/auth/*", async (c) => {
  const auth = getAuth(c.env, c.req.raw);
  return auth.handler(c.req.raw);
});

// ─── Admin Dashboard Endpoints (Role Guarded) ─────────────────────────────────
app.route("/api/admin", adminRoutes);

// ─── Global Authentication Guard for API & Scan Endpoints ────────────────────
app.use("/api/*", async (c, next) => {
  if (
    c.req.path === "/api/health" ||
    c.req.path.startsWith("/api/auth") ||
    c.req.path.startsWith("/api/chart")
  ) {
    return next();
  }
  return requireAuth(c as any, next);
});

app.use("/proxy/*", (c, next) => requireAuth(c as any, next));
app.use("/scan", (c, next) => requireAuth(c as any, next));
app.use("/scan/*", (c, next) => requireAuth(c as any, next));

// ─── Real-Time Chart WebSocket Gateway ────────────────────────────────────────
const handleChartWs = async (c: import("hono").Context<{ Bindings: Env }>) => {
  if (c.req.header("Upgrade")?.toLowerCase() !== "websocket") {
    return c.text("Expected WebSocket", 426);
  }
  if (!c.env.CHART_DO) {
    return c.text("CHART_DO binding not configured", 500);
  }
  const stub = c.env.CHART_DO.get(c.env.CHART_DO.idFromName("global"));
  return stub.fetch(c.req.raw);
};

app.get("/ws/chart", handleChartWs);
app.get("/api/chart/ws", handleChartWs);

// ─── API routes ────────────────────────────────────────────────────────────────
app.route("/api/chart", chartRoute);
app.route("/api/symbols", symbolsRoute);
app.route("/api/screener", screenerRoute);
app.route("/api/alerts", alertsRoute);
app.route("/api/scan", screenerRoute);
app.route("/scan", screenerRoute);
app.route("/api/kite", kiteRoute);
app.route("/api/user", userDataRoute);
app.route("/api/broker", brokerRoute);
app.route("/api/journal", journalRoute);
app.route("/api/earnings", earningsRoute);

// ─── TradingView proxy routes (/proxy/tv/logo/*, /proxy/tv/cl/*) ───────────────
app.route("/proxy/tv", proxyRoute);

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
    event: { cron: string; scheduledTime: number },
    env: Env,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(
      (async () => {
        console.log(
          `[scheduled] Cron triggered: ${event.cron} at ${new Date(event.scheduledTime).toISOString()}`,
        );
        try {
          const isPremarket = event.cron === "30 2 * * *";
          const isEvening = event.cron === "0 16 * * 1-5";

          if (isPremarket) {
            console.log("[scheduled] Running 08:00 AM IST Premarket Routine...");
            // 1. Trigger ScannerDO premarket routine (checks Upstox Holiday API & rolls matrix if trading day)
            if (env.SCANNER_DO) {
              const doId = env.SCANNER_DO.idFromName("market:india");
              const stub = env.SCANNER_DO.get(doId);
              const res = await stub.runPremarketRoutine();
              console.log("[scheduled] Premarket routine result:", JSON.stringify(res));

              // 2. If it is an active trading session, sync symbols to R2 (indexes newly listed IPO stocks before premarket)
              if (res.ok && res.reason !== "not_a_trading_day" && env.SYMBOLS_BUCKET) {
                console.log("[scheduled] Active trading day: Syncing IPO symbols to R2...");
                await syncSymbolsToR2(env);
              }
            }

            // 3. Sync Earnings Calendar to R2 (captures overnight board meeting filings before market open)
            console.log("[scheduled] Syncing Earnings Calendar to R2 (Premarket)...");
            await syncEarningsCalendar(env, "india");
          } else if (isEvening) {
            console.log("[scheduled] Running 21:30 PM IST Evening Post-Filing Routine...");
            // Sync Earnings Calendar to capture evening board meeting results submissions
            console.log("[scheduled] Syncing Earnings Calendar to R2 (Evening)...");
            await syncEarningsCalendar(env, "india");
          } else {
            console.log("[scheduled] Running Post-Market EOD Routine...");
            // 1. Sync symbols catalog to R2
            if (env.SYMBOLS_BUCKET) {
              console.log("[scheduled] Syncing symbols to R2...");
              await syncSymbolsToR2(env);
            }
            // 2. Trigger ScannerDO bootstrap and snapshot dump to R2
            if (env.SCANNER_DO) {
              console.log("[scheduled] Triggering ScannerDO EOD routine...");
              const doId = env.SCANNER_DO.idFromName("market:india");
              const stub = env.SCANNER_DO.get(doId);
              await stub.runEodRoutine();
            }
            // 3. Sync EOD trades for active broker accounts in Trading Journal
            console.log("[scheduled] Syncing EOD trades for active broker accounts in Trading Journal...");
            const db = getDb(env);
            await syncAllActiveBrokerAccounts(db, env);

            // 4. Sync Earnings Calendar to R2
            console.log("[scheduled] Syncing Earnings Calendar to R2 (Postmarket)...");
            await syncEarningsCalendar(env, "india");
          }
        } catch (err) {
          console.error("[scheduled] Cron execution failed:", err);
        }
      })(),
    );
  },
};
