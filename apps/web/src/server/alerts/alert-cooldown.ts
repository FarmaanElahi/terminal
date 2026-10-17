/**
 * Pure frequency / cooldown gating. Session-date aware so that daily
 * frequencies re-arm on the premarket roll rather than a naive 24h timer.
 */

import type { AlertFrequency } from "./types.js";

export interface CooldownState {
  frequency: AlertFrequency;
  triggerCount: number;
  lastTriggeredAt?: string | undefined;
  lastSessionDate?: string | undefined;
}

export function isCooldownExpired(
  state: CooldownState,
  nowMs: number,
  currentSessionDate: string,
): boolean {
  switch (state.frequency) {
    case "once":
      return state.triggerCount === 0;
    case "every_time":
      return true;
    case "once_per_minute": {
      if (state.lastTriggeredAt === undefined) return true;
      const elapsed = nowMs - Date.parse(state.lastTriggeredAt);
      return !Number.isFinite(elapsed) || elapsed >= 60_000;
    }
    case "once_per_hour": {
      if (state.lastTriggeredAt === undefined) return true;
      const elapsed = nowMs - Date.parse(state.lastTriggeredAt);
      return !Number.isFinite(elapsed) || elapsed >= 3_600_000;
    }
    case "once_per_bar":
    case "once_per_bar_close":
    case "once_per_day":
    case "end_of_day":
      return state.lastSessionDate !== currentSessionDate;
  }
}

/** Trading-day key in IST (YYYY-MM-DD). */
export function istSessionDate(nowMs: number): string {
  return new Date(nowMs).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}
