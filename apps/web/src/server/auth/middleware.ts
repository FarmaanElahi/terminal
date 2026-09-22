/**
 * apps/web — Authentication and session verification middleware.
 * Zero non-null assertions (!).
 */
import type { Context, MiddlewareHandler } from "hono";
import { getAuth, toAuthCacheKey } from "./auth";
import type { Env } from "../env";

export interface AuthContextVariables {
  user: {
    id: string;
    name: string;
    email: string;
    role?: string | null;
    banned?: boolean | null;
  };
  session: {
    id: string;
    userId: string;
    token: string;
    expiresAt: Date;
  };
}

/**
 * Validates session from cookie or Authorization header.
 * Rejects unauthenticated requests with 401 Unauthorized.
 */
export const requireAuth: MiddlewareHandler<{
  Bindings: Env;
  Variables: AuthContextVariables;
}> = async (c, next) => {
  const auth = getAuth(c.env, c.req.raw);

  try {
    const sessionData = await auth.api.getSession({
      headers: c.req.raw.headers,
    });

    if (!sessionData || !sessionData.user || !sessionData.session) {
      return c.json({ error: "Unauthorized" }, 401);
    }

    if ((sessionData.user as any).banned) {
      return c.json({ error: "User is suspended" }, 403);
    }

    c.set("user", sessionData.user as AuthContextVariables["user"]);
    c.set("session", sessionData.session as AuthContextVariables["session"]);

    return next();
  } catch (err: any) {
    console.error("[auth:middleware] error verifying session:", err?.message || err);
    return c.json({ error: "Unauthorized" }, 401);
  }
};

/**
 * Requires the authenticated user to have the 'admin' role.
 * Rejects non-admin requests with 403 Forbidden.
 */
export const requireAdmin: MiddlewareHandler<{
  Bindings: Env;
  Variables: AuthContextVariables;
}> = async (c, next) => {
  const user = c.get("user");
  if (!user || user.role !== "admin") {
    return c.json({ error: "Forbidden: Administrator privileges required" }, 403);
  }
  return next();
};

/**
 * Validates a session token string (from query param or header).
 * Used primarily for WebSocket handshake verification.
 */
export async function validateToken(env: Env, token: string, request?: Request) {
  if (!token || typeof token !== "string") return null;

  // 1. Fast path: check KV cache directly if session is cached
  if (env.CACHE) {
    try {
      const cacheKey = toAuthCacheKey(token);
      let cached = await env.CACHE.get(cacheKey);
      if (!cached && cacheKey !== `session:${token}`) {
        // Fallback check during rollout
        cached = await env.CACHE.get(`session:${token}`);
      }
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed?.session && parsed?.user) {
          const expires = new Date(parsed.session.expiresAt);
          if (expires > new Date()) {
            return parsed;
          }
        }
      }
    } catch {}
  }

  // 2. Standard path: verify with Better Auth
  try {
    const auth = getAuth(env, request);
    const headers = new Headers({
      authorization: `Bearer ${token}`,
    });
    const sessionData = await auth.api.getSession({ headers });
    return sessionData;
  } catch {
    return null;
  }
}
