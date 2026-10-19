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
  /** Overrides the TradingView proxy WebSocket URL. Local dev only. */
  TV_REALTIME_WS?: string;
  /**
   * Emits `SameSite=None; Secure` auth cookies on plain-HTTP loopback.
   * Needed when the app is embedded in the extension side panel (a
   * cross-site iframe drops `SameSite=Lax` cookies). Local dev only.
   */
  AUTH_CROSS_SITE_COOKIES?: string;
  UPSTOX_SECRET?: string | { get(): Promise<string> };
  BROKER_ENCRYPTION_SECRET?: string;
  VAPID_PUBLIC_KEY?: string | { get(): Promise<string> };
  VAPID_PRIVATE_KEY?: string | { get(): Promise<string> };
  VAPID_SUBJECT?: string | { get(): Promise<string> };
}

