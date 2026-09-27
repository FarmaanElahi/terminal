/**
 * apps/web — Encrypted Broker Accounts Management Routes.
 *
 * Provides secure endpoints to list, add, update, delete, and migrate broker accounts.
 * Sensitive credentials (apiKey, apiSecret, accessToken, publicToken) are encrypted
 * via AES-256-GCM + HKDF and are NEVER returned in API responses.
 * Zero non-null assertions (!).
 */

import { Hono } from "hono";
import { eq, and } from "drizzle-orm";
import type { Env } from "../env";
import type { AuthContextVariables } from "../auth/middleware";
import { getDb } from "../db/client";
import { brokerAccounts, type BrokerType, BROKER_ENUM } from "../db/schema";
import { BrokerCrypto, type DecryptedCredentials } from "../crypto/broker-crypto";

const brokerRoute = new Hono<{
  Bindings: Env;
  Variables: AuthContextVariables;
}>();

export interface SanitizedBrokerAccount {
  id: string;
  broker: BrokerType;
  label: string;
  brokerUserId?: string | null;
  brokerUserName?: string | null;
  userId?: string | null;
  userName?: string | null;
  isDefault: boolean;
  expired: boolean;
  loginTime?: string | null;
  lastVerifiedAt?: number | null;
  maskedApiKey: string;
  updatedAt: number;
}

export function getBrokerCrypto(env: Env): BrokerCrypto {
  const secret =
    env.BROKER_ENCRYPTION_SECRET ||
    env.BETTER_AUTH_SECRET ||
    "terminal-default-broker-fallback-key-32";
  return new BrokerCrypto(secret);
}

export function maskApiKey(apiKey: string): string {
  if (!apiKey || apiKey.length < 6) return "******";
  return `${apiKey.slice(0, 3)}****${apiKey.slice(-3)}`;
}

/**
 * GET /api/broker/accounts
 * Returns all broker accounts for the authenticated user (sanitized metadata only).
 */
brokerRoute.get("/accounts", async (c) => {
  const user = c.get("user");
  if (!user || !user.id) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const db = getDb(c.env);
  const cryptoEngine = getBrokerCrypto(c.env);

  const rows = await db
    .select()
    .from(brokerAccounts)
    .where(eq(brokerAccounts.userId, user.id));

  const sanitized: SanitizedBrokerAccount[] = [];

  for (const row of rows) {
    let maskedKey = "******";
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
      maskedKey = maskApiKey(decrypted.apiKey);
    } catch (err) {
      console.warn(`[broker] Failed to decrypt account ${row.id} for masking:`, err);
    }

    sanitized.push({
      id: row.id,
      broker: row.broker as BrokerType,
      label: row.label,
      brokerUserId: row.brokerUserId,
      brokerUserName: row.brokerUserName,
      userId: row.brokerUserId,
      userName: row.brokerUserName,
      isDefault: Boolean(row.isDefault),
      expired: Boolean(row.expired),
      loginTime: row.loginTime,
      lastVerifiedAt: row.lastVerifiedAt,
      maskedApiKey: maskedKey,
      updatedAt: row.updatedAt.getTime(),
    });
  }

  return c.json({ ok: true, accounts: sanitized });
});

/**
 * POST /api/broker/accounts
 * Registers a new broker account with user-provided API key & secret (encrypted at rest).
 */
brokerRoute.post("/accounts", async (c) => {
  const user = c.get("user");
  if (!user || !user.id) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const body = await c.req.json<{
    label?: string;
    broker?: string;
    apiKey?: string;
    apiSecret?: string;
    isDefault?: boolean;
  }>();

  const label = typeof body.label === "string" ? body.label.trim() : "";
  const broker = typeof body.broker === "string" ? body.broker.trim().toLowerCase() : "kite";
  const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
  const apiSecret = typeof body.apiSecret === "string" ? body.apiSecret.trim() : "";

  if (!label || !apiKey || !apiSecret) {
    return c.json(
      { ok: false, error: "label, apiKey, and apiSecret are required" },
      400,
    );
  }

  if (!BROKER_ENUM.includes(broker as BrokerType)) {
    return c.json(
      { ok: false, error: `Invalid broker: ${broker}. Must be one of: ${BROKER_ENUM.join(", ")}` },
      400,
    );
  }

  const accountId = crypto.randomUUID();
  const db = getDb(c.env);
  const cryptoEngine = getBrokerCrypto(c.env);

  const creds: DecryptedCredentials = {
    apiKey,
    apiSecret,
  };

  const encrypted = await cryptoEngine.encryptCredentials(
    creds,
    user.id,
    accountId,
    broker,
  );

  const now = new Date();
  const isDefault = Boolean(body.isDefault);

  if (isDefault) {
    // Clear default on other accounts for this user
    await db
      .update(brokerAccounts)
      .set({ isDefault: false, updatedAt: now })
      .where(eq(brokerAccounts.userId, user.id));
  }

  await db.insert(brokerAccounts).values({
    id: accountId,
    userId: user.id,
    broker: broker as BrokerType,
    label,
    isDefault,
    expired: false,
    keyId: "v1",
    salt: encrypted.salt,
    iv: encrypted.iv,
    authTag: encrypted.authTag,
    encryptedCredentials: encrypted.ciphertext,
    createdAt: now,
    updatedAt: now,
  });

  const sanitized: SanitizedBrokerAccount = {
    id: accountId,
    broker: broker as BrokerType,
    label,
    brokerUserId: null,
    brokerUserName: null,
    userId: null,
    userName: null,
    isDefault,
    expired: false,
    loginTime: null,
    lastVerifiedAt: null,
    maskedApiKey: maskApiKey(apiKey),
    updatedAt: now.getTime(),
  };

  return c.json({ ok: true, account: sanitized }, 201);
});

