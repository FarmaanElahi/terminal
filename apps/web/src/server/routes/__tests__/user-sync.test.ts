import { describe, expect, it, vi, beforeEach } from "vitest";
import { Hono } from "hono";
import userDataRoute from "../user-data";

describe("User Data Sync Routes (/api/user)", () => {
  let app: Hono<any>;
  let mockKV: Map<string, string>;
  let mockPreferencesDb: Map<string, any>;
  let mockLayoutsDb: Map<string, any>;

  beforeEach(() => {
    mockKV = new Map();
    mockPreferencesDb = new Map();
    mockLayoutsDb = new Map();

    const mockEnv = {
      CACHE: {
        get: vi.fn(async (key: string) => mockKV.get(key) || null),
        put: vi.fn(async (key: string, val: string) => {
          mockKV.set(key, val);
        }),
      },
      DB: {},
    };

    app = new Hono();
    // Simulate requireAuth setting user
    app.use("*", async (c, next) => {
      c.set("user", { id: "test-user-123", name: "Tester", email: "test@example.com" });
      return next();
    });
    app.route("/api/user", userDataRoute);
  });

  it("handles missing user by returning 401 when unauthenticated", async () => {
    const unauthedApp = new Hono();
    unauthedApp.route("/api/user", userDataRoute);

    const res = await unauthedApp.request("/api/user/sync");
    expect(res.status).toBe(401);
  });

  it("returns cached sync bundle from KV cache directly with 304 if ETag matches", async () => {
    const testUserId = "test-user-123";
    const cachedBundle = {
      preferences: { lists: [{ id: "l1", name: "Tech" }] },
      preferencesRevision: 5,
      preferencesUpdatedAt: 1700000000,
      layouts: { activeLayoutId: "lay-1" },
      layoutsRevision: 3,
      layoutsUpdatedAt: 1700000000,
      combinedRevision: 8,
    };
    mockKV.set(`user:sync:${testUserId}`, JSON.stringify(cachedBundle));

    const mockEnv = {
      CACHE: {
        get: vi.fn(async (k: string) => mockKV.get(k) || null),
        put: vi.fn(async (k: string, v: string) => mockKV.set(k, v)),
      },
    };

    // 1. Without ETag -> 200 OK + data
    const res = await app.request("/api/user/sync", {}, mockEnv);
    expect(res.status).toBe(200);
    const json = (await res.json()) as any;
    expect(json.ok).toBe(true);
    expect(json.data.combinedRevision).toBe(8);
    expect(res.headers.get("ETag")).toBe('"8"');

    // 2. With matching If-None-Match -> 304 Not Modified (0 bytes body)
    const res304 = await app.request(
      "/api/user/sync",
      {
        headers: { "If-None-Match": '"8"' },
      },
      mockEnv,
    );
    expect(res304.status).toBe(304);
  });

  it("rejects PUT /preferences without valid data object", async () => {
    const res = await app.request("/api/user/preferences", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });

  it("rejects PUT /layouts without valid data object", async () => {
    const res = await app.request("/api/user/layouts", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });
});
