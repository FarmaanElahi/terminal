import { describe, expect, it } from "vitest";

import {
  DEFAULT_WORKSPACE_SYNC,
  WORKSPACE_LAYOUTS,
  WorkspaceSyncRouter,
  createWorkspaceState,
  layoutCellCount,
  parseWorkspaceState,
  planWorkspaceSync,
  resizeWorkspace,
  serializeWorkspaceState,
  setWorkspaceActive,
  setWorkspaceSyncFlag,
  shouldDispatchSync,
  workspaceLayout,
} from "../../src/core/workspace.js";
import type { WorkspaceCellState, WorkspaceSyncCell } from "../../src/core/workspace.js";

function syncCell(cell: WorkspaceCellState): WorkspaceSyncCell {
  return {
    id: cell.id,
    symbol: cell.symbol,
    timeframe: cell.timeframe,
    chartType: cell.chartType,
    key: `${cell.symbol}|${cell.timeframe}`,
  };
}

describe("workspace layout state", () => {
  it("defines presets for 1, 2, 3, 4, 5, 6 and 8 cells", () => {
    const counts = new Set(WORKSPACE_LAYOUTS.map((layout) => layoutCellCount(layout)));
    expect(counts).toEqual(new Set([1, 2, 3, 4, 5, 6, 8]));
    expect(workspaceLayout("2x4").cells).toBe(8);
    expect(workspaceLayout("3x3").flexible).toBe(true);
    expect(layoutCellCount(workspaceLayout("3x3"), 6)).toBe(6);
    expect(layoutCellCount(workspaceLayout("3x3"), 4)).toBe(5);
  });

  it("preserves existing cells and creates only the missing tail", () => {
    const initial = createWorkspaceState();
    const first = initial.cells[0]!;
    const quad = resizeWorkspace(initial, "2x2");
    expect(quad.cells.map((cell) => cell.id)).toEqual(["cell-1", "cell-2", "cell-3", "cell-4"]);
    expect(quad.cells[0]).toBe(first);

    const six = resizeWorkspace(quad, "2x3");
    expect(six.cells).toHaveLength(6);
    expect(six.cells.slice(0, 4).every((cell, index) => cell === quad.cells[index])).toBe(true);

    const back = resizeWorkspace(six, "1x2");
    expect(back.cells).toHaveLength(2);
    expect(back.cells[0]).toBe(first);
    expect(back.cells[1]).toBe(quad.cells[1]);
  });

  it("falls back to the first cell when the active cell is removed", () => {
    let state = resizeWorkspace(createWorkspaceState(), "2x2");
    state = setWorkspaceActive(state, "cell-4");
    const single = resizeWorkspace(state, "1x1");
    expect(single.cells).toHaveLength(1);
    expect(single.activeCellId).toBe("cell-1");
  });

  it("supports flexible counts from five to nine", () => {
    let state = resizeWorkspace(createWorkspaceState(), "3x3", 5);
    expect(state.cells).toHaveLength(5);
    expect(state.layout).toBe("3x3");
    state = resizeWorkspace(state, "3x3", 8);
    expect(state.cells).toHaveLength(8);
    state = resizeWorkspace(state, "2x4");
    expect(state.cells).toHaveLength(8);
    expect(state.layout).toBe("2x4");
  });

  it("serializes and safely restores layout, cells, active cell and sync flags", () => {
    let state = resizeWorkspace(createWorkspaceState(), "2x2");
    state = setWorkspaceActive(state, "cell-3");
    state = setWorkspaceSyncFlag(state, "symbol", true);
    state = setWorkspaceSyncFlag(state, "drawings", true);
    state = {
      ...state,
      cells: state.cells.map((cell, index) =>
        index === 2
          ? {
              ...cell,
              symbol: "AAPL",
              timeframe: "1W",
              chartType: "line",
              viewport: { firstBar: 42.5, barSpacing: 9.25, rightOffset: 4 },
            }
          : cell,
      ),
    };
    const restored = parseWorkspaceState(serializeWorkspaceState(state));
    expect(restored).not.toBeNull();
    expect(restored?.layout).toBe("2x2");
    expect(restored?.activeCellId).toBe("cell-3");
    expect(restored?.sync.symbol).toBe(true);
    expect(restored?.sync.drawings).toBe(true);
    expect(restored?.sync.crosshair).toBe(false);
    expect(restored?.cells[2]?.symbol).toBe("AAPL");
    expect(restored?.cells[2]?.timeframe).toBe("1W");
    expect(restored?.cells[2]?.chartType).toBe("line");
    expect(restored?.cells[2]?.viewport).toEqual({ firstBar: 42.5, barSpacing: 9.25, rightOffset: 4 });
  });

  it("persists per-cell legend collapse state", () => {
    let state = resizeWorkspace(createWorkspaceState(), "2x2");
    expect(state.cells.every((cell) => cell.legendCollapsed === false)).toBe(true);
    state = {
      ...state,
      cells: state.cells.map((cell) =>
        cell.id === "cell-3" ? { ...cell, legendCollapsed: true } : cell,
      ),
    };
    const restored = parseWorkspaceState(serializeWorkspaceState(state));
    expect(restored?.cells.map((cell) => cell.legendCollapsed)).toEqual([false, false, true, false]);
    const resized = resizeWorkspace(state, "1x4");
    expect(resized.cells[2]?.legendCollapsed).toBe(true);
  });

  it("rejects malformed documents and repairs partial layouts", () => {
    expect(parseWorkspaceState("not-json")).toBeNull();
    expect(parseWorkspaceState(JSON.stringify({ version: 2 }))).toBeNull();
    expect(parseWorkspaceState(JSON.stringify({ version: 1, cells: [] }))).toBeNull();

    const partial = parseWorkspaceState(
      JSON.stringify({
        version: 1,
        layout: "2x2",
        cells: [{ id: "custom", symbol: "msft", timeframe: "1M", chartType: "area" }],
        activeCellId: "missing",
        sync: { symbol: true, crosshair: "yes" },
      }),
    );
    expect(partial?.cells).toHaveLength(4);
    expect(partial?.cells[0]?.id).toBe("custom");
    expect(partial?.cells[0]?.symbol).toBe("MSFT");
    expect(partial?.cells[0]?.timeframe).toBe("1M");
    expect(partial?.activeCellId).toBe("custom");
    expect(partial?.sync.symbol).toBe(true);
    expect(partial?.sync.crosshair).toBe(false);
  });
});

