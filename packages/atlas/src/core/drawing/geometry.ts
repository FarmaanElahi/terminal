import type { Bar } from "../types.js";
import type { Drawing, DrawingAnchor, DrawingType } from "./types.js";

export interface DrawingPoint {
  x: number;
  y: number;
}

export interface DrawingRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type DrawingPrimitive =
  | {
      kind: "line";
      a: DrawingPoint;
      b: DrawingPoint;
      role: "stroke" | "channel" | "median";
      dashed?: boolean;
    }
  | {
      kind: "polyline";
      points: DrawingPoint[];
      closed: boolean;
    }
  | {
      kind: "text";
      x: number;
      y: number;
      text: string;
      align: "left" | "center" | "right";
      color?: string;
    }
  | {
      kind: "arrow";
      tip: DrawingPoint;
      angle: number;
      size: number;
    };

export interface DrawingGeometry {
  drawingId: string;
  type: DrawingType;
  paneId: string;
  visible: boolean;
  anchors: readonly DrawingPoint[];
  primitives: readonly DrawingPrimitive[];
  handles: readonly DrawingPoint[];
  fill: readonly DrawingPoint[] | null;
  clip: DrawingRect;
}

export interface DrawingProjection {
  paneId: string;
  pane: DrawingRect;
  timeToX(time: number): number;
  priceToY(price: number): number;
  bars?: readonly Bar[];
}

export interface DrawingGeometryOptions {
  provisional?: boolean;
}

/**
 * Project an anchored drawing into screen-space primitives. The same geometry
 * is used by paint and hit testing; no tool owns its own canvas implementation.
 */
