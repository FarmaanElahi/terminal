/**
 * Upstox authorization token resolver.
 * Extracts the read token from Cloudflare Worker secrets or environment variables.
 */
import type { Env } from "../env";

export async function getUpstoxToken(env?: Env): Promise<string | null> {
  if (!env) return null;

  const raw = env as unknown as Record<string, unknown>;

  // 1. Direct string from env / .dev.vars (handles UPSTOX_SECRET, UPSTOCK_SECRET, etc.)
  for (const key of ["UPSTOX_SECRET", "UPSTOCK_SECRET", "UPSTOX_READ_TOKEN", "upstock_read_token"]) {
    const val = raw[key];
    if (typeof val === "string" && val.trim().length > 0) {
      return val.trim();
    }
  }

  // 2. Cloudflare Secrets Store binding (production)
  if (env.UPSTOX_SECRET && typeof (env.UPSTOX_SECRET as any).get === "function") {
    try {
      const val = await (env.UPSTOX_SECRET as any).get();
      if (typeof val === "string" && val.trim().length > 0) return val.trim();
    } catch {}
  }

  return null;
}
