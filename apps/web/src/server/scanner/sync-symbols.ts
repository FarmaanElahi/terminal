/**
 * Symbols R2 Sync Service.
 * Runs on cron schedules and on-demand via /api/symbols/sync.
 * Zero non-null assertions (!).
 */
import type { Env } from "../env";
import { harvestAllSymbols } from "./tv-scanner";

export function generateETag(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
  }
  return `W/"${Math.abs(hash).toString(16)}-${str.length}"`;
}

export async function syncSymbolsToR2(
  env: Env,
): Promise<{ count: number; etag: string }> {
  if (!env.SYMBOLS_BUCKET) {
    throw new Error("SYMBOLS_BUCKET binding is missing");
  }

  const { backendCatalog, clientCatalog, compactLookup } =
    await harvestAllSymbols();
  const clientJson = JSON.stringify(clientCatalog);
  const clientEtag = generateETag(clientJson);

  // 1. Write client catalog
  await env.SYMBOLS_BUCKET.put("symbols.json", clientJson, {
    httpMetadata: {
      contentType: "application/json",
      cacheControl: "public, max-age=300",
    },
  });

  // 2. Write backend catalog (with provider mappings)
  await env.SYMBOLS_BUCKET.put(
    "symbols-backend.json",
    JSON.stringify(backendCatalog),
    {
      httpMetadata: { contentType: "application/json" },
    },
  );

  // 3. Write compact lookup for DO fast routing
  await env.SYMBOLS_BUCKET.put(
    "symbols-compact.json",
    JSON.stringify(compactLookup),
    {
      httpMetadata: { contentType: "application/json" },
    },
  );

  return { count: clientCatalog.symbols.length, etag: clientEtag };
}
