/**
 * apps/web — Custom auth & admin routes.
 * Handles registration status, user management, invitations, and system registration toggles.
 */
import { Hono } from "hono";
import { eq, desc, and, isNull } from "drizzle-orm";
import { getDb, schema } from "../db/client";
import { requireAuth, requireAdmin } from "./middleware";
import { toAuthCacheKey } from "./auth";
import type { Env } from "../env";
import type { AuthContextVariables } from "./middleware";

export const authRoutes = new Hono<{
  Bindings: Env;
  Variables: AuthContextVariables;
}>();

// ─── Public Status Endpoint ──────────────────────────────────────────────────
authRoutes.get("/registration-status", async (c) => {
  const db = getDb(c.env);

  try {
    // Check if any passkey has been successfully registered
    const passkeys = await db.select({ id: schema.passkey.id }).from(schema.passkey).limit(1);
    const hasUsers = passkeys.length > 0;

    let allowRegistration = false;
    if (!hasUsers) {
      // 0 passkeys registered in system -> allow initial bootstrap
      allowRegistration = true;
    } else {
      const setting = await db
        .select()
        .from(schema.systemSettings)
        .where(eq(schema.systemSettings.key, "allowPublicRegistration"))
        .get();
      allowRegistration = setting?.value === "true";
    }

    return c.json({
      hasUsers,
      allowRegistration,
    });
  } catch (err: any) {
    console.error("[auth:registration-status] error:", err?.message || err);
    return c.json({ hasUsers: false, allowRegistration: true });
  }
});

// ─── Admin User Management Routes ─────────────────────────────────────────────
export const adminRoutes = new Hono<{
  Bindings: Env;
  Variables: AuthContextVariables;
}>();

// Apply auth + admin guard
adminRoutes.use("*", requireAuth, requireAdmin);

/**
 * List all users with their passkey count and roles
 */
adminRoutes.get("/users", async (c) => {
  const db = getDb(c.env);

  try {
    const users = await db
      .select({
        id: schema.user.id,
        name: schema.user.name,
        email: schema.user.email,
        role: schema.user.role,
        banned: schema.user.banned,
        createdAt: schema.user.createdAt,
      })
      .from(schema.user)
      .orderBy(desc(schema.user.createdAt));

    const passkeys = await db.select().from(schema.passkey);

    const userList = users.map((u) => ({
      ...u,
      passkeysCount: passkeys.filter((p) => p.userId === u.id).length,
    }));

    return c.json({ users: userList });
  } catch (err: any) {
    return c.json({ error: err?.message || "Failed to list users" }, 500);
  }
});

/**
 * Change a user's role (admin <-> user)
 */
adminRoutes.post("/users/:id/role", async (c) => {
  const targetId = c.req.param("id");
  const { role } = await c.req.json<{ role: string }>();

  if (role !== "admin" && role !== "user") {
    return c.json({ error: "Invalid role. Must be 'admin' or 'user'" }, 400);
  }

  const currentUser = c.get("user");
  if (currentUser.id === targetId && role !== "admin") {
    return c.json({ error: "Cannot revoke your own admin permissions" }, 400);
  }

  const db = getDb(c.env);
  await db
    .update(schema.user)
    .set({ role, updatedAt: new Date() })
    .where(eq(schema.user.id, targetId));

  return c.json({ success: true, targetId, role });
});

/**
 * Ban or unban a user
 */
