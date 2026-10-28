/**
 * Persistent cache for the native provider's resolved symbol catalog.
 *
 * The chart needs the Upstox instrument key for each symbol. Once resolved,
 * the list is cached in IndexedDB so a reload does not depend on the instrument
 * master CDN or the Worker being available.
 */

import type { SymbolDescriptor } from "@luxalgo/vela/plugin";
import { getOne, putOne, STORE_SYMBOLS } from "../../../../lib/storage/idb.js";
import type { NativeSymbol } from "./types.js";

export const NATIVE_CATALOG_CACHE_KEY = "native-upstox-catalog-v2";
export const NATIVE_CATALOG_TTL_MS = 24 * 60 * 60 * 1_000;

export interface NativeCatalogSnapshot {
  version: 2;
  updatedAt: number;
  descriptors: SymbolDescriptor[];
  symbols: NativeSymbol[];
}

export interface NativeCatalogCache {
  load(): Promise<NativeCatalogSnapshot | null>;
  save(snapshot: NativeCatalogSnapshot): Promise<void>;
}

interface StoredCatalog extends NativeCatalogSnapshot {
  key: string;
}

export function isCatalogFresh(
  snapshot: NativeCatalogSnapshot,
  now = Date.now(),
  ttlMs = NATIVE_CATALOG_TTL_MS,
): boolean {
  return (
    snapshot.version === 2 &&
    snapshot.descriptors.length > 0 &&
    snapshot.symbols.length > 0 &&
    now - snapshot.updatedAt >= 0 &&
    now - snapshot.updatedAt < ttlMs
  );
}

function createIdbNativeCatalogCache(key: string): NativeCatalogCache {
  return {
    async load() {
      const stored = await getOne<StoredCatalog>(STORE_SYMBOLS, key);
      if (!stored || stored.version !== 2) return null;
      return {
        version: 2,
        updatedAt: stored.updatedAt,
        descriptors: stored.descriptors,
        symbols: stored.symbols,
      };
    },
    async save(snapshot) {
      const stored: StoredCatalog = {
        key,
        ...snapshot,
      };
      await putOne(STORE_SYMBOLS, stored);
    },
  };
}

export const idbNativeCatalogCache = createIdbNativeCatalogCache(
  NATIVE_CATALOG_CACHE_KEY,
);

export function idbNativeCatalogCacheFor(scope: string): NativeCatalogCache {
  return createIdbNativeCatalogCache(
    `${NATIVE_CATALOG_CACHE_KEY}:${scope.toUpperCase()}`,
  );
}
