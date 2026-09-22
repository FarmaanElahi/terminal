/**
 * apps/web — Secondary storage adapter for Better Auth using Cloudflare KV.
 * Namespaces all cache entries with domain-scoped prefixes for clean cache partitioning.
 */
import type { SecondaryStorage } from "better-auth";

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

export class AuthKvStorage implements SecondaryStorage {
  constructor(private readonly cache?: KVNamespace) {}

  async get(key: string): Promise<string | null> {
    if (!this.cache) return null;
    try {
      const k = toAuthCacheKey(key);
      const val = await this.cache.get(k);
      if (val !== null) return val;
      // Fallback during migration in case legacy unprefixed key still exists
      if (k !== key) {
        return await this.cache.get(key);
      }
      return null;
    } catch {
      return null;
    }
  }

  async getAndDelete(key: string): Promise<string | null> {
    if (!this.cache) return null;
    try {
      const k = toAuthCacheKey(key);
      let val = await this.cache.get(k);
      if (val !== null) {
        await this.cache.delete(k);
        return val;
      }
      if (k !== key) {
        val = await this.cache.get(key);
        if (val !== null) {
          await this.cache.delete(key);
        }
      }
      return val;
    } catch {
      return null;
    }
  }

  async increment(key: string, ttl: number): Promise<number> {
    if (!this.cache) return 1;
    try {
      const k = toAuthCacheKey(key);
      const val = await this.cache.get(k);
      const current = val ? parseInt(val, 10) || 0 : 0;
      const next = current + 1;
      await this.cache.put(k, String(next), { expirationTtl: Math.max(ttl, 60) });
      return next;
    } catch {
      return 1;
    }
  }

  async set(key: string, value: string, ttl?: number): Promise<void> {
    if (!this.cache) return;
    try {
      const k = toAuthCacheKey(key);
      if (ttl && ttl > 0) {
        await this.cache.put(k, value, { expirationTtl: Math.max(ttl, 60) });
      } else {
        await this.cache.put(k, value);
      }
    } catch (e) {
      console.warn("[auth:kv:set] failed", e);
    }
  }

  async delete(key: string): Promise<void> {
    if (!this.cache) return;
    try {
      const k = toAuthCacheKey(key);
      await this.cache.delete(k);
      if (k !== key) {
        await this.cache.delete(key).catch(() => {});
      }
    } catch (e) {
      console.warn("[auth:kv:delete] failed", e);
    }
  }
}
