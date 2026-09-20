/**
 * Upstox authorization token resolver.
 * Extracts the read token from Cloudflare Worker secrets or environment variables.
 * Zero non-null assertions (!).
 */
import type { Env } from "../../env";

export async function getUpstoxToken(env?: Env): Promise<string | null> {
  if (!env) return null;

  if (env.UPSTOX_SECRET && typeof env.UPSTOX_SECRET.get === "function") {
    try {
      const val = await env.UPSTOX_SECRET.get();
      if (typeof val === "string" && val.trim().length > 0) return val.trim();
    } catch (err) {
      console.warn("[UpstoxToken] UPSTOX_SECRET.get() error:", err);
    }
  }

  const rawEnv = env as unknown as Record<string, unknown>;
  if (
    typeof rawEnv.upstock_read_token === "string" &&
    rawEnv.upstock_read_token.trim().length > 0
  ) {
    return rawEnv.upstock_read_token.trim();
  }
  if (
    typeof rawEnv.UPSTOX_READ_TOKEN === "string" &&
    rawEnv.UPSTOX_READ_TOKEN.trim().length > 0
  ) {
    return rawEnv.UPSTOX_READ_TOKEN.trim();
  }

  return null;
}
