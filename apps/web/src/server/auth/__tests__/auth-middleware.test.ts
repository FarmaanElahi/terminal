import { describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { requireAuth, requireAdmin, validateToken } from "../middleware";
import type { Env } from "../../env";

describe("Auth Middleware & Token Validation", () => {
  it("returns null when validateToken is called with empty or invalid token", async () => {
    const mockEnv = {
      CACHE: {
        get: vi.fn().mockResolvedValue(null),
      },
    } as unknown as Env;

    const res1 = await validateToken(mockEnv, "");
    expect(res1).toBeNull();

    const res2 = await validateToken(mockEnv, null as any);
    expect(res2).toBeNull();
  });

  it("retrieves valid session from KV cache without hitting D1", async () => {
    const futureDate = new Date(Date.now() + 60000).toISOString();
    const mockSessionPayload = JSON.stringify({
      session: {
        id: "sess_123",
        userId: "user_abc",
        token: "tok_xyz",
        expiresAt: futureDate,
      },
      user: {
        id: "user_abc",
        name: "Test Trader",
        email: "trader@test.com",
        role: "admin",
      },
    });

    const mockEnv = {
      CACHE: {
        get: vi.fn().mockResolvedValue(mockSessionPayload),
      },
    } as unknown as Env;

    const res = await validateToken(mockEnv, "tok_xyz");
    expect(res).not.toBeNull();
    expect(res?.user.id).toBe("user_abc");
    expect(res?.session.token).toBe("tok_xyz");
    expect(mockEnv.CACHE.get).toHaveBeenCalledWith("auth:session:tok_xyz");
  });

  it("ignores expired session in KV cache", async () => {
    const pastDate = new Date(Date.now() - 60000).toISOString();
    const mockExpiredPayload = JSON.stringify({
      session: {
        id: "sess_old",
        userId: "user_abc",
        token: "tok_old",
        expiresAt: pastDate,
      },
      user: {
        id: "user_abc",
        name: "Test Trader",
        email: "trader@test.com",
      },
    });

    const mockEnv = {
      CACHE: {
        get: vi.fn().mockResolvedValue(mockExpiredPayload),
      },
    } as unknown as Env;

    const res = await validateToken(mockEnv, "tok_old");
    // Expired in KV, falls through and returns null
    expect(res).toBeNull();
  });

  it("blocks unauthenticated requests with 401 Unauthorized", async () => {
    const app = new Hono<{ Bindings: Env; Variables: any }>();
    app.use("/api/protected", requireAuth);
    app.get("/api/protected", (c) => c.text("secret data"));

    const mockEnv = {
      BETTER_AUTH_SECRET: "test-secret-value-32-chars-long",
      DB: {
        prepare: vi.fn(),
      },
      CACHE: {
        get: vi.fn().mockResolvedValue(null),
      },
    } as unknown as Env;

    const res = await app.request("/api/protected", {}, mockEnv);
    expect(res.status).toBe(401);
    const json = (await res.json()) as { error: string };
    expect(json.error).toBe("Unauthorized");
  });

  it("blocks non-admin user from admin-only routes with 403 Forbidden", async () => {
    const app = new Hono<{ Bindings: Env; Variables: any }>();
    app.use("/api/admin/*", async (c, next) => {
      // Simulate standard user session injected by auth
      c.set("user", {
        id: "u1",
        name: "Standard User",
        email: "user@test.com",
        role: "user",
      });
      return next();
    });
    app.use("/api/admin/*", requireAdmin);
    app.get("/api/admin/users", (c) => c.text("all users"));

    const res = await app.request("/api/admin/users");
    expect(res.status).toBe(403);
    const json = (await res.json()) as { error: string };
    expect(json.error).toContain("Administrator privileges required");
  });

  it("allows admin user to access admin-only routes", async () => {
    const app = new Hono<{ Bindings: Env; Variables: any }>();
    app.use("/api/admin/*", async (c, next) => {
      // Simulate admin session injected by auth
      c.set("user", {
        id: "admin1",
        name: "Admin User",
        email: "admin@test.com",
        role: "admin",
      });
      return next();
    });
    app.use("/api/admin/*", requireAdmin);
    app.get("/api/admin/users", (c) => c.json({ ok: true }));

    const res = await app.request("/api/admin/users");
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean };
    expect(json.ok).toBe(true);
  });

  it("throws an error when BETTER_AUTH_SECRET is missing from environment bindings", async () => {
    const { getAuth } = await import("../auth.js");
    const mockEnvWithoutSecret = {
      DB: {
        prepare: vi.fn(),
      },
    } as unknown as Env;

    expect(() => getAuth(mockEnvWithoutSecret)).toThrow(
      "BETTER_AUTH_SECRET is not configured in environment bindings",
    );
  });

  it("correctly prefixes all KV cache entries via toAuthCacheKey", async () => {
    const { toAuthCacheKey } = await import("../auth.js");

    // Bare session tokens
    expect(toAuthCacheKey("tok_123456789")).toBe("auth:session:tok_123456789");
    expect(toAuthCacheKey("session:tok_123456789")).toBe("auth:session:tok_123456789");

    // Active sessions index
    expect(toAuthCacheKey("active-sessions-user_abc")).toBe("auth:active-sessions:user_abc");

    // Verification challenges
    expect(toAuthCacheKey("verification:challenge_xyz")).toBe("auth:verification:challenge_xyz");

    // Rate limiting
    expect(toAuthCacheKey("rate-limit:signin:127.0.0.1")).toBe("auth:rate-limit:signin:127.0.0.1");

    // Idempotent if already prefixed
    expect(toAuthCacheKey("auth:session:tok_abc")).toBe("auth:session:tok_abc");
    expect(toAuthCacheKey("auth:active-sessions:u1")).toBe("auth:active-sessions:u1");
  });
});
