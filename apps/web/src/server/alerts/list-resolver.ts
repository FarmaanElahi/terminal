/**
 * Resolves a watchlist id to its member symbols from the user's synced
 * preferences (D1). System lists are excluded in v1; combo lists expand one
 * level of `sourceListIds`.
 */

import { eq } from "drizzle-orm";
import type { Env } from "../env.js";
import { getDb } from "../db/client.js";
import { userPreferences } from "../db/schema.js";

export type ListResolver = (listId: string) => Promise<string[]>;

interface PrefList {
  id: string;
  type?: string;
  symbols?: string[];
  sourceListIds?: string[];
}

const TTL_MS = 60_000;

export function createListResolver(env: Env, userId: string): ListResolver {
  let cache: { at: number; lists: PrefList[] } | null = null;

  async function lists(): Promise<PrefList[]> {
    if (cache && Date.now() - cache.at < TTL_MS) return cache.lists;
    let out: PrefList[] = [];
    try {
      const row = await getDb(env)
        .select()
        .from(userPreferences)
        .where(eq(userPreferences.userId, userId))
        .get();
      if (row?.data) {
        const parsed = JSON.parse(row.data) as { lists?: PrefList[] };
        out = Array.isArray(parsed.lists) ? parsed.lists : [];
      }
    } catch (err) {
      console.warn("[alerts] list resolve failed:", err);
    }
    cache = { at: Date.now(), lists: out };
    return out;
  }

  return async (listId) => {
    const all = await lists();
    const byId = new Map(all.map((l) => [l.id, l]));
    const root = byId.get(listId);
    if (!root || root.type === "system") return [];
    const seen = new Set<string>();
    const add = (l: PrefList | undefined) => {
      if (!l || l.type === "system") return;
      for (const s of l.symbols ?? []) seen.add(s.toUpperCase());
    };
    add(root);
    for (const sid of root.sourceListIds ?? []) add(byId.get(sid));
    return [...seen];
  };
}
