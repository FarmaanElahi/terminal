import { beforeEach, describe, expect, it } from "vitest";

import type { ChartFeed } from "../../src/core/feed.js";
import { createDrawing } from "../../src/core/drawings.js";
import type { Bar } from "../../src/core/types.js";
import { AtlasWorkspace } from "../../src/workspace/index.js";
import { createMemoryStorage } from "../../src/workspace/storage.js";
import type { WorkspaceCellState } from "../../src/workspace/state.js";
import type { WorkspaceCell } from "../../src/workspace/types.js";
import { createHost, flushAnimationFrames, installFakeDom } from "../helpers/fake-dom.js";

const bars: Bar[] = Array.from({ length: 30 }, (_, index) => ({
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
    timeframeConfig: {
      supportedTimeframes: ["1m", "1h", "1D", "1W"],
      defaultTimeframe: "1D",
    },
  };
}

function cellState(workspace: AtlasWorkspace, id: string): WorkspaceCellState {
  const cell = workspace.getCell(id) as unknown as { state: WorkspaceCellState } | null;
  if (!cell) throw new Error(`Missing cell ${id}.`);
  return cell.state;
}

async function until(predicate: () => boolean, attempts = 40): Promise<void> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    flushAnimationFrames();
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("Condition was not met.");
}

beforeEach(() => {
  installFakeDom();
});

describe("workspace grid and cells", () => {
  it("mounts only the visible rectangle and preserves dormant cells", async () => {
    const workspace = new AtlasWorkspace(createHost(), {
      feed: fakeFeed(),
      layout: { rows: 1, cols: 1 },
    });
    await workspace.whenReady();
    expect(workspace.cells()).toHaveLength(1);
    expect(workspace.cells()[0]?.chart).not.toBeNull();

    workspace.setLayout({ rows: 2, cols: 2 });
    expect(workspace.getLayout()).toEqual({ rows: 2, cols: 2 });
    expect(workspace.cells()).toHaveLength(4);
    expect(workspace.cells().every((cell) => cell.chart !== null)).toBe(true);
    expect(workspace.cells().map((cell) => cell.id)).toEqual([
      "cell-1",
      "cell-2",
      "cell-3",
      "cell-4",
    ]);

    workspace.setActiveCell("cell-3");
    workspace.setLayout({ rows: 1, cols: 1 });
    expect(workspace.getLayout()).toEqual({ rows: 1, cols: 1 });
    expect(workspace.cells()).toHaveLength(4);
    expect(workspace.activeCell.id).toBe("cell-1");
    expect(workspace.cells().filter((cell) => cell.chart !== null)).toHaveLength(1);
    expect(workspace.getCell("cell-3")?.chart).toBeNull();

    workspace.setLayout({ rows: 2, cols: 2 });
    expect(workspace.cells().filter((cell) => cell.chart !== null)).toHaveLength(4);
    workspace.destroy();
  });

  it("restores dormant state and seeds new cells from the active snapshot", async () => {
    const workspace = new AtlasWorkspace(createHost(), {
      feed: fakeFeed(),
      layout: { rows: 1, cols: 1 },
    });
    await workspace.whenReady();
    const first = workspace.getCell("cell-1");
    first?.chart?.setChartType("area");
    await until(() => workspace.getState().cells[0]?.chartType === "area");
    workspace.setLayout({ rows: 1, cols: 2 });

    const next = workspace.getCell("cell-2");
    expect(next).not.toBeNull();
    expect(cellState(workspace, "cell-2").symbol).toBe("NVDA");
    expect(cellState(workspace, "cell-2").chartType).toBe("area");
    expect(cellState(workspace, "cell-2").drawings.byKey).toEqual({});

    const state = workspace.getState();
    const secondState = state.cells[1];
    if (!secondState) throw new Error("Missing second cell state.");
    secondState.symbol = "AAPL";
    workspace.applyState(state);
    expect(cellState(workspace, "cell-2").symbol).toBe("AAPL");
    workspace.setLayout({ rows: 1, cols: 1 });
    expect(workspace.getCell("cell-2")?.chart).toBeNull();
    expect(workspace.getState().cells[1]?.symbol).toBe("AAPL");
    workspace.setLayout({ rows: 1, cols: 2 });
    expect(workspace.getCell("cell-2")?.symbol).toBe("AAPL");
    workspace.destroy();
  });

  it("does not copy drawings into new cells", async () => {
    const workspace = new AtlasWorkspace(createHost(), {
      feed: fakeFeed(),
      layout: { rows: 1, cols: 1 },
    });
    await workspace.whenReady();
    const state = workspace.getState();
    const firstBar = bars[0];
    const secondBar = bars[1];
    const firstCell = state.cells[0];
    if (!firstBar || !secondBar || !firstCell) throw new Error("Missing fixture data.");
    const drawing = createDrawing("trendline", [
      { t: firstBar.t, price: 100 },
      { t: secondBar.t, price: 101 },
    ]);
    firstCell.drawings = { version: 2, byKey: { "NVDA|1D": [drawing] } };
    workspace.applyState(state);
    workspace.setLayout({ rows: 1, cols: 2 });

    expect(cellState(workspace, "cell-1").drawings.byKey["NVDA|1D"]).toHaveLength(1);
    expect(cellState(workspace, "cell-2").drawings.byKey).toEqual({});
    workspace.destroy();
  });

  it("applies construction cell seeds to the initial workspace document", async () => {
    const workspace = new AtlasWorkspace(createHost(), {
      feed: fakeFeed(),
      layout: { rows: 2, cols: 2 },
      timeframe: "1h",
      cells: [
        { symbol: "BTCUSDT" },
        { symbol: "ETHUSDT" },
        { symbol: "BNBUSDT" },
        { symbol: "SOLUSDT" },
      ],
    });
    await workspace.whenReady();
    expect(workspace.getState().cells.map((cell) => cell.symbol)).toEqual([
      "BTCUSDT",
      "ETHUSDT",
      "BNBUSDT",
      "SOLUSDT",
    ]);
    expect(workspace.getState().cells.every((cell) => cell.timeframe === "1h")).toBe(true);
    expect(workspace.getState().activeCellId).toBe("cell-1");
    workspace.destroy();
  });

  it("supports a 4x4 layout with all sixteen cells mounted", async () => {
    const workspace = new AtlasWorkspace(createHost(), { feed: fakeFeed() });
    await workspace.whenReady();
    workspace.setLayout({ rows: 4, cols: 4 });
    expect(workspace.cells()).toHaveLength(16);
    expect(workspace.cells().every((cell) => cell.chart !== null)).toBe(true);
    workspace.destroy();
  });

  it("keeps single-chart mode at one cell and disables layout changes", async () => {
    const workspace = new AtlasWorkspace(createHost(), { feed: fakeFeed(), layout: false });
    await workspace.whenReady();
    expect(workspace.cells()).toHaveLength(1);
    expect(workspace.getLayout()).toEqual({ rows: 1, cols: 1 });
    expect(() => workspace.setLayout({ rows: 2, cols: 2 })).toThrow(/single-chart/i);
    workspace.destroy();
  });

  it("persists layout, active cell, cell state, and sync flags across reloads", async () => {
    const storage = createMemoryStorage();
    const workspace = new AtlasWorkspace(createHost(), { feed: fakeFeed(), storage });
    await workspace.whenReady();
    workspace.setLayout({ rows: 1, cols: 2 });
    workspace.setActiveCell("cell-2");
    workspace.setSymbol("AAPL");
    workspace.setSyncFlag("symbol", true);
    workspace.destroy();

    const restored = new AtlasWorkspace(createHost(), { feed: fakeFeed(), storage });
    await restored.whenReady();
    expect(restored.getLayout()).toEqual({ rows: 1, cols: 2 });
    expect(restored.cells()).toHaveLength(2);
    expect(restored.activeCell.id).toBe("cell-2");
    expect(cellState(restored, "cell-2").symbol).toBe("AAPL");
    expect(restored.getSync().symbol).toBe(true);
    restored.destroy();
  });

  it("creates new cells with the next durable id", async () => {
    const workspace = new AtlasWorkspace(createHost(), { feed: fakeFeed() });
    await workspace.whenReady();
    workspace.setLayout({ rows: 1, cols: 3 });
    expect(workspace.cells().map((cell) => cell.id)).toEqual(["cell-1", "cell-2", "cell-3"]);
    workspace.destroy();
  });
});

