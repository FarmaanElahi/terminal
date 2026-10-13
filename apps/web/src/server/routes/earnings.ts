/**
 * /api/earnings — Serves market-scoped Earnings Calendar data.
 * Zero non-null assertions (!).
 */

import { Hono } from "hono";
import type { Env } from "../env";
import { getEarningsCalendar, syncEarningsCalendar } from "../earnings/earnings-service";

const earningsRoute = new Hono<{ Bindings: Env }>();

// ── GET /api/earnings: Returns earnings events for the requested market ────────
earningsRoute.get("/", async (c) => {
  const market = c.req.query("market") || "india";
  const force = c.req.query("force") === "true";

  try {
    const calendar = await getEarningsCalendar(c.env, market, force);
    return c.json(calendar, 200, {
      "Cache-Control": force ? "no-cache" : "public, max-age=300",
    });
  } catch (err) {
    console.error(`[routes/earnings] Failed to retrieve earnings for market "${market}":`, err);
    return c.json(
      {
        error: "failed_to_fetch_earnings",
        message: err instanceof Error ? err.message : String(err),
      },
      502,
    );
  }
});

// ── POST /api/earnings/sync: Explicit on-demand sync trigger ──────────────────
earningsRoute.post("/sync", async (c) => {
  const market = c.req.query("market") || "india";

  try {
    const result = await syncEarningsCalendar(c.env, market);
    return c.json({ success: true, count: result.count, fetchedAt: result.fetchedAt }, 200);
  } catch (err) {
    console.error(`[routes/earnings/sync] Sync failed for market "${market}":`, err);
    return c.json(
      {
        success: false,
        error: err instanceof Error ? err.message : String(err),
      },
      502,
    );
  }
});

export default earningsRoute;
