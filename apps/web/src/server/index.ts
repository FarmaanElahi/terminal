/**
 * apps/web — Hono server entry point.
 * Handles API routes, TradingView proxies, WebSocket feed, and falls through to ASSETS for the React SPA.
 */
import { Hono } from "hono";
import { cors } from "hono/cors";
import type { Env } from "./env";

// Routes
import symbolsRoute from "./routes/symbols";
import searchRoute from "./routes/search";
import feedRoute from "./routes/feed";
import proxyRoute from "./routes/proxy";

// Re-export DO for wrangler to pick up
export { FeedDO } from "./feed/FeedDO";

const app = new Hono<{ Bindings: Env }>();

// ─── Global CORS for API & Proxies ─────────────────────────────────────────────
app.use(
  "*",
  cors({
    origin: "*",
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowHeaders: ["*"],
  }),
);

// ─── Health check ──────────────────────────────────────────────────────────────
app.get("/api/health", (c) => {
  return c.json({ status: "ok", service: "terminal-web" });
});

// ─── API routes ────────────────────────────────────────────────────────────────
app.route("/api/symbols", symbolsRoute);
app.route("/api/search", searchRoute);

// ─── TradingView proxy routes (/proxy/tv/logo/*, /proxy/tv/cl/*) ───────────────
app.route("/proxy/tv", proxyRoute);

// ─── WebSocket feed ────────────────────────────────────────────────────────────
app.route("/feed", feedRoute);

// ─── SPA fallthrough ──────────────────────────────────────────────────────────
// Static assets + React client are served from ASSETS binding
app.all("*", async (c) => {
  if (c.env?.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.text("Not found", 404);
});

export default app;
