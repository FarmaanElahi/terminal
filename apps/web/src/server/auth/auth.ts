/**
 * apps/web — Better Auth server initialization.
 * Strict passwordless authentication (Passkeys / WebAuthn, Admin, D1, and KV).
 */
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { passkey } from "@better-auth/passkey";
import { admin } from "better-auth/plugins/admin";
import { bearer } from "better-auth/plugins/bearer";

import { getDb, schema } from "../db/client";
import type { Env } from "../env";
import { AuthKvStorage, toAuthCacheKey } from "./storage";
import { resolveAuthNetworkConfig } from "./url-config";
import { PasskeyRegistrationService, RegistrationDeniedError } from "./registration";

// Re-export cache key formatter for external consumers
export { toAuthCacheKey } from "./storage";
export { AuthKvStorage } from "./storage";
export { resolveAuthNetworkConfig } from "./url-config";
export { PasskeyRegistrationService } from "./registration";

/**
 * Creates and configures the Better Auth instance for the given environment.
 */
export function getAuth(env: Env, request?: Request) {
  const secret =
    env.BETTER_AUTH_SECRET ||
    (typeof process !== "undefined" ? process.env?.BETTER_AUTH_SECRET : undefined);

  if (!secret) {
    throw new Error(
      "BETTER_AUTH_SECRET is not configured in environment bindings. Please set BETTER_AUTH_SECRET in your server environment or .dev.vars file.",
    );
  }

  const { origin, rpID, isSecure, crossSite } = resolveAuthNetworkConfig(env, request);
  const db = getDb(env);
  const registrationService = new PasskeyRegistrationService(db, {
    allowRecovery: env.ALLOW_PASSKEY_RECOVERY === "true",
  });
  const secondaryStorage = new AuthKvStorage(env.CACHE);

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
    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 days
      updateAge: 60 * 60 * 24, // 1 day
      cookieCache: {
        enabled: true,
        maxAge: 5 * 60, // 5 minutes client cookie cache
      },
    },
    verification: {
      storeInDatabase: true, // Always persist verification challenge tokens to D1
    },
    advanced: {
      // The cookie *name* prefix follows useSecureCookies; keep it tied to real
      // HTTPS so existing localhost sessions keep their unprefixed names.
      useSecureCookies: isSecure,
      crossSubDomainCookies: { enabled: false }, // Avoid setting invalid Domain=localhost on cookies
      defaultCookieAttributes: {
        secure: crossSite,
        httpOnly: true,
        // Cross-site (extension iframe) requests drop SameSite=Lax cookies.
        sameSite: crossSite ? "none" : "lax",
        partitioned: isSecure, // CHIPS requires real HTTPS; local dev uses sameSite=none
      },
    },
    secondaryStorage,
    plugins: [
      passkey({
        rpID,
        rpName: "Terminal",
        origin,
        registration: {
          requireSession: false,
          // This resolver only runs when the request carries no session; with one,
          // Better Auth binds the passkey to the signed-in user itself.
          // A refused registration is a policy decision, so it is translated into
          // an APIError: Better Auth otherwise collapses thrown errors into an
          // empty 500 and the client loses the reason.
          resolveUser: async (params) => {
            try {
              return await registrationService.resolveUser(params);
            } catch (err) {
              if (err instanceof RegistrationDeniedError) {
                throw new APIError("FORBIDDEN", { message: err.message, code: err.code });
              }
              throw err;
            }
          },
        },
      }),
      admin(),
      bearer(),
    ],
  });
}

export type AuthInstance = ReturnType<typeof getAuth>;
