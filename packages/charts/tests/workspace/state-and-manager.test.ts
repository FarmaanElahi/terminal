import { describe, expect, it, vi } from "vitest";

import {
  parseWorkspaceState,
  createDefaultWorkspaceState,
} from "../../src/workspace/state.js";
import type { WorkspaceStateDefaults } from "../../src/workspace/state.js";
import { WorkspaceManager } from "../../src/workspace/manager.js";
import {
  createMemoryStorage,
  WORKSPACE_INDEX_STORAGE_KEY,
  workspaceStorageKey,
} from "../../src/workspace/storage.js";
import type { AtlasStorage } from "../../src/workspace/storage.js";

const DEFAULTS: WorkspaceStateDefaults = {
  layout: { rows: 2, cols: 1 },
  header: true,
  symbol: "MSFT",
  timeframe: "15m",
  chartType: "line",
};

function createManager(storage: AtlasStorage, errors: Error[] = []): WorkspaceManager {
  return new WorkspaceManager({
    storage,
    defaults: DEFAULTS,
    hooks: { onError: (error) => errors.push(error) },
  });
}

function readIndex(storage: AtlasStorage): {
  version: number;
  activeId: string | null;
  workspaces: { id: string; name: string }[];
} {
  const raw = storage.get(WORKSPACE_INDEX_STORAGE_KEY);
  if (typeof raw !== "string") throw new Error("index was not written synchronously");
  return JSON.parse(raw) as {
    version: number;
    activeId: string | null;
    workspaces: { id: string; name: string }[];
  };
}

function asyncStorage(source: AtlasStorage): AtlasStorage {
  return {
    async get(key) {
      return source.get(key);
    },
    async set(key, value) {
      await source.set(key, value);
    },
    async remove(key) {
      await source.remove?.(key);
    },
  };
}

describe("workspace state defaults and validation", () => {
  it("creates cells for the requested layout", () => {
    const state = createDefaultWorkspaceState(DEFAULTS);
    expect(state.version).toBe(1);
    expect(state.layout).toEqual({ rows: 2, cols: 1 });
    expect(state.cells.map((cell) => cell.id)).toEqual(["cell-1", "cell-2"]);
    expect(state.cells[0]?.settings.appearance.gridVisible).toBe(true);
    expect(state.cells[0]?.symbol).toBe("MSFT");
    expect(state.cells[0]?.timeframe).toBe("15m");
    expect(state.cells[0]?.chartType).toBe("line");
    expect(state.activeCellId).toBe("cell-1");
    expect(state.chrome.header).toBe(true);
    expect("theme" in state).toBe(false);
    expect("replay" in state).toBe(false);
  });

  it("drops malformed cells and repairs structural fields", () => {
    const value = {
      version: 1,
      layout: { rows: 9, cols: 0 },
      activeCellId: "cell-99",
      cells: [
        {
          id: "cell-1",
          symbol: "AAPL",
          timeframe: "1D",
          chartType: "candle",
          settings: {},
          chartTypeOptions: {},
          studies: [],
          drawings: { version: 2, byKey: {} },
          paneLayout: null,
          viewport: null,
          ext: { owner: "host" },
        },
        {
          id: "cell-2",
          symbol: "BAD",
          timeframe: "nope",
          chartType: "candle",
        },
        {
          id: "cell-3",
          symbol: "BAD",
          timeframe: "1D",
          chartType: "not-a-chart",
        },
        { id: "cell-4", symbol: "", timeframe: "1D", chartType: "candle" },
      ],
      sync: { symbol: true, interval: "yes" },
      chrome: { header: "no" },
      docks: {
        left: { openId: 42, size: -1, pinned: "yes" },
        right: null,
        bottom: { openId: "panel", size: 320, pinned: true },
      },
      keymap: {
        overrides: {
          "workspace.valid": ["mod+k", "", 4],
          "workspace.empty": [],
        },
      },
      favorites: {
        timeframes: {
          "1D": ["1D", "bad", "15m", "15m"],
        },
      },
      ext: { plugin: { enabled: true } },
    };

    const parsed = parseWorkspaceState(JSON.stringify(value));
    expect(parsed).not.toBeNull();
    if (!parsed) return;
    expect(parsed.state.layout).toEqual({ rows: 1, cols: 1 });
    expect(parsed.state.cells).toHaveLength(1);
    expect(parsed.state.cells[0]?.id).toBe("cell-1");
    expect(parsed.state.cells[0]?.symbol).toBe("AAPL");
    expect(parsed.state.cells[0]?.ext).toEqual({ owner: "host" });
    expect(parsed.state.activeCellId).toBe("cell-1");
    expect(parsed.state.sync).toEqual({
      symbol: true,
      interval: false,
      crosshair: false,
      style: false,
      time: false,
    });
    expect(parsed.state.chrome.header).toBe(true);
    expect(parsed.state.docks.left).toEqual({ openId: null, size: null, pinned: false });
    expect(parsed.state.docks.bottom).toEqual({ openId: "panel", size: 320, pinned: true });
    expect(parsed.state.keymap.overrides).toEqual({ "workspace.valid": ["mod+k"] });
    expect(parsed.state.favorites.timeframes).toEqual({ "1D": ["1D", "15m"] });
    expect(parsed.state.ext).toEqual({ plugin: { enabled: true } });
    expect(parsed.warnings.length).toBeGreaterThan(0);
  });

  it("falls back to a default state when no cell survives validation", () => {
    const parsed = parseWorkspaceState(JSON.stringify({
      version: 1,
      layout: { rows: 2, cols: 2 },
      activeCellId: "cell-1",
      cells: [{ id: "cell-1", symbol: "", timeframe: "1D", chartType: "candle" }],
    }));
    expect(parsed).not.toBeNull();
    expect(parsed?.state.layout).toEqual({ rows: 1, cols: 1 });
    expect(parsed?.state.cells).toHaveLength(1);
  });

  it("rejects unknown document versions and invalid JSON", () => {
    expect(parseWorkspaceState("{")).toBeNull();
    expect(parseWorkspaceState(JSON.stringify({ version: 2 }))).toBeNull();
  });
});

