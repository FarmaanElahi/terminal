import { describe, expect, it } from "vitest";

import type { PreparedSeries } from "../../src/core/chart-types.js";
import { PriceScale, TimeScale } from "../../src/core/scale.js";
import type { StudyDefinition, StudyEvaluation, StudyPlotType } from "../../src/core/study-types.js";
import type { Bar, ChartLayout } from "../../src/core/types.js";
import { THEMES } from "../../src/render/renderer.js";
import {
  buildStudyBackgroundItems,
  buildStudyBandItems,
  buildStudyDrawingItems,
  buildStudyFillItems,
  buildStudyLevelItems,
  buildStudyProfileItems,
  buildStudyRenderItems,
  buildStudyLegacyMarkerItems,
  buildStudyStaticBandItems,
  cachedStudyRenderItems,
  drawStudyRenderItems,
} from "../../src/render/study-renderer.js";

const layout: ChartLayout = {
  width: 600,
  height: 240,
  top: 0,
  plotLeft: 0,
  plotRight: 500,
  plotWidth: 500,
  plotBottom: 210,
  priceAxisW: 70,
  timeAxisH: 30,
  main: { top: 0, bottom: 200, height: 200 },
  studyPanes: [],
  volumeHeight: 0,
};

const priceScale = new PriceScale();
priceScale.setBounds(0, 200);
priceScale.setPriceRange(0, 100, 0);
const timeScale = new TimeScale();
timeScale.setBounds(0, 500);
timeScale.barSpacing = 8;
timeScale.firstBar = 0;

function bars(length: number): Bar[] {
  return Array.from({ length }, (_, index) => ({
    t: index,
    o: 50,
    h: 51,
    l: 49,
    c: 50,
    v: 10,
  }));
}

function series(length: number): PreparedSeries {
  return {
    bars: bars(length),
    studyIndexAt: (index: number) => index,
  } as unknown as PreparedSeries;
}

function evaluation(
  type: string,
  plotType: StudyPlotType,
  values: (number | null)[],
  options: { texts?: (string | null)[]; colors?: (string | null)[]; markerShape?: "circle" | "triangle_up" } = {},
): StudyEvaluation {
  const definition: StudyDefinition = {
    id: type,
    name: type,
    shortName: type.toUpperCase(),
    category: "custom",
    inputs: [],
    plots: [{
      id: "p",
      title: "Plot",
      type: plotType,
      color: "series",
      markerShape: options.markerShape,
    }],
    pane: "main",
    scale: "price",
    warmup: 0,
    calculate: () => ({ plots: { p: { values } } }),
  };
  return {
    instance: { id: type, type, inputs: {} },
    definition,
    result: {
      plots: {
        p: {
          values,
          ...(options.texts ? { texts: options.texts } : {}),
          ...(options.colors ? { colors: options.colors } : {}),
        },
      },
    },
    error: null,
    warning: null,
    durationMs: 0,
  };
}

function state(item: StudyEvaluation): Parameters<typeof buildStudyRenderItems>[0] {
  const prepared = series(Math.max(item.result.plots.p?.values.length ?? 1, 1));
  return {
    layout,
    theme: THEMES.dark,
    priceScale,
    timeScale,
    series: prepared,
    visible: { from: 0, to: prepared.bars.length - 1 },
    studyEvaluations: [item],
    chartType: "candle",
  };
}