/**
 * PUT /api/broker/accounts/:id
 * Updates an existing broker account's label, isDefault, or credentials (re-encrypting at rest).
 */
brokerRoute.put("/accounts/:id", async (c) => {
  const user = c.get("user");
  if (!user || !user.id) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const accountId = c.req.param("id");
  const db = getDb(c.env);

  const existing = await db
    .select()
    .from(brokerAccounts)
    .where(and(eq(brokerAccounts.id, accountId), eq(brokerAccounts.userId, user.id)))
    .get();

  if (!existing) {
    return c.json({ ok: false, error: "Account not found" }, 404);
  }

  const body = await c.req.json<{
    label?: string;
    apiKey?: string;
    apiSecret?: string;
    isDefault?: boolean;
  }>();

  const cryptoEngine = getBrokerCrypto(c.env);
  const now = new Date();
  let salt = existing.salt;
  let iv = existing.iv;
  let authTag = existing.authTag;
  let encryptedCredentials = existing.encryptedCredentials;
  let maskedKey = maskApiKey("******");

  let expired = Boolean(existing.expired);
  let loginTime = existing.loginTime;

  // If apiKey or apiSecret are being updated
  if (body.apiKey || body.apiSecret) {
    let currentCreds: DecryptedCredentials = { apiKey: "", apiSecret: "" };
    try {
      currentCreds = await cryptoEngine.decryptCredentials(
        {
          salt: existing.salt,
          iv: existing.iv,
          authTag: existing.authTag,
          ciphertext: existing.encryptedCredentials,
        },
        user.id,
        existing.id,
        existing.broker,
      );
    } catch {
      // fallback
    }

    const newApiKey =
      typeof body.apiKey === "string" && body.apiKey.trim()
        ? body.apiKey.trim()
        : currentCreds.apiKey;
    const newApiSecret =
      typeof body.apiSecret === "string" && body.apiSecret.trim()
        ? body.apiSecret.trim()
        : currentCreds.apiSecret;

    const encrypted = await cryptoEngine.encryptCredentials(
      {
        apiKey: newApiKey,
        apiSecret: newApiSecret,
        // Invalidate access tokens if credentials changed
        accessToken: undefined,
        publicToken: undefined,
      },
      user.id,
      existing.id,
      existing.broker,
    );

    salt = encrypted.salt;
    iv = encrypted.iv;
    authTag = encrypted.authTag;
    encryptedCredentials = encrypted.ciphertext;
    maskedKey = maskApiKey(newApiKey);
    // Explicitly invalidate token & session on credential change
    expired = true;
    loginTime = null;
  } else {
    try {
      const dec = await cryptoEngine.decryptCredentials(
        {
          salt: existing.salt,
          iv: existing.iv,
          authTag: existing.authTag,
          ciphertext: existing.encryptedCredentials,
        },
        user.id,
        existing.id,
        existing.broker,
      );
      maskedKey = maskApiKey(dec.apiKey);
    } catch {
      // fallback
    }
  }

  const newLabel =
    typeof body.label === "string" && body.label.trim() ? body.label.trim() : existing.label;
  const isDefault =
    body.isDefault !== undefined ? Boolean(body.isDefault) : Boolean(existing.isDefault);

  if (isDefault && !existing.isDefault) {
    await db
      .update(brokerAccounts)
      .set({ isDefault: false, updatedAt: now })
      .where(eq(brokerAccounts.userId, user.id));
  }

  await db
    .update(brokerAccounts)
    .set({
      label: newLabel,
      isDefault,
      expired,
      loginTime,
      salt,
      iv,
      authTag,
      encryptedCredentials,
      updatedAt: now,
    })
    .where(and(eq(brokerAccounts.id, accountId), eq(brokerAccounts.userId, user.id)));

  const sanitized: SanitizedBrokerAccount = {
    id: existing.id,
    broker: existing.broker as BrokerType,
    label: newLabel,
    brokerUserId: existing.brokerUserId,
    brokerUserName: existing.brokerUserName,
    userId: existing.brokerUserId,
    userName: existing.brokerUserName,
    isDefault,
    expired,
    loginTime,
    lastVerifiedAt: existing.lastVerifiedAt,
    maskedApiKey: maskedKey,
    updatedAt: now.getTime(),
  };

  return c.json({ ok: true, account: sanitized });
});

