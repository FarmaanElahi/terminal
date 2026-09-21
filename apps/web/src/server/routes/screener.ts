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
      limit?: number;
    };
    const market = body.market ?? "india";
    let symbols = Array.isArray(body.symbols) && body.symbols.length > 0 ? body.symbols : [];

    if (symbols.length === 0) {
      const snapshot = await fetchTradingViewSnapshot(market);
      const limit = Math.max(1, Math.min(body.limit ?? 100, 3500));
      symbols = Array.from(snapshot.keys()).slice(0, limit);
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

export default screenerRoute;
