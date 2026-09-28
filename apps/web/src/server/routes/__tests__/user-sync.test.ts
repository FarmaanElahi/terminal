import { describe, expect, it, vi, beforeEach } from "vitest";
import { Hono } from "hono";
import userDataRoute from "../user-data";

let mockPrefRow: any = null;
let mockLayoutRow: any = null;

vi.mock("../../db/client", () => ({
  getDb: () => ({
    select: () => ({
      from: (table: any) => ({
        where: () => ({
          get: async () => {
            const tableName =
              table?.[Symbol.for("drizzle:Name")] ??
              table?._?.name ??
              table?.name;
            if (tableName === "user_preferences") return mockPrefRow;
            if (tableName === "user_layouts") return mockLayoutRow;
            return null;
          },
        }),
      }),
    }),
  }),
}));

describe("User Data Sync Routes (/api/user)", () => {
  let app: Hono<any>;

  beforeEach(() => {
    mockPrefRow = {
      userId: "test-user-123",
      data: JSON.stringify({ lists: [{ id: "l1", name: "Tech" }] }),
      revision: 5,
      updatedAt: new Date(1700000000000),
    };
    mockLayoutRow = {
      userId: "test-user-123",
      data: JSON.stringify({ activeLayoutId: "lay-1" }),
      revision: 3,
      updatedAt: new Date(1700000000000),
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

  it("returns user data bundle from D1 directly with 304 if ETag matches", async () => {
    // 1. Without ETag -> 200 OK + data
    const res = await app.request("/api/user/data");
    expect(res.status).toBe(200);
    const json = (await res.json()) as any;
    expect(json.ok).toBe(true);
    expect(json.data.combinedRevision).toBe(8);
    expect(res.headers.get("ETag")).toBe('"8"');

    // 2. With matching If-None-Match -> 304 Not Modified (0 bytes body)
    const res304 = await app.request(
      "/api/user/data",
      {
        headers: { "If-None-Match": '"8"' },
      },
    );
    expect(res304.status).toBe(304);
  });

  it("GET /sync serves as backwards-compatible alias for /data", async () => {
    const res = await app.request("/api/user/sync");
    expect(res.status).toBe(200);
    const json = (await res.json()) as any;
    expect(json.ok).toBe(true);
    expect(json.data.combinedRevision).toBe(8);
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
