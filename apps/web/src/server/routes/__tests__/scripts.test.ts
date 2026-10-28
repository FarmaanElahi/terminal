import { beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";

const fake = vi.hoisted(() => ({
  listScripts: vi.fn(),
  getScript: vi.fn(),
  createScript: vi.fn(),
  updateScript: vi.fn(),
  deleteScript: vi.fn(),
}));

vi.mock("../../db/client", () => ({ getDb: () => ({}) }));
vi.mock("../../scripts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../scripts")>();
  return { ...actual, ...fake };
});

import scriptsRoute from "../scripts";
import { ScriptNameConflictError } from "../../scripts";

const row = {
  id: "s1",
  userId: "u1",
  name: "EMA Cross",
  nameKey: "ema cross",
  source: "//@version=6\nindicator(\"EMA Cross\")",
  language: "pine",
  version: 2,
  isFavorite: false,
  createdAt: new Date(1700000000000),
  updatedAt: new Date(1700000001000),
};

describe("/api/scripts", () => {
  let app: Hono<any>;

  beforeEach(() => {
    vi.clearAllMocks();
    app = new Hono();
    app.use("*", async (c, next) => {
      c.set("user", { id: "u1", name: "Tester", email: "test@example.com" });
      return next();
    });
    app.route("/api/scripts", scriptsRoute);
  });

  it("returns manifest metadata without source by default", async () => {
    fake.listScripts.mockResolvedValue([row]);
    const res = await app.request("/api/scripts/manifest");
    expect(res.status).toBe(200);
    const json = (await res.json()) as any;
    expect(json.data[0].id).toBe("s1");
    expect(json.data[0].script).toBeUndefined();
    expect(json.data[0].addable).toBe(true);
  });

  it("includes source when Vela asks for it", async () => {
    fake.listScripts.mockResolvedValue([row]);
    const res = await app.request("/api/scripts/manifest?include=source");
    const json = (await res.json()) as any;
    expect(json.data[0].script).toContain("@version=6");
  });

  it("returns 404 for a missing script", async () => {
    fake.getScript.mockResolvedValue(null);
    const res = await app.request("/api/scripts/missing");
    expect(res.status).toBe(404);
  });

  it("validates create bodies", async () => {
    const res = await app.request("/api/scripts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "" }),
    });
    expect(res.status).toBe(400);
    expect(fake.createScript).not.toHaveBeenCalled();
  });

  it("creates a script", async () => {
    fake.createScript.mockResolvedValue(row);
    const res = await app.request("/api/scripts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "EMA Cross", source: row.source }),
    });
    expect(res.status).toBe(201);
    expect(((await res.json()) as any).data.name).toBe("EMA Cross");
  });

  it("maps a duplicate name to 409", async () => {
    fake.createScript.mockRejectedValue(new ScriptNameConflictError());
    const res = await app.request("/api/scripts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "EMA Cross", source: row.source }),
    });
    expect(res.status).toBe(409);
  });

  it("updates and deletes", async () => {
    fake.updateScript.mockResolvedValue(row);
    fake.deleteScript.mockResolvedValue(true);

    const put = await app.request("/api/scripts/s1", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: row.source }),
    });
    expect(put.status).toBe(200);

    const del = await app.request("/api/scripts/s1", { method: "DELETE" });
    expect(del.status).toBe(200);
  });

  it("rejects unauthenticated calls", async () => {
    const unauthenticated = new Hono();
    unauthenticated.route("/api/scripts", scriptsRoute);
    const res = await unauthenticated.request("/api/scripts/manifest");
    expect(res.status).toBe(401);
  });
});