describe("workspace default studies", () => {
  const volumeOf = (cell: WorkspaceCellState) => cell.studyInstances.find((study) => study.type === "volume");

  it("seeds every cell with a visible main-pane volume band study", () => {
    const state = resizeWorkspace(createWorkspaceState(), "2x2");
    for (const cell of state.cells) {
      const volume = volumeOf(cell);
      expect(volume, cell.id).toBeDefined();
      expect(volume?.pane).toBe("main");
      expect(volume?.scale).toBe("volume");
      expect(volume?.visible).toBe(true);
    }
  });

  it("seeds volume on newly added cells and respects an explicit empty study list", () => {
    const state = resizeWorkspace(createWorkspaceState(), "1x2");
    expect(volumeOf(state.cells[1]!)).toBeDefined();
    const cleared = {
      ...state,
      cells: state.cells.map((cell) => ({ ...cell, studyInstances: [] })),
    };
    const restored = parseWorkspaceState(serializeWorkspaceState(cleared));
    expect(restored?.cells.every((cell) => cell.studyInstances.length === 0)).toBe(true);
    const grown = resizeWorkspace(restored!, "2x2");
    expect(volumeOf(grown.cells[0]!)).toBeUndefined();
    expect(volumeOf(grown.cells[2]!)).toBeDefined();
  });

  it("migrates the old separate-pane volume default to the main band", () => {
    const legacy = {
      version: 1,
      layout: "1x1",
      activeCellId: "cell-1",
      cells: [{
        id: "cell-1",
        symbol: "NVDA",
        timeframe: "1D",
        chartType: "candle",
        studyInstances: [{
          id: "volume-default",
          type: "volume",
          inputs: {},
          visible: true,
          pane: "separate",
          scale: "volume",
        }],
        settings: { appearance: { volumeUp: "#ff0000", volumeOpacity: 0.3 } },
      }],
    };
    const restored = parseWorkspaceState(JSON.stringify(legacy));
    expect(restored?.cells[0]?.studyInstances[0]?.pane).toBe("main");
    expect(restored?.cells[0]?.studyInstances[0]?.scale).toBe("volume");
    expect("volumeUp" in (restored?.cells[0]?.settings.appearance ?? {})).toBe(false);
    expect("volumeOpacity" in (restored?.cells[0]?.settings.appearance ?? {})).toBe(false);
  });
});

