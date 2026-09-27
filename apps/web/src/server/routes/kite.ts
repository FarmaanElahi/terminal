/**
 * /api/kite — Cloudflare Worker proxy for Kite Connect API.
 * Handles OAuth session token exchange (calculating SHA-256 checksum) and
 * acts as a lightweight CORS-safe proxy for authenticated Kite REST endpoints.
 * Zero non-null assertions (!).
 */
import { Hono } from "hono";
import { eq, and } from "drizzle-orm";
import type { Env } from "../env";
import type { AuthContextVariables } from "../auth/middleware";
import { getDb } from "../db/client";
import { brokerAccounts } from "../db/schema";
import { getBrokerCrypto } from "./broker";

const kiteRoute = new Hono<{
  Bindings: Env;
  Variables: AuthContextVariables;
}>();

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
 * GET /api/kite/login-url
 * Securely derives Zerodha OAuth login URL for an account without requiring client to store raw keys.
 */
kiteRoute.get("/login-url", async (c) => {
  const accountId = c.req.query("accountId");
  if (!accountId) {
    return c.json({ ok: false, error: "accountId is required" }, 400);
  }
  const user = c.get("user");
  if (!user || !user.id) {
    return c.json({ ok: false, error: "Unauthorized" }, 401);
  }
  const db = getDb(c.env);
  const row = await db
    .select()
    .from(brokerAccounts)
    .where(and(eq(brokerAccounts.id, accountId), eq(brokerAccounts.userId, user.id)))
    .get();

  if (!row) {
    return c.json({ ok: false, error: "Account not found" }, 404);
  }

  const cryptoEngine = getBrokerCrypto(c.env);
  try {
    const creds = await cryptoEngine.decryptCredentials(
      {
        salt: row.salt,
        iv: row.iv,
        authTag: row.authTag,
        ciphertext: row.encryptedCredentials,
      },
      user.id,
      row.id,
      row.broker,
    );
    const loginUrl = `https://kite.zerodha.com/connect/login?api_key=${encodeURIComponent(creds.apiKey)}&v=3`;
    return c.json({ ok: true, loginUrl, apiKey: creds.apiKey });
  } catch (err) {
    return c.json({ ok: false, error: "Failed to decrypt broker credentials" }, 500);
  }
});

/**
 * POST /api/kite/session
 * Computes SHA-256 checksum (api_key + request_token + api_secret) and
 * exchanges request_token for Kite access_token.
 * Supports accountId for server-side encrypted vault updating.
 */
