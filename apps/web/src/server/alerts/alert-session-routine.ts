/**
 * Market-session housekeeping for a user's alerts: date roll re-arming,
 * expiry. Runs lazily on the evaluation loop — an idle (hibernated) AlertsDO
 * does nothing and catches up the moment the user returns.
 */

import type { AlertRegistry } from "./alert-registry.js";
import type { Alert, AlertStore } from "./types.js";

/** Returns true if the session date rolled forward. */
export function handleSessionDateRoll(
  registry: AlertRegistry,
  todayIst: string,
): boolean {
  if (registry.sessionDate === todayIst) return false;
  const first = registry.sessionDate === null;
  registry.sessionDate = todayIst;
  // Yesterday's close must not suppress today's first qualifying tick, and
  // per-symbol cooldowns of daily frequencies naturally re-arm via sessionDate.
  registry.clearTruth();
  registry.clearFires();
  return !first;
}

/** Marks overdue alerts expired. Returns the alerts that changed. */
export function expireAlerts(
  registry: AlertRegistry,
  store: AlertStore,
  nowMs: number,
  nowIso: string,
): Alert[] {
  const changed: Alert[] = [];
  for (const a of registry.all()) {
    if (
      (a.status === "active" || a.status === "paused") &&
      a.expiresAt !== undefined &&
      Date.parse(a.expiresAt) <= nowMs
    ) {
      const next: Alert = { ...a, status: "expired", updatedAt: nowIso };
      registry.addOrUpdate(next);
      void store.saveAlert(next);
      changed.push(next);
    }
  }
  return changed;
}
