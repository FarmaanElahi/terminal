/**
 * /feed — WebSocket endpoint for historical bars, realtime candle streaming,
 * and live DOM order book depth.
 *
 * Delegates all WebSocket connections directly to FeedDO (Cloudflare Durable Object)
 * after verifying authentication session.
 * Zero non-null assertions (!).
 */

import { Hono } from "hono";
import type { Env } from "../env";
import { getAuth } from "../auth/auth";
import { validateToken } from "../auth/middleware";

const feedRoute = new Hono<{ Bindings: Env }>();

feedRoute.get("/", async (c) => {
  const upgrade = c.req.header("Upgrade");
  if (upgrade?.toLowerCase() !== "websocket") {
    return c.text("Expected WebSocket", 426);
  }

  // 1. Session verification via Cookie or ?token=<sessionToken> query parameter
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

  if (sessionData.user.banned) {
    return c.text("User is suspended", 403);
  }

  // 2. Forward to FeedDO
  if (!c.env?.FEED_DO) {
    return c.text("FEED_DO binding not available", 500);
  }

  const id = c.env.FEED_DO.idFromName("global-feed");
  const stub = c.env.FEED_DO.get(id);
  return stub.fetch(c.req.raw);
});

export default feedRoute;
