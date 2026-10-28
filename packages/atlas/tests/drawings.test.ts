import { describe, expect, it } from "vitest";
import type { Bar } from "../src/core/types.js";
import type { Drawing, DrawingType } from "../src/core/drawing/types.js";
import { DrawingService } from "../src/core/drawing/DrawingService.js";
import { DrawingStore } from "../src/core/drawing/DrawingStore.js";
import { DrawingHistory } from "../src/core/drawing/DrawingHistory.js";
import { buildDrawingGeometry, drawingAtPoint } from "../src/core/drawing/geometry.js";
import { DRAWING_TOOL_GROUPS, DRAWING_TOOLS, drawingTool } from "../src/core/drawing/tools.js";
import { drawingSettingsSchema } from "../src/core/drawing/schema.js";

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
      "brushes",
      "arrows",
      "shapes",
      "annotations",
      "measurements",
      "forecasts",
    ]);
    expect(DRAWING_TOOL_GROUPS[0]?.tools.map((tool) => tool.type)).toContain("info-line");
    expect(DRAWING_TOOL_GROUPS[1]?.tools.map((tool) => tool.type)).toContain("regression-channel");
    expect(DRAWING_TOOL_GROUPS[2]?.tools.map((tool) => tool.type)).toEqual([
      "brush",
      "highlighter",
    ]);
    expect(DRAWING_TOOL_GROUPS[3]?.tools.map((tool) => tool.type)).toContain("arrow-mark-up");
    expect(DRAWING_TOOL_GROUPS[4]?.tools.map((tool) => tool.type)).toContain("polyline");
    expect(DRAWING_TOOL_GROUPS[5]?.tools.map((tool) => tool.type)).toContain("iconstamp");
    expect(DRAWING_TOOL_GROUPS[6]?.tools.map((tool) => tool.type)).toContain("date-price-range");
    expect(DRAWING_TOOL_GROUPS[7]?.tools.map((tool) => tool.type)).toEqual([
      "fib-retracement",
      "fib-extension",
      "fib-extension-trend",
    ]);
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
      "polyline",
      "circle",
      "ellipse",
      "triangle",
      "arc",
      "curve",
      "text",
      "note",
      "price-note",
      "callout",
      "comment",
      "price-level",
      "signpost",
      "flag-mark",
      "iconstamp",
    ] as const;
    for (const type of types) {
      const geometry = buildDrawingGeometry(drawing(type), projection);
      expect(geometry.visible, type).toBe(true);
      expect(geometry.primitives.length, type).toBeGreaterThan(0);
    }
  });

  it("projects channels", () => {
    for (const type of [
      "parallel-channel",
      "regression-channel",
      "flat-top-bottom",
      "disjoint-channel",
    ] as const) {
      const geometry = buildDrawingGeometry(drawing(type), projection);
      expect(geometry.visible).toBe(true);
      expect(geometry.primitives.length).toBeGreaterThan(0);
    }
    expect(buildDrawingGeometry(drawing("parallel-channel"), projection).fill).not.toBeNull();
  });
});

