import { describe, expect, it } from "vitest";

import {
  DEFAULT_DRAWING_STYLE,
  DRAWING_TOOLS,
  DRAWING_TOOL_DEFS,
  DrawingEditSession,
  createDrawing,
  distanceToSegment,
  drawingBounds,
  drawingCapabilities,
  drawingSettingsTabs,
  drawingTimeInputValue,
  drawingsEqual,
  effectiveDrawingStyle,
  isDrawingVisibleForTimeframe,
  mergeDrawingPatch,
  parseDrawingDocument,
  parseDrawingTimeInput,
  reorderDrawing,
  screenPoints,
  serializeDrawingDocument,
} from "../../src/core/drawings.js";
import { buildDrawingGeometry, hitTestDrawingGeometry } from "../../src/core/drawing-geometry.js";
import type { DrawingGeometry } from "../../src/core/drawing-geometry.js";
import { HistoryPort } from "../../src/core/history.js";
import { parseChartDocument } from "../../src/core/document.js";
import type { Command, Drawing, DrawingType, ScreenPoint } from "../../src/core/types.js";

const timeScale = { xForIndex: (index: number): number => index * 10 + 5 };
const priceScale = { toY: (price: number): number => 200 - price };
const screens = (drawing: Drawing): ScreenPoint[] =>
  screenPoints(drawing, timeScale, priceScale, (t) => t / 100);
const geometryFor = (drawing: Drawing): DrawingGeometry =>
  buildDrawingGeometry(drawing, {
    paneId: "main",
    pane: { left: -10_000, top: -10_000, right: 10_000, bottom: 10_000 },
    timeScale,
    priceScale,
    indexForTime: (time) => time / 100,
  });
const hits = (drawing: Drawing, x: number, y: number): boolean =>
  hitTestDrawingGeometry(geometryFor(drawing), { x, y }, {
    lineWidth: effectiveDrawingStyle(drawing).width,
  }) !== null;

