/**
 * /feed — WebSocket endpoint for historical bars, realtime candle streaming,
 * and live DOM order book depth.
 *
 * Delegates all WebSocket connections directly to FeedDO (Cloudflare Durable Object).
 * Zero non-null assertions (!).
 */

import { Hono } from "hono";
import type { Env } from "../env";

const feedRoute = new Hono<{ Bindings: Env }>();

feedRoute.get("/", async (c) => {
  const upgrade = c.req.header("Upgrade");
  if (upgrade?.toLowerCase() !== "websocket") {
    return c.text("Expected WebSocket", 426);
  }

  if (!c.env?.FEED_DO) {
    return c.text("FEED_DO binding not available", 500);
  }

  const id = c.env.FEED_DO.idFromName("global-feed");
  const stub = c.env.FEED_DO.get(id);
  return stub.fetch(c.req.raw);
});

export default feedRoute;
