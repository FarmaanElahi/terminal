/**
 * Chart REST API Routes:
 * - GET /api/chart/symbols  — Unified symbol catalog across all registered providers
 * - GET /api/chart/calendar — Merged trading sessions & holiday calendars across all exchanges
 * Zero non-null assertions (!).
 */

import { Hono } from "hono";
import type { Env } from "../env.js";

const chartRoute = new Hono<{ Bindings: Env }>();

// ── GET /api/chart/symbols ───────────────────────────────────────────────────
chartRoute.get("/symbols", async (c) => {
  try {
    if (!c.env.CHART_DO) {
      return c.json({ error: "CHART_DO binding not configured" }, 500);
    }

    const id = c.env.CHART_DO.idFromName("global");
    const chartDO = c.env.CHART_DO.get(id);
    const symbols = await chartDO.getSymbols();

    return c.json(symbols, 200, {
      "Cache-Control": "public, max-age=300",
    });
  } catch (err) {
    console.error("[chart/symbols] error:", err);
    return c.json(
      { error: err instanceof Error ? err.message : String(err) },
      500,
    );
  }
});

// ── GET /api/chart/calendar ──────────────────────────────────────────────────
chartRoute.get("/calendar", async (c) => {
  try {
    if (!c.env.CHART_DO) {
      return c.json({ error: "CHART_DO binding not configured" }, 500);
    }

    const id = c.env.CHART_DO.idFromName("global");
    const chartDO = c.env.CHART_DO.get(id);
    const calendar = await chartDO.getCalendar();

    return c.json(calendar, 200, {
      "Cache-Control": "public, max-age=600",
    });
  } catch (err) {
    console.error("[chart/calendar] error:", err);
    return c.json(
      { error: err instanceof Error ? err.message : String(err) },
      500,
    );
  }
});

export default chartRoute;