export function buildDrawingGeometry(
  drawing: Drawing,
  projection: DrawingProjection,
  options: DrawingGeometryOptions = {},
): DrawingGeometry {
  const anchors = drawing.anchors.map((anchor) => ({
    x: projection.timeToX(anchor.time),
    y: projection.priceToY(anchor.price),
  }));
  const clip = projection.pane;
  const visible = drawing.visible && drawing.paneId === projection.paneId;
  const geometry: DrawingGeometry = {
    drawingId: drawing.id,
    type: drawing.type,
    paneId: drawing.paneId,
    visible,
    anchors,
    primitives: [],
    handles: anchors,
    fill: null,
    clip,
  };
  if (!visible || anchors.length === 0) return geometry;

  const primitives = [...geometry.primitives];
  const style = drawing.style;
  const addLine = (
    a: DrawingPoint | undefined,
    b: DrawingPoint | undefined,
    role: "stroke" | "channel" | "median" = "stroke",
    dashed = false,
  ): void => {
    if (!a || !b) return;
    const clipped = clipSegment(a, b, clip);
    if (clipped) primitives.push({ kind: "line", a: clipped[0], b: clipped[1], role, dashed });
  };
  const addInfinite = (
    a: DrawingPoint | undefined,
    b: DrawingPoint | undefined,
    role: "stroke" | "channel" | "median" = "stroke",
    dashed = false,
  ): void => {
    if (!a || !b) return;
    const far = extendToBounds(a, b, clip);
    if (far) addLine(far[0], far[1], role, dashed);
  };
  const addRay = (a: DrawingPoint | undefined, b: DrawingPoint | undefined): void => {
    if (!a || !b) return;
    const far = rayToBounds(a, b, clip);
    if (far) addLine(a, far);
  };

  switch (drawing.type) {
    case "horizontal-line": {
      const point = anchors[0];
      if (point) addLine({ x: clip.left, y: point.y }, { x: clip.right, y: point.y });
      break;
    }
    case "horizontal-ray": {
      const point = anchors[0];
      if (point) addLine(point, { x: clip.right, y: point.y });
      break;
    }
    case "vertical-line": {
      const point = anchors[0];
      if (point) addLine({ x: point.x, y: clip.top }, { x: point.x, y: clip.bottom });
      break;
    }
    case "crossline": {
      const point = anchors[0];
      if (point) {
        addLine({ x: clip.left, y: point.y }, { x: clip.right, y: point.y });
        addLine({ x: point.x, y: clip.top }, { x: point.x, y: clip.bottom });
      }
      break;
    }
    case "trendline":
      addLine(anchors[0], anchors[1]);
      break;
    case "ray":
      addRay(anchors[0], anchors[1]);
      break;
    case "extended-line":
      addInfinite(anchors[0], anchors[1]);
      break;
    case "info-line": {
      const [a, b] = anchors;
      if (a && b) {
        addLine(a, b);
        const delta = (drawing.anchors[1]?.price ?? 0) - (drawing.anchors[0]?.price ?? 0);
        const pct = drawing.anchors[0]?.price
          ? (delta / drawing.anchors[0].price) * 100
          : 0;
        primitives.push({
          kind: "text",
          x: (a.x + b.x) / 2,
          y: (a.y + b.y) / 2 - 8,
          text: `${delta >= 0 ? "+" : ""}${delta.toFixed(2)} (${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%)`,
          align: "center",
          color: style.color,
        });
      }
      break;
    }
    case "trend-angle": {
      const [a, b] = anchors;
      if (a && b) {
        addLine(a, b);
        const degrees = Math.atan2(a.y - b.y, b.x - a.x) * 180 / Math.PI;
        primitives.push({
          kind: "text",
          x: (a.x + b.x) / 2,
          y: (a.y + b.y) / 2 - 8,
          text: `${degrees.toFixed(1)}°`,
          align: "center",
          color: style.color,
        });
      }
      break;
    }
    case "parallel-channel": {
      const [a, b, c] = anchors;
      if (a && b && c) {
        const offset = offsetFromLine(a, b, c);
        const farA = { x: a.x + offset.x, y: a.y + offset.y };
        const farB = { x: b.x + offset.x, y: b.y + offset.y };
        addInfinite(a, b);
        addInfinite(farA, farB);
        addInfinite(
          { x: a.x + offset.x / 2, y: a.y + offset.y / 2 },
          { x: b.x + offset.x / 2, y: b.y + offset.y / 2 },
          "median",
          true,
        );
        geometryFill(geometry, [a, b, farB, farA]);
      }
      break;
    }
    case "regression-channel": {
      const [a, b, c] = anchors;
      if (a && b && c) {
        const regression = regressionLine(drawing, projection, a, b);
        if (regression) {
          addInfinite(regression[0], regression[1]);
          const offset = offsetFromLine(regression[0], regression[1], c);
          const farA = { x: regression[0].x + offset.x, y: regression[0].y + offset.y };
          const farB = { x: regression[1].x + offset.x, y: regression[1].y + offset.y };
          addInfinite(farA, farB);
          geometryFill(geometry, [regression[0], regression[1], farB, farA]);
        } else {
          addInfinite(a, b);
        }
      }
      break;
    }
    case "flat-top-bottom": {
      const [a, b] = anchors;
      if (a && b) {
        const top = Math.min(a.y, b.y);
        const bottom = Math.max(a.y, b.y);
        addLine({ x: clip.left, y: top }, { x: clip.right, y: top });
        addLine({ x: clip.left, y: bottom }, { x: clip.right, y: bottom });
        geometryFill(geometry, [
          { x: clip.left, y: top },
          { x: clip.right, y: top },
          { x: clip.right, y: bottom },
          { x: clip.left, y: bottom },
        ]);
      }
      break;
    }
    case "disjoint-channel": {
      const [a, b, c, d] = anchors;
      if (a && b && c && d) {
        addInfinite(a, b);
        addInfinite(c, d);
        geometryFill(geometry, [a, b, d, c]);
      }
      break;
    }
    case "cyclic-lines":
    case "time-cycle": {
      const [a, b] = anchors;
      if (a && b) {
        const period = b.x - a.x;
        if (Math.abs(period) > 1) {
          const count = Math.ceil((clip.right - clip.left) / Math.abs(period)) + 2;
          for (let index = -count; index <= count; index += 1) {
            const x = a.x + index * period;
            if (x < clip.left || x > clip.right) continue;
            addLine({ x, y: clip.top }, { x, y: clip.bottom });
          }
        }
      }
      break;
    }
    case "sine-line": {
      const [a, b, c] = anchors;
      if (a && b && c && Math.abs(b.x - a.x) > 1) {
        const points: DrawingPoint[] = [];
        const baseAtC = a.y + ((c.x - a.x) / (b.x - a.x)) * (b.y - a.y);
        const amplitude = c.y - baseAtC;
        const steps = 96;
        for (let index = 0; index <= steps; index += 1) {
          const t = index / steps;
          const x = a.x + (b.x - a.x) * t;
          const y = a.y + (b.y - a.y) * t + amplitude * Math.sin(t * Math.PI * 2);
          points.push({ x, y });
        }
        primitives.push({ kind: "polyline", points, closed: false });
      }
      break;
    }
    default:
      break;
  }

  geometry.primitives = primitives;
  geometry.handles = anchors;
  if (options.provisional) {
    geometry.handles = anchors.slice(0, 1);
  }
  return geometry;
}

function geometryFill(geometry: DrawingGeometry, points: DrawingPoint[]): void {
  geometry.fill = points;
}