/**
 * DELETE /api/broker/accounts/:id
 * Removes a broker account and its encrypted credentials.
 */
brokerRoute.delete("/accounts/:id", async (c) => {
  const user = c.get("user");
  if (!user || !user.id) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const accountId = c.req.param("id");
  const db = getDb(c.env);

  const existing = await db
    .select()
    .from(brokerAccounts)
    .where(and(eq(brokerAccounts.id, accountId), eq(brokerAccounts.userId, user.id)))
    .get();

  if (!existing) {
    return c.json({ ok: false, error: "Account not found" }, 404);
  }

  await db
    .delete(brokerAccounts)
    .where(and(eq(brokerAccounts.id, accountId), eq(brokerAccounts.userId, user.id)));

  return c.json({ ok: true });
});

/**
 * POST /api/broker/accounts/migrate
 * Ingests legacy plaintext accounts from localStorage during first login,
 * encrypts them into D1, and returns sanitized accounts.
 */
brokerRoute.post("/accounts/migrate", async (c) => {
  const user = c.get("user");
  if (!user || !user.id) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const body = await c.req.json<{
    accounts?: Array<{
      id?: string;
      label?: string;
      apiKey?: string;
      apiSecret?: string;
      accessToken?: string;
      publicToken?: string;
      userId?: string;
      userName?: string;
      loginTime?: string;
      lastVerifiedAt?: number;
      expired?: boolean;
    }>;
  }>();

  if (!Array.isArray(body.accounts) || body.accounts.length === 0) {
    return c.json({ ok: true, migratedCount: 0, accounts: [] });
  }

  const db = getDb(c.env);
  const cryptoEngine = getBrokerCrypto(c.env);
  const now = new Date();
  const sanitizedResults: SanitizedBrokerAccount[] = [];

  for (const acc of body.accounts) {
    if (!acc.apiKey || !acc.apiSecret) continue;

    const accountId = acc.id && acc.id.length > 5 ? acc.id : crypto.randomUUID();
    const label = acc.label || "Kite Account";
    const broker: BrokerType = "kite";

    // Check if account already exists
    const existing = await db
      .select()
      .from(brokerAccounts)
      .where(and(eq(brokerAccounts.id, accountId), eq(brokerAccounts.userId, user.id)))
      .get();

    if (existing) {
      sanitizedResults.push({
        id: existing.id,
        broker: existing.broker as BrokerType,
        label: existing.label,
        brokerUserId: existing.brokerUserId,
        brokerUserName: existing.brokerUserName,
        isDefault: Boolean(existing.isDefault),
        expired: Boolean(existing.expired),
        loginTime: existing.loginTime,
        lastVerifiedAt: existing.lastVerifiedAt,
        maskedApiKey: maskApiKey(acc.apiKey),
        updatedAt: existing.updatedAt.getTime(),
      });
      continue;
    }

    const creds: DecryptedCredentials = {
      apiKey: acc.apiKey,
      apiSecret: acc.apiSecret,
      accessToken: acc.accessToken,
      publicToken: acc.publicToken,
    };

    const encrypted = await cryptoEngine.encryptCredentials(
      creds,
      user.id,
      accountId,
      broker,
    );

    await db.insert(brokerAccounts).values({
      id: accountId,
      userId: user.id,
      broker,
      label,
      brokerUserId: acc.userId || null,
      brokerUserName: acc.userName || null,
      isDefault: sanitizedResults.length === 0,
      expired: Boolean(acc.expired),
      loginTime: acc.loginTime || null,
      lastVerifiedAt: acc.lastVerifiedAt || null,
      keyId: "v1",
      salt: encrypted.salt,
      iv: encrypted.iv,
      authTag: encrypted.authTag,
      encryptedCredentials: encrypted.ciphertext,
      createdAt: now,
      updatedAt: now,
    });

    sanitizedResults.push({
      id: accountId,
      broker,
      label,
      brokerUserId: acc.userId || null,
      brokerUserName: acc.userName || null,
      userId: acc.userId || null,
      userName: acc.userName || null,
      isDefault: sanitizedResults.length === 0,
      expired: Boolean(acc.expired),
      loginTime: acc.loginTime || null,
      lastVerifiedAt: acc.lastVerifiedAt || null,
      maskedApiKey: maskApiKey(acc.apiKey),
      updatedAt: now.getTime(),
    });
  }

  return c.json({
    ok: true,
    migratedCount: sanitizedResults.length,
    accounts: sanitizedResults,
  });
});

export default brokerRoute;
