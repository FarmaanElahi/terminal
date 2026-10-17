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

// ── GET /api/chart/bars ───────────────────────────────────────────────────────
chartRoute.get("/bars", async (c) => {
  try {
    if (!c.env.CHART_DO) {
      return c.json({ error: "CHART_DO binding not configured" }, 500);
    }

    const ticker = c.req.query("symbol") || c.req.query("ticker");
    if (!ticker) {
      return c.json({ error: "Missing required query parameter: symbol or ticker" }, 400);
    }

    const timeframe =
      c.req.query("timeframe") ||
      c.req.query("resolution") ||
      c.req.query("interval") ||
      "1D";

    const fromStr = c.req.query("from");
    const toStr = c.req.query("to");
    const limitStr = c.req.query("limit");
    const firstDataRequest = c.req.query("firstDataRequest") === "true";

    const range = {
      from: fromStr ? Number(fromStr) : undefined,
      to: toStr ? Number(toStr) : undefined,
      limit: limitStr ? Number(limitStr) : 500,
      firstDataRequest,
    };

    const id = c.env.CHART_DO.idFromName("global");
    const chartDO = c.env.CHART_DO.get(id);
    const bars = await chartDO.getBars(ticker, timeframe, range);

    return c.json(bars, 200, {
      "Cache-Control": "no-cache",
    });
  } catch (err) {
    console.error("[chart/bars] error:", err);
    return c.json(
      { error: err instanceof Error ? err.message : String(err) },
      500,
    );
  }
});

async function notifyAlertsForTick(
  env: Env,
  ticker: string,
  price: number,
  timeframe?: string,
): Promise<number> {
  if (!env.DB || !env.ALERTS_DO) return 0;
  let totalFired = 0;
  try {
    const upper = ticker.toUpperCase();
    const bare = upper.includes(":") ? upper.split(":")[1] ?? upper : upper;
    const nse = `NSE:${bare}`;
    const bse = `BSE:${bare}`;

    const rows = await env.DB.prepare(
      "SELECT DISTINCT userId FROM user_alerts WHERE status = 'active' AND (symbol = ? OR symbol = ? OR symbol = ? OR symbol = ?)",
    )
      .bind(upper, bare, nse, bse)
      .all<{ userId: string }>();

    if (rows.results && rows.results.length > 0) {
      for (const row of rows.results) {
        if (!row.userId) continue;
        try {
          const stub = env.ALERTS_DO.get(env.ALERTS_DO.idFromName(`user:${row.userId}`));
          const res = await stub.simulateTick(upper, price, row.userId, timeframe);
          totalFired += res.fired;
        } catch (err) {
          console.warn("[simulate-tick] Error notifying user AlertsDO:", row.userId, err);
        }
      }
    }
  } catch (err) {
    console.warn("[simulate-tick] Error querying user_alerts:", err);
  }
  return totalFired;
}

// ── POST /api/chart/simulate-tick ─────────────────────────────────────────────
chartRoute.post("/simulate-tick", async (c) => {
  try {
    if (!c.env.CHART_DO) {
      return c.json({ error: "CHART_DO binding not configured" }, 500);
    }

    const body = await c.req.json<{
      ticker?: string;
      symbol?: string;
      price: number;
      volume?: number;
      timeframe?: string;
    }>();

    const ticker = body.ticker || body.symbol || c.req.query("symbol") || c.req.query("ticker");
    const price = body.price ?? Number(c.req.query("price"));
    const timeframe = body.timeframe || c.req.query("timeframe");

    if (!ticker || typeof price !== "number" || Number.isNaN(price)) {
      return c.json({ error: "Missing required fields: ticker (or symbol) and price" }, 400);
    }

    const id = c.env.CHART_DO.idFromName("global");
    const chartDO = c.env.CHART_DO.get(id);
    const updatedBar = await chartDO.simulateTick(ticker, price, body.volume);
    const alertsFired = await notifyAlertsForTick(c.env, ticker, price, timeframe);

    return c.json({ ok: true, ticker, price, bar: updatedBar, alertsFired });
  } catch (err) {
    console.error("[chart/simulate-tick] error:", err);
    return c.json(
      { error: err instanceof Error ? err.message : String(err) },
      500,
    );
  }
});

// ── GET /api/chart/simulate-tick (Convenience browser/curl URL) ────────────────
chartRoute.get("/simulate-tick", async (c) => {
  try {
    if (!c.env.CHART_DO) {
      return c.json({ error: "CHART_DO binding not configured" }, 500);
    }

    const ticker = c.req.query("symbol") || c.req.query("ticker");
    const priceStr = c.req.query("price");
    const price = priceStr ? Number(priceStr) : NaN;
    const timeframe = c.req.query("timeframe");

    if (!ticker || Number.isNaN(price)) {
      return c.json(
        { error: "Usage: /api/chart/simulate-tick?symbol=NSE:FCL&price=1395" },
        400,
      );
    }

    const id = c.env.CHART_DO.idFromName("global");
    const chartDO = c.env.CHART_DO.get(id);
    const updatedBar = await chartDO.simulateTick(ticker, price);
    const alertsFired = await notifyAlertsForTick(c.env, ticker, price, timeframe);

    return c.json({ ok: true, ticker, price, bar: updatedBar, alertsFired });
  } catch (err) {
    console.error("[chart/simulate-tick] error:", err);
    return c.json(
      { error: err instanceof Error ? err.message : String(err) },
      500,
    );
  }
});

export default chartRoute;