adminRoutes.post("/users/:id/ban", async (c) => {
  const targetId = c.req.param("id");
  const { banned, banReason } = await c.req.json<{ banned: boolean; banReason?: string }>();

  const currentUser = c.get("user");
  if (currentUser.id === targetId && banned) {
    return c.json({ error: "Cannot ban your own account" }, 400);
  }

  const db = getDb(c.env);
  await db
    .update(schema.user)
    .set({
      banned: !!banned,
      banReason: banReason || null,
      updatedAt: new Date(),
    })
    .where(eq(schema.user.id, targetId));

  // If banned, invalidate all user sessions from D1 and cache
  if (banned) {
    const userSessions = await db
      .select()
      .from(schema.session)
      .where(eq(schema.session.userId, targetId));
    for (const s of userSessions) {
      if (c.env.CACHE) {
        await c.env.CACHE.delete(toAuthCacheKey(s.token)).catch(() => {});
        await c.env.CACHE.delete(`session:${s.token}`).catch(() => {});
      }
    }
    if (c.env.CACHE) {
      await c.env.CACHE.delete(toAuthCacheKey(`active-sessions-${targetId}`)).catch(() => {});
    }
    await db.delete(schema.session).where(eq(schema.session.userId, targetId));
  }

  return c.json({ success: true, targetId, banned });
});

/**
 * Delete a user
 */
adminRoutes.delete("/users/:id", async (c) => {
  const targetId = c.req.param("id");
  const currentUser = c.get("user");
  if (currentUser.id === targetId) {
    return c.json({ error: "Cannot delete your own account" }, 400);
  }

  const db = getDb(c.env);
  if (c.env.CACHE) {
    const userSessions = await db
      .select({ token: schema.session.token })
      .from(schema.session)
      .where(eq(schema.session.userId, targetId));
    for (const s of userSessions) {
      await c.env.CACHE.delete(toAuthCacheKey(s.token)).catch(() => {});
      await c.env.CACHE.delete(`session:${s.token}`).catch(() => {});
    }
    await c.env.CACHE.delete(toAuthCacheKey(`active-sessions-${targetId}`)).catch(() => {});
  }
  await db.delete(schema.user).where(eq(schema.user.id, targetId));

  return c.json({ success: true, targetId });
});

/**
 * List invitations
 */
adminRoutes.get("/invitations", async (c) => {
  const db = getDb(c.env);
  const invites = await db
    .select()
    .from(schema.invitations)
    .orderBy(desc(schema.invitations.createdAt));

  return c.json({ invitations: invites });
});

/**
 * Create a new single-use invitation link
 */
adminRoutes.post("/invitations", async (c) => {
  const { email, role } = await c.req.json<{ email?: string; role?: string }>();
  const db = getDb(c.env);
  const currentUser = c.get("user");

  const token = crypto.randomUUID().replace(/-/g, "");
  // Expires in 7 days
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const invite = {
    id: crypto.randomUUID(),
    email: email ? email.trim().toLowerCase() : null,
    token,
    role: role === "admin" ? "admin" : "user",
    expiresAt,
    createdBy: currentUser.id,
    createdAt: new Date(),
  };

  await db.insert(schema.invitations).values(invite);

  return c.json({
    success: true,
    invitation: invite,
  });
});

/**
 * Revoke an invitation
 */
adminRoutes.delete("/invitations/:id", async (c) => {
  const id = c.req.param("id");
  const db = getDb(c.env);
  await db.delete(schema.invitations).where(eq(schema.invitations.id, id));
  return c.json({ success: true, id });
});

/**
 * Get registration settings
 */
adminRoutes.get("/settings", async (c) => {
  const db = getDb(c.env);
  const setting = await db
    .select()
    .from(schema.systemSettings)
    .where(eq(schema.systemSettings.key, "allowPublicRegistration"))
    .get();

  return c.json({
    allowPublicRegistration: setting?.value === "true",
  });
});

/**
 * Update registration settings
 */
adminRoutes.post("/settings", async (c) => {
  const { allowPublicRegistration } = await c.req.json<{
    allowPublicRegistration: boolean;
  }>();

  const db = getDb(c.env);
  await db
    .insert(schema.systemSettings)
    .values({
      key: "allowPublicRegistration",
      value: allowPublicRegistration ? "true" : "false",
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: schema.systemSettings.key,
      set: {
        value: allowPublicRegistration ? "true" : "false",
        updatedAt: new Date(),
      },
    });

  return c.json({
    success: true,
    allowPublicRegistration: !!allowPublicRegistration,
  });
});

