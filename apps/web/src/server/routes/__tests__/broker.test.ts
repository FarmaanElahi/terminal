import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import brokerRoute, { maskApiKey } from "../broker";

describe("Broker Server Routes (/api/broker)", () => {
  it("masks api keys securely hiding sensitive characters", () => {
    expect(maskApiKey("kite_my_super_secret_key_123")).toBe("kit****123");
    expect(maskApiKey("short")).toBe("******");
    expect(maskApiKey("")).toBe("******");
  });

  it("returns 401 when unauthenticated", async () => {
    const unauthedApp = new Hono();
    unauthedApp.route("/api/broker", brokerRoute);

    const res = await unauthedApp.request("/api/broker/accounts");
    expect(res.status).toBe(401);
  });

  it("rejects POST /accounts without required fields", async () => {
    const app = new Hono<any>();
    app.use("*", async (c, next) => {
      c.set("user", { id: "user-1", name: "User" });
      return next();
    });
    app.route("/api/broker", brokerRoute);

    const res = await app.request("/api/broker/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label: "My Kite" }),
    });

    expect(res.status).toBe(400);
    const json = (await res.json()) as any;
    expect(json.ok).toBe(false);
    expect(json.error).toContain("required");
  });

  it("rejects POST /accounts with unsupported broker enum", async () => {
    const app = new Hono<any>();
    app.use("*", async (c, next) => {
      c.set("user", { id: "user-1", name: "User" });
      return next();
    });
    app.route("/api/broker", brokerRoute);

    const res = await app.request("/api/broker/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        label: "Crypto",
        broker: "binance",
        apiKey: "key123",
        apiSecret: "sec123",
      }),
    });

    expect(res.status).toBe(400);
    const json = (await res.json()) as any;
    expect(json.ok).toBe(false);
    expect(json.error).toContain("Invalid broker");
  });

  it("returns 404 when updating non-existent account with PUT /accounts/:id", async () => {
    const app = new Hono<any>();
    app.use("*", async (c, next) => {
      c.set("user", { id: "user-1", name: "User" });
      c.env = {
        DB: {
          prepare: () => ({
            bind: () => ({
              all: async () => ({ results: [] }),
              first: async () => null,
              run: async () => ({ success: true }),
              raw: async () => [],
            }),
          }),
        },
      };
      return next();
    });
    app.route("/api/broker", brokerRoute);

    const res = await app.request("/api/broker/accounts/non-existent-id", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label: "Updated Label" }),
    });

    expect(res.status).toBe(404);
    const json = (await res.json()) as any;
    expect(json.ok).toBe(false);
    expect(json.error).toBe("Account not found");
  });
});
