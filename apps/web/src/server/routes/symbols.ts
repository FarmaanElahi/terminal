/**
 * /api/symbols — serves the symbols JSON from R2 with ETag caching.
 */
import { Hono } from "hono";
import type { Env } from "../env";

const symbolsRoute = new Hono<{ Bindings: Env }>();

symbolsRoute.get("/", async (c) => {
  const bucket = c.env.SYMBOLS_BUCKET;
  const obj = await bucket.get("symbols.json");

  if (!obj) {
    return c.json({ error: "Symbol catalog not found" }, 404);
  }

  const etag = obj.etag ? `"${obj.etag}"` : null;
  const ifNoneMatch = c.req.header("if-none-match");
  if (etag && ifNoneMatch === etag) {
    return new Response(null, { status: 304 });
  }

  const body = await obj.text();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Cache-Control": "public, max-age=3600",
  };
  if (etag) headers["ETag"] = etag;

  return new Response(body, { status: 200, headers });
});

export default symbolsRoute;
