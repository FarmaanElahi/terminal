/**
 * Web App Push notification delivery service using standard Web Crypto and VAPID.
 * Compatible with Edge worker isolates (zero native Node dependencies).
 */

import { buildPushPayload } from "@block65/webcrypto-web-push";
import { eq } from "drizzle-orm";
import { getDb } from "../db/client.js";
import { pushSubscriptions } from "../db/schema.js";
import type { Env } from "../env.js";

export interface PushAlertPayload {
  title: string;
  body: string;
  symbol: string;
  price: number;
  alertId: string;
  timestamp: number;
  url?: string;
}

export async function resolveVapidConfig(env: Env): Promise<{
  publicKey: string;
  privateKey: string;
  subject: string;
} | null> {
  const getVal = async (val: unknown): Promise<string> => {
    if (!val) return "";
    if (typeof val === "string") return val.trim();
    if (typeof (val as any).get === "function") {
      try {
        const res = await (val as any).get();
        return typeof res === "string" ? res.trim() : "";
      } catch {
        return "";
      }
    }
    return "";
  };

  const publicKey = await getVal(env.VAPID_PUBLIC_KEY);
  const privateKey = await getVal(env.VAPID_PRIVATE_KEY);
  const subject = (await getVal(env.VAPID_SUBJECT)) || "mailto:email@terminal-web.com";

  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject };
}

export class PushNotificationService {
  /**
   * Dispatches push notification to all active devices registered by the specified user.
   * Stale endpoints returning 404 or 410 are automatically pruned from D1.
   */
  static async sendPushToUser(
    userId: string,
    payload: PushAlertPayload,
    env: Env
  ): Promise<number> {
    const vapid = await resolveVapidConfig(env);
    if (!vapid) {
      return 0;
    }

    const db = getDb(env);
    const subs = await db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, userId));

    if (subs.length === 0) {
      return 0;
    }

    const messageJson = JSON.stringify(payload);
    let successCount = 0;

    const results = await Promise.allSettled(
      subs.map(async (sub) => {
        try {
          const pushPkg = await buildPushPayload(
            {
              data: JSON.stringify(payload),
              options: { ttl: 86400, urgency: "high" },
            },
            {
              endpoint: sub.endpoint,
              expirationTime: null,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            vapid
          );

          const res = await fetch(sub.endpoint, {
            method: "POST",
            headers: pushPkg.headers,
            body: pushPkg.body,
          });

          if (res.ok || res.status === 201 || res.status === 202) {
            successCount++;
            return true;
          }

          const errText = await res.text().catch(() => "");
          // RFC 8291 / Web Push: 404 (Not Found) or 410 (Gone) indicates revoked/expired subscription
          if (res.status === 404 || res.status === 410) {
            console.log(`[PushService] Removing expired push endpoint: ${sub.endpoint.slice(0, 50)}...`);
            await db
              .delete(pushSubscriptions)
              .where(eq(pushSubscriptions.endpoint, sub.endpoint));
          } else {
            console.warn(`[PushService] Push service returned HTTP ${res.status} (${errText}) for endpoint: ${sub.endpoint.slice(0, 50)}...`);
          }
          return false;
        } catch (err) {
          console.error(`[PushService] Error dispatching push to ${sub.endpoint.slice(0, 40)}:`, err);
          return false;
        }
      })
    );

    return successCount;
  }
}
