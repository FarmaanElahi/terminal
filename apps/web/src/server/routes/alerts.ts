/**
 * /api/alerts — Authenticated REST + WebSocket routes for user alerts.
 *
 * Performance architecture:
 * - Direct D1 Reads: Fast, zero DO wakeups for GET /api/alerts and GET /api/alerts/logs
 * - Write-Through DO RPC: Mutations call AlertsDO stub for in-RAM index update & live tab broadcast
 * - Web App Push: Subscriptions and VAPID key delivery backed by D1 push_subscriptions
 */

import { Hono } from "hono";
import { and, eq } from "drizzle-orm";
import type { Env } from "../env.js";
import { getAuth } from "../auth/auth.js";
import { validateToken, type AuthContextVariables } from "../auth/middleware.js";
import { AlertStore } from "../alerts/alert-store.js";
import { PushNotificationService, resolveVapidConfig } from "../alerts/push-notification-service.js";
import { getDb } from "../db/client.js";
import { pushSubscriptions } from "../db/schema.js";

const alertsRoute = new Hono<{ Bindings: Env; Variables: AuthContextVariables }>();

// ─── Direct Database Reads (Bypass DO Wakeups) ───────────────────────────────

// GET /api/alerts — Direct database read
alertsRoute.get("/", async (c) => {
  const userId = c.get("user")?.id;
  if (!userId) return c.json({ error: "Unauthorized" }, 401);

  const store = new AlertStore(c.env.DB);
  const alerts = await store.loadAlerts(userId);
  return c.json(alerts);
});

// GET /api/alerts/logs — Direct database read with pagination limit
alertsRoute.get("/logs", async (c) => {
  const userId = c.get("user")?.id;
  if (!userId) return c.json({ error: "Unauthorized" }, 401);

  const limit = Math.min(Number(c.req.query("limit") ?? 100), 500);
  const store = new AlertStore(c.env.DB);
  const logs = await store.getRecentLogs(userId, limit);
  return c.json(logs);
});

// ─── Web App Push Endpoints ──────────────────────────────────────────────────

// GET /api/alerts/push/vapid-key — Public VAPID key for client push registration
alertsRoute.get("/push/vapid-key", async (c) => {
  const vapid = await resolveVapidConfig(c.env);
  return c.json({
    publicKey: vapid?.publicKey || "",
  });
});

// GET /api/alerts/push/subscriptions — List registered devices for current user
alertsRoute.get("/push/subscriptions", async (c) => {
  const userId = c.get("user")?.id;
  if (!userId) return c.json({ error: "Unauthorized" }, 401);

  const db = getDb(c.env);
  const subs = await db
    .select({
      id: pushSubscriptions.id,
      endpoint: pushSubscriptions.endpoint,
      userAgent: pushSubscriptions.userAgent,
      deviceName: pushSubscriptions.deviceName,
      createdAt: pushSubscriptions.createdAt,
    })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId));

  return c.json(subs);
});

