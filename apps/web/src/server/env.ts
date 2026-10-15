/**
 * Worker environment bindings for apps/web.
 */
import type { AlertsDO } from "./alerts/AlertsDO";
import type { ChartDO } from "./chart/ChartDO";
import type { ScannerDO } from "./scanner/ScannerDO";

export interface Env {
  ASSETS: Fetcher;
  SCANNER_DO: DurableObjectNamespace<ScannerDO>;
  ALERTS_DO: DurableObjectNamespace<AlertsDO>;
  CHART_DO: DurableObjectNamespace<ChartDO>;
  BUCKET: R2Bucket;
  SYMBOLS_BUCKET: R2Bucket;
  DB: D1Database;
  CACHE: KVNamespace;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  UPSTOX_SECRET?: string | { get(): Promise<string> };
  BROKER_ENCRYPTION_SECRET?: string;
  VAPID_PUBLIC_KEY?: string | { get(): Promise<string> };
  VAPID_PRIVATE_KEY?: string | { get(): Promise<string> };
  VAPID_SUBJECT?: string | { get(): Promise<string> };
}