describe("DrawingService", () => {
  it("keeps a live preview and resets the tool after completion", () => {
    const service = new DrawingService();
    service.setTool("trendline");

    expect(service.placeAnchor({ time: 1_000, price: 100 }, "main")).toBeNull();
    expect(service.tool).toBe("trendline");
    expect(service.scene().preview?.anchors).toHaveLength(1);

    expect(service.previewAnchor({ time: 2_000, price: 110 }, "main")).toBe(true);
    expect(service.scene().preview?.anchors).toHaveLength(2);
    expect(service.scene().preview?.anchors[1]?.price).toBe(110);
    expect(service.list()).toHaveLength(0);

    const completed = service.placeAnchor({ time: 3_000, price: 120 }, "main");
    expect(completed?.anchors).toHaveLength(2);
    expect(service.tool).toBe("cursor");
    expect(service.scene().preview).toBeNull();
    expect(service.scene().selectedId).toBe(completed?.id);
  });

  it("waits for every anchor of a three-point tool", () => {
    const service = new DrawingService();
    service.setTool("triangle");

    expect(service.placeAnchor({ time: 1_000, price: 100 }, "main")).toBeNull();
    expect(service.placeAnchor({ time: 2_000, price: 110 }, "main")).toBeNull();
    expect(service.tool).toBe("triangle");
    expect(service.scene().preview?.anchors).toHaveLength(2);

    const completed = service.placeAnchor({ time: 3_000, price: 120 }, "main");
    expect(completed?.anchors).toHaveLength(3);
    expect(service.tool).toBe("cursor");
  });

  it("completes a one-anchor tool immediately and clears drafts on tool changes", () => {
    const service = new DrawingService();
    service.setTool("horizontal-line");
    const completed = service.placeAnchor({ time: 1_000, price: 100 }, "main");
    expect(completed?.type).toBe("horizontal-line");
    expect(service.tool).toBe("cursor");

    service.setTool("trendline");
    service.placeAnchor({ time: 1_000, price: 100 }, "main");
    expect(service.hasDraft).toBe(true);
    service.setTool("rectangle");
    expect(service.hasDraft).toBe(false);
    expect(service.scene().preview).toBeNull();
  });

  it("opens text tools in inline editing mode and commits their label", () => {
    const service = new DrawingService();
    service.setTool("text");
    const created = service.placeAnchor({ time: 1_000, price: 100 }, "main");
    expect(created?.type).toBe("text");
    expect(created?.text).toBeUndefined();
    expect(service.tool).toBe("cursor");
    expect(service.editingText).toBe(created?.id);
    expect(service.scene().editingTextId).toBe(created?.id);

    const committed = service.commitTextEdit("Hello Atlas");
    expect(committed?.text).toBe("Hello Atlas");
    expect(service.editingText).toBeNull();
    expect(service.scene().editingTextId).toBeNull();
  });

  it("updates text geometry live and restores the previous text on cancel", () => {
    const service = new DrawingService();
    const existing = service.add("text", {
      anchors: [{ time: 1_000, price: 100 }],
      text: "Old",
    });
    service.beginTextEdit(existing.id);
    service.setEditingText("New text");
    expect(service.get(existing.id)?.text).toBe("New text");
    service.cancelTextEdit();
    expect(service.get(existing.id)?.text).toBe("Old");
    expect(service.editingText).toBeNull();
  });

  it("cancels or removes empty inline text edits", () => {
    const service = new DrawingService();
    service.setTool("note");
    service.placeAnchor({ time: 1_000, price: 100 }, "main");
    expect(service.list()).toHaveLength(1);
    expect(service.editingText).toBeNull();

    service.setTool("text");
    service.placeAnchor({ time: 2_000, price: 110 }, "main");
    expect(service.editingText).not.toBeNull();
    service.cancelTextEdit();
    expect(service.list()).toHaveLength(1);
    expect(service.editingText).toBeNull();

    service.setTool("text");
    service.placeAnchor({ time: 2_500, price: 115 }, "main");
    service.setEditingText("Temporary");
    expect(service.list()).toHaveLength(2);
    expect(service.commitTextEdit("   ")).toBeNull();
    expect(service.list()).toHaveLength(1);
  });

  it("stores drawings and records undo/redo snapshots", () => {
    const service = new DrawingService();
    const created = service.add("trendline", {
      anchors: [{ time: 1_000, price: 100 }, { time: 20_000, price: 120 }],
    });
    expect(service.canUndo).toBe(true);

    expect(service.undo()).toBe(true);
    expect(service.list()).toHaveLength(0);
    expect(service.redo()).toBe(true);
    expect(service.list()).toHaveLength(1);

    service.update(created.id, { style: { color: "#000000" } });
    expect(service.get(created.id)?.style.color).toBe("#000000");
    expect(service.undo()).toBe(true);
    expect(service.get(created.id)?.style.color).not.toBe("#000000");

    expect(service.remove(created.id)).toBe(true);
    expect(service.undo()).toBe(true);
    expect(service.get(created.id)).toBeDefined();
  });

  it("keeps store identity and history independent", () => {
    const store = new DrawingStore();
    const history = new DrawingHistory();
    const id = store.nextId();
    const drawing = {
      id,
      type: "horizontal-line" as const,
      paneId: "main",
      anchors: [{ time: 1_000, price: 100 }],
      style: { color: "#2962ff", width: 2, lineStyle: "solid" as const },
      visible: true,
      locked: false,
      zOrder: 0,
    };
    const before = { version: 1 as const, drawings: [] };
    store.add(drawing);
    history.record(before);
    expect(store.list()).toHaveLength(1);
    expect(history.canUndo()).toBe(true);
    const undone = history.undo({ version: 1, drawings: store.list().map((item) => ({ ...item })) });
    expect(undone?.drawings).toHaveLength(0);
    expect(history.canRedo()).toBe(true);
  });

  it("hit-tests filled shapes and text by area, not just their outline", () => {
    const circle = buildDrawingGeometry(drawing("circle"), projection);
    expect(drawingAtPoint(circle, { x: 200, y: 300 })).toBe(true);

    const ellipse = buildDrawingGeometry(drawing("ellipse"), projection);
    expect(drawingAtPoint(ellipse, { x: 203, y: 280 })).toBe(true);

    const triangle = buildDrawingGeometry(drawing("triangle"), projection);
    const vertices = triangle.primitives
      .filter((primitive) => primitive.kind === "polyline")
      .flatMap((primitive) => primitive.points);
    const [v0, v1, v2] = vertices;
    if (!v0 || !v1 || !v2) throw new Error("missing triangle vertices");
    const centroid = {
      x: (v0.x + v1.x + v2.x) / 3,
      y: (v0.y + v1.y + v2.y) / 3,
    };
    expect(drawingAtPoint(triangle, centroid)).toBe(true);

    const text = buildDrawingGeometry(
      drawing("text", [{ time: 1_000, price: 100 }]),
      projection,
    );
    expect(drawingAtPoint(text, { x: 210, y: 306 })).toBe(true);
  });

  it("keeps unfilled shapes stroke-only and filled shapes area-hit", () => {
    const unfilled = drawing("rectangle");
    unfilled.style.fillColor = undefined;
    const rectangle = buildDrawingGeometry(unfilled, projection);
    expect(drawingAtPoint(rectangle, { x: 203, y: 280 }, 1)).toBe(false);
    expect(drawingAtPoint(rectangle, { x: 200, y: 280 }, 1)).toBe(true);

    const filled = drawing("rectangle");
    expect(drawingAtPoint(buildDrawingGeometry(filled, projection), { x: 203, y: 280 }, 1)).toBe(true);
  });

  it("matches Vela anchor counts and keeps polyline restored", () => {
    expect(drawingTool("regression-channel").anchors).toBe(2);
    expect(drawingTool("flat-top-bottom").anchors).toBe(3);
    expect(drawingTool("price-note").anchors).toBe(2);
    expect(drawingTool("polyline").continuous).toBe(true);
    expect(DRAWING_TOOLS.map((tool) => tool.type)).not.toContain("cyclic-lines");
    expect(DRAWING_TOOLS.map((tool) => tool.type)).not.toContain("double-curve");
    expect(DRAWING_TOOLS.map((tool) => tool.type)).not.toContain("pin");
    expect(DRAWING_TOOLS.map((tool) => tool.type)).toContain("iconstamp");
  });

  it("keeps Vela's two-handle model for 2D shapes", () => {
    expect(buildDrawingGeometry(drawing("rectangle"), projection).handles).toHaveLength(2);
    expect(buildDrawingGeometry(drawing("ellipse"), projection).handles).toHaveLength(2);
    expect(buildDrawingGeometry(drawing("circle"), projection).handles).toHaveLength(2);
  });

  it("keeps continuous paths open until an explicit finish", () => {
    const service = new DrawingService();
    service.setTool("path");
    expect(service.placeAnchor({ time: 1_000, price: 100 }, "main")).toBeNull();
    expect(service.placeAnchor({ time: 2_000, price: 110 }, "main")).toBeNull();
    expect(service.placeAnchor({ time: 3_000, price: 120 }, "main")).toBeNull();
    expect(service.tool).toBe("path");
    expect(service.list()).toHaveLength(0);

    const path = service.finishDraft();
    expect(path?.anchors).toHaveLength(3);
    expect(service.tool).toBe("cursor");
  });

  it("exposes text settings only for text-bearing drawings", () => {
    expect(drawingSettingsSchema("text").fields.some((field) => field.path === "text")).toBe(true);
    expect(drawingSettingsSchema("note").fields.some((field) => field.path === "text")).toBe(true);
    expect(drawingSettingsSchema("flag-mark").fields.some((field) => field.path === "text")).toBe(false);
    expect(drawingSettingsSchema("signpost").fields.some((field) => field.path === "text")).toBe(true);
    expect(drawingSettingsSchema("price-level").fields.some((field) => field.path === "text")).toBe(false);
  });

  it("keeps settings schemas scoped to each tool", () => {
    const paths = (type: DrawingType): string[] =>
      drawingSettingsSchema(type).fields.map((field) => field.path);

    expect(paths("text")).toContain("text");
    expect(paths("text")).toContain("style.textColor");
    expect(paths("text")).toContain("style.textSize");
    expect(paths("text")).not.toContain("style.width");
    expect(paths("text")).not.toContain("style.lineStyle");
    expect(paths("text")).not.toContain("style.fillColor");

    expect(paths("path")).toContain("style.color");
    expect(paths("path")).not.toContain("style.fillColor");
    expect(paths("polyline")).not.toContain("style.fillColor");

    expect(paths("flag-mark")).toContain("glyph");
    expect(paths("flag-mark")).toContain("size");
    expect(paths("flag-mark")).toContain("style.color");
    expect(paths("flag-mark")).not.toContain("style.width");
    expect(paths("flag-mark")).not.toContain("style.lineStyle");
    expect(paths("iconstamp")).toContain("style.color");
    expect(paths("iconstamp")).not.toContain("style.width");

    for (const type of ["note", "callout", "comment", "signpost"] as const) {
      expect(paths(type)).toContain("text");
    }
    expect(paths("price-note")).not.toContain("text");
    expect(paths("price-level")).not.toContain("text");
  });

  it("exposes segmented line widths and color icon hints", () => {
    const width = drawingSettingsSchema("trendline").fields.find((field) => field.path === "style.width");
    expect(width?.kind).toBe("lineWidth");
    expect(width?.min).toBe(1);
    expect(width?.max).toBe(4);
    expect(width?.compact).toBe(true);

    expect(drawingSettingsSchema("trendline").fields.find((field) => field.path === "style.color")?.icon).toBe("line");
    expect(drawingSettingsSchema("note").fields.find((field) => field.path === "style.textColor")?.icon).toBe("text");
    expect(drawingSettingsSchema("rectangle").fields.find((field) => field.path === "style.fillColor")?.icon).toBe("fill");
    expect(drawingSettingsSchema("flag-mark").fields.find((field) => field.path === "style.color")?.icon).toBe("stamp");
    expect(drawingSettingsSchema("brush").fields.find((field) => field.path === "style.width")?.kind).toBe("number");
  });

  it("duplicates a drawing into a new selected instance", () => {
    const service = new DrawingService();
    const original = service.add("trendline", {
      anchors: [{ time: 1_000, price: 100 }, { time: 20_000, price: 120 }],
      text: "edge",
    });
    const copy = service.duplicate(original.id);
    expect(copy?.id).not.toBe(original.id);
    expect(copy?.type).toBe("trendline");
    expect(copy?.anchors).toEqual(original.anchors);
    expect(copy?.text).toBe("edge");
    expect(service.selected).toBe(copy?.id);
    expect(service.list()).toHaveLength(2);
  });

  it("uses one pinned target handle for plate annotations", () => {
    for (const type of ["callout", "comment", "signpost", "price-note"] as const) {
      const geometry = buildDrawingGeometry(drawing(type), projection);
      expect(geometry.handles, type).toHaveLength(1);
      expect(geometry.handles[0]?.x, type).toBe(200);
      expect(geometry.handles[0]?.y, type).toBe(300);
    }
  });

  it("puts the flat-top handle at the baseline midpoint", () => {
    const geometry = buildDrawingGeometry(
      drawing("flat-top-bottom", [
        { time: 1_000, price: 100 },
        { time: 20_000, price: 120 },
        { time: 30_000, price: 130 },
      ]),
      projection,
    );
    expect(geometry.handles).toHaveLength(3);
    expect(geometry.handles[2]?.x).toBeCloseTo((200 + (200 + 19_000 / 3_000)) / 2);
    expect(geometry.handles[2]?.y).toBe(240);
  });

  it("renders a note as a plate without a speech tail", () => {
    const geometry = buildDrawingGeometry(drawing("note"), projection);
    const bubble = geometry.primitives.find((item) => item.kind === "bubble");
    expect(bubble?.kind).toBe("bubble");
    if (bubble?.kind === "bubble") expect(bubble.tail).toBeNull();
  });

  it("renders the date and price range measurement", () => {
    const geometry = buildDrawingGeometry(
      drawing("date-price-range", [
        { time: 1_000, price: 100 },
        { time: 20_000, price: 120 },
      ]),
      projection,
    );
    const box = geometry.primitives.find((item) => item.kind === "box");
    expect(box?.kind).toBe("box");
    if (box?.kind === "box") {
      expect(box.fillColor).toBe("#089981");
      expect(box.fillOpacity).toBe(0.12);
    }
    expect(geometry.filled).toBe(true);
    const labels = geometry.primitives.filter((item) => item.kind === "text");
    expect(labels.some((item) => item.kind === "text" && item.text.includes("+20.00 (+20.00%)"))).toBe(true);
    expect(labels.some((item) => item.kind === "text" && item.text.includes("bars"))).toBe(true);
  });

  it("renders per-level Fibonacci retracement colors and the master ladder", () => {
    const source = drawing("fib-retracement", [
      { time: 1_000, price: 100 },
      { time: 20_000, price: 120 },
    ]);
    source.props = {
      levels: [
        { ratio: 0, color: "#787b86", enabled: true },
        { ratio: 0.382, color: "#ff9800", enabled: true },
        { ratio: 0.618, color: "#089981", enabled: true },
        { ratio: 1, color: "#787b86", enabled: true },
        { ratio: 1.618, color: "#f23645", enabled: false },
      ],
      reverse: false,
      background: false,
      showRatios: true,
      showPrices: true,
      labelSide: "left",
    };
    const geometry = buildDrawingGeometry(source, projection);
    expect(geometry.primitives.filter((item) => item.kind === "line")).toHaveLength(4);
    const colors = geometry.primitives
      .filter((item) => item.kind === "line")
      .map((item) => item.kind === "line" ? item.color : undefined);
    expect(colors).toEqual(["#787b86", "#ff9800", "#089981", "#787b86"]);
    const labels = geometry.primitives.filter((item) => item.kind === "text");
    expect(labels).toHaveLength(4);
    if (labels[1]?.kind === "text") expect(labels[1].color).toBe("#ff9800");
  });

  it("renders Fibonacci extension levels", () => {
    const extension = buildDrawingGeometry(
      drawing("fib-extension", [
        { time: 1_000, price: 100 },
        { time: 20_000, price: 120 },
      ]),
      projection,
    );
    expect(extension.primitives.filter((item) => item.kind === "line")).toHaveLength(8);
    expect(extension.primitives.some((item) => item.kind === "text" && item.text.startsWith("0.618"))).toBe(true);

    const trend = buildDrawingGeometry(
      drawing("fib-extension-trend", [
        { time: 1_000, price: 100 },
        { time: 20_000, price: 120 },
        { time: 30_000, price: 110 },
      ]),
      projection,
    );
    expect(trend.primitives.filter((item) => item.kind === "line")).toHaveLength(7);
    expect(trend.primitives.some((item) => item.kind === "text" && item.text.includes("(120.00)"))).toBe(true);
  });

  it("seeds measurement and forecast props", () => {
    const service = new DrawingService();
    const measure = service.add("date-price-range");
    expect(measure.props).toEqual({ showPrice: true, showDate: true });
    const fib = service.add("fib-extension");
    expect(fib.props).toMatchObject({ showRatios: true, showPrices: true, labelSide: "left" });
    expect(fib.props?.levels?.length).toBeGreaterThan(0);
    service.update(measure.id, { props: { showPrice: false } });
    expect(service.get(measure.id)?.props).toEqual({ showPrice: false, showDate: true });
  });

  it("renders a price label, a signpost plate, and a glyph flag", () => {
    const price = buildDrawingGeometry(drawing("price-level"), projection);
    expect(price.primitives.some((item) => item.kind === "line")).toBe(false);
    expect(price.primitives.some((item) => item.kind === "bubble")).toBe(true);

    const signpost = buildDrawingGeometry(drawing("signpost"), projection);
    expect(signpost.primitives.some((item) => item.kind === "bubble")).toBe(true);

    const flag = buildDrawingGeometry(drawing("flag-mark"), projection);
    expect(flag.primitives.some((item) => item.kind === "stamp")).toBe(true);
  });

  it("removes optional text through a null patch", () => {
    const service = new DrawingService();
    const note = service.add("note", { text: "temporary" });
    service.update(note.id, { text: null });
    expect(service.get(note.id)?.text).toBeUndefined();
  });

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
