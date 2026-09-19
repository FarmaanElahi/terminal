/**
 * apps/web — Hono server entry point.
 * Handles API routes, WebSocket feed, and falls through to ASSETS for the React SPA.
 */
import { Hono } from "hono";
import { cors } from "hono/cors";
import type { Env } from "./env";

// Routes
import symbolsRoute from "./routes/symbols";
import searchRoute from "./routes/search";
import feedRoute from "./routes/feed";

// Re-export DO for wrangler to pick up
export { FeedDO } from "./feed/FeedDO";

const app = new Hono<{ Bindings: Env }>();

// ─── CORS (dev convenience) ────────────────────────────────────────────────────
app.use(
  "/api/*",
  cors({
    origin: ["http://localhost:5175", "http://localhost:5173"],
    allowMethods: ["GET", "POST", "OPTIONS"],
  }),
);

// ─── Health check ──────────────────────────────────────────────────────────────
app.get("/api/health", (c) => {
  return c.json({ status: "ok", service: "terminal-web" });
});

// ─── API routes ────────────────────────────────────────────────────────────────
app.route("/api/symbols", symbolsRoute);
app.route("/api/search", searchRoute);

// ─── WebSocket feed ────────────────────────────────────────────────────────────
app.route("/feed", feedRoute);

// ─── SPA fallthrough ──────────────────────────────────────────────────────────
// Static assets + React client are served from ASSETS binding
app.all("*", async (c) => {
  return c.env.ASSETS.fetch(c.req.raw);
});

export default app;
