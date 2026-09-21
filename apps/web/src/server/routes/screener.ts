/**
 * /api/screener — HTTP API routes for server-side vector screener.
 * Forwards requests to ScannerDO instances scoped by market (e.g. market:in).
 * Zero non-null assertions (!).
 */

import { Hono } from "hono";
import type { Env } from "../env.js";
import type { ScanRequest } from "../scanner/types.js";

import { fetchTradingViewSnapshot } from "../scanner/tv-snapshot-client.js";

const screenerRoute = new Hono<{ Bindings: Env }>();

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

// ─── POST /api/screener/bootstrap ─────────────────────────────────────────────
screenerRoute.post("/bootstrap", async (c) => {
  try {
    const body = (await c.req.json().catch(() => ({}))) as {
      market?: string;
      symbols?: string[];
      exchanges?: string[];
      offset?: number;
      limit?: number;
    };
    const market = body.market ?? "india";
    let symbols = Array.isArray(body.symbols) && body.symbols.length > 0 ? body.symbols : [];

    if (symbols.length === 0) {
      const exchanges = Array.isArray(body.exchanges) ? body.exchanges : [];
      const snapshot = await fetchTradingViewSnapshot(market, exchanges);
      const offset = Math.max(0, body.offset ?? 0);
      const limit = Math.max(1, Math.min(body.limit ?? 6000, 6000));
      symbols = Array.from(snapshot.keys()).slice(offset, offset + limit);
    }

    const doId = c.env.SCANNER_DO.idFromName(`market:${market}`);
    const stub = c.env.SCANNER_DO.get(doId);

    const stats = await stub.bootstrap(symbols);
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

// ─── POST /api/screener/roll ──────────────────────────────────────────────────
screenerRoute.post("/roll", async (c) => {
  try {
    const body = (await c.req.json().catch(() => ({}))) as { market?: string };
    const market = body.market ?? "india";
    const doId = c.env.SCANNER_DO.idFromName(`market:${market}`);
    const stub = c.env.SCANNER_DO.get(doId);

    const result = await stub.rollEndOfDay(market);
    return c.json(result);
  } catch (err) {
    console.error("[screener-route] roll error:", err);
    return c.json(
      {
        error: err instanceof Error ? err.message : "Roll failed",
      },
      500,
    );
  }
});

// ─── POST /api/screener/sync ──────────────────────────────────────────────────
screenerRoute.post("/sync", async (c) => {
  try {
    const body = (await c.req.json().catch(() => ({}))) as {
      market?: string;
      exchanges?: string[];
    };
    const market = body.market ?? "india";
    const exchanges = Array.isArray(body.exchanges) ? body.exchanges : ["NSE", "BSE"];
    const doId = c.env.SCANNER_DO.idFromName(`market:${market}`);
    const stub = c.env.SCANNER_DO.get(doId);

    const result = await stub.dailyMarketSync(market, exchanges);
    return c.json(result);
  } catch (err) {
    console.error("[screener-route] sync error:", err);
    return c.json(
      {
        error: err instanceof Error ? err.message : "Sync failed",
      },
      500,
    );
  }
});

export default screenerRoute;
