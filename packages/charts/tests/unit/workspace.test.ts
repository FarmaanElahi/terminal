import { describe, expect, it } from "vitest";

import {
  DEFAULT_WORKSPACE_SYNC,
  WORKSPACE_LAYOUTS,
  WorkspaceSyncRouter,
  createWorkspaceState,
  equalTrackSizes,
  equalizeTrackBoundary,
  layoutCellCount,
  moveTrackBoundary,
  normalizeTrackSizes,
  parseWorkspaceState,
  planWorkspaceSync,
  reconcileTrackSizes,
  resetWorkspaceTrackSizes,
  resizeWorkspace,
  sanitizeWorkspaceSymbols,
  serializeWorkspaceState,
  setWorkspaceActive,
  setWorkspaceSyncFlag,
  setWorkspaceTrackSizes,
  shouldDispatchSync,
  workspaceGridShape,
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

  it("supports per-cell default symbols for provider-backed workspaces", () => {
    const state = createWorkspaceState({
      defaultSymbols: ["BTCUSDT", "ETHUSDT", "SOLUSDT"],
      defaultCell: { timeframe: "1h" },
      count: 3,
    });
    expect(state.cells.map((cell) => cell.symbol)).toEqual([
      "BTCUSDT",
      "ETHUSDT",
      "SOLUSDT",
    ]);
    expect(state.cells[0]?.timeframe).toBe("1h");
  });

  it("sanitizes restored symbols without touching routable cells", () => {
    const state = createWorkspaceState({
      defaultSymbols: ["NVDA", "RELIANCE", "AAPL", "BTCUSDT"],
      count: 4,
    });
    const sanitized = sanitizeWorkspaceSymbols(state, (symbol, index) =>
      symbol === "RELIANCE" ? symbol : ["BTCUSDT", "ETHUSDT", "SOLUSDT", "XRPUSDT"][index]
    );
    expect(sanitized.cells.map((cell) => cell.symbol)).toEqual([
      "BTCUSDT",
      "RELIANCE",
      "SOLUSDT",
      "XRPUSDT",
    ]);
    expect(sanitized.cells[1]).toBe(state.cells[1]);
    expect(sanitizeWorkspaceSymbols(state, (symbol) => symbol)).toBe(state);
    expect(sanitizeWorkspaceSymbols(state, () => "  ")).toBe(state);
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

  it("persists script references and declaration props without source", () => {
    const state = createWorkspaceState({
      defaultCell: {
        studyInstances: [
          {
            id: "script-1",
            type: "script:pine:sma",
            script: { engine: "pine", scriptId: "sma", revision: "3" },
            inputs: { length: 20 },
            props: { overlay: true },
          },
        ],
      },
    });
    const raw = serializeWorkspaceState(state);
    expect(raw).not.toContain("//@version");
    const restored = parseWorkspaceState(raw);
    expect(restored?.cells[0]?.studyInstances[0]).toMatchObject({
      id: "script-1",
      type: "script:pine:sma",
      script: { engine: "pine", scriptId: "sma", revision: "3" },
      inputs: { length: 20 },
      props: { overlay: true },
    });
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
  const typesOf = (cell: WorkspaceCellState) => cell.studyInstances.map((study) => study.type);

  it("seeds every cell with volume only, leaving SMA/BB/RSI to the study library", () => {
    const state = resizeWorkspace(createWorkspaceState(), "2x2");
    for (const cell of state.cells) {
      expect(typesOf(cell), cell.id).toEqual(["volume"]);
      const volume = volumeOf(cell);
      expect(volume, cell.id).toBeDefined();
      expect(volume?.pane).toBe("main");
      expect(volume?.scale).toBe("volume");
      expect(volume?.visible).toBe(true);
    }
  });

  it("seeds the clean volume-only default on newly added cells and respects an explicit empty study list", () => {
    const state = resizeWorkspace(createWorkspaceState(), "1x2");
    expect(typesOf(state.cells[1]!)).toEqual(["volume"]);
    const cleared = {
      ...state,
      cells: state.cells.map((cell) => ({ ...cell, studyInstances: [] })),
    };
    const restored = parseWorkspaceState(serializeWorkspaceState(cleared));
    expect(restored?.cells.every((cell) => cell.studyInstances.length === 0)).toBe(true);
    const grown = resizeWorkspace(restored!, "2x2");
    expect(grown.cells[0]!.studyInstances).toHaveLength(0);
    expect(typesOf(grown.cells[2]!)).toEqual(["volume"]);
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

describe("workspace splitter tracks", () => {
  it("normalizes weights and clamps each track to a minimum fraction", () => {
    expect(equalTrackSizes(4)).toEqual([0.25, 0.25, 0.25, 0.25]);
    const normalized = normalizeTrackSizes([3, 1], 2);
    expect(normalized).toEqual([0.75, 0.25]);
    expect(normalized.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 9);

    const clamped = normalizeTrackSizes([0.99, 0.01], 2, 0.2);
    expect(clamped[0]).toBeCloseTo(0.8, 9);
    expect(clamped[1]).toBeCloseTo(0.2, 9);
    expect(normalizeTrackSizes([1, 1, 1], 3, 0.5)).toEqual(equalTrackSizes(3));
  });

  it("moves one divider, preserves the pair total and clamps both sides", () => {
    const start = [0.5, 0.5];
    const movedRight = moveTrackBoundary(start, 0, 0.2, 0.1);
    expect(movedRight[0]).toBeCloseTo(0.7, 9);
    expect(movedRight[1]).toBeCloseTo(0.3, 9);
    const clampedRight = moveTrackBoundary(start, 0, 0.8, 0.2);
    expect(clampedRight[0]).toBeCloseTo(0.8, 9);
    expect(clampedRight[1]).toBeCloseTo(0.2, 9);
    const clampedLeft = moveTrackBoundary(start, 0, -0.8, 0.2);
    expect(clampedLeft[0]).toBeCloseTo(0.2, 9);
    expect(clampedLeft[1]).toBeCloseTo(0.8, 9);
    const three = [0.2, 0.3, 0.5];
    const moved = moveTrackBoundary(three, 1, 0.1, 0.05);
    expect(moved).toEqual([0.2, 0.4, 0.4]);
    expect(moved.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 9);
    expect(moveTrackBoundary(three, 9, 0.1)).toEqual(three);
  });

  it("resets a divider pair or the whole grid to equal tracks", () => {
    const equalized = equalizeTrackBoundary([0.7, 0.2, 0.1], 0);
    expect(equalized[0]).toBeCloseTo(0.45, 9);
    expect(equalized[1]).toBeCloseTo(0.45, 9);
    expect(equalized[2]).toBeCloseTo(0.1, 9);
    const state = resizeWorkspace(createWorkspaceState(), "2x2");
    const moved = setWorkspaceTrackSizes(state, "columns", [0.7, 0.3]);
    expect(moved.tracks.columns).toEqual([0.7, 0.3]);
    expect(moved.tracks.rows).toEqual([0.5, 0.5]);
    const reset = resetWorkspaceTrackSizes(moved);
    expect(reset.tracks.columns).toEqual([0.5, 0.5]);
    expect(reset.tracks.rows).toEqual([0.5, 0.5]);
  });

  it("reconciles tracks across layouts without losing leading ratios", () => {
    let state = resizeWorkspace(createWorkspaceState(), "2x2");
    state = setWorkspaceTrackSizes(state, "columns", [0.7, 0.3]);
    state = setWorkspaceTrackSizes(state, "rows", [0.6, 0.4]);
    expect(state.tracks.columns).toEqual([0.7, 0.3]);

    const threeColumns = resizeWorkspace(state, "2x3");
    expect(threeColumns.tracks.columns).toHaveLength(3);
    expect(threeColumns.tracks.columns[0]! / threeColumns.tracks.columns[1]!).toBeCloseTo(0.7 / 0.3, 9);
    expect(threeColumns.tracks.rows[0]).toBeCloseTo(0.6, 9);
    expect(threeColumns.tracks.rows[1]).toBeCloseTo(0.4, 9);

    const fourColumns = resizeWorkspace(state, "2x4");
    expect(fourColumns.tracks.columns).toHaveLength(4);
    expect(fourColumns.tracks.columns[0]! / fourColumns.tracks.columns[1]!).toBeCloseTo(0.7 / 0.3, 9);
    expect(fourColumns.tracks.rows[0]).toBeCloseTo(0.6, 9);
    expect(fourColumns.tracks.rows[1]).toBeCloseTo(0.4, 9);

    const single = resizeWorkspace(state, "1x2");
    expect(single.tracks.columns).toEqual([0.7, 0.3]);
    expect(single.tracks.rows).toEqual([1]);
    expect(reconcileTrackSizes(null, 3)).toEqual(equalTrackSizes(3));
    expect(workspaceGridShape("3x3", 5)).toEqual({ columns: 3, rows: 2 });
    expect(workspaceGridShape("3x3", 8)).toEqual({ columns: 3, rows: 3 });
  });

  it("round-trips track sizes and repairs malformed values", () => {
    let state = resizeWorkspace(createWorkspaceState(), "2x2");
    state = setWorkspaceTrackSizes(state, "columns", [0.62, 0.38]);
    state = setWorkspaceTrackSizes(state, "rows", [0.44, 0.56]);
    const restored = parseWorkspaceState(serializeWorkspaceState(state));
    expect(restored?.tracks.columns[0]).toBeCloseTo(0.62, 9);
    expect(restored?.tracks.columns[1]).toBeCloseTo(0.38, 9);
    expect(restored?.tracks.rows[0]).toBeCloseTo(0.44, 9);
    expect(restored?.tracks.rows[1]).toBeCloseTo(0.56, 9);

    const legacy = parseWorkspaceState(JSON.stringify({ version: 1, layout: "2x2", cells: [{ id: "cell-1" }] }));
    expect(legacy?.tracks.columns).toEqual([0.5, 0.5]);
    expect(legacy?.tracks.rows).toEqual([0.5, 0.5]);

    const malformed = parseWorkspaceState(JSON.stringify({
      version: 1,
      layout: "2x2",
      cells: [{ id: "cell-1" }],
      tracks: { columns: [0, -1], rows: ["bad", null] },
    }));
    expect(malformed?.tracks.columns).toEqual([0.5, 0.5]);
    expect(malformed?.tracks.rows).toEqual([0.5, 0.5]);
  });
});
