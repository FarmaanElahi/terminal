/**
 * Persistence store for user alerts and alert logs using Drizzle ORM.
 */

import { and, desc, eq } from "drizzle-orm";
import { getDb } from "../db/client.js";
import { alertLogs, userAlerts } from "../db/schema.js";
import type { Alert, AlertLog, AlertStore as IAlertStore, AlertType } from "./types.js";

const MAX_LOGS_PER_USER = 500;

export class AlertStore implements IAlertStore {
  constructor(private readonly dbOrEnv: D1Database | { DB: D1Database }) {}

  private get db() {
    return getDb(this.dbOrEnv);
  }

  async loadAlerts(userId: string): Promise<Alert[]> {
    if (!userId) return [];
    const rows = await this.db
      .select()
      .from(userAlerts)
      .where(eq(userAlerts.userId, userId))
      .orderBy(userAlerts.createdAt);

    return rows.map((r) => this.rowToAlert(r));
  }

  async saveAlert(a: Alert): Promise<void> {
    const values = {
      id: a.id,
      userId: a.userId,
      name: a.name,
      description: a.description ?? null,
      status: a.status,
      target: a.target,
      symbol: a.symbol ?? null,
      listId: a.listId ?? null,
      timeframe: a.timeframe,
      formula: a.formula,
      guardConditions:
        a.guardConditions && a.guardConditions.length > 0
          ? JSON.stringify({ mode: a.guardOperator ?? "all", conditions: a.guardConditions })
          : null,
      frequency: a.frequency,
      sound: a.sound,
      notifyInApp: a.notifyInApp ?? true,
      notifyPush: a.notifyPush ?? true,
      messageTemplate: a.messageTemplate ?? null,
      expiresAt: a.expiresAt ? new Date(a.expiresAt) : null,
      lastTriggeredAt: a.lastTriggeredAt ? new Date(a.lastTriggeredAt) : null,
      lastTriggerValue: a.lastTriggerValue ?? null,
      lastSessionDate: a.lastSessionDate ?? null,
      errorReason: a.errorReason ?? null,
      triggerCount: a.triggerCount ?? 0,
      createdAt: a.createdAt ? new Date(a.createdAt) : new Date(),
      updatedAt: a.updatedAt ? new Date(a.updatedAt) : new Date(),
    };

    await this.db
      .insert(userAlerts)
      .values(values)
      .onConflictDoUpdate({
        target: userAlerts.id,
        set: {
          name: values.name,
          description: values.description,
          status: values.status,
          target: values.target,
          symbol: values.symbol,
          listId: values.listId,
          timeframe: values.timeframe,
          formula: values.formula,
          guardConditions: values.guardConditions,
          frequency: values.frequency,
          sound: values.sound,
          notifyInApp: values.notifyInApp,
          notifyPush: values.notifyPush,
          messageTemplate: values.messageTemplate,
          expiresAt: values.expiresAt,
          lastTriggeredAt: values.lastTriggeredAt,
          lastTriggerValue: values.lastTriggerValue,
          lastSessionDate: values.lastSessionDate,
          errorReason: values.errorReason,
          triggerCount: values.triggerCount,
          updatedAt: values.updatedAt,
        },
      });
  }

  async deleteAlert(id: string, userId?: string): Promise<void> {
    if (userId) {
      await this.db
        .delete(userAlerts)
        .where(and(eq(userAlerts.id, id), eq(userAlerts.userId, userId)));
    } else {
      await this.db.delete(userAlerts).where(eq(userAlerts.id, id));
    }
  }

  async appendLog(l: AlertLog, userId?: string): Promise<void> {
    const effectiveUserId = userId || (await this.resolveAlertUserId(l.alertId));
    if (!effectiveUserId) {
      console.warn(`[AlertStore] Cannot append log: missing userId for alert ${l.alertId}`);
      return;
    }

    await this.db.insert(alertLogs).values({
      id: l.id,
      alertId: l.alertId,
      userId: effectiveUserId,
      name: l.name,
      symbol: l.symbol,
      price: l.price,
      message: l.message,
      sound: l.sound,
      timeframe: l.timeframe,
      timestamp: l.timestamp ? new Date(l.timestamp) : new Date(),
    });
  }

  async getRecentLogs(userId: string, limit = 100): Promise<AlertLog[]> {
    if (!userId) return [];
    const rows = await this.db
      .select()
      .from(alertLogs)
      .where(eq(alertLogs.userId, userId))
      .orderBy(desc(alertLogs.timestamp))
      .limit(limit);

    return rows.map((r) => ({
      id: r.id,
      alertId: r.alertId,
      name: r.name,
      symbol: r.symbol,
      price: r.price,
      message: r.message,
      sound: r.sound as AlertLog["sound"],
      timeframe: r.timeframe,
      timestamp: r.timestamp.toISOString(),
    }));
  }

  async clearLogs(userId: string): Promise<void> {
    if (!userId) return;
    await this.db.delete(alertLogs).where(eq(alertLogs.userId, userId));
  }

  private async resolveAlertUserId(alertId: string): Promise<string | undefined> {
    const found = await this.db
      .select({ userId: userAlerts.userId })
      .from(userAlerts)
      .where(eq(userAlerts.id, alertId))
      .limit(1);
    return found[0]?.userId;
  }

  private rowToAlert(r: typeof userAlerts.$inferSelect): Alert {
    let guards: string[] | undefined;
    let guardOperator: "all" | "any" | undefined;
    if (r.guardConditions) {
      try {
        const parsed = JSON.parse(r.guardConditions);
        if (Array.isArray(parsed)) {
          guards = parsed;
          guardOperator = "all";
        } else if (parsed && typeof parsed === "object" && Array.isArray(parsed.conditions)) {
          guards = parsed.conditions;
          guardOperator = parsed.mode === "any" ? "any" : "all";
        }
      } catch {
        guards = undefined;
      }
    }

    return {
      id: r.id,
      userId: r.userId,
      name: r.name,
      status: r.status as Alert["status"],
      alertType: (r as { alertType?: AlertType }).alertType ?? "script",
      target: r.target as Alert["target"],
      timeframe: r.timeframe as Alert["timeframe"],
      formula: r.formula,
      frequency: r.frequency as Alert["frequency"],
      sound: r.sound as Alert["sound"],
      notifyInApp: Boolean(r.notifyInApp),
      notifyPush: Boolean(r.notifyPush),
      triggerCount: r.triggerCount,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      ...(r.description ? { description: r.description } : {}),
      ...(r.symbol ? { symbol: r.symbol } : {}),
      ...(r.listId ? { listId: r.listId } : {}),
      ...(guards ? { guardConditions: guards } : {}),
      ...(guardOperator ? { guardOperator } : {}),
      ...(r.messageTemplate ? { messageTemplate: r.messageTemplate } : {}),
      ...(r.expiresAt ? { expiresAt: r.expiresAt.toISOString() } : {}),
      ...(r.lastTriggeredAt ? { lastTriggeredAt: r.lastTriggeredAt.toISOString() } : {}),
      ...(r.lastTriggerValue !== null && r.lastTriggerValue !== undefined
        ? { lastTriggerValue: r.lastTriggerValue }
        : {}),
      ...(r.lastSessionDate ? { lastSessionDate: r.lastSessionDate } : {}),
      ...(r.errorReason ? { errorReason: r.errorReason } : {}),
    };
  }
}
