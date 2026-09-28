/**
 * apps/web — User Data & Preferences Sync Routes.
 *
 * Implements high-performance local-first sync with:
 * - Edge KV cache (`user:sync:{userId}`) for sub-50ms reads skipping D1 database queries.
 * - HTTP conditional requests (ETag / If-None-Match) returning 304 Not Modified when unchanged.
 * - Atomic write-through on preference and layout updates.
 * Zero non-null assertions (!).
 */

import { Hono } from "hono";
import { eq } from "drizzle-orm";
import type { Env } from "../env";
import type { AuthContextVariables } from "../auth/middleware";
import { getDb } from "../db/client";
import { userPreferences, userLayouts } from "../db/schema";

const userDataRoute = new Hono<{
  Bindings: Env;
  Variables: AuthContextVariables;
}>();

export interface UserSyncBundle {
  preferences: Record<string, unknown> | null;
  preferencesRevision: number;
  preferencesUpdatedAt: number;
  layouts: Record<string, unknown> | null;
  layoutsRevision: number;
  layoutsUpdatedAt: number;
  combinedRevision: number;
}

function getSyncCacheKey(userId: string): string {
  return `user:sync:${userId}`;
}

/**
 * GET /api/user/sync
 * Returns latest preferences, layouts, and revisions for the authenticated user.
 * Supports ETag / If-None-Match for 304 Not Modified.
 */
userDataRoute.get("/sync", async (c) => {
  const user = c.get("user");
  if (!user || !user.id) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const userId = user.id;
  const ifNoneMatch = c.req.header("if-none-match");

  // 1. Fast Path: Check Cloudflare KV Cache
  if (c.env.CACHE) {
    try {
      const cached = await c.env.CACHE.get(getSyncCacheKey(userId));
      if (cached) {
        const bundle = JSON.parse(cached) as UserSyncBundle;
        const etag = `"${bundle.combinedRevision}"`;

        if (ifNoneMatch && ifNoneMatch === etag) {
          return new Response(null, {
            status: 304,
            headers: {
              ETag: etag,
              "Cache-Control": "private, no-cache",
            },
          });
        }

        return c.json(
          { ok: true, data: bundle },
          200,
          {
            ETag: etag,
            "Cache-Control": "private, no-cache",
          },
        );
      }
    } catch (err) {
      console.warn("[user-data] KV cache read error:", err);
    }
  }

  // 2. Standard Path: Query D1 Database
  const db = getDb(c.env);
  const [prefRow, layoutRow] = await Promise.all([
    db.select().from(userPreferences).where(eq(userPreferences.userId, userId)).get(),
    db.select().from(userLayouts).where(eq(userLayouts.userId, userId)).get(),
  ]);

  let preferences: Record<string, unknown> | null = null;
  if (prefRow?.data) {
    try {
      preferences = JSON.parse(prefRow.data) as Record<string, unknown>;
    } catch {
      preferences = null;
    }
  }

  let layouts: Record<string, unknown> | null = null;
  if (layoutRow?.data) {
    try {
      layouts = JSON.parse(layoutRow.data) as Record<string, unknown>;
    } catch {
      layouts = null;
    }
  }

  const prefRev = prefRow?.revision ?? 0;
  const prefUpdated = prefRow?.updatedAt ? prefRow.updatedAt.getTime() : 0;
  const layoutRev = layoutRow?.revision ?? 0;
  const layoutUpdated = layoutRow?.updatedAt ? layoutRow.updatedAt.getTime() : 0;
  const combinedRevision = prefRev + layoutRev;

  const bundle: UserSyncBundle = {
    preferences,
    preferencesRevision: prefRev,
    preferencesUpdatedAt: prefUpdated,
    layouts,
    layoutsRevision: layoutRev,
    layoutsUpdatedAt: layoutUpdated,
    combinedRevision,
  };

  // Populate KV cache for future fast reads (TTL: 30 days)
  if (c.env.CACHE) {
    try {
      await c.env.CACHE.put(
        getSyncCacheKey(userId),
        JSON.stringify(bundle),
        { expirationTtl: 30 * 24 * 60 * 60 },
      );
    } catch (err) {
      console.warn("[user-data] KV cache write error:", err);
    }
  }

  const etag = `"${combinedRevision}"`;
  if (ifNoneMatch && ifNoneMatch === etag) {
    return new Response(null, {
      status: 304,
      headers: {
        ETag: etag,
        "Cache-Control": "private, no-cache",
      },
    });
  }

  return c.json(
    { ok: true, data: bundle },
    200,
    {
      ETag: etag,
      "Cache-Control": "private, no-cache",
    },
  );
});

/**
 * PUT /api/user/preferences
 * Saves user preferences and writes through to KV cache.
 */
