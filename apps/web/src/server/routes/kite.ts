/**
/**
 * /api/kite — Cloudflare Worker proxy for Kite Connect API.
 * Handles OAuth session token exchange (calculating SHA-256 checksum) and
 * acts as a lightweight CORS-safe proxy for authenticated Kite REST endpoints.
 * Zero non-null assertions (!).
 */
import { Hono } from "hono";
import type { Env } from "../env";

const kiteRoute = new Hono<{ Bindings: Env }>();

const KITE_BASE_URL = "https://api.kite.trade";
const KITE_API_VERSION = "3";

/**
 * Whitelist of allowed Kite REST endpoint prefixes to prevent open proxying.
 */
const ALLOWED_ENDPOINT_PREFIXES: ReadonlyArray<string> = [
  "/portfolio/positions",
  "/portfolio/holdings",
  "/orders",
  "/gtt/triggers",
  "/user/profile",
  "/user/margins",
  "/quote/ltp",
  "/quote/ohlc",
  "/margins/orders",
];

/**
 * Computes a SHA-256 hexadecimal hash using Web Crypto API.
 */
async function sha256Hex(message: string): Promise<string> {
  const enc = new TextEncoder();
  const data = enc.encode(message);
  const hashBuf = await crypto.subtle.digest("SHA-256", data);
  const hashArr = Array.from(new Uint8Array(hashBuf));
  return hashArr.map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Converts an object or record into URLSearchParams string.
 */
function toForm(obj: unknown): string {
  if (!obj || typeof obj !== "object") return "";
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (v === undefined || v === null || v === "") continue;
    params.set(k, typeof v === "object" ? JSON.stringify(v) : String(v));
  }
  return params.toString();
}

/**
 * POST /api/kite/session
 * Computes SHA-256 checksum (api_key + request_token + api_secret) and
 * exchanges request_token for Kite access_token.
 */
kiteRoute.post("/session", async (c) => {
  try {
    const body = await c.req.json<{
      apiKey?: string;
      apiSecret?: string;
      requestToken?: string;
    }>();

    const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
    const apiSecret = typeof body.apiSecret === "string" ? body.apiSecret.trim() : "";
    const requestToken = typeof body.requestToken === "string" ? body.requestToken.trim() : "";

    if (!apiKey || !apiSecret || !requestToken) {
      return c.json(
        { ok: false, error: "apiKey, apiSecret, and requestToken are required" },
        400,
      );
    }

    // Kite formula: sha256(api_key + request_token + api_secret)
    const checksum = await sha256Hex(`${apiKey}${requestToken}${apiSecret}`);

    const formParams = new URLSearchParams();
    formParams.set("api_key", apiKey);
    formParams.set("request_token", requestToken);
    formParams.set("checksum", checksum);

    const kiteResp = await fetch(`${KITE_BASE_URL}/session/token`, {
      method: "POST",
      headers: {
        "X-Kite-Version": KITE_API_VERSION,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: formParams.toString(),
    });

    const text = await kiteResp.text();
    let json: Record<string, unknown> = {};
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = { status: "error", message: text };
    }

    if (!kiteResp.ok) {
      const msg = typeof json.message === "string" ? json.message : `HTTP ${kiteResp.status}`;
      return c.json(
        { ok: false, status: kiteResp.status, error: msg, data: json },
        kiteResp.status as any,
      );
    }

    const data = (json.status === "success" && json.data) ? json.data : json;
    return c.json({ ok: true, status: 200, data }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ ok: false, error: message }, 500);
  }
});

/**
 * POST /api/kite/proxy
 * Forwards requests to Kite REST endpoints with version 3 headers and authorization.
 */
kiteRoute.post("/proxy", async (c) => {
  try {
    const payload = await c.req.json<{
      endpoint?: string;
      method?: string;
      apiKey?: string;
      accessToken?: string;
      body?: unknown;
      query?: Record<string, string | number>;
    }>();

    const endpoint = typeof payload.endpoint === "string" ? payload.endpoint.trim() : "";
    const apiKey = typeof payload.apiKey === "string" ? payload.apiKey.trim() : "";
    const accessToken = typeof payload.accessToken === "string" ? payload.accessToken.trim() : "";
    const method = typeof payload.method === "string" ? payload.method.toUpperCase().trim() : "GET";

    if (!endpoint || !apiKey || !accessToken) {
      return c.json(
        { ok: false, error: "endpoint, apiKey, and accessToken are required" },
        400,
      );
    }

    // Security check: ensure endpoint is in whitelist and does not attempt path traversal
    if (endpoint.includes("..")) {
      return c.json({ ok: false, error: "Invalid endpoint" }, 403);
    }

    const isAllowed = ALLOWED_ENDPOINT_PREFIXES.some(
      (prefix) => endpoint === prefix || endpoint.startsWith(`${prefix}/`),
    );

    if (!isAllowed) {
      return c.json(
        { ok: false, error: `Endpoint '${endpoint}' is not allowed by proxy whitelist` },
        403,
      );
    }

    const targetUrl = new URL(`${KITE_BASE_URL}${endpoint}`);
    if (payload.query && typeof payload.query === "object") {
      for (const [qk, qv] of Object.entries(payload.query)) {
        if (qv !== undefined && qv !== null) {
          targetUrl.searchParams.set(qk, String(qv));
        }
      }
    }

    const headers: Record<string, string> = {
      "X-Kite-Version": KITE_API_VERSION,
      Authorization: `token ${apiKey}:${accessToken}`,
      Accept: "application/json",
    };

    let requestBody: string | undefined;
    if (method === "POST" || method === "PUT") {
      if (endpoint === "/margins/orders") {
        headers["Content-Type"] = "application/json";
        requestBody = JSON.stringify(payload.body ?? []);
      } else {
        headers["Content-Type"] = "application/x-www-form-urlencoded";
        requestBody = toForm(payload.body);
      }
    }

    const kiteResp = await fetch(targetUrl.toString(), {
      method,
      headers,
      body: (method === "GET" || method === "DELETE") ? undefined : requestBody,
    });

    if (kiteResp.status === 304) {
      return c.json({ ok: true, status: 304, data: null }, 200);
    }

    const text = await kiteResp.text();
    let json: Record<string, unknown> = {};
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = { status: "error", message: text };
    }

    const tokenInvalid =
      kiteResp.status === 403 &&
      typeof json.error_type === "string" &&
      json.error_type === "TokenException";

    if (!kiteResp.ok) {
      const msg = typeof json.message === "string" ? json.message : `HTTP ${kiteResp.status}`;
      return c.json(
        {
          ok: false,
          status: kiteResp.status,
          error: msg,
          tokenInvalid,
          data: json,
        },
        kiteResp.status as any,
      );
    }

    const data = (json.status === "success" && json.data !== undefined) ? json.data : json;
    return c.json({ ok: true, status: kiteResp.status, data }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ ok: false, error: message }, 500);
  }
});

export default kiteRoute;
