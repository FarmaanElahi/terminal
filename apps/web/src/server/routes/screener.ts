/**
 * /api/screener — HTTP API routes for server-side vector screener.
 * Forwards requests to ScannerDO instances scoped by market (e.g. market:in).
 * Zero non-null assertions (!).
 */

import { Hono } from "hono";
import type { Env } from "../env.js";
import type { ScanRequest } from "../scanner/types.js";

const screenerRoute = new Hono<{ Bindings: Env }>();

// ─── GET /api/screener/ws ─────────────────────────────────────────────────────
screenerRoute.get("/ws", async (c) => {
  const upgrade = c.req.header("Upgrade");
  if (upgrade?.toLowerCase() !== "websocket") {
    return c.text("Expected WebSocket", 426);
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

// ─── POST /api/screener/bootstrap ─────────────────────────────────────────────
screenerRoute.post("/bootstrap", async (c) => {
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

// ─── POST /api/screener/snapshot/save ─────────────────────────────────────────
screenerRoute.post("/snapshot/save", async (c) => {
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

// ─── POST /api/screener/instruments/sync ─────────────────────────────────────
screenerRoute.post("/instruments/sync", async (c) => {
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

export default screenerRoute;