describe("drawings", () => {
  it("hits a horizontal line within tolerance across the whole width", () => {
    const drawing = createDrawing("hline", [{ t: 100, price: 50 }]);
    const points = screens(drawing);
    expect(points[0]?.x).toBe(15);
    expect(points[0]?.y).toBe(150);
    expect(hits(drawing, 800, 151)).toBe(true);
    expect(hits(drawing, 800, 170)).toBe(false);
  });

  it("hit-tests a trend line against its segment, not its bounding box", () => {
    const drawing = createDrawing("trendline", [
      { t: 100, price: 20 },
      { t: 500, price: 120 },
    ]);
    const points = screens(drawing);
    expect(points[0]?.x).toBe(15);
    expect(points[0]?.y).toBe(180);
    expect(points[1]?.x).toBe(55);
    expect(points[1]?.y).toBe(80);
    expect(hits(drawing, 35, 130)).toBe(true);
    expect(hits(drawing, 35, 110)).toBe(false);
    expect(distanceToSegment(35, 130, 15, 180, 55, 80)).toBe(0);
  });

  it("selects a rectangle inside and near its bounds", () => {
    const drawing = createDrawing("rect", [
      { t: 100, price: 20 },
      { t: 500, price: 120 },
    ]);
    const points = screens(drawing);
    expect(hits(drawing, 35, 130)).toBe(true);
    expect(hits(drawing, 12, 130)).toBe(true);
    expect(hits(drawing, 10, 190)).toBe(false);
  });

  it("creates unique ids and copies point data", () => {
    const point = { t: 100, price: 20 };
    const a = createDrawing("trendline", [point]);
    const b = createDrawing("trendline", [point]);
    expect(a.id).not.toBe(b.id);
    point.price = 99;
    expect(a.points[0]?.price).toBe(20);
  });

  it("exposes the 14-tool core drawing set with unique shortcuts", () => {
    expect(DRAWING_TOOLS).toHaveLength(14);
    const types = DRAWING_TOOLS.map((tool) => tool.type);
    expect(new Set(types).size).toBe(14);
    const shortcuts = DRAWING_TOOLS.map((tool) => tool.shortcut);
    expect(new Set(shortcuts).size).toBe(14);
    for (const type of types) {
      expect(DRAWING_TOOL_DEFS[type].type).toBe(type);
      expect(DRAWING_TOOL_DEFS[type].label.length).toBeGreaterThan(0);
    }
    expect(DRAWING_TOOLS.map((tool) => tool.type)).toEqual([
      "trendline", "ray", "hline", "vline", "cross", "channel", "rect",
      "ellipse", "triangle", "arc", "polyline", "arrow", "text", "callout",
    ]);
  });

  it("hit-tests every core drawing type through geometry", () => {
    const anchors = [
      { t: 100, price: 50 },
      { t: 400, price: 100 },
      { t: 300, price: 20 },
    ];
    const pointFor = (geometry: DrawingGeometry): ScreenPoint => {
      const primitive = geometry.primitives[0];
      if (!primitive) return geometry.anchors[0] ?? { x: 0, y: 0 };
      if (primitive.kind === "line") {
        return { x: (primitive.a.x + primitive.b.x) / 2, y: (primitive.a.y + primitive.b.y) / 2 };
      }
      if (primitive.kind === "polyline") {
        const a = primitive.points[0];
        const b = primitive.points[1] ?? a;
        return a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : { x: 0, y: 0 };
      }
      if (primitive.kind === "ellipse") {
        return { x: primitive.center.x + primitive.rx, y: primitive.center.y };
      }
      if (primitive.kind === "arc") {
        return {
          x: primitive.center.x + Math.cos(primitive.startAngle) * primitive.radius,
          y: primitive.center.y + Math.sin(primitive.startAngle) * primitive.radius,
        };
      }
      if (primitive.kind === "box") {
        return { x: primitive.rect.left, y: primitive.rect.top };
      }
      if (primitive.kind === "text") {
        return {
          x: (primitive.rect.left + primitive.rect.right) / 2,
          y: (primitive.rect.top + primitive.rect.bottom) / 2,
        };
      }
      return primitive.tip;
    };
    const misses: DrawingType[] = [];
    for (const type of DRAWING_TOOLS.map((tool) => tool.type)) {
      const drawing = createDrawing(type, anchors.slice(0, DRAWING_TOOL_DEFS[type].anchors), {
        text: type === "text" || type === "callout" ? "Note" : undefined,
      });
      const geometry = geometryFor(drawing);
      expect(drawingBounds(screens(drawing))).not.toBeNull();
      if (!hitTestDrawingGeometry(geometry, pointFor(geometry), { lineWidth: 2 })) misses.push(type);
    }
    expect(misses).toEqual([]);
  });

  it("round-trips the v2 drawing document, migrates v1, and rejects bad input", () => {
    const drawing = createDrawing("channel", [
      { t: 100, price: 50 },
      { t: 400, price: 100 },
      { t: 300, price: 20 },
    ], {
      color: "#abcdef",
      width: 2,
      text: "channel",
      timeframes: ["1D", "1W"],
      paneId: "pane-2",
      zOrder: 7,
      groupId: "group-1",
      parentGroupId: "group-0",
      owner: "study",
      filled: true,
      style: {
        dash: "dashed",
        fillColor: "#123456",
        fillOpacity: 0.4,
        textSize: 14,
        bold: true,
        italic: true,
        textAlign: "center",
        textBackground: "#102030",
        extendLeft: true,
        endpointEnd: "arrow",
        showMiddlePoint: true,
        showPriceLabels: true,
        showPriceRange: true,
        showPercentChange: true,
      },
    });
    const raw = serializeDrawingDocument(new Map([["NVDA|1D", [drawing]]]));
    const parsed = parseDrawingDocument(raw);
    expect(parsed?.version).toBe(2);
    expect(parsed?.byKey["NVDA|1D"]?.[0]).toMatchObject({
      id: drawing.id,
      type: "channel",
      color: "#abcdef",
      width: 2,
      text: "channel",
      timeframes: ["1D", "1W"],
      paneId: "pane-2",
      zOrder: 7,
      groupId: "group-1",
      parentGroupId: "group-0",
      owner: "study",
      filled: true,
      style: {
        dash: "dashed",
        fillColor: "#123456",
        fillOpacity: 0.4,
        textSize: 14,
        bold: true,
        italic: true,
        textAlign: "center",
        textBackground: "#102030",
        extendLeft: true,
        endpointEnd: "arrow",
        showMiddlePoint: true,
        showPriceLabels: true,
        showPriceRange: true,
        showPercentChange: true,
      },
    });
    expect(parsed?.byKey["NVDA|1D"]?.[0]?.points).toEqual(drawing.points);
    const migrated = parseDrawingDocument(JSON.stringify({
      version: 1,
      byKey: { "NVDA|1D": [{ id: "old", type: "trendline", points: [{ t: 1, price: 2 }], color: "#fff", width: 1 }] },
    }));
    expect(migrated?.version).toBe(2);
    expect(migrated?.byKey["NVDA|1D"]?.[0]?.color).toBe("#fff");
    expect(parseDrawingDocument("not json")).toBeNull();
    expect(parseDrawingDocument(JSON.stringify({ version: 3, byKey: {} }))).toBeNull();
    expect(parseDrawingDocument(JSON.stringify({ version: 2, byKey: { a: [{ type: "unknown" }] } }))).toEqual({
      version: 2,
      byKey: {},
    });
  });

  it("migrates legacy drawings embedded in a chart document", () => {
    const document = parseChartDocument(JSON.stringify({
      version: 1,
      symbol: "AAPL",
      timeframe: "1D",
      chartType: "candle",
      drawings: {
        "AAPL|1D": [
          { id: "ellipse", type: "ellipse", points: [{ t: 1, price: 10 }, { t: 2, price: 20 }] },
          { id: "arc", type: "arc", points: [{ t: 1, price: 10 }, { t: 2, price: 10 }] },
        ],
      },
    }));
    expect(document?.drawings["AAPL|1D"]?.[0]?.points).toHaveLength(3);
    expect(document?.drawings["AAPL|1D"]?.[1]?.points).toHaveLength(3);
  });

  it("migrates legacy 2-point ellipse and arc states to 3 points for v1 and v2", () => {
    for (const version of [1, 2] as const) {
      const parsed = parseDrawingDocument(JSON.stringify({
        version,
        byKey: {
          "AAPL|1D": [
            { id: "ellipse", type: "ellipse", points: [{ t: 1, price: 10 }, { t: 2, price: 20 }] },
            { id: "arc", type: "arc", points: [{ t: 1, price: 10 }, { t: 2, price: 10 }] },
            { id: "modern", type: "ellipse", points: [{ t: 1, price: 10 }, { t: 2, price: 20 }, { t: 3, price: 15 }] },
          ],
        },
      }));
      const drawings = parsed?.byKey["AAPL|1D"];
      expect(drawings?.[0]?.points).toHaveLength(3);
      expect(drawings?.[1]?.points).toHaveLength(3);
      expect(drawings?.[2]?.points).toHaveLength(3);
      expect(drawings?.[2]?.points).toEqual([{ t: 1, price: 10 }, { t: 2, price: 20 }, { t: 3, price: 15 }]);
    }
  });

  it("defaults every new style field and merges overrides without losing nested values", () => {
    const drawing = createDrawing("trendline", [
      { t: 100, price: 50 },
      { t: 400, price: 100 },
    ], { color: "#111111", width: 2 });
    const style = effectiveDrawingStyle(drawing);
    const { color: defaultColor, width: defaultWidth, ...defaults } = DEFAULT_DRAWING_STYLE;
    expect(defaultColor).toBeNull();
    expect(defaultWidth).toBe(1.5);
    expect(style).toMatchObject(defaults);
    expect(style.color).toBe("#111111");
    expect(style.width).toBe(2);
    const merged = mergeDrawingPatch(drawing, {
      style: { dash: "dotted", bold: true, extendRight: true },
      text: "note",
      timeframes: ["1D"],
      paneId: "pane-2",
      zOrder: 10_000,
      groupId: "group-1",
      parentGroupId: "group-0",
      owner: "study",
      filled: true,
    });
    expect(merged).not.toBe(drawing);
    expect(merged.style).toMatchObject({ dash: "dotted", bold: true, extendRight: true });
    expect(effectiveDrawingStyle(merged)).toMatchObject({ color: "#111111", width: 2, dash: "dotted" });
    expect(merged.text).toBe("note");
    expect(merged.timeframes).toEqual(["1D"]);
    expect(merged).toMatchObject({
      paneId: "pane-2",
      zOrder: 10_000,
      groupId: "group-1",
      parentGroupId: "group-0",
      owner: "study",
      filled: true,
    });
    expect(drawing.style).toBeUndefined();
    expect(drawingsEqual(drawing, merged)).toBe(false);
  });

  it("coalesces live patches into one edit snapshot", () => {
    const drawing = createDrawing("rect", [
      { t: 100, price: 50 },
      { t: 400, price: 100 },
    ]);
    const session = new DrawingEditSession(drawing);
    expect(session.changed).toBe(false);
    session.apply({ style: { color: "#ff0000" } });
    session.apply({ style: { width: 3 } });
    session.apply({ points: [{ t: 200, price: 60 }, { t: 500, price: 120 }] });
    expect(session.changed).toBe(true);
    expect(session.current.style).toMatchObject({ color: "#ff0000", width: 3 });
    const change = session.commit();
    expect(change?.before.points).toEqual(drawing.points);
    expect(change?.after.points).toEqual([{ t: 200, price: 60 }, { t: 500, price: 120 }]);
    expect(session.apply({ style: { dash: "dashed" } })).toBeDefined();
    expect(session.cancel().style?.dash).toBeUndefined();
    expect(new DrawingEditSession(drawing).commit()).toBeNull();
  });

  it("exposes per-tool capabilities, tab visibility, timeframe visibility, ordering, and coordinate helpers", () => {
    expect(drawingCapabilities("rect").fill).toBe(true);
    expect(drawingCapabilities("arrow").arrow).toBe(true);
    expect(drawingCapabilities("trendline").extend).toBe(true);
    expect(drawingCapabilities("hline").stats).toBe(false);
    expect(drawingCapabilities("text")).toMatchObject({
      line: false,
      strokeColor: true,
      strokeWidth: false,
      dash: false,
      fill: false,
      text: true,
      arrow: false,
      stats: false,
    });
    expect(drawingSettingsTabs("text")).toEqual(["style", "text", "coordinates", "visibility"]);
    expect(drawingSettingsTabs("trendline")).toEqual(["style", "coordinates", "visibility"]);
    for (const definition of DRAWING_TOOLS) {
      const tabs = drawingSettingsTabs(definition.type);
      expect(tabs).toContain("style");
      expect(tabs).toContain("coordinates");
      expect(tabs).toContain("visibility");
      expect(tabs.includes("text")).toBe(drawingCapabilities(definition.type).text);
    }
    const drawing = createDrawing("hline", [{ t: 0, price: 1 }]);
    expect(isDrawingVisibleForTimeframe(drawing, "1D")).toBe(true);
    const weekly = createDrawing("hline", [{ t: 0, price: 1 }], { timeframes: ["1W"] });
    expect(isDrawingVisibleForTimeframe(weekly, "1D")).toBe(false);
    expect(isDrawingVisibleForTimeframe(weekly, "1W")).toBe(true);
    const a = createDrawing("hline", [{ t: 1, price: 2 }]);
    const b = createDrawing("hline", [{ t: 2, price: 3 }]);
    const c = createDrawing("hline", [{ t: 3, price: 4 }]);
    expect(reorderDrawing([a, b, c], b.id, 1).map((item) => item.id)).toEqual([a.id, c.id, b.id]);
    expect(reorderDrawing([a, b, c], b.id, -1).map((item) => item.id)).toEqual([b.id, a.id, c.id]);
    const time = Date.UTC(2026, 9, 23, 9, 30);
    expect(parseDrawingTimeInput(drawingTimeInputValue(time))).toBe(time);
    expect(parseDrawingTimeInput("2026-10-23T09:30:15")).toBe(time + 15_000);
    expect(parseDrawingTimeInput("")).toBeNull();
    expect(parseDrawingTimeInput("not-a-date")).toBeNull();
  });

  it("survives randomized anchors without throwing", () => {
    const types = DRAWING_TOOLS.map((tool) => tool.type);
    for (let iteration = 0; iteration < 500; iteration += 1) {
      const type = types[iteration % types.length];
      if (!type) throw new Error("missing type");
      const count = DRAWING_TOOL_DEFS[type].anchors;
      const anchors = Array.from({ length: count }, (_, index) => ({
        t: iteration * 10 + index,
        price: (iteration * 37 + index * 11) % 500 - 250,
      }));
      const drawing = createDrawing(type, anchors);
      const points = screens(drawing);
      expect(() => hitTestDrawingGeometry(geometryFor(drawing), { x: iteration % 800, y: iteration % 400 })).not.toThrow();
      expect(() => drawingBounds(points)).not.toThrow();
    }
  });

  it("keeps undo/redo state consistent across 10k randomized operations", () => {
    const stack = new HistoryPort({ limit: 20_000 });
    let value = 0;
    let expected = 0;
    const undoDeltas: number[] = [];
    let redoDeltas: number[] = [];
    let seed = 19;
    const random = (): number => {
      seed = (seed * 48271) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < 10_000; i += 1) {
      const roll = random();
      if (roll < 0.45) {
        const delta = Math.floor(random() * 21) - 10;
        stack.run({
          do: () => { value += delta; },
          undo: () => { value -= delta; },
        });
        expected += delta;
        undoDeltas.push(delta);
        redoDeltas = [];
      } else if (roll < 0.75) {
        const canUndo = undoDeltas.length > 0;
        expect(stack.undo()).toBe(canUndo);
        if (canUndo) {
          const delta = undoDeltas.pop();
          if (delta === undefined) throw new Error("missing undo delta");
          expected -= delta;
          redoDeltas.push(delta);
        }
      } else {
        const canRedo = redoDeltas.length > 0;
        expect(stack.redo()).toBe(canRedo);
        if (canRedo) {
          const delta = redoDeltas.pop();
          if (delta === undefined) throw new Error("missing redo delta");
          expected += delta;
          undoDeltas.push(delta);
        }
      }
      expect(value).toBe(expected);
    }
    // Clear any redo branch so the final drain is a pure round trip.
    stack.run({ do: () => {}, undo: () => {} });
    const finalValue = value;
    while (stack.undo()) {
      // Drain the stack.
    }
    expect(value).toBe(0);
    while (stack.redo()) {
      // Restore the final state.
    }
    expect(value).toBe(finalValue);
  });

  it("runs, undoes, redoes, and invalidates redo on a new action", () => {
    const events: Array<[boolean, boolean]> = [];
    let stack: HistoryPort;
    stack = new HistoryPort({ onChange: () => events.push([stack.canUndo, stack.canRedo]) });
    let value = 0;
    const add = (amount: number): Command => ({
      do: () => { value += amount; },
      undo: () => { value -= amount; },
    });
    stack.run(add(5));
    expect(value).toBe(5);
    expect(stack.canUndo).toBe(true);
    expect(stack.canRedo).toBe(false);
    stack.undo();
    expect(value).toBe(0);
    expect(stack.canRedo).toBe(true);
    stack.redo();
    expect(value).toBe(5);
    stack.run(add(2));
    expect(value).toBe(7);
    expect(stack.canRedo).toBe(false);
    expect(events.at(-1)).toEqual([true, false]);
  });

  it("treats empty undo/redo as a no-op", () => {
    const stack = new HistoryPort();
    expect(stack.undo()).toBe(false);
    expect(stack.redo()).toBe(false);
  });
});
