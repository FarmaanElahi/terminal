/**
 * AlertTriggerStore — DO State Persistence & Trigger History Lifecycle.
 * Backed by ctx.storage transactional key-value store with zero external DB calls.
 * Manages trigger history and cooldown states directly inside Durable Object storage
 * with immediate restoration on boot, dynamic frequency adaptation, immediate
 * deletion cleanup, and 7-day retention TTL pruning.
 * Zero non-null assertions (!).
 */

import type { AlertFrequency, AlertTriggerState } from "./types.js";

export const DEFAULT_PRUNE_MAX_AGE_MS = 7 * 86_400_000; // 7 days

export interface StorageLike {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  delete(keys: string | string[]): Promise<unknown>;
  list<T>(options?: { prefix?: string }): Promise<Map<string, T>>;
}

export class AlertTriggerStore {
  private readonly states = new Map<string, AlertTriggerState>();

  constructor(private readonly storage: StorageLike) {}

  private makeKey(alertId: string, conditionId: string): string {
    return `${alertId}:${conditionId}`;
  }

  get size(): number {
    return this.states.size;
  }

  /**
   * Reads all trigger states from ctx.storage (prefix: "trigger:") into in-memory Map.
   * Executed inside blockConcurrencyWhile during DO boot.
   */
  async loadAll(): Promise<void> {
    const entries = await this.storage.list<AlertTriggerState>({ prefix: "trigger:" });
    this.states.clear();
    for (const [, val] of entries) {
      if (
        val &&
        typeof val === "object" &&
        typeof val.alertId === "string" &&
        typeof val.conditionId === "string"
      ) {
        this.states.set(this.makeKey(val.alertId, val.conditionId), val);
      }
    }
  }

  getState(alertId: string, conditionId: string): AlertTriggerState | undefined {
    return this.states.get(this.makeKey(alertId, conditionId));
  }

  async saveState(state: AlertTriggerState): Promise<void> {
    const key = this.makeKey(state.alertId, state.conditionId);
    this.states.set(key, state);
    await this.storage.put(`trigger:${key}`, state);
  }

  /**
   * Dynamically evaluates cooldown against the currently active frequency:
   * - once: returns !(state?.isTriggered)
   * - once_per_minute: returns nowMs - (state?.lastFiredMs ?? 0) >= 60_000
   * - once_per_hour: returns nowMs - (state?.lastFiredMs ?? 0) >= 3_600_000
   * - once_per_bar: returns currentBarIndex > (state?.lastBarIndex ?? -1)
   * - once_per_day / end_of_day: returns (state?.lastSessionDate ?? "") !== sessionDate
   * Seamlessly handles transitions (e.g. from once_per_bar to once_per_day).
   */
  isCooldownExpired(
    state: AlertTriggerState | undefined,
    frequency: AlertFrequency,
    nowMs: number,
    sessionDate: string,
    currentBarTime: number,
    isBarClosed = false,
  ): boolean {
    if (frequency === "every_time") {
      return true;
    }

    if (state === undefined) {
      if (frequency === "once_per_bar_close") {
        return isBarClosed;
      }
      return true;
    }

    switch (frequency) {
      case "once":
        return !state.isTriggered;

      case "once_per_minute":
        return nowMs - (state.lastFiredMs ?? 0) >= 60_000;

      case "once_per_hour":
        return nowMs - (state.lastFiredMs ?? 0) >= 3_600_000;

      case "once_per_bar":
        if (state.lastBarTime !== undefined) {
          return currentBarTime > state.lastBarTime;
        }
        return currentBarTime > (state.lastBarIndex ?? -1);

      case "once_per_bar_close":
        if (!isBarClosed) return false;
        if (state.lastBarTime !== undefined) {
          return currentBarTime > state.lastBarTime;
        }
        return currentBarTime > (state.lastBarIndex ?? -1);

      case "once_per_day":
      case "end_of_day":
        return (state.lastSessionDate ?? "") !== sessionDate;

      default:
        return true;
    }
  }

  /**
   * Deletes all trigger states for an alert from both in-memory Map and ctx.storage.
   */
  async deleteForAlert(alertId: string): Promise<void> {
    const prefix = `${alertId}:`;
    const storageKeys: string[] = [];

    for (const [key] of this.states) {
      if (key.startsWith(prefix)) {
        this.states.delete(key);
        storageKeys.push(`trigger:${key}`);
      }
    }

    if (storageKeys.length > 0) {
      await this.storage.delete(storageKeys);
    }
  }

  /**
   * Cleans up trigger states older than maxAgeMs (default: 7 days).
   */
  async pruneStale(maxAgeMs: number = DEFAULT_PRUNE_MAX_AGE_MS): Promise<void> {
    const now = Date.now();
    const storageKeys: string[] = [];

    for (const [key, state] of this.states) {
      if (now - state.updatedAtMs > maxAgeMs) {
        this.states.delete(key);
        storageKeys.push(`trigger:${key}`);
      }
    }

    if (storageKeys.length > 0) {
      await this.storage.delete(storageKeys);
    }
  }

  getAll(): AlertTriggerState[] {
    return [...this.states.values()];
  }
}
