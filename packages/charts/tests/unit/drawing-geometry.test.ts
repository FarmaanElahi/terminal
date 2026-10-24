import { describe, expect, it } from "vitest";

import {
  DRAWING_CHANNEL_DEFAULT_VISIBLE_LEVELS,
  DRAWING_CHANNEL_LEVELS,
  DRAWING_GEOMETRY_SPECS,
  DRAWING_INTERACTION_TOLERANCE,
  DRAWING_POLYLINE_CLOSE_DISTANCE,
  buildDrawingGeometry,
  hitTestDrawingGeometry,
  pointInPolygon,
  shouldClosePolyline,
  type DrawingGeometry,
  type DrawingProjection,
} from "../../src/core/drawing-geometry.js";
import { DRAWING_TOOL_DEFS, createDrawing, hitTest } from "../../src/core/drawings.js";
import type { Drawing, DrawingType, ScreenPoint } from "../../src/core/types.js";

const pane = { left: 0, top: 0, right: 1000, bottom: 600 };
const projection: DrawingProjection = {
  paneId: "main",
  pane,
  timeScale: { xForIndex: (index) => index * 10 },
  priceScale: { toY: (price) => 500 - price },
  indexForTime: (t) => t / 1000,
};

const points = (values: readonly [number, number][]): { t: number; price: number }[] =>
  values.map(([t, price]) => ({ t, price }));

const geometryFor = (drawing: Drawing, extra: Partial<DrawingProjection> = {}): DrawingGeometry =>
  buildDrawingGeometry(drawing, { ...projection, ...extra });

const midpoint = (a: ScreenPoint, b: ScreenPoint): ScreenPoint => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});

function expectPointOnGeometry(geometry: DrawingGeometry, point: ScreenPoint): void {
  const hit = hitTestDrawingGeometry(geometry, point, { lineWidth: 2 });
  expect(hit).not.toBeNull();
}

