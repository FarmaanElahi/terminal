import { describe, expect, it } from "vitest";

import { handleHttp } from "../src/http";
import { loadConfig, type WorkerEnv } from "../src/protocol";

const env: WorkerEnv = {};
const cfg = loadConfig(env);
const EXT_ORIGIN = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";

function withOrigin(init: RequestInit = {}): RequestInit {
  const h = new Headers(init.headers);
  h.set("Origin", EXT_ORIGIN);
  return { ...init, headers: h };
}

describe("CORS", () => {
  it("echoes a chrome-extension origin back when it matches the default pattern", async () => {
    const res = await handleHttp(
      new Request("https://w/health", withOrigin()),
      env,
      cfg,
    );
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(EXT_ORIGIN);
    expect(res.headers.get("Vary")).toBe("Origin");
  });

  it("does not set Allow-Origin for an unrelated origin", async () => {
    const res = await handleHttp(
      new Request("https://w/health", { headers: { Origin: "https://evil.example" } }),
      env,
      cfg,
    );
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(null);
  });

  it("answers OPTIONS preflight", async () => {
    const res = await handleHttp(
      new Request("https://w/postback", {
        method: "OPTIONS",
        headers: { Origin: EXT_ORIGIN },
      }),
      env,
      cfg,
    );
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Methods")).toContain("POST");
  });
});

describe("/health", () => {
  it("returns 200 with timestamp", async () => {
    const res = await handleHttp(
      new Request("https://w/health", withOrigin()),
      env,
      cfg,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; ts: number };
    expect(body.ok).toBe(true);
    expect(typeof body.ts).toBe("number");
  });
});

describe("/postback", () => {
  it("500s when KITE_POSTBACK DO is not bound", async () => {
    const res = await handleHttp(
      new Request("https://w/postback", {
        method: "POST",
        headers: {
          Origin: EXT_ORIGIN,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ user_id: "U1", order_id: "O1", status: "COMPLETE" }),
      }),
      env,
      cfg,
    );
    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("KITE_POSTBACK");
  });
});

describe("removed routes", () => {
  it("/oauth/exchange returns 404 (now handled in-extension)", async () => {
    const res = await handleHttp(
      new Request("https://w/oauth/exchange", {
        method: "POST",
        headers: { Origin: EXT_ORIGIN },
        body: "{}",
      }),
      env,
      cfg,
    );
    expect(res.status).toBe(404);
  });
  it("/api/orders returns 404 (no more proxy)", async () => {
    const res = await handleHttp(
      new Request("https://w/api/orders", withOrigin()),
      env,
      cfg,
    );
    expect(res.status).toBe(404);
  });
});
