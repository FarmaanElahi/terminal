import { describe, expect, it, vi } from "vitest";
import kiteRoute from "../kite.js";

describe("Kite Server Routes (/api/kite)", () => {
  it("rejects session token exchange without required fields", async () => {
    const res = await kiteRoute.request("/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ apiKey: "key", requestToken: "" }),
    });

    expect(res.status).toBe(400);
    const json = await res.json() as { ok: boolean; error: string };
    expect(json.ok).toBe(false);
    expect(json.error).toContain("required");
  });

  it("rejects proxy request without endpoint or credentials", async () => {
    const res = await kiteRoute.request("/proxy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: "/orders" }),
    });

    expect(res.status).toBe(400);
    const json = await res.json() as { ok: boolean; error: string };
    expect(json.ok).toBe(false);
  });

  it("rejects unauthorized proxy endpoint not in whitelist", async () => {
    const res = await kiteRoute.request("/proxy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        endpoint: "/evil/path",
        apiKey: "key",
        accessToken: "token",
      }),
    });

    expect(res.status).toBe(403);
    const json = await res.json() as { ok: boolean; error: string };
    expect(json.ok).toBe(false);
    expect(json.error).toContain("whitelist");
  });

  it("rejects path traversal attempts", async () => {
    const res = await kiteRoute.request("/proxy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        endpoint: "/orders/../admin",
        apiKey: "key",
        accessToken: "token",
      }),
    });

    expect(res.status).toBe(403);
  });
});