kiteRoute.post("/session", async (c) => {
  try {
    const body = await c.req.json<{
      accountId?: string;
      apiKey?: string;
      apiSecret?: string;
      requestToken?: string;
    }>();

    let apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
    let apiSecret = typeof body.apiSecret === "string" ? body.apiSecret.trim() : "";
    const requestToken = typeof body.requestToken === "string" ? body.requestToken.trim() : "";
    const accountId = typeof body.accountId === "string" ? body.accountId.trim() : "";

    let accountRecord: typeof brokerAccounts.$inferSelect | null = null;
    const user = c.get("user");

    // If accountId provided, fetch and decrypt apiKey + apiSecret from encrypted vault
    if (accountId) {
      if (!user || !user.id) {
        return c.json({ ok: false, error: "Unauthorized" }, 401);
      }
      const db = getDb(c.env);
      const row = await db
        .select()
        .from(brokerAccounts)
        .where(and(eq(brokerAccounts.id, accountId), eq(brokerAccounts.userId, user.id)))
        .get();

      if (!row) {
        return c.json({ ok: false, error: "Account not found or access denied" }, 404);
      }
      accountRecord = row;

      const cryptoEngine = getBrokerCrypto(c.env);
      try {
        const decrypted = await cryptoEngine.decryptCredentials(
          {
            salt: row.salt,
            iv: row.iv,
            authTag: row.authTag,
            ciphertext: row.encryptedCredentials,
          },
          user.id,
          row.id,
          row.broker,
        );
        apiKey = decrypted.apiKey;
        apiSecret = decrypted.apiSecret;
      } catch (err) {
        return c.json({ ok: false, error: "Failed to decrypt broker credentials" }, 500);
      }
    }

    if (!apiKey || !apiSecret || !requestToken) {
      return c.json(
        { ok: false, error: "apiKey/accountId, apiSecret, and requestToken are required" },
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

    const data = (json.status === "success" && json.data) ? (json.data as Record<string, unknown>) : json;

    // If accountRecord exists, update encrypted vault in D1 with new access_token
    if (accountRecord && user) {
      const db = getDb(c.env);
      const cryptoEngine = getBrokerCrypto(c.env);
      const updatedCreds = {
        apiKey,
        apiSecret,
        accessToken: typeof data.access_token === "string" ? data.access_token : undefined,
        publicToken: typeof data.public_token === "string" ? data.public_token : undefined,
      };

      const encrypted = await cryptoEngine.encryptCredentials(
        updatedCreds,
        user.id,
        accountRecord.id,
        accountRecord.broker,
      );

      const now = new Date();
      await db
        .update(brokerAccounts)
        .set({
          salt: encrypted.salt,
          iv: encrypted.iv,
          authTag: encrypted.authTag,
          encryptedCredentials: encrypted.ciphertext,
          brokerUserId: typeof data.user_id === "string" ? data.user_id : accountRecord.brokerUserId,
          brokerUserName: typeof data.user_name === "string" ? data.user_name : accountRecord.brokerUserName,
          loginTime: typeof data.login_time === "string" ? data.login_time : now.toISOString(),
          lastVerifiedAt: Date.now(),
          expired: false,
          updatedAt: now,
        })
        .where(eq(brokerAccounts.id, accountRecord.id));

      // Return sanitized response without exposing raw access_token to client
      return c.json({
        ok: true,
        status: 200,
        data: {
          accountId: accountRecord.id,
          user_id: data.user_id,
          user_name: data.user_name,
          login_time: data.login_time,
        },
      }, 200);
    }

    return c.json({ ok: true, status: 200, data }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ ok: false, error: message }, 500);
  }
});

/**
 * POST /api/kite/proxy
 * Forwards requests to Kite REST endpoints with version 3 headers and authorization.
 * Accepts accountId to securely retrieve and decrypt credentials in ephemeral memory.
 */
kiteRoute.post("/proxy", async (c) => {
  try {
    const payload = await c.req.json<{
      accountId?: string;
      endpoint?: string;
      method?: string;
      apiKey?: string;
      accessToken?: string;
      body?: unknown;
      query?: Record<string, string | number>;
    }>();

    const endpoint = typeof payload.endpoint === "string" ? payload.endpoint.trim() : "";
    let apiKey = typeof payload.apiKey === "string" ? payload.apiKey.trim() : "";
    let accessToken = typeof payload.accessToken === "string" ? payload.accessToken.trim() : "";
    const accountId = typeof payload.accountId === "string" ? payload.accountId.trim() : "";
    const method = typeof payload.method === "string" ? payload.method.toUpperCase().trim() : "GET";

    let accountRecord: typeof brokerAccounts.$inferSelect | null = null;

    // Secure path: resolve accountId
    if (accountId) {
      const user = c.get("user");
      if (!user || !user.id) {
        return c.json({ ok: false, error: "Unauthorized" }, 401);
      }

      const db = getDb(c.env);
      const row = await db
        .select()
        .from(brokerAccounts)
        .where(and(eq(brokerAccounts.id, accountId), eq(brokerAccounts.userId, user.id)))
        .get();

      if (!row) {
        return c.json({ ok: false, error: "Broker account not found or access denied" }, 404);
      }
      accountRecord = row;

      const cryptoEngine = getBrokerCrypto(c.env);
      try {
        const decrypted = await cryptoEngine.decryptCredentials(
          {
            salt: row.salt,
            iv: row.iv,
            authTag: row.authTag,
            ciphertext: row.encryptedCredentials,
          },
          user.id,
          row.id,
          row.broker,
        );
        apiKey = decrypted.apiKey;
        accessToken = decrypted.accessToken || "";
      } catch (err) {
        return c.json({ ok: false, error: "Failed to decrypt broker credentials" }, 500);
      }

      if (!apiKey || !accessToken || row.expired) {
        return c.json(
          {
            ok: false,
            status: 401,
            tokenInvalid: true,
            error: "Broker session expired or not logged in. Please log in to your broker account.",
          },
          401,
        );
      }
    }

    if (!endpoint || !apiKey || !accessToken) {
      return c.json(
        { ok: false, error: "endpoint and accountId (or apiKey and accessToken) are required" },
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

    // If token invalid, mark expired in D1
    if (tokenInvalid && accountRecord) {
      const db = getDb(c.env);
      await db
        .update(brokerAccounts)
        .set({ expired: true, updatedAt: new Date() })
        .where(eq(brokerAccounts.id, accountRecord.id));
    }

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