describe("workspace synchronization", () => {
  const makeCells = () => resizeWorkspace(createWorkspaceState(), "2x2");

  it("is directional: only the active chart can originate a change", () => {
    const state = setWorkspaceActive(makeCells(), "cell-2");
    const origin = syncCell(state.cells[1]!);
    const targets = state.cells.map(syncCell);
    const flags = { ...DEFAULT_WORKSPACE_SYNC, symbol: true };

    expect(
      planWorkspaceSync({
        origin,
        activeCellId: state.activeCellId,
        flags,
        targets,
        change: { kind: "symbol", symbol: "TSLA" },
      }),
    ).toHaveLength(3);

    expect(
      planWorkspaceSync({
        origin: syncCell(state.cells[0]!),
        activeCellId: state.activeCellId,
        flags,
        targets,
        change: { kind: "symbol", symbol: "TSLA" },
      }),
    ).toHaveLength(0);
  });

  it("does nothing when the matching flag is off", () => {
    const state = makeCells();
    const origin = syncCell(state.cells[0]!);
    const targets = state.cells.map(syncCell);
    const change = { kind: "chartType" as const, chartType: "line" as const };
    expect(
      planWorkspaceSync({
        origin,
        activeCellId: state.activeCellId,
        flags: DEFAULT_WORKSPACE_SYNC,
        targets,
        change,
      }),
    ).toEqual([]);
  });

  it("copies drawings only between charts with the same symbol and timeframe", () => {
    let state = makeCells();
    state = {
      ...state,
      cells: state.cells.map((cell, index) => ({
        ...cell,
        symbol: index === 1 ? "SPY" : "NVDA",
        timeframe: index === 2 ? "1W" : "1D",
      })),
    };
    const origin = syncCell(state.cells[0]!);
    const targets = state.cells.map(syncCell);
    const dispatches = planWorkspaceSync({
      origin,
      activeCellId: state.activeCellId,
      flags: { ...DEFAULT_WORKSPACE_SYNC, drawings: true },
      targets,
      change: {
        kind: "drawings",
        key: "NVDA|1D",
        drawings: [{ id: "d1", type: "trendline", points: [], color: null, width: 1 }],
      },
    });
    expect(dispatches).toHaveLength(1);
    expect(dispatches[0]?.targetId).toBe("cell-4");
    expect(dispatches[0]?.action.type).toBe("drawings");
  });

  it("prefers exact viewport sync over time-range sync", () => {
    const state = makeCells();
    const origin = syncCell(state.cells[0]!);
    const targets = state.cells.map(syncCell);
    const viewport = { firstBar: 12.5, barSpacing: 7, rightOffset: 2 };
    const both = planWorkspaceSync({
      origin,
      activeCellId: state.activeCellId,
      flags: { ...DEFAULT_WORKSPACE_SYNC, viewport: true, time: true },
      targets,
      change: { kind: "viewport", viewport, fromTime: 1, toTime: 2 },
    });
    expect(both).toHaveLength(3);
    expect(both.every((dispatch) => dispatch.action.type === "viewport")).toBe(true);

    const timeOnly = planWorkspaceSync({
      origin,
      activeCellId: state.activeCellId,
      flags: { ...DEFAULT_WORKSPACE_SYNC, time: true },
      targets,
      change: { kind: "viewport", viewport, fromTime: 100, toTime: 200 },
    });
    expect(timeOnly).toHaveLength(3);
    expect(timeOnly.every((dispatch) => dispatch.action.type === "time")).toBe(true);
  });

  it("suppresses re-entrant callbacks while a plan is applied", () => {
    const router = new WorkspaceSyncRouter();
    router.setActive("cell-1");
    const nested: boolean[] = [];
    const dispatched = router.dispatch("cell-1", () => {
      nested.push(router.dispatch("cell-1", () => undefined));
    });
    expect(dispatched).toBe(true);
    expect(nested).toEqual([false]);
    expect(router.isApplying).toBe(false);
    expect(router.dispatch("cell-2", () => undefined)).toBe(false);
    expect(shouldDispatchSync("cell-1", "cell-1")).toBe(true);
    expect(shouldDispatchSync("cell-1", "cell-1", true)).toBe(false);
    expect(shouldDispatchSync("cell-2", "cell-1")).toBe(false);
  });
});
