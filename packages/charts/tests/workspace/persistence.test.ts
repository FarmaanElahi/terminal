import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AtlasWorkspace } from "../../src/workspace/index.js";
import { WorkspaceManager } from "../../src/workspace/manager.js";
import type { WorkspaceStateDefaults } from "../../src/workspace/state.js";
import {
  createMemoryStorage,
  workspaceStorageKey,
} from "../../src/workspace/storage.js";
import type { AtlasStorage } from "../../src/workspace/storage.js";
import { createHost, installFakeDom } from "../helpers/fake-dom.js";

const DEFAULTS: WorkspaceStateDefaults = {
  layout: { rows: 1, cols: 1 },
  header: true,
  symbol: "MSFT",
  timeframe: "15m",
  chartType: "candle",
};

let host: HTMLElement;

beforeEach(() => {
  installFakeDom();
  host = createHost();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function trackedStorage(source: AtlasStorage) {
  const counts = { gets: 0, sets: 0, removes: 0 };
  const storage: AtlasStorage = {
    get(key) {
      counts.gets += 1;
      return source.get(key);
    },
    set(key, value) {
      counts.sets += 1;
      return source.set(key, value);
    },
    remove(key) {
      counts.removes += 1;
      return source.remove?.(key);
    },
  };
  return { storage, counts };
}

describe("AtlasWorkspace state persistence", () => {
  it("restores the document and uses construction defaults for a new workspace", async () => {
    const storage = createMemoryStorage();
    const workspace = new AtlasWorkspace(host, {
      storage,
      symbol: "AAPL",
      timeframe: "1h",
      chartType: "area",
      layout: { rows: 1, cols: 2 },
    });
    await workspace.whenReady();

    const state = workspace.getState();
    expect(state.version).toBe(1);
    expect(state.layout).toEqual({ rows: 1, cols: 2 });
    expect(state.cells.map((cell) => cell.id)).toEqual(["cell-1", "cell-2"]);
    expect(state.cells.every((cell) => cell.symbol === "AAPL")).toBe(true);
    expect(state.cells.every((cell) => cell.timeframe === "1h")).toBe(true);
    expect(state.cells.every((cell) => cell.chartType === "area")).toBe(true);
    expect("theme" in state).toBe(false);
    expect("replay" in state).toBe(false);
    expect(workspace.workspaces.active().id).toBeTruthy();
    workspace.destroy();
  });

  it("debounces state:changed and persistence by 500 ms", async () => {
    const { storage, counts } = trackedStorage(createMemoryStorage());
    const workspace = new AtlasWorkspace(host, { storage });
    await workspace.whenReady();
    const activeId = workspace.workspaces.active().id;
    const before = counts.sets;

    const changes: string[] = [];
    workspace.on("state:changed", () => changes.push("changed"));
    const next = workspace.getState();
    next.ext = { owner: "host" };
    workspace.applyState(next);

    vi.advanceTimersByTime(499);
    expect(changes).toEqual([]);
    expect(counts.sets).toBe(before);

    vi.advanceTimersByTime(1);
    await Promise.resolve();
    expect(changes).toEqual(["changed"]);
    expect(counts.sets).toBeGreaterThan(before);

    const raw = storage.get(workspaceStorageKey(activeId));
    expect(typeof raw).toBe("string");
    if (typeof raw === "string") {
      expect((JSON.parse(raw) as { ext?: unknown }).ext).toEqual({ owner: "host" });
    }
    workspace.destroy();
  });

  it("flushes the latest state on destroy without waiting for the debounce", async () => {
    const storage = createMemoryStorage();
    const workspace = new AtlasWorkspace(host, { storage });
    await workspace.whenReady();
    const activeId = workspace.workspaces.active().id;

    const next = workspace.getState();
    next.ext = { flushed: true };
    workspace.applyState(next);
    workspace.destroy();
    await Promise.resolve();

    const raw = storage.get(workspaceStorageKey(activeId));
    expect(typeof raw).toBe("string");
    if (typeof raw === "string") {
      expect((JSON.parse(raw) as { ext?: unknown }).ext).toEqual({ flushed: true });
    }
  });

  it("opens the requested workspace id and restores its state", async () => {
    const storage = createMemoryStorage();
    const seed = new WorkspaceManager({ storage, defaults: DEFAULTS });
    await seed.initialize();
    const first = seed.active();
    const second = await seed.create({ name: "Second", symbol: "NVDA" });
    const firstState = await seed.loadState(first.id);
    firstState.ext = { workspace: "first" };
    await seed.saveState(first.id, firstState);
    const secondState = await seed.loadState(second.id);
    secondState.ext = { workspace: "second" };
    await seed.saveState(second.id, secondState);
    await seed.switch(second.id);

    const workspace = new AtlasWorkspace(host, { storage, workspaceId: first.id });
    await workspace.whenReady();
    expect(workspace.workspaces.active().id).toBe(first.id);
    expect(workspace.getState().ext).toEqual({ workspace: "first" });
    workspace.destroy();
  });

  it("emits error and uses defaults when the document is malformed", async () => {
    const storage = createMemoryStorage();
    const seed = new WorkspaceManager({ storage, defaults: DEFAULTS });
    await seed.initialize();
    const meta = seed.active();
    storage.set(workspaceStorageKey(meta.id), "{bad json");

    const workspace = new AtlasWorkspace(host, { storage });
    const errors: string[] = [];
    workspace.on("error", ({ error }) => errors.push(error.message));
    await workspace.whenReady();

    expect(errors.some((message) => /malformed document/i.test(message))).toBe(true);
    expect(workspace.getState().layout).toEqual({ rows: 1, cols: 1 });
    expect(workspace.getState().cells).toHaveLength(1);
    workspace.destroy();
  });

  it("emits error and falls back when storage reads fail", async () => {
    const storage: AtlasStorage = {
      get() {
        throw new Error("storage unavailable");
      },
      set() {},
    };
    const workspace = new AtlasWorkspace(host, { storage });
    const errors: string[] = [];
    workspace.on("error", ({ error }) => errors.push(error.message));
    await workspace.whenReady();

    expect(workspace.ready).toBe(true);
    expect(errors.some((message) => /storage unavailable/i.test(message))).toBe(true);
    expect(workspace.getState().cells).toHaveLength(1);
    workspace.destroy();
  });

  it("rejects malformed applyState input and keeps the current document", async () => {
    const workspace = new AtlasWorkspace(host);
    await workspace.whenReady();
    const before = workspace.getState();
    const errors: string[] = [];
    workspace.on("error", ({ error }) => errors.push(error.message));

    workspace.applyState({ version: 2 } as never);
    expect(errors.some((message) => /malformed/i.test(message))).toBe(true);
    expect(workspace.getState()).toEqual(before);
    workspace.destroy();
  });
});
