/**
 * Cloudflare Workers environment bindings for apps/web.
 */
import type { ScannerDO } from "./scanner/ScannerDO";

export interface Env {
  ASSETS: Fetcher;
  SCANNER_DO: DurableObjectNamespace<ScannerDO>;
  BUCKET?: R2Bucket;
  SYMBOLS_BUCKET: R2Bucket;
  DB: D1Database;
  CACHE: KVNamespace;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  UPSTOX_SECRET?: {
    get(): Promise<string | null>;
  };
  BROKER_ENCRYPTION_SECRET?: string;
}

