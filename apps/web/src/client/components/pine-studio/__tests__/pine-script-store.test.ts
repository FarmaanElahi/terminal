import { describe, it, expect, beforeEach, vi } from "vitest";

const store = new Map<string, string>();
const localStorageMock = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => store.set(key, value),
  removeItem: (key: string) => store.delete(key),
  clear: () => store.clear(),
};

const listeners = new Set<(event: any) => void>();
(globalThis as any).localStorage = localStorageMock;
(globalThis as any).window = {
  localStorage: localStorageMock,
  addEventListener: (type: string, listener: any) => {
    if (type === "storage") listeners.add(listener);
  },
  removeEventListener: (type: string, listener: any) => {
    if (type === "storage") listeners.delete(listener);
  },
  dispatchEvent: (event: any) => {
    listeners.forEach((l) => l(event));
    return true;
  },
};

import {
  pineScriptStore,
  createPineScriptStore,
  toServerPayload,
  STORAGE_KEY,
  DEFAULT_SCRIPT_SOURCE,
  type PineScript,
} from "../pine-script-store";

describe("pine-script-store", () => {
  beforeEach(() => {
    localStorageMock.clear();
  });

  describe("toServerPayload", () => {
    it("converts a PineScript into a server-transportable record", () => {
      const script: PineScript = {
        id: "123e4567-e89b-12d3-a456-426614174000",
        userId: "user-1",
        name: "Test Indicator",
        source: "//@version=6\nindicator('Test')",
        createdAt: "2026-10-15T21:00:00.000Z",
        updatedAt: "2026-10-15T21:30:00.000Z",
      };

      const payload = toServerPayload(script);
      expect(payload).toEqual({
        id: "123e4567-e89b-12d3-a456-426614174000",
        userId: "user-1",
        name: "Test Indicator",
        source: "//@version=6\nindicator('Test')",
        createdAt: "2026-10-15T21:00:00.000Z",
        updatedAt: "2026-10-15T21:30:00.000Z",
      });
    });
  });

  describe("pineScriptStore singleton", () => {
    it("starts empty when localStorage is clear", () => {
      expect(pineScriptStore.getAll()).toEqual([]);
    });

    it("creates a script with default template when arguments are omitted", () => {
      const script = pineScriptStore.create();

      expect(script.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      );
      expect(script.userId).toBeNull();
      expect(script.name).toBe("My script");
      expect(script.source).toBe(DEFAULT_SCRIPT_SOURCE);
      expect(new Date(script.createdAt).toISOString()).toBe(script.createdAt);
      expect(new Date(script.updatedAt).toISOString()).toBe(script.updatedAt);

      const all = pineScriptStore.getAll();
      expect(all).toHaveLength(1);
      expect(all[0]).toEqual(script);

      // Verify persisted to localStorage under STORAGE_KEY
      const storedRaw = localStorageMock.getItem(STORAGE_KEY);
      expect(storedRaw).toBeTruthy();
      const stored = JSON.parse(storedRaw!);
      expect(stored).toEqual([script]);
    });

    it("creates a script with custom name and source", () => {
      const customSource = "//@version=6\nindicator('Custom EMA')\nplot(ta.ema(close, 20))";
      const script = pineScriptStore.create("Custom EMA", customSource);

      expect(script.name).toBe("Custom EMA");
      expect(script.source).toBe(customSource);
      expect(pineScriptStore.get(script.id)).toEqual(script);
    });

    it("gets a script by id or returns undefined if not found", () => {
      const script = pineScriptStore.create("Finder Test");
      expect(pineScriptStore.get(script.id)).toEqual(script);
      expect(pineScriptStore.get("non-existent-id")).toBeUndefined();
    });

    it("saves updates to name and source", () => {
      const script = pineScriptStore.create("Initial Name", "initial source");
      const originalCreatedAt = script.createdAt;

      const updated = pineScriptStore.save(script.id, {
        name: "Updated Name",
        source: "updated source",
      });

      expect(updated.id).toBe(script.id);
      expect(updated.name).toBe("Updated Name");
      expect(updated.source).toBe("updated source");
      expect(updated.createdAt).toBe(originalCreatedAt);
      expect(new Date(updated.updatedAt).getTime()).toBeGreaterThanOrEqual(
        new Date(script.updatedAt).getTime()
      );

      const retrieved = pineScriptStore.get(script.id);
      expect(retrieved?.name).toBe("Updated Name");
      expect(retrieved?.source).toBe("updated source");
    });

    it("throws an error when saving a non-existent script", () => {
      expect(() => {
        pineScriptStore.save("unknown-id", { name: "New Name" });
      }).toThrow(/PineScript with id "unknown-id" not found/);
    });

    it("duplicates an existing script cloning source and appending (Copy) to name", () => {
      const original = pineScriptStore.create("RSI Strategy", "//@version=6\nplot(close)");
      const clone = pineScriptStore.duplicate(original.id);

      expect(clone.id).not.toBe(original.id);
      expect(clone.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      );
      expect(clone.name).toBe("RSI Strategy (Copy)");
      expect(clone.source).toBe(original.source);
      expect(clone.userId).toBe(original.userId);

      const all = pineScriptStore.getAll();
      expect(all).toHaveLength(2);
      expect(all.find((s) => s.id === clone.id)).toEqual(clone);
    });

    it("throws an error when duplicating a non-existent script", () => {
      expect(() => {
        pineScriptStore.duplicate("unknown-id");
      }).toThrow(/PineScript with id "unknown-id" not found/);
    });

    it("removes a script by id", () => {
      const script1 = pineScriptStore.create("Script 1");
      const script2 = pineScriptStore.create("Script 2");

      const removed = pineScriptStore.remove(script1.id);
      expect(removed).toBe(true);
      expect(pineScriptStore.get(script1.id)).toBeUndefined();
      const all = pineScriptStore.getAll();
      expect(all).toHaveLength(1);
      expect(all[0]?.id).toBe(script2.id);

      const removeNonExistent = pineScriptStore.remove("unknown-id");
      expect(removeNonExistent).toBe(false);
    });

    it("subscribes to reactive change notifications and allows unsubscribing", () => {
      const listener = vi.fn();
      const unsubscribe = pineScriptStore.subscribe(listener);

      pineScriptStore.create("Reactive Test");
      expect(listener).toHaveBeenCalledTimes(1);

      const all = pineScriptStore.getAll();
      const script = all[0];
      expect(script).toBeDefined();
      if (!script) return;

      pineScriptStore.save(script.id, { name: "Renamed" });
      expect(listener).toHaveBeenCalledTimes(2);

      pineScriptStore.duplicate(script.id);
      expect(listener).toHaveBeenCalledTimes(3);

      pineScriptStore.remove(script.id);
      expect(listener).toHaveBeenCalledTimes(4);

      unsubscribe();
      pineScriptStore.create("After Unsubscribe");
      expect(listener).toHaveBeenCalledTimes(4);
    });

    it("handles createPineScriptStore with isolated storage key", () => {
      const customStore = createPineScriptStore("custom-test-key");
      const script = customStore.create("Custom Key Script");

      expect(localStorageMock.getItem("custom-test-key")).toContain("Custom Key Script");
      expect(customStore.getAll()).toHaveLength(1);
      expect(customStore.get(script.id)?.name).toBe("Custom Key Script");
    });
  });
});
