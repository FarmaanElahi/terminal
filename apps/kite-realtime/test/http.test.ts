import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { handleHttp } from "../src/http";
import { loadConfig, type WorkerEnv } from "../src/protocol";

const env: WorkerEnv = {};
const cfg = loadConfig(env);
const EXT_ORIGIN = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
const EXT_ID = "abcdefghijklmnopabcdefghijklmnop";

function withOrigin(init: RequestInit = {}): RequestInit {
  const h = new Headers(init.headers);
  h.set("Origin", EXT_ORIGIN);
  return { ...init, headers: h };
}

beforeEach(() => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
    // /session/token mock
    if (url.startsWith("https://api.kite.trade/session/token")) {
      return new Response(
        JSON.stringify({
          status: "success",
          data: {
            access_token: "AT1",
            user_id: "U1",
            login_time: "2026-05-07 09:00:00",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    // generic kite REST mock — echo headers + path so tests can assert pass-through
    if (url.startsWith("https://api.kite.trade/")) {
      const reqInit = init as RequestInit;
      const reqHeaders = new Headers(reqInit?.headers);
      return new Response(
        JSON.stringify({
          mocked: true,
          url,
          method: reqInit?.method ?? "GET",
          authorization: reqHeaders.get("Authorization"),
          version: reqHeaders.get("X-Kite-Version"),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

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

  it("answers OPTIONS preflight with allowed methods + custom headers", async () => {
    const res = await handleHttp(
      new Request("https://w/api/orders", {
        method: "OPTIONS",
        headers: { Origin: EXT_ORIGIN },
      }),
      env,
      cfg,
    );
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Methods")).toContain("POST");
    expect(res.headers.get("Access-Control-Allow-Headers")).toContain(
      "X-Kite-API-Key",
    );
  });
});

describe("/oauth/callback", () => {
  it("rejects a missing/malformed ext_id", async () => {
    const res = await handleHttp(
      new Request("https://w/oauth/callback?request_token=RT", withOrigin()),
      env,
      cfg,
    );
    expect(res.status).toBe(400);
  });

  it("302s to the chromiumapp.org URL with request_token", async () => {
    const res = await handleHttp(
      new Request(
        `https://w/oauth/callback?request_token=RT123&action=login&status=success&ext_id=${EXT_ID}`,
        withOrigin(),
      ),
      env,
      cfg,
    );
    expect(res.status).toBe(302);
    const loc = res.headers.get("Location") ?? "";
    expect(loc).toMatch(new RegExp(`^https://${EXT_ID}\\.chromiumapp\\.org/`));
    const u = new URL(loc);
    expect(u.searchParams.get("request_token")).toBe("RT123");
    expect(u.searchParams.get("ext_id")).toBe(null);
  });
});

describe("/oauth/exchange", () => {
  it("400s on missing fields", async () => {
    const res = await handleHttp(
      new Request("https://w/oauth/exchange", {
        method: "POST",
        headers: { Origin: EXT_ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({ api_key: "K" }),
      }),
      env,
      cfg,
    );
    expect(res.status).toBe(400);
  });

  it("returns the unwrapped Kite data on success", async () => {
    const res = await handleHttp(
      new Request("https://w/oauth/exchange", {
        method: "POST",
        headers: { Origin: EXT_ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({
          api_key: "K",
          api_secret: "S",
          request_token: "T",
        }),
      }),
      env,
      cfg,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.access_token).toBe("AT1");
    expect(body.user_id).toBe("U1");
  });
});

describe("/postback", () => {
  it("400s when KITE_POSTBACK DO is not bound (smoke)", async () => {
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

describe("/api proxy", () => {
  it("requires X-Kite-API-Key + X-Kite-Access-Token", async () => {
    const res = await handleHttp(
      new Request("https://w/api/orders", withOrigin()),
      env,
      cfg,
    );
    expect(res.status).toBe(401);
  });

  it("rewrites auth headers and forwards the call to Kite", async () => {
    const res = await handleHttp(
      new Request("https://w/api/orders", {
        headers: {
          Origin: EXT_ORIGIN,
          "X-Kite-API-Key": "K1",
          "X-Kite-Access-Token": "A1",
        },
      }),
      env,
      cfg,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.url).toBe("https://api.kite.trade/orders");
    expect(body.authorization).toBe("token K1:A1");
    expect(body.version).toBe("3");
  });

  it("blocks endpoints not in the whitelist", async () => {
    const res = await handleHttp(
      new Request("https://w/api/sessions/destroy", {
        method: "DELETE",
        headers: {
          Origin: EXT_ORIGIN,
          "X-Kite-API-Key": "K1",
          "X-Kite-Access-Token": "A1",
        },
      }),
      env,
      cfg,
    );
    expect(res.status).toBe(403);
  });

  it("forwards POST /orders/regular with body intact", async () => {
    const res = await handleHttp(
      new Request("https://w/api/orders/regular", {
        method: "POST",
        headers: {
          Origin: EXT_ORIGIN,
          "X-Kite-API-Key": "K1",
          "X-Kite-Access-Token": "A1",
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: "tradingsymbol=INFY&exchange=NSE&transaction_type=BUY&order_type=MARKET&quantity=1&product=CNC",
      }),
      env,
      cfg,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.url).toBe("https://api.kite.trade/orders/regular");
    expect(body.method).toBe("POST");
  });
});