function recordingContext(): { ctx: CanvasRenderingContext2D; calls: string[] } {
  const calls: string[] = [];
  const ctx = new Proxy({}, {
    get: (_target, property: string) => {
      if (property === "canvas") return {};
      if (property === "measureText") return (text: string) => ({ width: String(text).length * 7 });
      if (property === "getTransform") return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      return () => { calls.push(property); };
    },
    set: () => true,
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

describe("shared study render items", () => {
  it("projects line segments and paints exactly those items", () => {
    const item = evaluation("line", "line", [10, 20, 30]);
    const items = buildStudyRenderItems(state(item), item, layout.main, priceScale, 0);
    const paths = items.filter((entry) => entry.kind === "path");
    expect(paths).toHaveLength(2);
    expect(paths[0]?.points[0]).toEqual({ x: timeScale.xForIndex(0), y: priceScale.toY(10) });
    expect(paths[1]?.points[1]).toEqual({ x: timeScale.xForIndex(2), y: priceScale.toY(30) });
    expect(paths[0]?.bounds.left).toBe(timeScale.xForIndex(0));
    expect(paths[1]?.bounds.right).toBe(timeScale.xForIndex(2));

    const paint = recordingContext();
    drawStudyRenderItems(paint.ctx, items);
    expect(paint.calls).toContain("moveTo");
    expect(paint.calls).toContain("lineTo");
    expect(paint.calls).toContain("stroke");
  });

  it("projects areas, columns, markers, characters, and glyphs", () => {
    const area = evaluation("area", "area", [10, 20, 30]);
    const areaItems = buildStudyRenderItems(state(area), area, layout.main, priceScale, 0);
    expect(areaItems.some((entry) => entry.kind === "area")).toBe(true);
    expect(areaItems.some((entry) => entry.kind === "path")).toBe(true);

    const columns = evaluation("columns", "columns", [20, 30]);
    const columnItems = buildStudyRenderItems(state(columns), columns, layout.main, priceScale, 0);
    const column = columnItems.find((entry) => entry.kind === "column");
    expect(column?.kind).toBe("column");
    if (column?.kind === "column") {
      expect(column.width).toBeGreaterThan(0);
      expect(column.height).toBeGreaterThan(0);
    }

    const marker = evaluation("marker", "marker", [20, null], { markerShape: "triangle_up" });
    const markerItems = buildStudyRenderItems(state(marker), marker, layout.main, priceScale, 0);
    const markerItem = markerItems.find((entry) => entry.kind === "marker");
    expect(markerItem?.kind).toBe("marker");
    if (markerItem?.kind === "marker") {
      expect(markerItem.shape).toBe("triangle_up");
      expect(markerItem.bounds.top).toBeLessThan(markerItem.y);
    }

    const chars = evaluation("chars", "chars", [20], { texts: ["A"] });
    const charItems = buildStudyRenderItems(state(chars), chars, layout.main, priceScale, 0);
    expect(charItems.find((entry) => entry.kind === "chars")?.text).toBe("A");

    const circles = evaluation("circles", "circles", [20, 30]);
    const glyphItems = buildStudyRenderItems(state(circles), circles, layout.main, priceScale, 0);
    expect(glyphItems.find((entry) => entry.kind === "glyph")?.shape).toBe("circle");
    expect(glyphItems.some((entry) => entry.kind === "path")).toBe(false);

    const diamonds = evaluation("diamonds", "step-diamonds", [20, 30]);
    const diamondItems = buildStudyRenderItems(state(diamonds), diamonds, layout.main, priceScale, 0);
    expect(diamondItems.filter((entry) => entry.kind === "glyph")).toHaveLength(2);
    expect(diamondItems.some((entry) => entry.kind === "path")).toBe(false);
  });

  it("orders later plots above earlier plots for hit priority", () => {
    const item = evaluation("line", "line", [10, 20]);
    const items = buildStudyRenderItems(state(item), item, layout.main, priceScale, 1_000_000);
    expect(items.every((entry) => entry.z >= 1_000_000)).toBe(true);
  });
});

describe("study render-item cache", () => {
  it("reuses items until the viewport changes", () => {
    const item = evaluation("line", "line", [10, 20, 30]);
    const firstState = state(item);
    const first = cachedStudyRenderItems(firstState, item, layout.main, priceScale);
    expect(cachedStudyRenderItems(firstState, item, layout.main, priceScale)).toBe(first);

    const movedState = { ...firstState, visible: { from: 0, to: 1 } };
    const moved = cachedStudyRenderItems(movedState, item, layout.main, priceScale);
    expect(moved).not.toBe(first);
  });
});

describe("study background and level items", () => {
  it("projects background flags into paint items", () => {
    const background = evaluation("background", "bgcolor", [1, null, 1]);
    const items = buildStudyBackgroundItems(state(background), background, layout.main);
    expect(items).toHaveLength(2);
    expect(items.every((item) => item.kind === "background")).toBe(true);
    const paint = recordingContext();
    drawStudyRenderItems(paint.ctx, items);
    expect(paint.calls).toContain("fillRect");
  });

  it("projects horizontal levels into paint items", () => {
    const level = evaluation("level", "line", [20]);
    level.result.levels = [{ value: 20, label: "Level", color: "accent" }];
    const items = buildStudyLevelItems(state(level), level, layout.main, priceScale);
    expect(items).toHaveLength(1);
    expect(items[0]?.kind).toBe("level");
    const paint = recordingContext();
    drawStudyRenderItems(paint.ctx, items);
    expect(paint.calls).toContain("lineTo");
    expect(paint.calls).toContain("fillText");
  });
});

describe("study profile items", () => {
  it("projects profile bins and value-area lines", () => {
    const profile = evaluation("profile", "line", []);
    profile.result.profile = {
      bins: [
        { price: 10, volume: 100 },
        { price: 20, volume: 50 },
      ],
      pointOfControl: 10,
      valueAreaHigh: 20,
      valueAreaLow: 10,
    };
    const items = buildStudyProfileItems(state(profile), profile, layout.main, priceScale);
    expect(items).toHaveLength(1);
    expect(items[0]?.kind).toBe("profile");
    const paint = recordingContext();
    drawStudyRenderItems(paint.ctx, items);
    expect(paint.calls).toContain("fillRect");
    expect(paint.calls).toContain("stroke");
  });
});

describe("study band and legacy-marker items", () => {
  it("projects band columns and the band separator", () => {
    const volume = evaluation("volume", "columns", [100, 200]);
    volume.definition.band = true;
    volume.definition.scale = "volume";
    const band = { top: 160, bottom: 200, height: 40 };
    const items = buildStudyBandItems(state(volume), volume, band);
    expect(items.some((item) => item.kind === "column")).toBe(true);
    expect(items.some((item) => item.kind === "level")).toBe(true);
    const paint = recordingContext();
    drawStudyRenderItems(paint.ctx, items);
    expect(paint.calls).toContain("fillRect");
  });

  it("projects legacy result markers as marker items", () => {
    const marker = evaluation("markers", "line", [20]);
    marker.result.markers = [{ index: 0, price: 20, label: "M", shape: "diamond" }];
    const items = buildStudyLegacyMarkerItems(state(marker), marker, layout.main, priceScale);
    expect(items).toHaveLength(1);
    expect(items[0]?.kind).toBe("marker");
    const paint = recordingContext();
    drawStudyRenderItems(paint.ctx, items);
    expect(paint.calls).toContain("fill");
  });
});

describe("study static bands and fills", () => {
  it("projects static bands and fills through the item renderer", () => {
    const banded = evaluation("bands", "line", [20, 30]);
    banded.result.bands = [{
      upper: 30,
      lower: 20,
      fillColor: "seriesSoft",
      lineColor: "muted",
      label: "Band",
    }];
    const bandItems = buildStudyStaticBandItems(state(banded), banded, priceScale);
    expect(bandItems).toHaveLength(1);
    expect(bandItems[0]?.kind).toBe("static-band");
    const paint = recordingContext();
    drawStudyRenderItems(paint.ctx, bandItems);
    expect(paint.calls).toContain("fillRect");
    expect(paint.calls).toContain("fillText");

    const filled = evaluation("filled", "line", [10, 20]);
    filled.definition = {
      ...filled.definition,
      plots: [...filled.definition.plots, { id: "q", title: "Q", type: "line", color: "accent" }],
    };
    filled.result.plots.q = { values: [30, 40] };
    filled.definition.fills = [{ from: "p", to: "q", color: "seriesSoft" }];
    const fillItems = buildStudyFillItems(state(filled), filled, priceScale);
    expect(fillItems).toHaveLength(1);
    expect(fillItems[0]?.kind).toBe("fill");
    drawStudyRenderItems(paint.ctx, fillItems);
    expect(paint.calls).toContain("fill");
  });
});

describe("study drawing items", () => {
  it("projects line, box, label, and table drawings", () => {
    const drawing = evaluation("drawing", "line", [20]);
    drawing.result.drawings = [
      { kind: "line", index1: 0, value1: 10, index2: 1, value2: 20, color: "#fff" },
      { kind: "box", left: 0, right: 1, top: 20, bottom: 10, fillColor: "#000" },
      { kind: "label", index: 0, value: 20, text: "hello", style: "label_up", fontType: "monospace", italic: true, tooltip: "label tip" },
      {
        kind: "table",
        id: "summary",
        position: "top_right",
        columns: 2,
        rows: 2,
        cells: [
          { column: 0, row: 0, text: "close", widthInPercent: 25, heightInPercent: 25, bold: true },
          { column: 1, row: 0, text: "10", fontType: "monospace", italic: true },
          { column: 0, row: 1, text: "range", verticalAlign: "top", tooltip: "range tip" },
          { column: 1, row: 1, text: "a\nb" },
          { column: 0, row: 1, text: "merged", merged: true },
        ],
      },
    ];
    const items = buildStudyDrawingItems(
      state(drawing),
      drawing,
      layout.main,
      priceScale,
      (text) => text.length * 7,
    );
    expect(items.map((item) => item.kind)).toEqual([
      "drawing-line",
      "drawing-box",
      "drawing-label",
      "drawing-table",
    ]);
    const paint = recordingContext();
    drawStudyRenderItems(paint.ctx, items);
    const label = items.find((item) => item.kind === "drawing-label");
    expect(label?.kind === "drawing-label" && label.fontFamily).toContain("monospace");
    expect(label?.kind === "drawing-label" && label.italic).toBe(true);
    expect(label?.kind === "drawing-label" && label.tooltip).toBe("label tip");
    const table = items.find((item) => item.kind === "drawing-table");
    if (table?.kind !== "drawing-table") throw new Error("expected table item");
    expect(table.columnWidths).toHaveLength(2);
    expect(table.columnWidths[0]).toBeGreaterThan(100);
    expect(table.rowHeights[0]).toBeGreaterThan(20);
    expect(table.cells.some((cell) => cell.lines.length === 2)).toBe(true);
    expect(table.cells.some((cell) => cell.tooltip === "range tip")).toBe(true);
    expect(paint.calls).toContain("lineTo");
    expect(paint.calls).toContain("fillRect");
    expect(paint.calls).toContain("fillText");
  });
});
