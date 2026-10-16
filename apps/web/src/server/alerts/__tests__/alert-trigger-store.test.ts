import { describe, expect, it } from "vitest";
import {
  AlertTriggerStore,
  DEFAULT_PRUNE_MAX_AGE_MS,
  type StorageLike,
} from "../alert-trigger-store.js";
import type { AlertTriggerState } from "../types.js";

class MemStorage implements StorageLike {
  private readonly data = new Map<string, unknown>();

  async get<T>(key: string): Promise<T | undefined> {
    return this.data.get(key) as T | undefined;
  }

  async put<T>(key: string, value: T): Promise<void> {
    this.data.set(key, value);
  }

  async delete(keys: string | string[]): Promise<void> {
    const arr = Array.isArray(keys) ? keys : [keys];
    for (const k of arr) {
      this.data.delete(k);
    }
  }

  async list<T>(options?: { prefix?: string }): Promise<Map<string, T>> {
    const out = new Map<string, T>();
    const prefix = options?.prefix ?? "";
    for (const [k, v] of this.data) {
      if (k.startsWith(prefix)) {
        out.set(k, v as T);
      }
    }
    return out;
  }

  rawHas(key: string): boolean {
    return this.data.has(key);
  }
}

describe("AlertTriggerStore", () => {
  it("restores all trigger states from ctx.storage on boot", async () => {
    const storage = new MemStorage();
    const state1: AlertTriggerState = {
      alertId: "alt_1",
      conditionId: "default",
      startedAtMs: 1000,
      lastFiredMs: 2000,
      lastBarIndex: 10,
      lastSessionDate: "2026-03-10",
      fireCount: 1,
      isTriggered: true,
      updatedAtMs: 2000,
    };
    const state2: AlertTriggerState = {
      alertId: "alt_2",
      conditionId: "cond_buy",
      startedAtMs: 3000,
      lastFiredMs: 4000,
      lastBarIndex: 15,
      lastSessionDate: "2026-03-10",
      fireCount: 2,
      isTriggered: true,
      updatedAtMs: 4000,
    };

    await storage.put("trigger:alt_1:default", state1);
    await storage.put("trigger:alt_2:cond_buy", state2);
    await storage.put("other_key", { test: true });

    const store = new AlertTriggerStore(storage);
    expect(store.size).toBe(0);

    await store.loadAll();
    expect(store.size).toBe(2);
    expect(store.getState("alt_1", "default")).toEqual(state1);
    expect(store.getState("alt_2", "cond_buy")).toEqual(state2);
    expect(store.getState("alt_1", "nonexistent")).toBeUndefined();
  });

  it("saves state to both in-memory map and transactional storage", async () => {
    const storage = new MemStorage();
    const store = new AlertTriggerStore(storage);

    const state: AlertTriggerState = {
      alertId: "alt_1",
      conditionId: "default",
      startedAtMs: 1000,
      lastFiredMs: 2000,
      lastBarIndex: 5,
      lastSessionDate: "2026-03-10",
      fireCount: 1,
      isTriggered: true,
      updatedAtMs: 2000,
    };

    await store.saveState(state);
    expect(store.getState("alt_1", "default")).toEqual(state);
    expect(storage.rawHas("trigger:alt_1:default")).toBe(true);
    expect(await storage.get("trigger:alt_1:default")).toEqual(state);
  });

  describe("dynamic frequency adaptation", () => {
    const store = new AlertTriggerStore(new MemStorage());

    it("evaluates undefined state as expired", () => {
      expect(store.isCooldownExpired(undefined, "once", 5000, "2026-03-10", 0)).toBe(true);
      expect(store.isCooldownExpired(undefined, "once_per_minute", 5000, "2026-03-10", 0)).toBe(true);
      expect(store.isCooldownExpired(undefined, "once_per_hour", 5000, "2026-03-10", 0)).toBe(true);
      expect(store.isCooldownExpired(undefined, "once_per_bar", 5000, "2026-03-10", 0)).toBe(true);
      expect(store.isCooldownExpired(undefined, "once_per_day", 5000, "2026-03-10", 0)).toBe(true);
    });

    it("handles dynamic transitions between once_per_bar, once_per_day, and once_per_hour", () => {
      const state: AlertTriggerState = {
        alertId: "alt_dyn",
        conditionId: "default",
        startedAtMs: 1_000_000,
        lastFiredMs: 1_000_000,
        lastBarIndex: 10,
        lastSessionDate: "2026-03-10",
        fireCount: 1,
        isTriggered: true,
        updatedAtMs: 1_000_000,
      };

      // 1. In once_per_bar mode:
      // Same bar index 10 -> false
      expect(store.isCooldownExpired(state, "once_per_bar", 1_000_000, "2026-03-10", 10)).toBe(false);
      // New bar index 11 -> true
      expect(store.isCooldownExpired(state, "once_per_bar", 1_000_000, "2026-03-10", 11)).toBe(true);

      // 2. User edits alert to once_per_day (dynamic transition):
      // On same session date (even at new bar 11) -> suppressed
      expect(store.isCooldownExpired(state, "once_per_day", 1_010_000, "2026-03-10", 11)).toBe(false);
      expect(store.isCooldownExpired(state, "end_of_day", 1_010_000, "2026-03-10", 11)).toBe(false);
      // On new session date -> expired
      expect(store.isCooldownExpired(state, "once_per_day", 1_010_000, "2026-03-11", 11)).toBe(true);

      // 3. User edits alert to once_per_hour:
      // 30 minutes after last fire (1_000_000 + 1_800_000) -> false
      expect(store.isCooldownExpired(state, "once_per_hour", 1_000_000 + 1_800_000, "2026-03-10", 15)).toBe(false);
      // 61 minutes after last fire -> true
      expect(store.isCooldownExpired(state, "once_per_hour", 1_000_000 + 3_660_000, "2026-03-10", 15)).toBe(true);

      // 4. In once mode:
      expect(store.isCooldownExpired(state, "once", 2_000_000, "2026-03-11", 20)).toBe(false);
    });
  });

  it("deletes all trigger states for an alert from both memory and storage", async () => {
    const storage = new MemStorage();
    const store = new AlertTriggerStore(storage);

    await store.saveState({
      alertId: "alt_target",
      conditionId: "cond_1",
      startedAtMs: 100,
      lastFiredMs: 100,
      lastBarIndex: 1,
      lastSessionDate: "2026-03-10",
      fireCount: 1,
      isTriggered: true,
      updatedAtMs: 100,
    });
    await store.saveState({
      alertId: "alt_target",
      conditionId: "cond_2",
      startedAtMs: 100,
      lastFiredMs: 100,
      lastBarIndex: 1,
      lastSessionDate: "2026-03-10",
      fireCount: 1,
      isTriggered: true,
      updatedAtMs: 100,
    });
    await store.saveState({
      alertId: "alt_other",
      conditionId: "default",
      startedAtMs: 100,
      lastFiredMs: 100,
      lastBarIndex: 1,
      lastSessionDate: "2026-03-10",
      fireCount: 1,
      isTriggered: true,
      updatedAtMs: 100,
    });

    expect(store.size).toBe(3);
    await store.deleteForAlert("alt_target");

    expect(store.size).toBe(1);
    expect(store.getState("alt_target", "cond_1")).toBeUndefined();
    expect(store.getState("alt_target", "cond_2")).toBeUndefined();
    expect(store.getState("alt_other", "default")).toBeDefined();

    expect(storage.rawHas("trigger:alt_target:cond_1")).toBe(false);
    expect(storage.rawHas("trigger:alt_target:cond_2")).toBe(false);
    expect(storage.rawHas("trigger:alt_other:default")).toBe(true);
  });

  it("prunes trigger states older than 7 days", async () => {
    const storage = new MemStorage();
    const store = new AlertTriggerStore(storage);
    const now = Date.now();

    // Stale: 8 days old
    await store.saveState({
      alertId: "alt_old",
      conditionId: "default",
      startedAtMs: now - 8 * 86_400_000,
      lastFiredMs: now - 8 * 86_400_000,
      lastBarIndex: 1,
      lastSessionDate: "2026-03-01",
      fireCount: 1,
      isTriggered: true,
      updatedAtMs: now - 8 * 86_400_000,
    });

    // Fresh: 2 days old
    await store.saveState({
      alertId: "alt_fresh",
      conditionId: "default",
      startedAtMs: now - 2 * 86_400_000,
      lastFiredMs: now - 2 * 86_400_000,
      lastBarIndex: 10,
      lastSessionDate: "2026-03-08",
      fireCount: 1,
      isTriggered: true,
      updatedAtMs: now - 2 * 86_400_000,
    });

    expect(store.size).toBe(2);
    await store.pruneStale(DEFAULT_PRUNE_MAX_AGE_MS);

    expect(store.size).toBe(1);
    expect(store.getState("alt_old", "default")).toBeUndefined();
    expect(store.getState("alt_fresh", "default")).toBeDefined();
    expect(storage.rawHas("trigger:alt_old:default")).toBe(false);
    expect(storage.rawHas("trigger:alt_fresh:default")).toBe(true);
  });
});