describe("drawing geometry", () => {
  it("declares Wave-1 anchor and handle counts", () => {
    const expected: Record<DrawingType, number | "variable"> = {
      trendline: 2,
      ray: 2,
      hline: 1,
      vline: 1,
      cross: 1,
      channel: 3,
      rect: 2,
      ellipse: 3,
      triangle: 3,
      arc: 3,
      polyline: "variable",
      arrow: 2,
      text: 1,
      callout: 2,
    };
    for (const [type, anchors] of Object.entries(expected) as [DrawingType, number | "variable"][]) {
      expect(DRAWING_GEOMETRY_SPECS[type].anchors).toBe(anchors);
    }
  });

  it("keeps tool definitions and geometry anchors in sync", () => {
    for (const [type, definition] of Object.entries(DRAWING_TOOL_DEFS)) {
      const spec = DRAWING_GEOMETRY_SPECS[type as DrawingType];
      if (spec.anchors === "variable") expect(definition.variable).toBe(true);
      else expect(definition.anchors).toBe(spec.anchors);
    }
  });

  it("builds the expected handle counts and roles", () => {
    const cases: Array<[DrawingType, number] | [DrawingType, number, readonly string[]]> = [
      ["trendline", 2],
      ["ray", 2],
      ["hline", 1],
      ["vline", 1],
      ["cross", 1],
      ["channel", 6, ["channel-base-start", "channel-far-midpoint"]],
      ["rect", 8, ["corner-left-top", "edge-bottom"]],
      ["ellipse", 4, ["axis-start", "axis-end", "radius", "opposite-radius"]],
      ["triangle", 3],
      ["arc", 3],
      ["arrow", 2],
      ["text", 0],
      ["callout", 2],
    ];
    const anchorsByType: Record<string, { t: number; price: number }[]> = {
      trendline: points([[1000, 100], [3000, 100]]),
      ray: points([[1000, 100], [3000, 100]]),
      hline: points([[1000, 100]]),
      vline: points([[1000, 100]]),
      cross: points([[1000, 100]]),
      channel: points([[1000, 100], [3000, 100], [2000, 50]]),
      rect: points([[1000, 100], [3000, 50]]),
      ellipse: points([[1000, 100], [3000, 100], [2000, 50]]),
      triangle: points([[1000, 100], [3000, 100], [2000, 50]]),
      arc: points([[1000, 100], [3000, 100], [2000, 80]]),
      arrow: points([[1000, 100], [3000, 100]]),
      text: points([[1000, 100]]),
      callout: points([[1000, 100], [3000, 50]]),
    };
    for (const [type, count, roles] of cases) {
      const drawing = createDrawing(type, anchorsByType[type]!, { text: "Label" });
      const geometry = geometryFor(drawing);
      expect(geometry.visible).toBe(true);
      expect(geometry.handles).toHaveLength(count);
      if (roles) expect(geometry.handles.map((handle) => handle.role)).toEqual(expect.arrayContaining([...roles]));
    }
  });

  it("builds a 3-point ellipse with four handles and an opposite-radius handle", () => {
    const drawing = createDrawing("ellipse", points([[1000, 100], [3000, 100], [2000, 50]]));
    const geometry = geometryFor(drawing);
    const ellipse = geometry.primitives.find((primitive) => primitive.kind === "ellipse");
    expect(ellipse).toMatchObject({ kind: "ellipse", center: { x: 20, y: 400 }, rx: 10, ry: 50, rotation: 0 });
    expect(geometry.handles).toHaveLength(4);
    const opposite = geometry.handles.find((handle) => handle.role === "opposite-radius");
    expect(opposite?.point).toEqual({ x: 20, y: 350 });
    expect(geometry.fill?.length).toBeGreaterThan(8);
  });

  it("builds a circular arc through three points, not a cubic/quadratic curve", () => {
    const drawing = createDrawing("arc", points([[1000, 100], [3000, 100], [2000, 80]]));
    const geometry = geometryFor(drawing);
    const arc = geometry.primitives.find((primitive) => primitive.kind === "arc");
    expect(arc).toMatchObject({ kind: "arc" });
    if (arc?.kind !== "arc") throw new Error("missing arc");
    expect(arc.radius).toBeGreaterThan(0);
    expect(hitTestDrawingGeometry(geometry, geometry.anchors[2]!)).toMatchObject({ target: "stroke" });
    const chordMid = midpoint(geometry.anchors[0]!, geometry.anchors[1]!);
    expect(hitTestDrawingGeometry(geometry, chordMid, { includeFill: false })).toBeNull();
  });

  it("builds a channel with 7 ratio levels, 6 handles, and a fill", () => {
    const drawing = createDrawing("channel", points([[1000, 100], [3000, 100], [2000, 50]]));
    const geometry = geometryFor(drawing);
    const lines = geometry.primitives.filter((primitive) => primitive.kind === "line");
    expect(lines).toHaveLength(7);
    expect(
      lines.map((primitive) => (primitive.kind === "line" ? primitive.level : undefined)).filter((level) => level !== undefined),
    ).toEqual([...DRAWING_CHANNEL_LEVELS]);
    expect(DRAWING_CHANNEL_DEFAULT_VISIBLE_LEVELS).toEqual([0, 0.5, 1]);
    expect(geometry.handles).toHaveLength(6);
    expect(geometry.fill).toHaveLength(4);
  });

  it("builds a rectangle with 8 handles and a fill", () => {
    const drawing = createDrawing("rect", points([[1000, 100], [3000, 50]]));
    const geometry = geometryFor(drawing);
    expect(geometry.primitives.some((primitive) => primitive.kind === "box")).toBe(true);
    expect(geometry.handles).toHaveLength(8);
    expect(geometry.fill).toHaveLength(4);
  });

  it("closes and fills a polyline only when requested", () => {
    const open = createDrawing("polyline", points([[1000, 100], [2000, 50], [3000, 100]]));
    expect(geometryFor(open).fill).toBeNull();
    const closed = createDrawing("polyline", points([[1000, 100], [2000, 50], [3000, 100]]), { filled: true });
    expect(geometryFor(closed).fill).not.toBeNull();
    const screen = geometryFor(closed).anchors;
    expect(shouldClosePolyline([screen[0]!, screen[1]!, { ...screen[0]!, x: screen[0]!.x + 2 }])).toBe(true);
    expect(shouldClosePolyline([screen[0]!, screen[2]!, screen[1]!])).toBe(false);
    expect(DRAWING_POLYLINE_CLOSE_DISTANCE.mouse).toBe(5);
  });

  it("derives anchor and style-driven stats from the same geometry", () => {
    const drawing = createDrawing(
      "trendline",
      points([[1000, 100], [3000, 50]]),
      { style: { showMiddlePoint: true, showPriceRange: true, showPercentChange: true } },
    );
    const stats = geometryFor(drawing).stats;
    expect(stats.filter((stat) => stat.kind === "anchor")).toHaveLength(2);
    expect(stats.some((stat) => stat.kind === "middle")).toBe(true);
    expect(stats.some((stat) => stat.kind === "range")).toBe(true);
    expect(stats.some((stat) => stat.kind === "percent")).toBe(true);
  });

  it("builds text and callout boxes", () => {
    const text = geometryFor(createDrawing("text", points([[1000, 100]]), { text: "Hello\nWorld" }));
    expect(text.text?.lines).toEqual(["Hello", "World"]);
    expect(text.primitives.some((primitive) => primitive.kind === "text")).toBe(true);
    const callout = geometryFor(createDrawing("callout", points([[1000, 100], [3000, 50]]), { text: "Note" }));
    expect(callout.text?.rect.bottom).toBeGreaterThan(callout.text!.rect.top);
    expect(callout.primitives.some((primitive) => primitive.kind === "line" && primitive.role === "tail")).toBe(true);
    expect(callout.primitives.some((primitive) => primitive.kind === "box" && primitive.role === "bubble")).toBe(true);
  });

  it("projects hline/vline/cross to pane edges", () => {
    const hline = geometryFor(createDrawing("hline", points([[1000, 100]])));
    const hlinePrimitive = hline.primitives.find((primitive) => primitive.kind === "line");
    expect(hlinePrimitive).toMatchObject({ a: { x: 0, y: 400 }, b: { x: 1000, y: 400 } });

    const vline = geometryFor(createDrawing("vline", points([[1000, 100]])));
    const vlinePrimitive = vline.primitives.find((primitive) => primitive.kind === "line");
    expect(vlinePrimitive).toMatchObject({ a: { x: 10, y: 0 }, b: { x: 10, y: 600 } });

    const cross = geometryFor(createDrawing("cross", points([[1000, 100]])));
    expect(cross.primitives.filter((primitive) => primitive.kind === "line")).toHaveLength(2);
  });

  it("clips to the pane and hides drawings from another pane", () => {
    const clipped = geometryFor(
      createDrawing("trendline", points([[-10000, 100], [5000, 100]])),
    );
    expect(clipped.bounds.left).toBe(pane.left);
    expect(clipped.bounds.right).toBeLessThanOrEqual(pane.right);
    const otherPane = createDrawing("trendline", points([[1000, 100], [3000, 100]]), { paneId: "pane-2" });
    const hidden = geometryFor(otherPane);
    expect(hidden.visible).toBe(false);
    expect(hidden.primitives).toHaveLength(0);
  });

  it("uses the same primitives for paint items and hit testing", () => {
    const drawing = createDrawing("trendline", points([[1000, 100], [3000, 50]]));
    const geometry = geometryFor(drawing);
    const line = geometry.primitives.find((primitive) => primitive.kind === "line");
    if (line?.kind !== "line") throw new Error("missing line");
    expectPointOnGeometry(geometry, midpoint(line.a, line.b));

    const rect = geometryFor(createDrawing("rect", points([[1000, 100], [3000, 50]])));
    const box = rect.primitives.find((primitive) => primitive.kind === "box");
    if (box?.kind !== "box") throw new Error("missing box");
    expect(hitTestDrawingGeometry(rect, midpoint({ x: box.rect.left, y: box.rect.top }, { x: box.rect.right, y: box.rect.top })))
      .toMatchObject({ target: "stroke" });
    expect(hitTestDrawingGeometry(rect, { x: 20, y: 425 })).toMatchObject({ target: "fill" });
    expect(hitTestDrawingGeometry(rect, rect.handles[0]!.point, { handlesVisible: true })).toMatchObject({
      target: "handle",
      handle: { role: "corner-left-top" },
    });

    const text = geometryFor(createDrawing("text", points([[1000, 100]]), { text: "Hello" }));
    const boxText = text.text!.rect;
    expect(hitTestDrawingGeometry(text, { x: (boxText.left + boxText.right) / 2, y: (boxText.top + boxText.bottom) / 2 }))
      .toMatchObject({ target: "text" });
  });

  it("keeps hit consistency with the legacy hitTest where geometry is simple", () => {
    const cases: Array<[DrawingType, { t: number; price: number }[], ScreenPoint]> = [
      ["trendline", points([[1000, 100], [3000, 50]]), { x: 20, y: 425 }],
      ["ray", points([[1000, 100], [3000, 50]]), { x: 20, y: 425 }],
      ["hline", points([[1000, 100]]), { x: 500, y: 400 }],
      ["vline", points([[1000, 100]]), { x: 10, y: 250 }],
      ["cross", points([[1000, 100]]), { x: 10, y: 400 }],
      ["rect", points([[1000, 100], [3000, 50]]), { x: 20, y: 425 }],
      ["channel", points([[1000, 100], [3000, 100], [2000, 50]]), { x: 20, y: 400 }],
      ["arrow", points([[1000, 100], [3000, 50]]), { x: 20, y: 425 }],
      ["polyline", points([[1000, 100], [2000, 50], [3000, 100]]), { x: 15, y: 425 }],
    ];
    for (const [type, anchors, point] of cases) {
      const drawing = createDrawing(type, anchors);
      const geometry = geometryFor(drawing);
      const legacy = hitTest(drawing, geometry.anchors, point.x, point.y, 6);
      const shared = hitTestDrawingGeometry(geometry, point, { lineWidth: 2 });
      expect({ type, legacy, shared: !!shared }).toEqual({ type, legacy: true, shared: true });
    }
  });

  it("honors mouse and touch tolerance bands", () => {
    const drawing = createDrawing("trendline", points([[1000, 100], [3000, 100]]));
    const geometry = geometryFor(drawing);
    expect(hitTestDrawingGeometry(geometry, { x: 20, y: 403 }, { input: "mouse", lineWidth: 2 })).not.toBeNull();
    expect(hitTestDrawingGeometry(geometry, { x: 20, y: 406 }, { input: "mouse", lineWidth: 2 })).toBeNull();
    expect(hitTestDrawingGeometry(geometry, { x: 20, y: 412 }, { input: "touch" })).not.toBeNull();
    expect(DRAWING_INTERACTION_TOLERANCE.mouse.line).toBe(3);
    expect(DRAWING_INTERACTION_TOLERANCE.touch.line).toBe(13);
  });

  it("keeps fill hit testing opt-in", () => {
    const drawing = createDrawing("triangle", points([[1000, 100], [3000, 100], [2000, 50]]));
    const geometry = geometryFor(drawing);
    expect(hitTestDrawingGeometry(geometry, { x: 20, y: 425 })).toMatchObject({ target: "fill" });
    expect(hitTestDrawingGeometry(geometry, { x: 20, y: 425 }, { includeFill: false })).toBeNull();
    expect(pointInPolygon({ x: 20, y: 425 }, geometry.fill!)).toBe(true);
  });
});
