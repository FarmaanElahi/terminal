import type { Bar } from "../types.js";
import type { Drawing, DrawingAnchor, DrawingType, FibLevel } from "./types.js";
import { drawingTool } from "./registry.js";
import { defaultExtensionLevels, defaultFibLevels } from "./fibPresets.js";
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

export type DrawingHandleRole = "anchor";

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
      color?: string;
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
      baseline?: "top" | "bottom" | "middle";
      width?: number;
      height?: number;
    }
  | {
      kind: "box";
      rect: DrawingRect;
      fill?: boolean;
      fillColor?: string;
      strokeColor?: string;
      fillOpacity?: number;
      stroke?: boolean;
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
      kind: "stamp";
      x: number;
      y: number;
      glyph: string;
      sizePx: number;
      color?: string;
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
  filled: boolean;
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
    filled: Boolean(drawing.style.fillColor),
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
      const [a, b] = anchors;
      if (a && b) {
        const regression = regressionLine(drawing, projection, a, b);
        if (regression) {
          addLine(regression[0], regression[1]);
          const band = regressionBand(drawing, projection, a, b, regression);
          if (band) {
            addLine(band.upper[0], band.upper[1]);
            addLine(band.lower[0], band.lower[1]);
            geometryFill(geometry, [band.upper[0], band.upper[1], band.lower[1], band.lower[0]]);
          }
        } else {
          addLine(a, b);
        }
      }
      break;
    }
    case "flat-top-bottom": {
      const [a, b, c] = anchors;
      if (a && b && c) {
        const left = Math.min(a.x, b.x);
        const right = Math.max(a.x, b.x);
        addLine(a, b);
        addLine({ x: left, y: c.y }, { x: right, y: c.y });
        geometryFill(geometry, [
          a,
          b,
          { x: right, y: c.y },
          { x: left, y: c.y },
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
    case "date-price-range": {
      const [a, b] = anchors;
      if (a && b) {
        const rect = rectFromPoints(a, b);
        const up = (drawing.anchors[1]?.price ?? 0) >= (drawing.anchors[0]?.price ?? 0);
        const color = up ? "#089981" : "#f23645";
        primitives.push({
          kind: "box",
          rect,
          fill: true,
          fillColor: color,
          strokeColor: color,
          fillOpacity: 0.12,
        });
        geometry.filled = true;
        const lines = measureLabelLines(drawing, projection);
        const fontSize = drawingTextFontSize(style.textSize);
        const lineHeight = textLineHeight(fontSize);
        const centerX = (rect.left + rect.right) / 2;
        const centerY = (rect.top + rect.bottom) / 2;
        const startY = centerY - ((lines.length - 1) * lineHeight) / 2;
        lines.forEach((line, index) => {
          primitives.push({
            kind: "text",
            x: centerX,
            y: startY + index * lineHeight,
            text: line,
            align: "center",
            baseline: "middle",
            color: style.textColor ?? style.color,
          });
        });
      }
      break;
    }
    case "fib-retracement": {
      const [a, b] = anchors;
      if (a && b) {
        const x1 = style.extendLeft ? clip.left : Math.min(a.x, b.x);
        const x2 = style.extendRight ? clip.right : Math.max(a.x, b.x);
        const reverse = drawing.props?.reverse === true;
        renderFibLevels(
          drawing,
          projection,
          primitives,
          x1,
          x2,
          resolvedFibLevels(drawing),
          (ratio) => reverse
            ? (drawing.anchors[0]?.price ?? 0) + ratio * ((drawing.anchors[1]?.price ?? 0) - (drawing.anchors[0]?.price ?? 0))
            : (drawing.anchors[1]?.price ?? 0) + ratio * ((drawing.anchors[0]?.price ?? 0) - (drawing.anchors[1]?.price ?? 0)),
        );
      }
      break;
    }
    case "fib-extension": {
      const [a, b] = anchors;
      if (a && b) {
        const x1 = style.extendLeft ? clip.left : Math.min(a.x, b.x);
        const x2 = style.extendRight ? clip.right : Math.max(a.x, b.x);
        renderFibLevels(
          drawing,
          projection,
          primitives,
          x1,
          x2,
          resolvedFibLevels(drawing),
          (ratio) => (drawing.anchors[0]?.price ?? 0) + ratio * ((drawing.anchors[1]?.price ?? 0) - (drawing.anchors[0]?.price ?? 0)),
        );
      }
      break;
    }
    case "fib-extension-trend": {
      const [a, b, c] = anchors;
      if (a && b && c) {
        const x1 = style.extendLeft ? clip.left : Math.min(a.x, b.x, c.x);
        const x2 = style.extendRight ? clip.right : Math.max(a.x, b.x, c.x);
        const move = (drawing.anchors[1]?.price ?? 0) - (drawing.anchors[0]?.price ?? 0);
        renderFibLevels(
          drawing,
          projection,
          primitives,
          x1,
          x2,
          resolvedFibLevels(drawing),
          (ratio) => (drawing.anchors[2]?.price ?? 0) + ratio * move,
        );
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
    case "polyline": {
      if (anchors.length >= 2) {
        primitives.push({ kind: "polyline", points: anchors, closed: false });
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
          color: style.color,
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
        primitives.push({ kind: "bubble", rect, tail: null, text, align: "left" });
      }
      break;
    }
    case "price-note": {
      const [target, box] = anchors;
      if (target && box) {
        const price = drawing.anchors[0]?.price ?? 0;
        const text = price.toFixed(2);
        addLine(target, box);
        primitives.push({
          kind: "ellipse",
          center: target,
          rx: 3,
          ry: 3,
          rotation: 0,
        });
        const rect = textRect(box.x - 30, box.y - 12, text, style.textSize);
        primitives.push({ kind: "bubble", rect, tail: null, text, align: "center" });
      }
      break;
    }
    case "price-level": {
      const point = anchors[0];
      if (point) {
        const price = drawing.anchors[0]?.price ?? 0;
        const text = price.toFixed(2);
        const rect = textRect(point.x + 10, point.y - 12, text, style.textSize);
        primitives.push({ kind: "bubble", rect, tail: point, text, align: "center" });
      }
      break;
    }
    case "signpost": {
      const [base, sign] = anchors;
      if (base && sign) {
        addLine(base, sign);
        primitives.push({
          kind: "ellipse",
          center: base,
          rx: 3.5,
          ry: 3.5,
          rotation: 0,
        });
        const text = drawing.text ?? "Signpost";
        const rect = textRect(sign.x - 48, sign.y - 18, text, style.textSize);
        primitives.push({ kind: "bubble", rect, tail: null, text, align: "center" });
      }
      break;
    }
    case "flag-mark":
    case "iconstamp": {
      const point = anchors[0];
      if (point) {
        const glyph = drawing.glyph ?? (drawing.type === "flag-mark" ? "⚑" : "★");
        const size = drawing.size ?? "normal";
        const sizePx = size === "small" ? 16 : size === "large" ? 32 : size === "huge" ? 44 : 22;
        primitives.push({
          kind: "stamp",
          x: point.x,
          y: point.y,
          glyph,
          sizePx,
          color: style.color,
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

function resolvedFibLevels(drawing: Drawing): FibLevel[] {
  if (drawing.props?.levels && drawing.props.levels.length > 0) return drawing.props.levels;
  if (drawing.type === "fib-retracement") return defaultFibLevels();
  return defaultExtensionLevels(drawing.type === "fib-extension-trend");
}

function renderFibLevels(
  drawing: Drawing,
  projection: DrawingProjection,
  primitives: DrawingPrimitive[],
  x1: number,
  x2: number,
  levels: readonly FibLevel[],
  priceFor: (ratio: number) => number,
): void {
  const style = drawing.style;
  const active = levels
    .filter((level) => level.enabled)
    .map((level) => {
      const price = priceFor(level.ratio);
      return { level, price, y: projection.priceToY(price) };
    });
  if (drawing.props?.background === true) {
    const sorted = [...active].sort((a, b) => a.level.ratio - b.level.ratio);
    for (let index = 1; index < sorted.length; index += 1) {
      const previous = sorted[index - 1];
      const current = sorted[index];
      if (!previous || !current) continue;
      primitives.push({
        kind: "box",
        rect: { left: x1, right: x2, top: Math.min(previous.y, current.y), bottom: Math.max(previous.y, current.y) },
        fill: true,
        fillColor: current.level.color,
        fillOpacity: 0.06,
        stroke: false,
      });
    }
  }
  const right = drawing.props?.labelSide === "right";
  for (const item of active) {
    primitives.push({
      kind: "line",
      a: { x: x1, y: item.y },
      b: { x: x2, y: item.y },
      role: "stroke",
      color: item.level.color,
    });
    const label = fibLabel(drawing, item.level.ratio, item.price);
    if (label) {
      primitives.push({
        kind: "text",
        x: right ? x2 - 4 : x1 + 4,
        y: item.y - 5,
        text: label,
        align: right ? "right" : "left",
        baseline: "bottom",
        color: item.level.color,
      });
    }
  }
}

function signed(value: number): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(2)}`;
}

function formatDuration(ms: number): string {
  const duration = Math.abs(ms);
  const day = 86_400_000;
  const hour = 3_600_000;
  const minute = 60_000;
  if (duration >= day) {
    const days = Math.floor(duration / day);
    const hours = Math.round((duration % day) / hour);
    return hours ? `${days}d ${hours}h` : `${days}d`;
  }
  if (duration >= hour) {
    const hours = Math.floor(duration / hour);
    const minutes = Math.round((duration % hour) / minute);
    return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  if (duration >= minute) return `${Math.round(duration / minute)}m`;
  return `${Math.round(duration / 1000)}s`;
}

function measureLabelLines(drawing: Drawing, projection: DrawingProjection): string[] {
  const [a, b] = drawing.anchors;
  if (!a || !b) return [];
  const lines: string[] = [];
  if (drawing.props?.showPrice !== false) {
    const delta = b.price - a.price;
    const percent = a.price !== 0 ? (delta / a.price) * 100 : 0;
    lines.push(`${signed(delta)} (${signed(percent)}%)`);
  }
  if (drawing.props?.showDate !== false) {
    const from = Math.min(a.time, b.time);
    const to = Math.max(a.time, b.time);
    const bars = projection.bars?.filter((bar) => bar.t >= from && bar.t <= to).length;
    const duration = formatDuration(b.time - a.time);
    lines.push(bars === undefined ? duration : `${bars} bars, ${duration}`);
  }
  return lines;
}

function fibLabel(drawing: Drawing, ratio: number, price: number): string {
  const showRatios = drawing.props?.showRatios !== false;
  const showPrices = drawing.props?.showPrices !== false;
  if (!showRatios && !showPrices) return "";
  const priceText = price.toFixed(2);
  if (showRatios && showPrices) return `${ratio} (${priceText})`;
  return showRatios ? String(ratio) : priceText;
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

function regressionBand(
  drawing: Drawing,
  projection: DrawingProjection,
  a: DrawingPoint,
  b: DrawingPoint,
  line: [DrawingPoint, DrawingPoint],
): { upper: [DrawingPoint, DrawingPoint]; lower: [DrawingPoint, DrawingPoint] } | null {
  const bars = projection.bars?.filter((bar) => {
    const x = projection.timeToX(bar.t);
    return x >= Math.min(a.x, b.x) && x <= Math.max(a.x, b.x);
  });
  if (!bars || bars.length < 2) return null;
  const meanY = bars.reduce((sum, bar) => sum + projection.priceToY(bar.c), 0) / bars.length;
  const residuals = bars.map((bar) => projection.priceToY(bar.c) - meanY);
  const sigma = Math.sqrt(residuals.reduce((sum, value) => sum + value * value, 0) / bars.length);
  const dev = Math.max(2, sigma * 2);
  return {
    upper: [
      { x: line[0].x, y: line[0].y - dev },
      { x: line[1].x, y: line[1].y - dev },
    ],
    lower: [
      { x: line[0].x, y: line[0].y + dev },
      { x: line[1].x, y: line[1].y + dev },
    ],
  };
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
  if (drawing.type === "brush" || drawing.type === "highlighter") return [];
  const tool = drawingTool(drawing.type);
  const limited = tool.handleMode === "first" ? anchors.slice(0, 1) : anchors;
  if (drawing.type === "flat-top-bottom") {
    const [a, b, c] = anchors;
    if (a && b && c) {
      return [
        { ...a, index: 0, role: "anchor" as const },
        { ...b, index: 1, role: "anchor" as const },
        { x: (a.x + b.x) / 2, y: c.y, index: 2, role: "anchor" as const },
      ];
    }
  }
  return limited.map((anchor, index) => ({
    ...anchor,
    index,
    role: "anchor" as const,
  }));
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
  if (
    geometry.filled &&
    geometry.fill &&
    geometry.fill.length > 2 &&
    pointInPolygon(point, geometry.fill)
  ) {
    return true;
  }
  for (const primitive of geometry.primitives) {
    if (primitive.kind === "line" && distanceToSegment(point, primitive.a, primitive.b) <= tolerance) return true;
    if (primitive.kind === "polyline") {
      if (geometry.filled && primitive.closed && pointInPolygon(point, primitive.points)) return true;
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
    if (primitive.kind === "box") {
      if (geometry.filled && pointInRect(point, primitive.rect)) return true;
      if (distanceToRectEdges(point, primitive.rect) <= tolerance) return true;
    }
    if (primitive.kind === "bubble" && pointInRect(point, primitive.rect)) return true;
    if (primitive.kind === "glyph" && pointInPolygon(point, primitive.points)) return true;
    if (primitive.kind === "ellipse") {
      const rx = Math.max(1, primitive.rx);
      const ry = Math.max(1, primitive.ry);
      const dx = (point.x - primitive.center.x) / rx;
      const dy = (point.y - primitive.center.y) / ry;
      if (geometry.filled && dx * dx + dy * dy <= 1) return true;
      if (Math.abs(Math.hypot(dx, dy) - 1) <= tolerance / Math.max(1, Math.min(rx, ry))) {
        return true;
      }
    }
    if (primitive.kind === "stamp") {
      const half = primitive.sizePx / 2 + tolerance;
      if (Math.abs(point.x - primitive.x) <= half && Math.abs(point.y - primitive.y) <= half) {
        return true;
      }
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

function distanceToRectEdges(point: DrawingPoint, rect: DrawingRect): number {
  const edges: Array<[DrawingPoint, DrawingPoint]> = [
    [{ x: rect.left, y: rect.top }, { x: rect.right, y: rect.top }],
    [{ x: rect.right, y: rect.top }, { x: rect.right, y: rect.bottom }],
    [{ x: rect.right, y: rect.bottom }, { x: rect.left, y: rect.bottom }],
    [{ x: rect.left, y: rect.bottom }, { x: rect.left, y: rect.top }],
  ];
  return Math.min(...edges.map(([a, b]) => distanceToSegment(point, a, b)));
}

export function projectAnchor(anchor: DrawingAnchor, projection: DrawingProjection): DrawingPoint {
  return { x: projection.timeToX(anchor.time), y: projection.priceToY(anchor.price) };
}
