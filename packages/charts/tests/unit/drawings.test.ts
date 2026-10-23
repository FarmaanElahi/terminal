import { describe, expect, it } from "vitest";

import {
  CommandStack,
  DRAWING_TOOLS,
  DRAWING_TOOL_DEFS,
  createDrawing,
  distanceToSegment,
  drawingBounds,
  hitTest,
  parseDrawingDocument,
  screenPoints,
  serializeDrawingDocument,
} from "../../src/core/drawings.js";
import type { Command, Drawing, DrawingType, ScreenPoint } from "../../src/core/types.js";

const timeScale = { xForIndex: (index: number): number => index * 10 + 5 };
const priceScale = { toY: (price: number): number => 200 - price };
const screens = (drawing: Drawing): ScreenPoint[] =>
  screenPoints(drawing, timeScale, priceScale, (t) => t / 100);

describe("drawings", () => {
  it("hits a horizontal line within tolerance across the whole width", () => {
    const drawing = createDrawing("hline", [{ t: 100, price: 50 }]);
    const points = screens(drawing);
    expect(points[0]?.x).toBe(15);
    expect(points[0]?.y).toBe(150);
    expect(hitTest(drawing, points, 800, 154, 5)).toBe(true);
    expect(hitTest(drawing, points, 800, 155.1, 5)).toBe(false);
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
    expect(hitTest(drawing, points, 35, 130, 4)).toBe(true);
    expect(hitTest(drawing, points, 35, 110, 4)).toBe(false);
    expect(distanceToSegment(35, 130, 15, 180, 55, 80)).toBe(0);
  });

  it("selects a rectangle inside and near its bounds", () => {
    const drawing = createDrawing("rect", [
      { t: 100, price: 20 },
      { t: 500, price: 120 },
    ]);
    const points = screens(drawing);
    expect(hitTest(drawing, points, 35, 130, 4)).toBe(true);
    expect(hitTest(drawing, points, 12, 130, 4)).toBe(true);
    expect(hitTest(drawing, points, 10, 190, 4)).toBe(false);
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

  it("hit-tests every core drawing type", () => {
    const anchors = [
      { t: 100, price: 50 },
      { t: 400, price: 100 },
      { t: 300, price: 20 },
    ];
    const pointsFor = (type: DrawingType): ScreenPoint[] => {
      const count = DRAWING_TOOL_DEFS[type].anchors;
      const drawing = createDrawing(type, anchors.slice(0, count));
      return screens(drawing);
    };
    const clickFor: Record<DrawingType, ScreenPoint> = {
      trendline: { x: 30, y: 125 },
      ray: { x: 80, y: 42 },
      hline: { x: 300, y: 150 },
      vline: { x: 15, y: 20 },
      cross: { x: 15, y: 150 },
      channel: { x: 30, y: 125 },
      rect: { x: 35, y: 130 },
      ellipse: { x: 30, y: 130 },
      triangle: { x: 30, y: 140 },
      arc: { x: 15, y: 150 },
      polyline: { x: 30, y: 125 },
      arrow: { x: 30, y: 125 },
      text: { x: 20, y: 150 },
      callout: { x: 60, y: 85 },
    };
    const misses: DrawingType[] = [];
    for (const type of DRAWING_TOOLS.map((tool) => tool.type)) {
      const drawing = createDrawing(type, anchors.slice(0, DRAWING_TOOL_DEFS[type].anchors), {
        text: type === "text" || type === "callout" ? "Note" : undefined,
      });
      const points = screens(drawing);
      expect(drawingBounds(points)).not.toBeNull();
      if (!hitTest(drawing, points, clickFor[type].x, clickFor[type].y, 12)) misses.push(type);
    }
    expect(misses).toEqual([]);
  });

  it("round-trips the versioned drawing document and rejects bad input", () => {
    const drawing = createDrawing("channel", [
      { t: 100, price: 50 },
      { t: 400, price: 100 },
      { t: 300, price: 20 },
    ], {
      color: "#abcdef",
      width: 2,
      text: "channel",
      style: { dash: "dashed", fillColor: "#123456", fillOpacity: 0.4, textSize: 14 },
    });
    const raw = serializeDrawingDocument(new Map([["NVDA|1D", [drawing]]]));
    const parsed = parseDrawingDocument(raw);
    expect(parsed?.version).toBe(1);
    expect(parsed?.byKey["NVDA|1D"]?.[0]).toMatchObject({
      id: drawing.id,
      type: "channel",
      color: "#abcdef",
      width: 2,
      text: "channel",
      style: { dash: "dashed", fillColor: "#123456", fillOpacity: 0.4, textSize: 14 },
    });
    expect(parsed?.byKey["NVDA|1D"]?.[0]?.points).toEqual(drawing.points);
    expect(parseDrawingDocument("not json")).toBeNull();
    expect(parseDrawingDocument(JSON.stringify({ version: 2, byKey: {} }))).toBeNull();
    expect(parseDrawingDocument(JSON.stringify({ version: 1, byKey: { a: [{ type: "unknown" }] } }))).toEqual({
      version: 1,
      byKey: {},
    });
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
      expect(() => hitTest(drawing, points, iteration % 800, iteration % 400, 6)).not.toThrow();
      expect(() => drawingBounds(points)).not.toThrow();
    }
  });

  it("keeps undo/redo state consistent across 10k randomized operations", () => {
    const stack = new CommandStack();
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
    const stack = new CommandStack((self) => events.push([self.canUndo, self.canRedo]));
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
    const stack = new CommandStack();
    expect(stack.undo()).toBe(false);
    expect(stack.redo()).toBe(false);
  });
});
