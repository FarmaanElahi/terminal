import { describe, expect, it } from "vitest";

import { createDrawing, isDrawingVisibleForTimeframe, parseDrawingDocument, serializeDrawingDocument } from "../../src/core/drawings.js";
import { createChartDocument, parseChartDocument, serializeChartDocument } from "../../src/core/document.js";
import { formatTimeframe } from "../../src/core/timeframe.js";
import {
  DEFAULT_WORKSPACE_SYNC,
  createWorkspaceState,
  parseWorkspaceState,
  planWorkspaceSync,
  resizeWorkspace,
  serializeWorkspaceState,
} from "../../src/core/workspace.js";
import type { WorkspaceSyncCell } from "../../src/core/workspace.js";
import type { Timeframe } from "../../src/core/types.js";

describe("timeframe storage contract", () => {
  it("round-trips arbitrary intervals and custom timeframes through chart documents", () => {
    for (const timeframe of ["7m", "45m", "3h", "2D", "2W", "6M", "90s"] as Timeframe[]) {
      const document = createChartDocument({
        symbol: "NVDA",
        timeframe,
        chartType: "candle",
        theme: "dark",
      });
      const restored = parseChartDocument(serializeChartDocument(document));
      expect(restored?.timeframe).toBe(timeframe);
    }

    const custom = createChartDocument({
      symbol: "NVDA",
      timeframe: { type: "tick", value: 100 },
      chartType: "candle",
      theme: "dark",
      drawings: {
        "NVDA|tick:100": [
          {
            id: "tick-line",
            type: "trendline",
            points: [{ t: 1, price: 10 }, { t: 2, price: 11 }],
            color: null,
            width: 1.5,
          },
        ],
      },
    });
    const raw = serializeChartDocument(custom);
    expect(JSON.parse(raw).timeframe).toBe("tick:100");
    const restored = parseChartDocument(raw);
    expect(restored?.timeframe).toEqual({ type: "tick", value: 100 });
    expect(formatTimeframe(restored?.timeframe ?? "1D")).toBe("tick:100");
    expect(restored?.drawings["NVDA|tick:100"]).toHaveLength(1);
  });

  it("accepts legacy 1D/1W/1M documents and rejects invalid timeframes", () => {
    for (const timeframe of ["1D", "1W", "1M"]) {
      const restored = parseChartDocument(JSON.stringify({
        version: 1,
        symbol: "NVDA",
        timeframe,
        chartType: "candle",
      }));
      expect(restored?.timeframe).toBe(timeframe);
    }
    expect(parseChartDocument(JSON.stringify({
      version: 1,
      symbol: "NVDA",
      timeframe: "0m",
      chartType: "candle",
    }))).toBeNull();
    const legacyDrawingOnly = parseChartDocument(JSON.stringify({
      version: 0,
      byKey: {},
      symbol: "MSFT",
      timeframe: "1W",
    }));
    expect(legacyDrawingOnly?.timeframe).toBe("1W");
  });

  it("persists per-cell timeframes as canonical workspace strings", () => {
    let state = resizeWorkspace(createWorkspaceState(), "1x2");
    state = {
      ...state,
      cells: state.cells.map((cell, index) =>
        index === 1 ? { ...cell, timeframe: { type: "range", value: 0.5 } } : cell,
      ),
    };
    const raw = serializeWorkspaceState(state);
    expect(raw).toContain('"timeframe":"range:0.5"');
    const restored = parseWorkspaceState(raw);
    expect(restored?.cells[1]?.timeframe).toEqual({ type: "range", value: 0.5 });
    expect(formatTimeframe(restored?.cells[1]?.timeframe ?? "1D")).toBe("range:0.5");

    const legacy = parseWorkspaceState(JSON.stringify({
      version: 1,
      layout: "1x2",
      cells: [
        { id: "cell-1", symbol: "NVDA", timeframe: "7m", chartType: "candle" },
        { id: "cell-2", symbol: "SPY", timeframe: "6M", chartType: "line" },
      ],
      activeCellId: "cell-1",
      sync: DEFAULT_WORKSPACE_SYNC,
    }));
    expect(legacy?.cells.map((cell) => formatTimeframe(cell.timeframe))).toEqual(["7m", "6M"]);
  });

  it("does not dispatch interval sync for equivalent custom definitions", () => {
    const origin: WorkspaceSyncCell = {
      id: "cell-1",
      symbol: "NVDA",
      timeframe: { type: "tick", value: 100 },
      chartType: "candle",
      key: "NVDA|tick:100",
    };
    const target: WorkspaceSyncCell = {
      id: "cell-2",
      symbol: "SPY",
      timeframe: "tick:100",
      chartType: "candle",
      key: "SPY|tick:100",
    };
    const plan = planWorkspaceSync({
      origin,
      activeCellId: "cell-1",
      flags: { ...DEFAULT_WORKSPACE_SYNC, interval: true },
      targets: [target],
      change: { kind: "interval", timeframe: { type: "tick", value: 100 } },
    });
    expect(plan).toEqual([]);
  });

  it("keeps drawing visibility and buckets stable for custom timeframes", () => {
    const drawing = createDrawing("hline", [{ t: 0, price: 1 }], {
      timeframes: ["7m", "2D", { type: "tick", value: 100 }],
    });
    expect(isDrawingVisibleForTimeframe(drawing, "7m")).toBe(true);
    expect(isDrawingVisibleForTimeframe(drawing, "2D")).toBe(true);
    expect(isDrawingVisibleForTimeframe(drawing, { type: "tick", value: 100 })).toBe(true);
    expect(isDrawingVisibleForTimeframe(drawing, "tick:100")).toBe(true);
    expect(isDrawingVisibleForTimeframe(drawing, "5m")).toBe(false);

    const raw = serializeDrawingDocument(new Map([["NVDA|tick:100", [drawing]]]));
    expect(raw).toContain('"tick:100"');
    const restored = parseDrawingDocument(raw);
    expect(restored?.byKey["NVDA|tick:100"]?.[0]?.timeframes?.map(formatTimeframe)).toEqual([
      "7m",
      "2D",
      "tick:100",
    ]);
  });
});