describe("workspace synchronization", () => {
  it("propagates symbol, interval, and style from the active cell", async () => {
    const workspace = new AtlasWorkspace(createHost(), {
      feed: fakeFeed(),
      layout: { rows: 1, cols: 2 },
    });
    await workspace.whenReady();
    workspace.setSyncFlag("symbol", true);
    workspace.setSyncFlag("interval", true);
    workspace.setSyncFlag("style", true);

    workspace.setSymbol("AAPL");
    workspace.setTimeframe("1h");
    await until(() => {
      const second = workspace.getCell("cell-2") as unknown as { state: WorkspaceCellState } | null;
      return second?.state.symbol === "AAPL" && second.state.timeframe === "1h";
    });

    const active = workspace.activeCell as WorkspaceCell & { chart: { setSettings(patch: object): void } | null };
    active.chart?.setSettings({ appearance: { gridVisible: false } });
    await until(() => {
      const second = workspace.getCell("cell-2") as unknown as { state: WorkspaceCellState } | null;
      return second?.state.settings.appearance.gridVisible === false;
    });
    const second = workspace.getCell("cell-2");
    second?.chart?.setChartType("line");
    await until(() => cellState(workspace, "cell-2").chartType === "line");
    active.chart?.setSettings({ appearance: { gridVisible: true } });
    await until(() => cellState(workspace, "cell-2").settings.appearance.gridVisible === true);
    expect(cellState(workspace, "cell-2").chartType).toBe("line");
    workspace.destroy();
  });

  it("does not propagate from a non-active cell", async () => {
    const workspace = new AtlasWorkspace(createHost(), {
      feed: fakeFeed(),
      layout: { rows: 1, cols: 2 },
    });
    await workspace.whenReady();
    workspace.setSyncFlag("symbol", true);
    workspace.setActiveCell("cell-2");
    const first = workspace.getCell("cell-1") as unknown as {
      chart: { setSymbol(symbol: string): void } | null;
    } | null;
    first?.chart?.setSymbol("AAPL");
    await until(() => cellState(workspace, "cell-1").symbol === "AAPL");
    expect(cellState(workspace, "cell-2").symbol).toBe("NVDA");
    workspace.destroy();
  });
});