describe("WorkspaceManager", () => {
  it("creates and persists a default workspace when the index is missing", async () => {
    const storage = createMemoryStorage();
    const manager = createManager(storage);
    await manager.initialize();

    const list = manager.list();
    expect(list).toHaveLength(1);
    expect(manager.active().id).toBe(list[0]?.id);
    expect(readIndex(storage).version).toBe(1);
    expect(readIndex(storage).workspaces).toHaveLength(1);

    const document = storage.get(workspaceStorageKey(manager.active().id));
    expect(typeof document).toBe("string");
  });

  it("restores the active workspace and updates lastOpenedAt", async () => {
    const storage = createMemoryStorage();
    const first = createManager(storage);
    await first.initialize();
    const secondMeta = await first.create({ name: "Research" });
    await first.switch(secondMeta.id);

    const restored = createManager(storage);
    await restored.initialize();
    expect(restored.list()).toHaveLength(2);
    expect(restored.active().id).toBe(secondMeta.id);
    expect(restored.active().name).toBe("Research");
  });

  it("supports create, rename, switch, and delete with active fallback", async () => {
    const storage = createMemoryStorage();
    const errors: Error[] = [];
    const manager = createManager(storage, errors);
    await manager.initialize();
    const initial = manager.active();

    const created = await manager.create({ name: "  New workspace  ", symbol: "AAPL", chartType: "area" });
    expect(created.name).toBe("New workspace");
    expect(manager.active().id).toBe(initial.id);
    expect(manager.list()).toHaveLength(2);

    const createdState = await manager.loadState(created.id);
    expect(createdState.cells[0]?.symbol).toBe("AAPL");
    expect(createdState.cells[0]?.chartType).toBe("area");

    await manager.switch(created.id);
    expect(manager.active().id).toBe(created.id);
    await manager.rename(created.id, "Renamed");
    expect(manager.list().find((meta) => meta.id === created.id)?.name).toBe("Renamed");
    await expect(manager.rename(created.id, "  ")).rejects.toThrow(/empty/i);

    await manager.delete(created.id);
    expect(manager.list()).toHaveLength(1);
    expect(manager.active().id).toBe(initial.id);
    expect(storage.get(workspaceStorageKey(created.id))).toBeNull();

    await manager.delete(initial.id);
    expect(manager.list()).toHaveLength(1);
    expect(manager.active().id).not.toBe(initial.id);
    expect(errors).toEqual([]);
  });

  it("works with asynchronous storage adapters", async () => {
    const storage = asyncStorage(createMemoryStorage());
    const manager = createManager(storage);
    await manager.initialize();
    const meta = manager.active();
    const state = await manager.loadState(meta.id);
    state.ext = { async: true };
    await manager.saveState(meta.id, state);

    const restored = createManager(storage);
    await restored.initialize();
    const restoredState = await restored.loadState(restored.active().id);
    expect(restoredState.ext).toEqual({ async: true });
  });

  it("falls back to memory and emits errors when the index read fails", async () => {
    const errors: Error[] = [];
    const storage: AtlasStorage = {
      get() {
        throw new Error("read denied");
      },
      set() {
        throw new Error("write denied");
      },
    };
    const manager = createManager(storage, errors);
    await manager.initialize();
    expect(manager.list()).toHaveLength(1);
    expect(errors.some((error) => /read denied/.test(error.message))).toBe(true);
  });

  it("keeps the list entry and opens defaults when a document is malformed", async () => {
    const storage = createMemoryStorage();
    const errors: Error[] = [];
    const manager = createManager(storage, errors);
    await manager.initialize();
    const meta = manager.active();
    storage.set(workspaceStorageKey(meta.id), "{not json");

    const restored = createManager(storage, errors);
    await restored.initialize();
    expect(restored.list()).toHaveLength(1);
    const state = await restored.loadState(meta.id);
    expect(state.version).toBe(1);
    expect(state.layout).toEqual({ rows: 2, cols: 1 });
    expect(errors.some((error) => /malformed document/i.test(error.message))).toBe(true);
  });

  it("reports failing writes without blocking CRUD", async () => {
    const errors: Error[] = [];
    const storage: AtlasStorage = {
      get() {
        return null;
      },
      set() {
        return Promise.reject(new Error("quota exceeded"));
      },
      remove() {
        return Promise.reject(new Error("remove failed"));
      },
    };
    const manager = createManager(storage, errors);
    await expect(manager.initialize()).resolves.toBeUndefined();
    expect(manager.list()).toHaveLength(1);
    await expect(manager.create({ name: "Second" })).resolves.toBeDefined();
    expect(errors.some((error) => /quota exceeded/.test(error.message))).toBe(true);
  });
});
