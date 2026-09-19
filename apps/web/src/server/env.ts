/**
 * Cloudflare Workers environment bindings for apps/web.
 */
export interface Env {
  ASSETS: Fetcher;
  FEED_DO: DurableObjectNamespace;
  SYMBOLS_BUCKET: R2Bucket;
  UPSTOX_SECRET?: {
    get(): Promise<string | null>;
  };
}
