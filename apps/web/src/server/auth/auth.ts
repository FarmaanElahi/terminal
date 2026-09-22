/**
 * apps/web — Better Auth server configuration with Passkey/WebAuthn, Admin, and D1/KV.
 * Strict passwordless authentication (No password, No SSO, No OTP).
 */
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { passkey } from "@better-auth/passkey";
import { admin } from "better-auth/plugins/admin";
import { bearer } from "better-auth/plugins/bearer";
import { eq, and, isNull } from "drizzle-orm";

import { getDb, schema } from "../db/client";
import type { Env } from "../env";

/**
 * Namespaces all Better Auth secondaryStorage entries in Cloudflare KV.
 * Ensures all KV keys have clean, domain-scoped prefixes:
 *   - Sessions: auth:session:<token>
 *   - Active user sessions: auth:active-sessions:<userId>
 *   - Verification challenges: auth:verification:<id>
 *   - Rate limiting: auth:rate-limit:<key>
 *   - Any other auth entry: auth:<domain>:<key>
 */
export function toAuthCacheKey(key: string): string {
  if (key.startsWith("auth:")) {
    return key;
  }
  if (key.startsWith("verification:")) {
    return `auth:verification:${key.slice("verification:".length)}`;
  }
  if (key.startsWith("active-sessions-")) {
    return `auth:active-sessions:${key.slice("active-sessions-".length)}`;
  }
  if (key.startsWith("session:")) {
    return `auth:session:${key.slice("session:".length)}`;
  }
  if (key.startsWith("rate-limit:")) {
    return `auth:rate-limit:${key.slice("rate-limit:".length)}`;
  }
  if (key.includes(":")) {
    return `auth:${key}`;
  }
  // Default bare token
  return `auth:session:${key}`;
}

