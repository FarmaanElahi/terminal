/**
 * /feed — WebSocket upgrade to FeedDO.
 * Uses a singleton DO instance per deployment (named "feed").
 */
import { Hono } from "hono";
import type { Env } from "../env";

const feedRoute = new Hono<{ Bindings: Env }>();

feedRoute.get("/", async (c) => {
  const upgrade = c.req.header("Upgrade");
  if (upgrade?.toLowerCase() !== "websocket") {
    return c.text("Expected WebSocket upgrade", 426);
  }

  // Route all feed connections to a single named DO instance
  const id = c.env.FEED_DO.idFromName("feed");
  const stub = c.env.FEED_DO.get(id);

  return stub.fetch(c.req.raw);
});

export default feedRoute;
