/**
 * Persistence store for user alerts and alert logs using Drizzle ORM.
 */

import { and, desc, eq } from "drizzle-orm";
import { getDb } from "../db/client.js";
import { alertLogs, userAlerts } from "../db/schema.js";
import type {
  Alert,
  AlertLog,
  AlertPlotConfig,
  AlertPriceConfig,
  AlertStore as IAlertStore,
  AlertType,
  PlotAlert,
  PriceAlert,
  ScriptAlert,
} from "./types.js";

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
      alertType: a.alertType,
      priceConfig: a.priceConfig ? JSON.stringify(a.priceConfig) : null,
      plotConfig: a.plotConfig ? JSON.stringify(a.plotConfig) : null,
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
          alertType: values.alertType,
          priceConfig: values.priceConfig,
          plotConfig: values.plotConfig,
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

    let priceConfig: AlertPriceConfig | undefined;
    if (r.priceConfig) {
      try {
        const parsed = JSON.parse(r.priceConfig);
        if (
          parsed &&
          typeof parsed === "object" &&
          (parsed.operator === "crossover" ||
            parsed.operator === "crossunder" ||
            parsed.operator === "cross") &&
          typeof parsed.targetPrice === "number" &&
          Number.isFinite(parsed.targetPrice)
        ) {
          priceConfig = {
            operator: parsed.operator,
            targetPrice: parsed.targetPrice,
          };
        }
      } catch {
        priceConfig = undefined;
      }
    }

    // Heuristic recovery for legacy price alerts where priceConfig was not explicitly persisted.
    // Only runs when the DB column explicitly says 'price' — never for 'script' or 'plot' rows,
    // because a script formula may contain CROSSOVER() as part of a larger expression.
    const rawAlertType = (r as { alertType?: AlertType }).alertType;
    if (!priceConfig && r.formula && rawAlertType === "price") {
      const match = r.formula.match(
        /(?:alert(?:condition)?\s*\(\s*)?(CROSSOVER|CROSSUNDER|CROSS)\s*\(\s*C\s*,\s*([0-9.]+)\s*\)/i,
      );
      if (match) {
        const rawOp = match[1]?.toLowerCase();
        const op: AlertPriceConfig["operator"] =
          rawOp === "crossunder" ? "crossunder" : rawOp === "cross" ? "cross" : "crossover";
        const targetPrice = parseFloat(match[2] ?? "0");
        if (Number.isFinite(targetPrice) && targetPrice > 0) {
          priceConfig = {
            operator: op,
            targetPrice,
          };
        }
      }
    }

    let plotConfig: AlertPlotConfig | undefined;
    if (r.plotConfig) {
      try {
        const parsed = JSON.parse(r.plotConfig);
        if (
          parsed &&
          typeof parsed === "object" &&
          typeof parsed.formula === "string" &&
          (parsed.operator === "crossover" ||
            parsed.operator === "crossunder" ||
            parsed.operator === "cross") &&
          typeof parsed.targetValue === "number" &&
          Number.isFinite(parsed.targetValue)
        ) {
          plotConfig = {
            formula: parsed.formula,
            operator: parsed.operator,
            targetValue: parsed.targetValue,
          };
        }
      } catch {
        plotConfig = undefined;
      }
    }

    // DB column is the authoritative source for alertType.
    // The heuristic (priceConfig recovered from formula) only applies for legacy rows
    // where alertType='price' but priceConfig JSON was not yet stored — handled above.
    let alertType: AlertType = "script";
    if (rawAlertType === "price") {
      alertType = "price";
    } else if (rawAlertType === "plot") {
      alertType = "plot";
    }


    const base = {
      id: r.id,
      userId: r.userId,
      name: r.name,
      status: r.status as Alert["status"],
      sound: r.sound as Alert["sound"],
      notifyInApp: Boolean(r.notifyInApp),
      notifyPush: Boolean(r.notifyPush),
      triggerCount: r.triggerCount,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      ...(r.description ? { description: r.description } : {}),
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

    if (alertType === "price") {
      const validPriceFreq: PriceAlert["frequency"] =
        r.frequency === "once" ? "once" : "every_time";
      return {
        ...base,
        alertType: "price",
        target: "symbol",
        symbol: r.symbol ?? "",
        timeframe: (r.timeframe as Alert["timeframe"]) ?? "1m",
        formula: r.formula,
        frequency: validPriceFreq,
        priceConfig: priceConfig ?? { operator: "crossover", targetPrice: 0 },
      };
    }

    if (alertType === "plot") {
      const validPlotFreq: PlotAlert["frequency"] =
        r.frequency === "once" ||
        r.frequency === "once_per_bar" ||
        r.frequency === "once_per_bar_close" ||
        r.frequency === "once_per_minute"
          ? (r.frequency as PlotAlert["frequency"])
          : "once_per_bar";
      return {
        ...base,
        alertType: "plot",
        target: (r.target as Alert["target"]) ?? "symbol",
        ...(r.symbol ? { symbol: r.symbol } : {}),
        ...(r.listId ? { listId: r.listId } : {}),
        timeframe: (r.timeframe as Alert["timeframe"]) ?? "1D",
        formula: r.formula,
        frequency: validPlotFreq,
        plotConfig: plotConfig ?? {
          formula: r.formula,
          operator: "crossover",
          targetValue: 0,
        },
      };
    }

    return {
      ...base,
      alertType: "script",
      target: (r.target as Alert["target"]) ?? "symbol",
      ...(r.symbol ? { symbol: r.symbol } : {}),
      ...(r.listId ? { listId: r.listId } : {}),
      timeframe: (r.timeframe as Alert["timeframe"]) ?? "1D",
      formula: r.formula,
      frequency: (r.frequency as ScriptAlert["frequency"]) ?? "every_time",
      ...(priceConfig !== undefined ? { priceConfig } : {}),
      ...(plotConfig !== undefined ? { plotConfig } : {}),
    };
  }
}
