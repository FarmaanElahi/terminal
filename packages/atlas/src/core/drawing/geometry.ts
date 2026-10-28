import type { Bar } from "../types.js";
import type { Drawing, DrawingAnchor, DrawingType } from "./types.js";
import {
  TEXT_BUBBLE_PAD_X,
  TEXT_BUBBLE_PAD_Y,
  drawingTextFontSize,
  drawingTextLines,
  textLineHeight,
} from "./text.js";
import {
  angleWithin,
  distanceToSegment,
  pointInPolygon,
  pointInRect,
} from "./hitTest.js";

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

export type DrawingHandleRole =
  | "anchor"
  | "rect-left-top"
  | "rect-right-top"
  | "rect-right-bottom"
  | "rect-left-bottom"
  | "rect-left"
  | "rect-right"
  | "rect-top"
  | "rect-bottom"
  | "circle-center"
  | "circle-radius";

export interface DrawingHandle extends DrawingPoint {
  index: number | null;
  role: DrawingHandleRole;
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
      baseline?: "top" | "bottom";
      width?: number;
      height?: number;
    }
  | {
      kind: "box";
      rect: DrawingRect;
      fill?: boolean;
    }
  | {
      kind: "ellipse";
      center: DrawingPoint;
      rx: number;
      ry: number;
      rotation: number;
    }
  | {
      kind: "arc";
      center: DrawingPoint;
      radius: number;
      startAngle: number;
      endAngle: number;
    }
  | {
      kind: "glyph";
      points: DrawingPoint[];
    }
  | {
      kind: "bubble";
      rect: DrawingRect;
      tail: DrawingPoint | null;
      text: string;
      align: "left" | "center" | "right";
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
  handles: readonly DrawingHandle[];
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
    handles: [],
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
    case "brush":
    case "highlighter": {
      if (anchors.length >= 2) {
        primitives.push({ kind: "polyline", points: anchors, closed: false });
      }
      break;
    }
    case "arrow": {
      const [a, b] = anchors;
      if (a && b) {
        addLine(a, b);
        const angle = Math.atan2(b.y - a.y, b.x - a.x);
        primitives.push({ kind: "arrow", tip: b, angle, size: 9 });
      }
      break;
    }
    case "arrow-mark-up":
    case "arrow-mark-down": {
      const point = anchors[0];
      if (point) {
        const down = drawing.type === "arrow-mark-down";
        const direction = down ? -1 : 1;
        primitives.push({
          kind: "glyph",
          points: [
            { x: point.x, y: point.y },
            { x: point.x - 5, y: point.y + 11 * direction },
            { x: point.x + 5, y: point.y + 11 * direction },
          ],
        });
      }
      break;
    }
    case "rectangle": {
      const [a, b] = anchors;
      if (a && b) {
        const rect = rectFromPoints(a, b);
        primitives.push({ kind: "box", rect, fill: true });
        geometryFill(geometry, polygonFromRect(rect));
      }
      break;
    }
    case "rotated-rectangle": {
      const [a, b, c] = anchors;
      if (a && b && c) {
        const corners = rotatedRectangle(a, b, c);
        primitives.push({ kind: "polyline", points: corners, closed: true });
        geometryFill(geometry, corners);
      }
      break;
    }
    case "path": {
      if (anchors.length >= 2) {
        primitives.push({ kind: "polyline", points: anchors, closed: false });
        const last = anchors[anchors.length - 1];
        const previous = anchors[anchors.length - 2];
        if (last && previous) {
          primitives.push({
            kind: "arrow",
            tip: last,
            angle: Math.atan2(last.y - previous.y, last.x - previous.x),
            size: 9,
          });
        }
      }
      break;
    }
    case "circle": {
      const [a, b] = anchors;
      if (a && b) {
        const radius = Math.hypot(b.x - a.x, b.y - a.y);
        primitives.push({ kind: "ellipse", center: a, rx: radius, ry: radius, rotation: 0 });
      }
      break;
    }
    case "ellipse": {
      const [a, b] = anchors;
      if (a && b) {
        const rect = rectFromPoints(a, b);
        primitives.push({
          kind: "ellipse",
          center: { x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2 },
          rx: Math.abs(rect.right - rect.left) / 2,
          ry: Math.abs(rect.bottom - rect.top) / 2,
          rotation: 0,
        });
      }
      break;
    }
    case "triangle": {
      const [a, b, c] = anchors;
      if (a && b && c) {
        primitives.push({ kind: "polyline", points: [a, b, c], closed: true });
        geometryFill(geometry, [a, b, c]);
      }
      break;
    }
    case "arc": {
      const [a, b, c] = anchors;
      if (a && b && c) {
        primitives.push({
          kind: "arc",
          center: a,
          radius: Math.hypot(b.x - a.x, b.y - a.y),
          startAngle: Math.atan2(b.y - a.y, b.x - a.x),
          endAngle: Math.atan2(c.y - a.y, c.x - a.x),
        });
      }
      break;
    }
    case "curve": {
      const [a, b, c] = anchors;
      if (a && b && c) {
        const points: DrawingPoint[] = [];
        for (let index = 0; index <= 32; index += 1) {
          const t = index / 32;
          const mt = 1 - t;
          points.push({
            x: mt * mt * a.x + 2 * mt * t * b.x + t * t * c.x,
            y: mt * mt * a.y + 2 * mt * t * b.y + t * t * c.y,
          });
        }
        primitives.push({ kind: "polyline", points, closed: false });
      }
      break;
    }
    case "double-curve": {
      const [a, b, c, d] = anchors;
      if (a && b && c && d) {
        const points: DrawingPoint[] = [];
        for (let index = 0; index <= 48; index += 1) {
          const t = index / 48;
          const mt = 1 - t;
          points.push({
            x: mt ** 3 * a.x + 3 * mt * mt * t * b.x + 3 * mt * t * t * c.x + t ** 3 * d.x,
            y: mt ** 3 * a.y + 3 * mt * mt * t * b.y + 3 * mt * t * t * c.y + t ** 3 * d.y,
          });
        }
        primitives.push({ kind: "polyline", points, closed: false });
      }
      break;
    }
    case "text": {
      const point = anchors[0];
      if (point) {
        const text = drawing.text ?? "Text";
        const size = textPrimitiveSize(text, style.textSize);
        primitives.push({
          kind: "text",
          x: point.x + 2,
          y: point.y + 2,
          text,
          align: "left",
          color: style.textColor ?? style.color,
          baseline: "top",
          ...size,
        });
      }
      break;
    }
    case "note": {
      const point = anchors[0];
      if (point) {
        const text = drawing.text ?? "Note";
        const rect = textRect(point.x - 60, point.y - 28, text, style.textSize);
        primitives.push({ kind: "bubble", rect, tail: point, text, align: "left" });
      }
      break;
    }
    case "price-note": {
      const point = anchors[0];
      if (point) {
        const price = drawing.anchors[0]?.price ?? 0;
        const text = price.toFixed(2);
        const rect = textRect(point.x + 12, point.y - 12, text, style.textSize);
        primitives.push({ kind: "bubble", rect, tail: point, text, align: "center" });
      }
      break;
    }
    case "pin": {
      const point = anchors[0];
      if (point) {
        primitives.push({
          kind: "glyph",
          points: [
            { x: point.x, y: point.y },
            { x: point.x - 6, y: point.y - 12 },
            { x: point.x + 6, y: point.y - 12 },
          ],
        });
        const text = drawing.text ?? "Pin";
        const size = textPrimitiveSize(text, style.textSize);
        primitives.push({
          kind: "text",
          x: point.x + 8,
          y: point.y - 24,
          text,
          align: "left",
          color: style.textColor ?? style.color,
          baseline: "top",
          ...size,
        });
      }
      break;
    }
    case "callout":
    case "comment": {
      const [a, b] = anchors;
      if (a && b) {
        const text = drawing.text ?? (drawing.type === "comment" ? "Comment" : "Callout");
        const rect = textRect(b.x - 70, b.y - 24, text, style.textSize);
        primitives.push({ kind: "bubble", rect, tail: a, text, align: "left" });
      }
      break;
    }
    case "price-level": {
      const point = anchors[0];
      if (point) {
        const price = drawing.anchors[0]?.price ?? 0;
        const text = price.toFixed(2);
        const rect = textRect(point.x + 6, point.y - 12, text, style.textSize);
        primitives.push({ kind: "bubble", rect, tail: null, text, align: "center" });
      }
      break;
    }
    case "signpost": {
      const [a, b] = anchors;
      if (a && b) {
        addLine({ x: a.x, y: a.y }, { x: b.x, y: b.y });
        const sign: DrawingPoint[] = [
          { x: b.x - 22, y: b.y - 9 },
          { x: b.x + 20, y: b.y - 9 },
          { x: b.x + 28, y: b.y },
          { x: b.x + 20, y: b.y + 9 },
          { x: b.x - 22, y: b.y + 9 },
        ];
        primitives.push({ kind: "polyline", points: sign, closed: true });
        geometryFill(geometry, sign);
      }
      break;
    }
    case "flag-mark": {
      const point = anchors[0];
      if (point) {
        addLine({ x: point.x, y: point.y }, { x: point.x, y: point.y - 22 });
        primitives.push({
          kind: "glyph",
          points: [
            { x: point.x, y: point.y - 22 },
            { x: point.x + 18, y: point.y - 17 },
            { x: point.x, y: point.y - 12 },
          ],
        });
      }
      break;
    }
    default:
      break;
  }

  geometry.primitives = primitives;
  geometry.handles = buildDrawingHandles(drawing, anchors);
  if (options.provisional) {
    geometry.handles = geometry.handles.slice(0, 1);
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

function rectFromPoints(a: DrawingPoint, b: DrawingPoint): DrawingRect {
  return {
    left: Math.min(a.x, b.x),
    top: Math.min(a.y, b.y),
    right: Math.max(a.x, b.x),
    bottom: Math.max(a.y, b.y),
  };
}

function polygonFromRect(rect: DrawingRect): DrawingPoint[] {
  return [
    { x: rect.left, y: rect.top },
    { x: rect.right, y: rect.top },
    { x: rect.right, y: rect.bottom },
    { x: rect.left, y: rect.bottom },
  ];
}

function rotatedRectangle(a: DrawingPoint, b: DrawingPoint, c: DrawingPoint): DrawingPoint[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  const nx = -dy / length;
  const ny = dx / length;
  const width = (c.x - a.x) * nx + (c.y - a.y) * ny;
  const off = { x: nx * width, y: ny * width };
  return [
    a,
    b,
    { x: b.x + off.x, y: b.y + off.y },
    { x: a.x + off.x, y: a.y + off.y },
  ];
}

function buildDrawingHandles(
  drawing: Drawing,
  anchors: readonly DrawingPoint[],
): DrawingHandle[] {
  const anchorHandles = anchors.map((anchor, index) => ({
    ...anchor,
    index,
    role: "anchor" as const,
  }));
  if (drawing.type === "brush" || drawing.type === "highlighter") return [];
  if (drawing.type === "circle") {
    const [center, edge] = anchors;
    if (!center || !edge) return anchorHandles;
    const radius = Math.hypot(edge.x - center.x, edge.y - center.y);
    return [
      { ...center, index: 0, role: "circle-center" },
      { x: center.x + radius, y: center.y, index: null, role: "circle-radius" },
      { x: center.x - radius, y: center.y, index: null, role: "circle-radius" },
      { x: center.x, y: center.y + radius, index: null, role: "circle-radius" },
      { x: center.x, y: center.y - radius, index: null, role: "circle-radius" },
    ];
  }
  if (drawing.type !== "rectangle" && drawing.type !== "ellipse") return anchorHandles;
  const [a, b] = anchors;
  if (!a || !b) return anchorHandles;
  const rect = rectFromPoints(a, b);
  const midX = (rect.left + rect.right) / 2;
  const midY = (rect.top + rect.bottom) / 2;
  return [
    { x: rect.left, y: rect.top, index: null, role: "rect-left-top" },
    { x: rect.right, y: rect.top, index: null, role: "rect-right-top" },
    { x: rect.right, y: rect.bottom, index: null, role: "rect-right-bottom" },
    { x: rect.left, y: rect.bottom, index: null, role: "rect-left-bottom" },
    { x: rect.left, y: midY, index: null, role: "rect-left" },
    { x: rect.right, y: midY, index: null, role: "rect-right" },
    { x: midX, y: rect.top, index: null, role: "rect-top" },
    { x: midX, y: rect.bottom, index: null, role: "rect-bottom" },
  ];
}

function textPrimitiveSize(
  text: string,
  textSize: number | undefined,
): { width: number; height: number } {
  const fontSize = drawingTextFontSize(textSize);
  const lines = drawingTextLines(text, "");
  const longest = Math.max(1, ...lines.map((line) => line.length));
  return {
    width: Math.max(20, longest * fontSize * 0.6 + 4),
    height: lines.length * textLineHeight(fontSize),
  };
}

function textRect(
  x: number,
  y: number,
  text: string,
  textSize: number | undefined,
): DrawingRect {
  const fontSize = drawingTextFontSize(textSize);
  const lines = drawingTextLines(text, "");
  const longest = Math.max(1, ...lines.map((line) => line.length));
  return {
    left: x,
    top: y,
    right: x + Math.max(48, longest * fontSize * 0.6 + TEXT_BUBBLE_PAD_X * 2),
    bottom: y + lines.length * textLineHeight(fontSize) + TEXT_BUBBLE_PAD_Y * 2,
  };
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
  if (geometry.fill && geometry.fill.length > 2 && pointInPolygon(point, geometry.fill)) {
    return true;
  }
  for (const primitive of geometry.primitives) {
    if (primitive.kind === "line" && distanceToSegment(point, primitive.a, primitive.b) <= tolerance) return true;
    if (primitive.kind === "polyline") {
      if (primitive.closed && pointInPolygon(point, primitive.points)) return true;
      for (let index = 1; index < primitive.points.length; index += 1) {
        const a = primitive.points[index - 1];
        const b = primitive.points[index];
        if (a && b && distanceToSegment(point, a, b) <= tolerance) return true;
      }
    }
    if (primitive.kind === "text") {
      const width = primitive.width ?? Math.max(20, primitive.text.length * 6);
      const height = primitive.height ?? 16;
      const top = primitive.baseline === "top" ? primitive.y : primitive.y - height;
      const left =
        primitive.align === "center"
          ? primitive.x - width / 2
          : primitive.align === "right"
            ? primitive.x - width
            : primitive.x;
      if (
        point.x >= left &&
        point.x <= left + width &&
        point.y >= top &&
        point.y <= top + height
      ) {
        return true;
      }
    }
    if (primitive.kind === "box" && pointInRect(point, primitive.rect)) return true;
    if (primitive.kind === "bubble" && pointInRect(point, primitive.rect)) return true;
    if (primitive.kind === "glyph" && pointInPolygon(point, primitive.points)) return true;
    if (primitive.kind === "ellipse") {
      const rx = Math.max(1, primitive.rx + tolerance);
      const ry = Math.max(1, primitive.ry + tolerance);
      const dx = (point.x - primitive.center.x) / rx;
      const dy = (point.y - primitive.center.y) / ry;
      if (dx * dx + dy * dy <= 1) return true;
    }
    if (primitive.kind === "arc") {
      const distance = Math.hypot(point.x - primitive.center.x, point.y - primitive.center.y);
      if (Math.abs(distance - primitive.radius) <= tolerance) {
        const angle = Math.atan2(point.y - primitive.center.y, point.x - primitive.center.x);
        if (angleWithin(angle, primitive.startAngle, primitive.endAngle)) return true;
      }
    }
  }
  return false;
}

export function projectAnchor(anchor: DrawingAnchor, projection: DrawingProjection): DrawingPoint {
  return { x: projection.timeToX(anchor.time), y: projection.priceToY(anchor.price) };
}
