/**
 * apps/web — Network origin and WebAuthn Relying Party (RP) configuration.
 */
import type { Env } from "../env";

export interface AuthNetworkConfig {
  origin: string;
  rpID: string;
  /** True for a real HTTPS origin (never plain-HTTP loopback). */
  isSecure: boolean;
  /**
   * True when auth cookies must survive a third-party frame. The extension
   * side panel embeds this app in an iframe, so requests from inside it are
   * cross-site: `SameSite=Lax` cookies are dropped and the app looks logged
   * out. Cross-site cookies need `SameSite=None; Secure`. Production is
   * always cross-site capable; local dev opts in via AUTH_CROSS_SITE_COOKIES.
   */
  crossSite: boolean;
}

const DEFAULT_AUTH_URL = "http://localhost:5173";

function isEnabled(value: string | undefined): boolean {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes";
}

/**
 * Resolves origin, RP ID, and cookie security flags from environment bindings.
 */
export function resolveAuthNetworkConfig(env: Env, _request?: Request): AuthNetworkConfig {
  const authUrl =
    env.BETTER_AUTH_URL ||
    (typeof process !== "undefined" ? process.env?.BETTER_AUTH_URL : undefined) ||
    DEFAULT_AUTH_URL;

  const crossSiteRequested = isEnabled(env.AUTH_CROSS_SITE_COOKIES);

  try {
    const urlObj = new URL(authUrl);
    const origin = urlObj.origin;
    const rpID = urlObj.hostname;
    // Secure cookies only on HTTPS when not localhost/127.0.0.1
    const isSecure = urlObj.protocol === "https:" && rpID !== "localhost" && rpID !== "127.0.0.1";
    return { origin, rpID, isSecure, crossSite: isSecure || crossSiteRequested };
  } catch {
    return {
      origin: DEFAULT_AUTH_URL,
      rpID: "localhost",
      isSecure: false,
      crossSite: crossSiteRequested,
    };
  }
}