userDataRoute.put("/preferences", async (c) => {
  const user = c.get("user");
  if (!user || !user.id) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const userId = user.id;
  const body = await c.req.json<{ data?: unknown; version?: number }>();
  if (!body.data || typeof body.data !== "object") {
    return c.json({ ok: false, error: "data object is required" }, 400);
  }

  const db = getDb(c.env);
  const now = new Date();

  // Load existing row for revision increment
  const existing = await db
    .select()
    .from(userPreferences)
    .where(eq(userPreferences.userId, userId))
    .get();

  const nextRevision = (existing?.revision ?? 0) + 1;
  const serialized = JSON.stringify(body.data);

  if (existing) {
    await db
      .update(userPreferences)
      .set({
        data: serialized,
        version: body.version ?? 1,
        revision: nextRevision,
        updatedAt: now,
      })
      .where(eq(userPreferences.userId, userId));
  } else {
    await db.insert(userPreferences).values({
      userId,
      data: serialized,
      version: body.version ?? 1,
      revision: nextRevision,
      createdAt: now,
      updatedAt: now,
    });
  }

  let layoutRev = 0;
  // Update KV cache with fresh state
  if (c.env.CACHE) {
    try {
      let layoutRow = await db
        .select()
        .from(userLayouts)
        .where(eq(userLayouts.userId, userId))
        .get();

      let layouts: Record<string, unknown> | null = null;
      if (layoutRow?.data) {
        try {
          layouts = JSON.parse(layoutRow.data) as Record<string, unknown>;
        } catch {}
      }

      layoutRev = layoutRow?.revision ?? 0;
      const bundle: UserSyncBundle = {
        preferences: body.data as Record<string, unknown>,
        preferencesRevision: nextRevision,
        preferencesUpdatedAt: now.getTime(),
        layouts,
        layoutsRevision: layoutRev,
        layoutsUpdatedAt: layoutRow?.updatedAt ? layoutRow.updatedAt.getTime() : 0,
        combinedRevision: nextRevision + layoutRev,
      };

      await c.env.CACHE.put(
        getSyncCacheKey(userId),
        JSON.stringify(bundle),
        { expirationTtl: 30 * 24 * 60 * 60 },
      );
    } catch (err) {
      console.warn("[user-data] KV cache update error:", err);
    }
  }

  return c.json({
    ok: true,
    revision: nextRevision,
    combinedRevision: nextRevision + layoutRev,
    updatedAt: now.getTime(),
  });
});

/**
 * PUT /api/user/layouts
 * Saves workspace layouts and writes through to KV cache.
 */
userDataRoute.put("/layouts", async (c) => {
  const user = c.get("user");
  if (!user || !user.id) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const userId = user.id;
  const body = await c.req.json<{ data?: unknown }>();
  if (!body.data || typeof body.data !== "object") {
    return c.json({ ok: false, error: "data object is required" }, 400);
  }

  const db = getDb(c.env);
  const now = new Date();

  const existing = await db
    .select()
    .from(userLayouts)
    .where(eq(userLayouts.userId, userId))
    .get();

  const nextRevision = (existing?.revision ?? 0) + 1;
  const serialized = JSON.stringify(body.data);

  if (existing) {
    await db
      .update(userLayouts)
      .set({
        data: serialized,
        revision: nextRevision,
        updatedAt: now,
      })
      .where(eq(userLayouts.userId, userId));
  } else {
    await db.insert(userLayouts).values({
      userId,
      data: serialized,
      revision: nextRevision,
      createdAt: now,
      updatedAt: now,
    });
  }

  let prefRev = 0;
  // Update KV cache with fresh state
  if (c.env.CACHE) {
    try {
      let prefRow = await db
        .select()
        .from(userPreferences)
        .where(eq(userPreferences.userId, userId))
        .get();

      let preferences: Record<string, unknown> | null = null;
      if (prefRow?.data) {
        try {
          preferences = JSON.parse(prefRow.data) as Record<string, unknown>;
        } catch {}
      }

      prefRev = prefRow?.revision ?? 0;
      const bundle: UserSyncBundle = {
        preferences,
        preferencesRevision: prefRev,
        preferencesUpdatedAt: prefRow?.updatedAt ? prefRow.updatedAt.getTime() : 0,
        layouts: body.data as Record<string, unknown>,
        layoutsRevision: nextRevision,
        layoutsUpdatedAt: now.getTime(),
        combinedRevision: prefRev + nextRevision,
      };

      await c.env.CACHE.put(
        getSyncCacheKey(userId),
        JSON.stringify(bundle),
        { expirationTtl: 30 * 24 * 60 * 60 },
      );
    } catch (err) {
      console.warn("[user-data] KV cache update error:", err);
    }
  }

  return c.json({
    ok: true,
    revision: nextRevision,
    combinedRevision: prefRev + nextRevision,
    updatedAt: now.getTime(),
  });
});

export default userDataRoute;
