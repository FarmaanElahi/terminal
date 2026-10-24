import { describe, expect, it } from "vitest";

import { MockFeed } from "../../src/core/data.js";
import {
  createChartDocument,
  parseChartDocument,
  serializeChartDocument,
} from "../../src/core/document.js";
import {
  createWorkspaceState,
  parseWorkspaceState,
  resizeWorkspace,
  serializeWorkspaceState,
  setWorkspaceActive,
  setWorkspaceSyncFlag,
  setWorkspaceTrackSizes,
} from "../../src/core/workspace.js";

class MemoryStorage {
  private readonly map = new Map<string, string>();

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

describe("workspace persistence integration", () => {
  it("round-trips layout, per-cell state, active cell and sync flags through storage", () => {
    const storage = new MemoryStorage();
    const feed = new MockFeed({ delay: 0, count: 1200 });
    let state = resizeWorkspace(createWorkspaceState(), "2x3");
    state = setWorkspaceActive(state, "cell-5");
    state = setWorkspaceSyncFlag(state, "interval", true);
    state = setWorkspaceSyncFlag(state, "viewport", true);
    state = setWorkspaceTrackSizes(state, "columns", [0.5, 0.3, 0.2]);
    state = setWorkspaceTrackSizes(state, "rows", [0.44, 0.56]);
    state = {
      ...state,
      cells: state.cells.map((cell, index) =>
        index === 4
          ? {
              ...cell,
              symbol: "MSFT",
              timeframe: "1M",
              chartType: "area",
              viewport: { firstBar: 31, barSpacing: 5.5, rightOffset: 4 },
            }
          : cell,
      ),
    };
    storage.setItem("meridian:workspace:v1", serializeWorkspaceState(state));

    // Cell chart documents persist independently, keyed per cell.
    const bars = feed.barsFor("MSFT", "1M");
    storage.setItem(
      "meridian:drawings:v1:cell-5",
      serializeChartDocument(
        createChartDocument({
          symbol: "MSFT",
          timeframe: "1M",
          chartType: "area",
          theme: "light",
          drawings: {
            "MSFT|1M": [
              {
                id: "persisted-line",
                type: "trendline",
                points: [
                  { t: bars[10]!.t, price: bars[10]!.c },
                  { t: bars[40]!.t, price: bars[40]!.c * 1.05 },
                ],
                color: "#ff0000",
                width: 2,
              },
            ],
          },
        }),
      ),
    );

    const restored = parseWorkspaceState(storage.getItem("meridian:workspace:v1"));
    const chartDocument = parseChartDocument(storage.getItem("meridian:drawings:v1:cell-5"));

    expect(restored?.layout).toBe("2x3");
    expect(restored?.cells).toHaveLength(6);
    expect(restored?.activeCellId).toBe("cell-5");
    expect(restored?.sync.interval).toBe(true);
    expect(restored?.sync.viewport).toBe(true);
    expect(restored?.tracks.columns[0]).toBeCloseTo(0.5, 9);
    expect(restored?.tracks.columns[1]).toBeCloseTo(0.3, 9);
    expect(restored?.tracks.columns[2]).toBeCloseTo(0.2, 9);
    expect(restored?.tracks.rows[0]).toBeCloseTo(0.44, 9);
    expect(restored?.cells[4]?.symbol).toBe("MSFT");
    expect(restored?.cells[4]?.timeframe).toBe("1M");
    expect(restored?.cells[4]?.viewport?.barSpacing).toBe(5.5);
    expect(chartDocument?.symbol).toBe("MSFT");
    expect(chartDocument?.drawings["MSFT|1M"]?.[0]?.id).toBe("persisted-line");
    expect(chartDocument?.drawings["MSFT|1M"]?.[0]?.points).toHaveLength(2);

    // A later layout switch preserves the restored cells 1-5 and only adds
    // the minimum sixth chart required by 2x3.
    const six = resizeWorkspace(restored!, "2x3");
    expect(six.cells[4]).toBe(restored?.cells[4]);
    expect(six.tracks.columns).toHaveLength(3);
    expect(six.tracks.columns[0]).toBeCloseTo(0.5, 9);
    expect(six.tracks.columns[1]).toBeCloseTo(0.3, 9);
    const two = resizeWorkspace(six, "1x2");
    expect(two.cells).toHaveLength(2);
    expect(two.activeCellId).toBe("cell-1");

    const single = resizeWorkspace(two, "1x1");
    expect(single.cells[0]?.id).toBe("cell-1");
    expect(single.cells[0]?.symbol).toBe("NVDA");
  });

  it("persists the clean volume-only default on every new workspace cell", () => {
    let state = createWorkspaceState();
    const initial = state.cells[0]?.studyInstances.find((study) => study.type === "volume");
    expect(initial).toBeDefined();
    expect(initial?.pane).toBe("main");
    expect(initial?.scale).toBe("volume");

    state = resizeWorkspace(state, "2x2");
    expect(state.cells).toHaveLength(4);
    for (const cell of state.cells) {
      expect(cell.studyInstances.map((study) => study.type)).toEqual(["volume"]);
      expect(cell.studyInstances.some((study) => study.type === "volume" && study.pane === "main")).toBe(true);
    }

    const cell2 = state.cells[1]!;
    state = {
      ...state,
      cells: state.cells.map((cell) =>
        cell.id === cell2.id
          ? {
              ...cell,
              studyInstances: cell.studyInstances.map((study) =>
                study.type === "volume"
                  ? {
                      ...study,
                      inputs: { colorByDirection: false },
                      visible: false,
                      precision: 3,
                      labelsOnPriceScale: true,
                      valuesInStatusLine: false,
                      inputsInStatusLine: true,
                      plots: { volume: { type: "columns", color: "#ff0000", opacity: 0.4 } },
                    }
                  : study,
              ),
              compare: [{
                id: "compare-spy",
                symbol: "SPY",
                normalization: "percent",
                color: "#7DA9D8",
                renderType: "candle",
                paneId: "pane-1",
                scaleId: "scale-pane-1-right-1",
              }],
            }
          : cell,
      ),
    };

    const restored = parseWorkspaceState(serializeWorkspaceState(state));
    const restoredVolume = restored?.cells[1]?.studyInstances.find((study) => study.type === "volume");
    expect(restored?.cells[1]?.compare).toEqual([{
      id: "compare-spy",
      symbol: "SPY",
      normalization: "percent",
      color: "#7DA9D8",
      renderType: "candle",
      paneId: "pane-1",
      scaleId: "scale-pane-1-right-1",
    }]);
    expect(restoredVolume).toEqual({
      id: "volume-default",
      type: "volume",
      inputs: { colorByDirection: false },
      visible: false,
      pane: "main",
      scale: "volume",
      precision: 3,
      labelsOnPriceScale: true,
      valuesInStatusLine: false,
      inputsInStatusLine: true,
      plots: { volume: { type: "columns", color: "#ff0000", opacity: 0.4 } },
    });
  });

  it("falls back to a valid default workspace when storage is corrupt", () => {
    const storage = new MemoryStorage();
    storage.setItem("meridian:workspace:v1", "{broken");
    const restored =
      parseWorkspaceState(storage.getItem("meridian:workspace:v1")) ?? createWorkspaceState();
    expect(restored.layout).toBe("1x1");
    expect(restored.cells).toHaveLength(1);
    expect(restored.activeCellId).toBe("cell-1");
    expect(restored.cells[0]?.symbol).toBe("NVDA");
  });
});