// POST /api/alerts/push/subscribe — Register or refresh a push subscription in D1
alertsRoute.post("/push/subscribe", async (c) => {
  const userId = c.get("user")?.id;
  if (!userId) return c.json({ error: "Unauthorized" }, 401);

  const body = await c.req.json<{
    endpoint: string;
    keys: { p256dh: string; auth: string };
    userAgent?: string;
    deviceName?: string;
  }>();

  if (!body.endpoint || !body.keys?.p256dh || !body.keys?.auth) {
    return c.json({ error: "Missing required push subscription fields" }, 400);
  }

  const db = getDb(c.env);
  const now = new Date();
  const subId = `ps_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const cleanDeviceName = body.deviceName?.trim() || null;

  await db
    .insert(pushSubscriptions)
    .values({
      id: subId,
      userId,
      endpoint: body.endpoint,
      p256dh: body.keys.p256dh,
      auth: body.keys.auth,
      userAgent: body.userAgent || c.req.header("user-agent") || null,
      deviceName: cleanDeviceName,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: {
        p256dh: body.keys.p256dh,
        auth: body.keys.auth,
        userAgent: body.userAgent || c.req.header("user-agent") || null,
        ...(cleanDeviceName ? { deviceName: cleanDeviceName } : {}),
        updatedAt: now,
      },
    });

  return c.json({ ok: true, id: subId });
});

// PATCH /api/alerts/push/subscriptions/:id — Rename a registered device
alertsRoute.patch("/push/subscriptions/:id", async (c) => {
  const userId = c.get("user")?.id;
  if (!userId) return c.json({ error: "Unauthorized" }, 401);

  const id = c.req.param("id");
  const { deviceName } = await c.req.json<{ deviceName?: string }>();
  const cleanName = deviceName?.trim();
  if (!cleanName) {
    return c.json({ error: "Device name cannot be empty" }, 400);
  }

  const db = getDb(c.env);
  await db
    .update(pushSubscriptions)
    .set({
      deviceName: cleanName,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(pushSubscriptions.id, id),
        eq(pushSubscriptions.userId, userId)
      )
    );

  return c.json({ ok: true, id, deviceName: cleanName });
});

// DELETE /api/alerts/push/subscriptions/:id — Revoke a specific registered device by subscription ID
alertsRoute.delete("/push/subscriptions/:id", async (c) => {
  const userId = c.get("user")?.id;
  if (!userId) return c.json({ error: "Unauthorized" }, 401);

  const id = c.req.param("id");
  const db = getDb(c.env);
  await db
    .delete(pushSubscriptions)
    .where(
      and(
        eq(pushSubscriptions.id, id),
        eq(pushSubscriptions.userId, userId)
      )
    );

  return c.json({ ok: true });
});

// DELETE /api/alerts/push/unsubscribe — Revoke a device push subscription by endpoint
alertsRoute.delete("/push/unsubscribe", async (c) => {
  const userId = c.get("user")?.id;
  if (!userId) return c.json({ error: "Unauthorized" }, 401);

  const body = await c.req.json<{ endpoint: string }>();
  if (!body.endpoint) {
    return c.json({ error: "Missing endpoint" }, 400);
  }

  const db = getDb(c.env);
  await db
    .delete(pushSubscriptions)
    .where(
      and(
        eq(pushSubscriptions.endpoint, body.endpoint),
        eq(pushSubscriptions.userId, userId)
      )
    );

  return c.json({ ok: true });
});

// POST /api/alerts/push/test — Send test push notification
alertsRoute.post("/push/test", async (c) => {
  const userId = c.get("user")?.id;
  if (!userId) return c.json({ error: "Unauthorized" }, 401);

  const count = await PushNotificationService.sendPushToUser(
    userId,
    {
      title: "Terminal Test Push Notification",
      body: "Web App Push notifications are active and ready on your device!",
      symbol: "TEST",
      price: 0,
      alertId: "test",
      timestamp: Date.now(),
    },
    c.env
  );

  return c.json({ ok: true, sentToDevices: count });
});

// ─── Write-Through DO RPC Mutations ──────────────────────────────────────────

// POST /api/alerts — Create alert
alertsRoute.post("/", async (c) => {
  const userId = c.get("user")?.id;
  if (!userId) return c.json({ error: "Unauthorized" }, 401);

  const input = await c.req.json();
  const stub = c.env.ALERTS_DO.get(c.env.ALERTS_DO.idFromName(`user:${userId}`));
  try {
    const alert = await stub.createAlert(input, userId);
    return c.json(alert, 201);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

// PATCH /api/alerts/:id — Update alert
alertsRoute.patch("/:id", async (c) => {
  const userId = c.get("user")?.id;
  if (!userId) return c.json({ error: "Unauthorized" }, 401);

  const id = c.req.param("id");
  const patch = await c.req.json();
  const stub = c.env.ALERTS_DO.get(c.env.ALERTS_DO.idFromName(`user:${userId}`));
  try {
    const alert = await stub.updateAlert(id, patch, userId);
    return c.json(alert);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

// DELETE /api/alerts/:id — Delete alert
alertsRoute.delete("/:id", async (c) => {
  const userId = c.get("user")?.id;
  if (!userId) return c.json({ error: "Unauthorized" }, 401);

  const id = c.req.param("id");
  const stub = c.env.ALERTS_DO.get(c.env.ALERTS_DO.idFromName(`user:${userId}`));
  try {
    await stub.deleteAlert(id, userId);
    return c.json({ ok: true });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

// POST /api/alerts/:id/toggle — Toggle active/paused
alertsRoute.post("/:id/toggle", async (c) => {
  const userId = c.get("user")?.id;
  if (!userId) return c.json({ error: "Unauthorized" }, 401);

  const id = c.req.param("id");
  const body = await c.req.json<{ status: "active" | "paused" }>();
  const stub = c.env.ALERTS_DO.get(c.env.ALERTS_DO.idFromName(`user:${userId}`));
  try {
    const alert = await stub.toggleAlert(id, body.status, userId);
    return c.json(alert);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

// POST /api/alerts/:id/test — Test fire alert
alertsRoute.post("/:id/test", async (c) => {
  const userId = c.get("user")?.id;
  if (!userId) return c.json({ error: "Unauthorized" }, 401);

  const id = c.req.param("id");
  const stub = c.env.ALERTS_DO.get(c.env.ALERTS_DO.idFromName(`user:${userId}`));
  try {
    await stub.testFire(id, userId);
    return c.json({ ok: true });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

// POST /api/alerts/simulate-tick — Simulates real-time price tick across chart and alerts
alertsRoute.post("/simulate-tick", async (c) => {
  const userId = c.get("user")?.id;
  if (!userId) return c.json({ error: "Unauthorized" }, 401);

  const body = await c.req.json<{ symbol?: string; ticker?: string; price: number }>();
  const symbol = body.symbol || body.ticker;
  const price = body.price;

  if (!symbol || typeof price !== "number" || Number.isNaN(price)) {
    return c.json({ error: "Missing required fields: symbol (or ticker) and price" }, 400);
  }

  // 1. Simulate on ChartDO so the chart moves in real-time
  try {
    const chartStub = c.env.CHART_DO.get(c.env.CHART_DO.idFromName("global"));
    await chartStub.simulateTick(symbol, price);
  } catch {}

  // 2. Direct evaluation in AlertsDO
  const stub = c.env.ALERTS_DO.get(c.env.ALERTS_DO.idFromName(`user:${userId}`));
  try {
    const res = await stub.simulateTick(symbol, price, userId);
    return c.json({ ok: true, symbol, price, firedCount: res.fired });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

// GET /api/alerts/simulate-tick — Browser URL convenience for testing
alertsRoute.get("/simulate-tick", async (c) => {
  const userId = c.get("user")?.id;
  if (!userId) return c.json({ error: "Unauthorized" }, 401);

  const symbol = c.req.query("symbol") || c.req.query("ticker");
  const priceStr = c.req.query("price");
  const price = priceStr ? Number(priceStr) : NaN;

  if (!symbol || Number.isNaN(price)) {
    return c.json(
      { error: "Usage: /api/alerts/simulate-tick?symbol=NSE:FCL&price=1395" },
      400,
    );
  }

  // 1. Simulate on ChartDO so the chart moves in real-time
  try {
    const chartStub = c.env.CHART_DO.get(c.env.CHART_DO.idFromName("global"));
    await chartStub.simulateTick(symbol, price);
  } catch {}

  // 2. Direct evaluation in AlertsDO
  const stub = c.env.ALERTS_DO.get(c.env.ALERTS_DO.idFromName(`user:${userId}`));
  try {
    const res = await stub.simulateTick(symbol, price, userId);
    return c.json({ ok: true, symbol, price, firedCount: res.fired });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

// ─── WebSocket Upgrade Forwarder ─────────────────────────────────────────────

// GET /api/alerts/ws — Forward to user's AlertsDO
alertsRoute.get("/ws", async (c) => {
  if (c.req.header("Upgrade")?.toLowerCase() !== "websocket") {
    return c.text("Expected WebSocket", 426);
  }

  let sessionData: Awaited<ReturnType<ReturnType<typeof getAuth>["api"]["getSession"]>> | null =
    null;
  try {
    sessionData = await getAuth(c.env, c.req.raw).api.getSession({ headers: c.req.raw.headers });
  } catch {
    /* fall through to token */
  }
  const token = c.req.query("token");
  if (!sessionData && token) {
    sessionData = (await validateToken(c.env, token, c.req.raw)) as typeof sessionData;
  }
  if (!sessionData?.user?.id) return c.text("Unauthorized", 401);

  const userId = sessionData.user.id;
  const stub = c.env.ALERTS_DO.get(c.env.ALERTS_DO.idFromName(`user:${userId}`));

  const headers = new Headers(c.req.raw.headers);
  headers.set("x-user-id", userId);
  return stub.fetch(new Request(c.req.raw, { headers }));
});

export default alertsRoute;