export function getAuth(env: Env, _request?: Request) {
  const db = getDb(env);

  // Base URL and RP ID strictly configured from environment variables (no request header detection)
  const authUrl =
    env.BETTER_AUTH_URL ||
    (typeof process !== "undefined" ? process.env?.BETTER_AUTH_URL : undefined) ||
    "http://localhost:5173";

  let origin = "http://localhost:5173";
  let rpID = "localhost";
  let isSecure = false;

  try {
    const urlObj = new URL(authUrl);
    origin = urlObj.origin;
    rpID = urlObj.hostname;
    // Secure cookies only on HTTPS when not localhost/127.0.0.1
    isSecure = urlObj.protocol === "https:" && rpID !== "localhost" && rpID !== "127.0.0.1";
  } catch {
    origin = "http://localhost:5173";
    rpID = "localhost";
    isSecure = false;
  }

  const secret =
    env.BETTER_AUTH_SECRET ||
    (typeof process !== "undefined" ? process.env?.BETTER_AUTH_SECRET : undefined);

  if (!secret) {
    throw new Error(
      "BETTER_AUTH_SECRET is not configured in environment bindings. Please set BETTER_AUTH_SECRET in your Cloudflare environment or .dev.vars file.",
    );
  }

  return betterAuth({
    secret,
    baseURL: origin,
    trustedOrigins: [origin],
    database: drizzleAdapter(db, {
      provider: "sqlite",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
        passkey: schema.passkey,
      },
    }),
    verification: {
      storeInDatabase: true, // Always persist verification challenge tokens to D1
    },
    advanced: {
      useSecureCookies: isSecure,
      crossSubDomainCookies: { enabled: false }, // Avoid setting invalid Domain=localhost on cookies
      defaultCookieAttributes: {
        secure: isSecure,
        httpOnly: true,
        sameSite: isSecure ? "none" : "lax",
        partitioned: isSecure, // Partitioned requires secure HTTPS
      },
    },
    secondaryStorage: {
      get: async (key: string) => {
        if (!env.CACHE) return null;
        try {
          const k = toAuthCacheKey(key);
          const val = await env.CACHE.get(k);
          if (val !== null) return val;
          // Fallback during migration in case legacy unprefixed key still exists
          if (k !== key) {
            return await env.CACHE.get(key);
          }
          return null;
        } catch {
          return null;
        }
      },
      getAndDelete: async (key: string) => {
        if (!env.CACHE) return null;
        try {
          const k = toAuthCacheKey(key);
          let val = await env.CACHE.get(k);
          if (val !== null) {
            await env.CACHE.delete(k);
            return val;
          }
          if (k !== key) {
            val = await env.CACHE.get(key);
            if (val !== null) {
              await env.CACHE.delete(key);
            }
          }
          return val;
        } catch {
          return null;
        }
      },
      increment: async (key: string, ttl: number) => {
        if (!env.CACHE) return 1;
        try {
          const k = toAuthCacheKey(key);
          const val = await env.CACHE.get(k);
          const current = val ? parseInt(val, 10) || 0 : 0;
          const next = current + 1;
          await env.CACHE.put(k, String(next), { expirationTtl: Math.max(ttl, 60) });
          return next;
        } catch {
          return 1;
        }
      },
      set: async (key: string, value: string, ttl?: number) => {
        if (!env.CACHE) return;
        try {
          const k = toAuthCacheKey(key);
          if (ttl && ttl > 0) {
            await env.CACHE.put(k, value, { expirationTtl: Math.max(ttl, 60) });
          } else {
            await env.CACHE.put(k, value);
          }
        } catch (e) {
          console.warn("[auth:kv:set] failed", e);
        }
      },
      delete: async (key: string) => {
        if (!env.CACHE) return;
        try {
          const k = toAuthCacheKey(key);
          await env.CACHE.delete(k);
          if (k !== key) {
            await env.CACHE.delete(key).catch(() => {});
          }
        } catch (e) {
          console.warn("[auth:kv:delete] failed", e);
        }
      },
    },
    plugins: [
      passkey({
        rpID,
        rpName: "Terminal",
        origin,
        registration: {
          requireSession: false,
          resolveUser: async ({ context, ctx }) => {
            let parsed: {
              email?: string;
              name?: string;
              inviteToken?: string;
              isBootstrap?: boolean;
            } = {};

            if (typeof context === "string") {
              try {
                parsed = JSON.parse(context);
              } catch {
                parsed = { email: context };
              }
            } else if (typeof context === "object" && context !== null) {
              parsed = context as any;
            }

            // Check query parameters fallback
            if (!parsed.email && ctx && "query" in ctx) {
              const q = (ctx as any).query;
              if (q?.context) {
                try {
                  parsed = { ...parsed, ...JSON.parse(q.context) };
                } catch {
                  parsed.email = q.context;
                }
              }
              if (q?.email) parsed.email = q.email;
              if (q?.name) parsed.name = q.name;
            }

            // Check existing passkeys count
            const allPasskeys = await db.select({ id: schema.passkey.id }).from(schema.passkey).all();
            const passkeyCount = allPasskeys.length;

            let email = parsed.email?.trim().toLowerCase();
            let name = parsed.name?.trim() || email?.split("@")[0] || "Trader";

            if (!email) {
              throw new Error("Email is required for passkey registration");
            }

            // Check existing users count
            const allUsers = await db.select().from(schema.user).all();
            const existingUser = allUsers.find((u) => u.email.toLowerCase() === email);

            // 1. BOOTSTRAP: If 0 passkeys exist in the entire system, this user is the Master Admin
            if (passkeyCount === 0) {
              if (existingUser) {
                await db
                  .update(schema.user)
                  .set({ role: "admin", updatedAt: new Date() })
                  .where(eq(schema.user.id, existingUser.id));
                return existingUser;
              }
              const adminUser = {
                id: crypto.randomUUID(),
                name,
                email,
                emailVerified: true,
                role: "admin",
                createdAt: new Date(),
                updatedAt: new Date(),
              };
              await db.insert(schema.user).values(adminUser);
              return adminUser;
            }

            if (existingUser) {
              return existingUser;
            }

            // 2. Check if Public Registration is enabled
            let allowPublic = false;
            try {
              const setting = await db
                .select()
                .from(schema.systemSettings)
                .where(eq(schema.systemSettings.key, "allowPublicRegistration"))
                .get();
              if (setting && setting.value === "true") {
                allowPublic = true;
              }
            } catch {}

            let assignedRole = "user";

            if (!allowPublic) {
              if (!parsed.inviteToken) {
                throw new Error("Registration is invite-only. A valid invitation token is required.");
              }

              const invitation = await db
                .select()
                .from(schema.invitations)
                .where(
                  and(
                    eq(schema.invitations.token, parsed.inviteToken),
                    isNull(schema.invitations.usedAt),
                  ),
                )
                .get();

              if (!invitation) {
                throw new Error("Invalid or expired invitation token.");
              }

              if (invitation.expiresAt < new Date()) {
                throw new Error("Invitation token has expired.");
              }

              if (invitation.email && invitation.email.toLowerCase() !== email) {
                throw new Error(`Invitation is designated for ${invitation.email}`);
              }

              assignedRole = invitation.role || "user";

              // Mark invitation as used
              await db
                .update(schema.invitations)
                .set({ usedAt: new Date() })
                .where(eq(schema.invitations.id, invitation.id));
            }

            // Create new regular user
            const newUser = {
              id: crypto.randomUUID(),
              name,
              email,
              emailVerified: true,
              role: assignedRole,
              createdAt: new Date(),
              updatedAt: new Date(),
            };
            await db.insert(schema.user).values(newUser);
            return newUser;
          },
        },
      }),
      admin(),
      bearer(),
    ],
  });
}

export type AuthInstance = ReturnType<typeof getAuth>;
