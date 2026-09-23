/**
 * /api/screener — HTTP API routes for server-side vector screener.
 * Forwards requests to ScannerDO instances scoped by market (e.g. market:in).
 * Zero non-null assertions (!).
 */

import { Hono } from "hono";
import type { Env } from "../env.js";
import type { ScanRequest } from "../scanner/types.js";
import { getAuth } from "../auth/auth.js";
import { validateToken, requireAdmin, type AuthContextVariables } from "../auth/middleware.js";
import { syncSymbolsToR2 } from "../scanner/sync-symbols.js";

const screenerRoute = new Hono<{
  Bindings: Env;
  Variables: AuthContextVariables;
}>();

// ─── GET /api/screener/ws ─────────────────────────────────────────────────────
screenerRoute.get("/ws", async (c) => {
  const upgrade = c.req.header("Upgrade");
  if (upgrade?.toLowerCase() !== "websocket") {
    return c.text("Expected WebSocket", 426);
  }

  // Session validation via Cookie or ?token=<sessionToken> query parameter
  const token = c.req.query("token");
  let sessionData = null;

  try {
    const auth = getAuth(c.env, c.req.raw);
    sessionData = await auth.api.getSession({
      headers: c.req.raw.headers,
    });
  } catch {}

  if (!sessionData && token) {
    sessionData = await validateToken(c.env, token, c.req.raw);
  }

  if (!sessionData || !sessionData.user || !sessionData.session) {
    return c.text("Unauthorized", 401);
  }

  const market = c.req.query("market") ?? "india";
  const doId = c.env.SCANNER_DO.idFromName(`market:${market}`);
  const stub = c.env.SCANNER_DO.get(doId);

  return stub.fetch(c.req.raw);
});

// ─── POST /api/screener/scan ──────────────────────────────────────────────────
screenerRoute.post("/scan", async (c) => {
  try {
    const body = (await c.req.json().catch(() => ({}))) as ScanRequest;
    const market = body.market ?? "india";

    const doId = c.env.SCANNER_DO.idFromName(`market:${market}`);
    const stub = c.env.SCANNER_DO.get(doId);

    const result = await stub.scan(body);
    return c.json(result);
  } catch (err) {
    console.error("[screener-route] scan error:", err);
    return c.json(
      {
        error: err instanceof Error ? err.message : "Scan evaluation failed",
        total: 0,
        rows: [],
      },
      500,
    );
  }
});

// ─── POST /api/screener/bootstrap (Admin only) ──────────────────────────────
screenerRoute.post("/bootstrap", requireAdmin, async (c) => {
  try {
    const body = (await c.req.json().catch(() => ({}))) as {
      market?: string;
      symbols?: string[];
      exchanges?: string[];
    };
    const market = body.market ?? "india";
    const exchanges = Array.isArray(body.exchanges)
      ? body.exchanges
      : market === "india"
        ? ["NSE"]
        : [];

    const doId = c.env.SCANNER_DO.idFromName(`market:${market}`);
    const stub = c.env.SCANNER_DO.get(doId);

    const stats = await stub.bootstrap(body.symbols, market, exchanges);
    return c.json(stats);
  } catch (err) {
    console.error("[screener-route] bootstrap error:", err);
    return c.json(
      {
        error: err instanceof Error ? err.message : "Bootstrap failed",
      },
      500,
    );
  }
});

// ─── POST /api/screener/premarket (Admin only) ──────────────────────────────
screenerRoute.post("/premarket", requireAdmin, async (c) => {
  try {
    const body = (await c.req.json().catch(() => ({}))) as {
      market?: string;
      date?: string;
    };
    const market = body.market ?? "india";
    const doId = c.env.SCANNER_DO.idFromName(`market:${market}`);
    const stub = c.env.SCANNER_DO.get(doId);

    const result = await stub.runPremarketRoutine(body.date);
    return c.json(result);
  } catch (err) {
    console.error("[screener-route] premarket error:", err);
    return c.json(
      {
        error: err instanceof Error ? err.message : "Premarket routine failed",
      },
      500,
    );
  }
});

// ─── GET /api/screener/bootstrap/progress ──────────────────────────────────────
screenerRoute.get("/bootstrap/progress", async (c) => {
  try {
    const market = c.req.query("market") ?? "india";
    const doId = c.env.SCANNER_DO.idFromName(`market:${market}`);
    const stub = c.env.SCANNER_DO.get(doId);

    const progress = await stub.getBootstrapProgress();
    return c.json(progress);
  } catch (err) {
    console.error("[screener-route] progress error:", err);
    return c.json(
      {
        error: err instanceof Error ? err.message : "Progress query failed",
      },
      500,
    );
  }
});

// ─── GET /api/screener/status ─────────────────────────────────────────────────
screenerRoute.get("/status", async (c) => {
  try {
    const market = c.req.query("market") ?? "india";
    const doId = c.env.SCANNER_DO.idFromName(`market:${market}`);
    const stub = c.env.SCANNER_DO.get(doId);

    const status = await stub.getStatus();
    return c.json(status);
  } catch (err) {
    console.error("[screener-route] status error:", err);
    return c.json(
      {
        error: err instanceof Error ? err.message : "Status query failed",
      },
      500,
    );
  }
});

// ─── POST /api/screener/snapshot/save (Admin only) ───────────────────────────
screenerRoute.post("/snapshot/save", requireAdmin, async (c) => {
  try {
    const body = (await c.req.json().catch(() => ({}))) as { market?: string };
    const market = body.market ?? "india";
    const doId = c.env.SCANNER_DO.idFromName(`market:${market}`);
    const stub = c.env.SCANNER_DO.get(doId);
    const result = await stub.saveSnapshot(market);
    return c.json(result);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

// ─── POST /api/screener/instruments/sync (Admin only) ───────────────────────
screenerRoute.post("/instruments/sync", requireAdmin, async (c) => {
  try {
    const body = (await c.req.json().catch(() => ({}))) as { market?: string };
    const market = body.market ?? "india";
    const doId = c.env.SCANNER_DO.idFromName(`market:${market}`);
    const stub = c.env.SCANNER_DO.get(doId);
    const resp = await stub.fetch("https://scanner.internal/instruments/sync", {
      method: "POST",
      body: JSON.stringify({ market }),
      headers: { "Content-Type": "application/json" },
    });
    return c.json(await resp.json());
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});

// ─── POST /api/screener/eod & /api/screener/trigger-eod (Admin only) ─────────
const handleEodTrigger = async (c: any) => {
  const market = c.req.query("market") ?? "india";
  c.executionCtx.waitUntil(
    (async () => {
      console.log(`[screener:eod] Running EOD dump for market:${market}...`);
      try {
        if (c.env.SYMBOLS_BUCKET) {
          console.log("[screener:eod] Syncing symbols to R2...");
          await syncSymbolsToR2(c.env);
        }
        if (c.env.SCANNER_DO) {
          console.log("[screener:eod] Invoking ScannerDO.runEodRoutine...");
          const doId = c.env.SCANNER_DO.idFromName(`market:${market}`);
          const stub = c.env.SCANNER_DO.get(doId);
          await stub.runEodRoutine();
        }
        console.log("[screener:eod] EOD dump completed successfully!");
      } catch (err) {
        console.error("[screener:eod] EOD dump failed:", err);
      }
    })(),
  );

  return c.json({ success: true, message: "EOD dump initiated in background" });
};

screenerRoute.post("/eod", requireAdmin, handleEodTrigger);
screenerRoute.post("/trigger-eod", requireAdmin, handleEodTrigger);

export default screenerRoute;
