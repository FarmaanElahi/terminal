import { beforeEach, describe, expect, it } from "vitest";

import type { ChartFeed } from "../../src/core/feed.js";
import type { Bar } from "../../src/core/types.js";
import { AtlasWorkspace } from "../../src/workspace/index.js";
import { clearWorkspaceScriptResolvers } from "../../src/workspace/script-registry.js";
import { createHost, flushAnimationFrames, installFakeDom } from "../helpers/fake-dom.js";

const bars: Bar[] = Array.from({ length: 20 }, (_, index) => ({
  t: Date.UTC(2024, 0, 1 + index),
  o: 100 + index,
  h: 101 + index,
  l: 99 + index,
  c: 100.5 + index,
  v: 1_000 + index,
}));

function fakeFeed(): ChartFeed {
  return {
    loadBars: async (request) => ({ bars, requestId: request.requestId }),
    timeframeConfig: { supportedTimeframes: ["1D"], defaultTimeframe: "1D" },
  };
}

async function until(predicate: () => boolean, attempts = 40): Promise<void> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    flushAnimationFrames();
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("Condition was not met.");
}

function nativeIndicatorType(workspace: AtlasWorkspace): string {
  const chart = workspace.activeCell.chart;
  if (!chart) throw new Error("Missing active chart.");
  const entry = chart.getStudyCatalog().find((item) => item.kind === "native");
  if (!entry) throw new Error("No native study available.");
  return entry.id;
}

beforeEach(() => {
  clearWorkspaceScriptResolvers();
  installFakeDom();
});

describe("indicator persistence", () => {
  it("adds and removes native indicators through undoable workspace actions", async () => {
    const workspace = new AtlasWorkspace(createHost(), { feed: fakeFeed() });
    await workspace.whenReady();
    const type = nativeIndicatorType(workspace);
    workspace.addIndicator(type);
    await until(() => workspace.getState().cells[0]?.studies.length === 1);
    const stored = workspace.getState().cells[0]?.studies[0];
    expect(stored?.kind).toBe("native");
    expect(stored?.type).toBe(type);
    expect(stored?.inputs).toBeTruthy();
    const chart = workspace.activeCell.chart;
    expect(chart?.history.canUndo).toBe(true);

    chart?.undo();
    await until(() => workspace.getState().cells[0]?.studies.length === 0);
    chart?.redo();
    await until(() => workspace.getState().cells[0]?.studies.length === 1);
    const currentId = workspace.getState().cells[0]?.studies[0]?.id;
    workspace.removeIndicator(currentId ?? "");
    await until(() => workspace.getState().cells[0]?.studies.length === 0);
    chart?.undo();
    await until(() => workspace.getState().cells[0]?.studies.length === 1);
    workspace.destroy();
  });

  it("restores native indicators without entering undo history", async () => {
    const storage = (await import("../../src/workspace/storage.js")).createMemoryStorage();
    const first = new AtlasWorkspace(createHost(), { feed: fakeFeed(), storage });
    await first.whenReady();
    first.addIndicator(nativeIndicatorType(first));
    await until(() => first.getState().cells[0]?.studies.length === 1);
    first.destroy();

    const restored = new AtlasWorkspace(createHost(), { feed: fakeFeed(), storage });
    await restored.whenReady();
    await until(() => (restored.activeCell.chart?.studyInstances.length ?? 0) === 1);
    expect(restored.getState().cells[0]?.studies).toHaveLength(1);
    expect(restored.activeCell.chart?.history.canUndo).toBe(false);
    restored.destroy();
  });

  it("retains indicator state while a cell is dormant", async () => {
    const workspace = new AtlasWorkspace(createHost(), {
      feed: fakeFeed(),
      layout: { rows: 1, cols: 2 },
    });
    await workspace.whenReady();
    workspace.setActiveCell("cell-2");
    workspace.addIndicator(nativeIndicatorType(workspace));
    await until(() => workspace.getState().cells[1]?.studies.length === 1);

    workspace.setLayout({ rows: 1, cols: 1 });
    expect(workspace.getCell("cell-2")?.chart).toBeNull();
    expect(workspace.getState().cells[1]?.studies).toHaveLength(1);

    workspace.setLayout({ rows: 1, cols: 2 });
    expect(workspace.getCell("cell-2")?.chart).not.toBeNull();
    expect(workspace.getState().cells[1]?.studies).toHaveLength(1);
    workspace.destroy();
  });

  it("skips missing scripts with a warning and never stores source", async () => {
    const workspace = new AtlasWorkspace(createHost(), { feed: fakeFeed() });
    await workspace.whenReady();
    const errors: string[] = [];
    workspace.on("error", ({ error }) => errors.push(error.message));

    const state = workspace.getState();
    const cell = state.cells[0];
    if (!cell) throw new Error("Missing cell.");
    cell.studies = [{
      id: "script-1",
      kind: "script",
      scriptId: "missing.script",
      scriptVersion: "2",
      name: "Missing",
      inputs: {},
      visible: true,
      paneId: null,
      scaleId: null,
    }];
    workspace.applyState(state);

    await until(() => errors.some((message) => /missing or incompatible/i.test(message)));
    const stored = workspace.getState().cells[0]?.studies[0];
    expect(stored?.scriptId).toBe("missing.script");
    expect(stored?.scriptVersion).toBe("2");
    expect(JSON.stringify(stored)).not.toMatch(/source/i);
    expect((workspace.activeCell.chart?.studyInstances.length ?? 0)).toBe(0);
    workspace.destroy();
  });
});