function offsetFromLine(a: DrawingPoint, b: DrawingPoint, point: DrawingPoint): DrawingPoint {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) return { x: 0, y: 0 };
  const t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq;
  const projected = { x: a.x + t * dx, y: a.y + t * dy };
  return { x: point.x - projected.x, y: point.y - projected.y };
}

function regressionLine(
  drawing: Drawing,
  projection: DrawingProjection,
  a: DrawingPoint,
  b: DrawingPoint,
): [DrawingPoint, DrawingPoint] | null {
  const bars = projection.bars?.filter((bar) => {
    const x = projection.timeToX(bar.t);
    return x >= Math.min(a.x, b.x) && x <= Math.max(a.x, b.x);
  });
  if (!bars || bars.length < 2) return null;
  const firstX = projection.timeToX(bars[0]?.t ?? 0);
  const lastX = projection.timeToX(bars[bars.length - 1]?.t ?? 0);
  const meanX = bars.reduce((sum, bar) => sum + projection.timeToX(bar.t), 0) / bars.length;
  const meanY = bars.reduce((sum, bar) => sum + projection.priceToY(bar.c), 0) / bars.length;
  let numerator = 0;
  let denominator = 0;
  for (const bar of bars) {
    const x = projection.timeToX(bar.t);
    const y = projection.priceToY(bar.c);
    numerator += (x - meanX) * (y - meanY);
    denominator += (x - meanX) ** 2;
  }
  if (denominator === 0) return null;
  const slope = numerator / denominator;
  const yAt = (x: number) => meanY + slope * (x - meanX);
  return [
    { x: firstX, y: yAt(firstX) },
    { x: lastX, y: yAt(lastX) },
  ];
}

function clipSegment(a: DrawingPoint, b: DrawingPoint, rect: DrawingRect): [DrawingPoint, DrawingPoint] | null {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const checks: Array<[number, number]> = [
    [-dx, a.x - rect.left],
    [dx, rect.right - a.x],
    [-dy, a.y - rect.top],
    [dy, rect.bottom - a.y],
  ];
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) return null;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return null;
      if (r < t1) t1 = r;
    }
  }
  return [
    { x: a.x + t0 * dx, y: a.y + t0 * dy },
    { x: a.x + t1 * dx, y: a.y + t1 * dy },
  ];
}

function extendToBounds(a: DrawingPoint, b: DrawingPoint, rect: DrawingRect): [DrawingPoint, DrawingPoint] | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx === 0 && dy === 0) return null;
  const span = Math.hypot(rect.right - rect.left, rect.bottom - rect.top) * 4;
  const length = Math.hypot(dx, dy);
  return clipSegment(
    { x: a.x - (dx / length) * span, y: a.y - (dy / length) * span },
    { x: b.x + (dx / length) * span, y: b.y + (dy / length) * span },
    rect,
  );
}

function rayToBounds(a: DrawingPoint, b: DrawingPoint, rect: DrawingRect): DrawingPoint | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx === 0 && dy === 0) return null;
  const span = Math.hypot(rect.right - rect.left, rect.bottom - rect.top) * 4;
  const length = Math.hypot(dx, dy);
  const clipped = clipSegment(a, { x: b.x + (dx / length) * span, y: b.y + (dy / length) * span }, rect);
  return clipped ? clipped[1] : null;
}

/** Distance from a point to a screen-space line segment. */
export function distanceToSegment(point: DrawingPoint, a: DrawingPoint, b: DrawingPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) return Math.hypot(point.x - a.x, point.y - a.y);
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

/** Hit-test a projected drawing. Handles are optional. */
export function drawingAtPoint(
  geometry: DrawingGeometry,
  point: DrawingPoint,
  tolerance = 4,
  includeHandles = false,
): boolean {
  if (!geometry.visible) return false;
  if (includeHandles && geometry.handles.some((handle) => Math.hypot(handle.x - point.x, handle.y - point.y) <= tolerance + 3)) {
    return true;
  }
  for (const primitive of geometry.primitives) {
    if (primitive.kind === "line" && distanceToSegment(point, primitive.a, primitive.b) <= tolerance) return true;
    if (primitive.kind === "polyline") {
      for (let index = 1; index < primitive.points.length; index += 1) {
        const a = primitive.points[index - 1];
        const b = primitive.points[index];
        if (a && b && distanceToSegment(point, a, b) <= tolerance) return true;
      }
    }
    if (primitive.kind === "text") {
      const width = primitive.text.length * 6;
      if (Math.abs(point.x - primitive.x) <= width / 2 && Math.abs(point.y - primitive.y) <= 8) return true;
    }
  }
  return false;
}

export function projectAnchor(anchor: DrawingAnchor, projection: DrawingProjection): DrawingPoint {
  return { x: projection.timeToX(anchor.time), y: projection.priceToY(anchor.price) };
}
