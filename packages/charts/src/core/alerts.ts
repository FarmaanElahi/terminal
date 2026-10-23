/** Price alert definitions and deterministic evaluation. No delivery side effects. */

import type { Bar } from "./types.js";

export type AlertComparison = "above" | "below" | "crosses-above" | "crosses-below";

export interface AlertDefinition {
  id: string;
  label: string;
  price: number;
  comparison: AlertComparison;
  enabled: boolean;
  triggeredAt: number | null;
}

export interface AlertEvent {
  id: string;
  alertId: string;
  label: string;
  time: number;
  price: number;
  message: string;
}

function satisfies(comparison: AlertComparison, price: number, level: number, previous: number | null): boolean {
  if (comparison === "above") return price >= level;
  if (comparison === "below") return price <= level;
  if (previous == null) return false;
  if (comparison === "crosses-above") return previous < level && price >= level;
  return previous > level && price <= level;
}

export class AlertEngine {
  private readonly alerts = new Map<string, AlertDefinition>();
  private readonly events: AlertEvent[] = [];
  private lastPrice: number | null = null;
  private sequence = 0;

  add(definition: Omit<AlertDefinition, "triggeredAt">): AlertDefinition {
    const alert: AlertDefinition = { ...definition, triggeredAt: null };
    this.alerts.set(alert.id, alert);
    return alert;
  }

  remove(id: string): boolean {
    return this.alerts.delete(id);
  }

  update(id: string, patch: Partial<Omit<AlertDefinition, "id">>): AlertDefinition | null {
    const alert = this.alerts.get(id);
    if (!alert) return null;
    const next = { ...alert, ...patch, triggeredAt: patch.enabled === false ? null : alert.triggeredAt };
    this.alerts.set(id, next);
    return next;
  }

  list(): AlertDefinition[] {
    return [...this.alerts.values()];
  }

  history(): readonly AlertEvent[] {
    return this.events;
  }

  evaluate(bar: Bar): AlertEvent[] {
    const fired: AlertEvent[] = [];
    for (const alert of this.alerts.values()) {
      if (!alert.enabled || alert.triggeredAt != null) continue;
      if (!satisfies(alert.comparison, bar.c, alert.price, this.lastPrice)) continue;
      this.sequence += 1;
      const event: AlertEvent = {
        id: `alert-event-${this.sequence}`,
        alertId: alert.id,
        label: alert.label,
        time: bar.t,
        price: bar.c,
        message: `${alert.label} ${alert.comparison.replace("-", " ")} ${alert.price}`,
      };
      alert.triggeredAt = bar.t;
      this.events.push(event);
      fired.push(event);
    }
    this.lastPrice = bar.c;
    return fired;
  }

  reset(): void {
    this.alerts.clear();
    this.events.length = 0;
    this.lastPrice = null;
    this.sequence = 0;
  }
}
