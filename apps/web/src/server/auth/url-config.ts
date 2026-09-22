/**
 * apps/web — Network origin and WebAuthn Relying Party (RP) configuration.
 */
import type { Env } from "../env";

export interface AuthNetworkConfig {
  origin: string;
  rpID: string;
  isSecure: boolean;
}

const DEFAULT_AUTH_URL = "http://localhost:5173";

/**
 * Resolves origin, RP ID, and cookie security flags from environment bindings.
 */
export function resolveAuthNetworkConfig(env: Env, _request?: Request): AuthNetworkConfig {
  const authUrl =
    env.BETTER_AUTH_URL ||
    (typeof process !== "undefined" ? process.env?.BETTER_AUTH_URL : undefined) ||
    DEFAULT_AUTH_URL;

  try {
    const urlObj = new URL(authUrl);
    const origin = urlObj.origin;
    const rpID = urlObj.hostname;
    // Secure cookies only on HTTPS when not localhost/127.0.0.1
    const isSecure = urlObj.protocol === "https:" && rpID !== "localhost" && rpID !== "127.0.0.1";
    return { origin, rpID, isSecure };
  } catch {
    return {
      origin: DEFAULT_AUTH_URL,
      rpID: "localhost",
      isSecure: false,
    };
  }
}
