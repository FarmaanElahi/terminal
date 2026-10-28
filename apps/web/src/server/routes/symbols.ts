/**
 * /api/symbols — serves the symbols JSON from R2 with ETag caching,
 * and allows manual/automated sync via /api/symbols/sync.
 * Zero non-null assertions (!).
 */
import { Hono } from "hono";
import type { Env } from "../env";
import { syncSymbolsToR2 } from "../scanner/sync-symbols";

import seedData from "../symbols/symbols.json" with { type: "json" };

const symbolsRoute = new Hono<{ Bindings: Env }>();

// ── GET /api/symbols: Serves symbols.json from R2 or fallback ────────────────
symbolsRoute.get("/", async (c) => {
  const bucket = c.env.SYMBOLS_BUCKET;
  const obj = bucket ? await bucket.get("symbols.json") : null;

  if (!obj) {
    return c.json(seedData, 200, {
      "Cache-Control": "private, max-age=3600",
    });
  }

  const etag = obj.etag ? `"${obj.etag}"` : null;
  const ifNoneMatch = c.req.header("if-none-match");
  if (etag && ifNoneMatch === etag) {
    return new Response(null, { status: 304 });
  }

  const body = await obj.text();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Cache-Control": "private, max-age=300",
  };
  if (etag) headers["ETag"] = etag;

  return new Response(body, { status: 200, headers });
});

// ── POST/GET /api/symbols/sync: Triggers symbol scanner and R2 upload ─────────
const handleSync = async (c: import("hono").Context<{ Bindings: Env }>) => {
  try {
    const res = await syncSymbolsToR2(c.env);
    return c.json({ success: true, count: res.count, etag: res.etag }, 200);
  } catch (err) {
    console.error("[symbols/sync] error:", err);
    return c.json(
      { success: false, error: err instanceof Error ? err.message : String(err) },
      500,
    );
  }
};

symbolsRoute.post("/sync", handleSync);
symbolsRoute.get("/sync", handleSync);


export default symbolsRoute;
