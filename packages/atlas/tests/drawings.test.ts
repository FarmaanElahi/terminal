import { describe, expect, it } from "vitest";
import type { Bar } from "../src/core/types.js";
import type { Drawing, DrawingType } from "../src/core/drawing/types.js";
import { DrawingService } from "../src/core/drawing/DrawingService.js";
import { buildDrawingGeometry } from "../src/core/drawing/geometry.js";
import { DRAWING_TOOL_GROUPS, drawingTool } from "../src/core/drawing/tools.js";

const bars: Bar[] = Array.from({ length: 40 }, (_, index) => ({
  t: 1_000 + index * 60_000,
  o: 100 + index,
  h: 103 + index,
  l: 98 + index,
  c: 101 + index,
  v: 10,
}));

const projection = {
  paneId: "main",
  pane: { left: 0, top: 0, right: 800, bottom: 400 },
  timeToX: (time: number) => 200 + (time - 1_000) / 3_000,
  priceToY: (price: number) => 300 - (price - 100) * 2,
  bars,
};

function drawing(type: DrawingType, anchors = [
  { time: 1_000, price: 100 },
  { time: 20_000, price: 120 },
  { time: 30_000, price: 130 },
  { time: 40_000, price: 110 },
]): Drawing {
  return {
    id: type,
    type,
    paneId: "main",
    anchors: anchors.slice(0, drawingTool(type).anchors),
    style: {
      color: "#2962ff",
      width: 2,
      lineStyle: "solid",
      fillColor: "#2962ff",
      fillOpacity: 0.2,
    },
    visible: true,
    locked: false,
    zOrder: 0,
  };
}

describe("drawing geometry", () => {
  it("categorizes the core tool set", () => {
    expect(DRAWING_TOOL_GROUPS.map((group) => group.category)).toEqual([
      "lines",
      "channels",
      "cycles",
      "brushes",
      "arrows",
      "shapes",
      "annotations",
    ]);
    expect(DRAWING_TOOL_GROUPS[0]?.tools.map((tool) => tool.type)).toContain("info-line");
    expect(DRAWING_TOOL_GROUPS[1]?.tools.map((tool) => tool.type)).toContain("regression-channel");
    expect(DRAWING_TOOL_GROUPS[2]?.tools.map((tool) => tool.type)).toContain("sine-line");
    expect(DRAWING_TOOL_GROUPS[3]?.tools.map((tool) => tool.type)).toEqual([
      "brush",
      "highlighter",
    ]);
    expect(DRAWING_TOOL_GROUPS[4]?.tools.map((tool) => tool.type)).toContain("arrow-mark-up");
    expect(DRAWING_TOOL_GROUPS[5]?.tools.map((tool) => tool.type)).toContain("double-curve");
    expect(DRAWING_TOOL_GROUPS[6]?.tools.map((tool) => tool.type)).toContain("flag-mark");
  });

  it("projects line-family drawings", () => {
    for (const type of [
      "trendline",
      "ray",
      "info-line",
      "extended-line",
      "trend-angle",
      "horizontal-line",
      "horizontal-ray",
      "vertical-line",
      "crossline",
    ] as const) {
      const geometry = buildDrawingGeometry(drawing(type), projection);
      expect(geometry.visible).toBe(true);
      expect(geometry.primitives.length).toBeGreaterThan(0);
    }
  });

  it("projects brushes, arrows, shapes, and annotations", () => {
    const types = [
      "brush",
      "highlighter",
      "arrow",
      "arrow-mark-up",
      "arrow-mark-down",
      "rectangle",
      "rotated-rectangle",
      "path",
      "circle",
      "ellipse",
      "polyline",
      "triangle",
      "arc",
      "curve",
      "double-curve",
      "text",
      "note",
      "price-note",
      "pin",
      "callout",
      "comment",
      "price-level",
      "signpost",
      "flag-mark",
    ] as const;
    for (const type of types) {
      const geometry = buildDrawingGeometry(drawing(type), projection);
      expect(geometry.visible, type).toBe(true);
      expect(geometry.primitives.length, type).toBeGreaterThan(0);
    }
  });

  it("projects channels and cycles", () => {
    for (const type of [
      "parallel-channel",
      "regression-channel",
      "flat-top-bottom",
      "disjoint-channel",
      "cyclic-lines",
      "time-cycle",
      "sine-line",
    ] as const) {
      const geometry = buildDrawingGeometry(drawing(type), projection);
      expect(geometry.visible).toBe(true);
      expect(geometry.primitives.length).toBeGreaterThan(0);
    }
    expect(buildDrawingGeometry(drawing("parallel-channel"), projection).fill).not.toBeNull();
    expect(buildDrawingGeometry(drawing("sine-line"), projection).primitives.some((item) => item.kind === "polyline")).toBe(true);
  });
});

describe("DrawingService", () => {
  it("creates, updates, removes, and serializes drawings", () => {
    const service = new DrawingService();
    const created = service.add("trendline", {
      anchors: [{ time: 1_000, price: 100 }, { time: 20_000, price: 120 }],
    });
    expect(service.list()).toHaveLength(1);
    expect(service.scene().drawings[0]?.id).toBe(created.id);

    service.update(created.id, { style: { color: "#000000" } });
    expect(service.get(created.id)?.style.color).toBe("#000000");

    const document = service.toJSON();
    const restored = new DrawingService();
    restored.load(document);
    expect(restored.list()).toHaveLength(1);
    expect(restored.list()[0]?.anchors[1]?.price).toBe(120);

    expect(service.remove(created.id)).toBe(true);
    expect(service.list()).toHaveLength(0);
  });
});
