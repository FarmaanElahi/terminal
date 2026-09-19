/**
 * Cloudflare Workers environment bindings for apps/web.
 */
import type { FeedDO } from "./feed/FeedDO";

export interface Env {
  ASSETS: Fetcher;
  FEED_DO: DurableObjectNamespace<FeedDO>;
  SYMBOLS_BUCKET: R2Bucket;
  UPSTOX_SECRET?: {
    get(): Promise<string | null>;
  };
}
