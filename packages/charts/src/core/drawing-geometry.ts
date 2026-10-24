/**
 * Pure drawing geometry shared by paint, hit testing, handles, bounds, and stats.
 *
 * The geometry is screen-space and pane-local. It intentionally has no canvas,
 * DOM, chart-controller, or renderer dependency: callers supply a projection
 * (pane rect plus time/price scales) and consume the same primitives for paint
 * and hit testing.
 */

import type {
  Drawing,
  DrawingBounds,
  DrawingStyle,
  DrawingType,
  ScreenPoint,
} from "./types.js";
import { effectiveDrawingStyle } from "./drawings.js";

export type DrawingHandleRole =
  | "anchor"
  | "axis-start"
  | "axis-end"
  | "radius"
  | "opposite-radius"
  | "corner-left-top"
  | "corner-right-top"
  | "corner-right-bottom"
  | "corner-left-bottom"
  | "edge-left"
  | "edge-right"
  | "edge-top"
  | "edge-bottom"
  | "channel-base-start"
  | "channel-base-end"
  | "channel-far-start"
  | "channel-far-end"
  | "channel-base-midpoint"
  | "channel-far-midpoint"
  | "wrap-width";

export type DrawingCursor =
  | "move"
  | "default"
  | "crosshair"
  | "ns-resize"
  | "ew-resize"
  | "nwse-resize"
  | "nesw-resize";

export interface DrawingHandle {
  id: string;
  role: DrawingHandleRole;
  /** Source point index, or a role-local index for derived handles. */
  index: number;
  point: ScreenPoint;
  cursor: DrawingCursor;
  hitRadius: number;
}

export type DrawingLineRole =
  | "stroke"
  | "channel-base"
  | "channel-far"
  | "channel-median"
  | "channel-level"
  | "middle-line"
  | "tail";

export type DrawingPrimitive =
  | {
      kind: "line";
      role: DrawingLineRole;
      a: ScreenPoint;
      b: ScreenPoint;
      /** Channel ratio coefficient, when role is a channel level. */
      level?: number;
      dashed?: boolean;
    }
  | {
      kind: "polyline";
      points: ScreenPoint[];
      closed: boolean;
      role: "stroke";
    }
  | {
      kind: "ellipse";
      center: ScreenPoint;
      rx: number;
      ry: number;
      rotation: number;
    }
  | {
      kind: "arc";
      center: ScreenPoint;
      radius: number;
      startAngle: number;
      endAngle: number;
      clockwise: boolean;
    }
  | {
      kind: "box";
      rect: DrawingRect;
      role: "shape" | "bubble";
    }
  | {
      kind: "text";
      rect: DrawingRect;
      lines: readonly string[];
      align: "left" | "center" | "right";
    }
  | {
      kind: "arrow";
      tip: ScreenPoint;
      angle: number;
      size: number;
    };

export interface DrawingRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type DrawingHitTarget = "stroke" | "fill" | "text" | "handle";

export interface DrawingHitRegion {
  target: DrawingHitTarget;
  /** Primitive index for stroke regions. */
  primitiveIndex?: number;
  /** Handle index for handle regions. */
  handleIndex?: number;
}

export interface DrawingStat {
  kind: "anchor" | "middle" | "range" | "percent";
  index: number;
  point: ScreenPoint;
  value: number;
  label: string;
}

export interface DrawingTextBox {
  rect: DrawingRect;
  lines: readonly string[];
  align: "left" | "center" | "right";
}

export interface DrawingGeometry {
  drawingId: string;
  type: DrawingType;
  paneId: string;
  revision: number;
  visible: boolean;
  anchors: readonly ScreenPoint[];
  primitives: readonly DrawingPrimitive[];
  handles: readonly DrawingHandle[];
  bounds: DrawingBounds;
  clip: DrawingBounds;
  fill: readonly ScreenPoint[] | null;
  text: DrawingTextBox | null;
  stats: readonly DrawingStat[];
  hitRegions: readonly DrawingHitRegion[];
}

export interface DrawingProjection {
  paneId: string;
  pane: DrawingBounds;
  timeScale: { xForIndex(index: number): number };
  priceScale: { toY(price: number): number };
  indexForTime: (ts: number) => number;
  measureText?: (text: string, style: DrawingStyle) => { width: number; height: number };
}

export interface DrawingGeometryOptions {
  revision?: number;
  measureText?: (text: string, style: DrawingStyle) => { width: number; height: number };
  /** Build construction geometry when fewer than the tool's required anchors exist. */
  provisional?: boolean;
}

export type DrawingAlertCapability = "yes" | "no" | "flag" | "unverified";

export interface DrawingGeometrySpec {
  type: DrawingType;
  anchors: number | "variable";
  handles: readonly DrawingHandleRole[] | "variable";
  constraints: {
    snap45: boolean;
    magnet: boolean;
    closeOnFirst?: boolean;
    minPointDistance?: number;
  };
  fill: boolean;
  text: boolean;
  alert: DrawingAlertCapability;
}

export const DRAWING_CHANNEL_LEVELS = [-0.25, 0, 0.25, 0.5, 0.75, 1, 1.25] as const;
export const DRAWING_CHANNEL_DEFAULT_VISIBLE_LEVELS = [0, 0.5, 1] as const;
export const DRAWING_POLYLINE_MIN_POINT_DISTANCE = { mouse: 5, touch: 10 } as const;
export const DRAWING_POLYLINE_CLOSE_DISTANCE = { mouse: 5, touch: 10 } as const;
export const DRAWING_HANDLE_RADIUS = { mouse: 6, touch: 13 } as const;
export const DRAWING_INTERACTION_TOLERANCE = {
  mouse: { line: 3, curve: 3, anchor: 2 },
  touch: { line: 13, curve: 10, anchor: 13 },
} as const;

const RECT_HANDLE_ROLES: readonly DrawingHandleRole[] = [
  "corner-left-top",
  "corner-right-top",
  "corner-right-bottom",
  "corner-left-bottom",
  "edge-left",
  "edge-right",
  "edge-top",
  "edge-bottom",
];

const CHANNEL_HANDLE_ROLES: readonly DrawingHandleRole[] = [
  "channel-base-start",
  "channel-base-end",
  "channel-far-start",
  "channel-far-end",
  "channel-base-midpoint",
  "channel-far-midpoint",
];

const NULL_BOUNDS: DrawingBounds = { left: 0, right: 0, top: 0, bottom: 0 };
const EPSILON = 1e-9;

export const DRAWING_GEOMETRY_SPECS: Record<DrawingType, DrawingGeometrySpec> = {
  trendline: {
    type: "trendline",
    anchors: 2,
    handles: ["anchor", "anchor"],
    constraints: { snap45: true, magnet: true },
    fill: false,
    text: true,
    alert: "yes",
  },
  ray: {
    type: "ray",
    anchors: 2,
    handles: ["anchor", "anchor"],
    constraints: { snap45: true, magnet: true },
    fill: false,
    text: true,
    alert: "unverified",
  },
  hline: {
    type: "hline",
    anchors: 1,
    handles: ["anchor"],
    constraints: { snap45: false, magnet: true },
    fill: false,
    text: true,
    alert: "yes",
  },
  vline: {
    type: "vline",
    anchors: 1,
    handles: ["anchor"],
    constraints: { snap45: false, magnet: true },
    fill: false,
    text: true,
    alert: "yes",
  },
  cross: {
    type: "cross",
    anchors: 1,
    handles: ["anchor"],
    constraints: { snap45: false, magnet: true },
    fill: false,
    text: false,
    alert: "no",
  },
  channel: {
    type: "channel",
    anchors: 3,
    handles: CHANNEL_HANDLE_ROLES,
    constraints: { snap45: true, magnet: true },
    fill: true,
    text: true,
    alert: "yes",
  },
  rect: {
    type: "rect",
    anchors: 2,
    handles: RECT_HANDLE_ROLES,
    constraints: { snap45: true, magnet: true },
    fill: true,
    text: true,
    alert: "flag",
  },
  ellipse: {
    type: "ellipse",
    anchors: 3,
    handles: ["axis-start", "axis-end", "radius", "opposite-radius"],
    constraints: { snap45: true, magnet: true },
    fill: true,
    text: true,
    alert: "no",
  },
  triangle: {
    type: "triangle",
    anchors: 3,
    handles: ["anchor", "anchor", "anchor"],
    constraints: { snap45: false, magnet: true },
    fill: true,
    text: false,
    alert: "no",
  },
  arc: {
    type: "arc",
    anchors: 3,
    handles: ["anchor", "anchor", "anchor"],
    constraints: { snap45: false, magnet: true },
    fill: true,
    text: false,
    alert: "no",
  },
  polyline: {
    type: "polyline",
    anchors: "variable",
    handles: "variable",
    constraints: {
      snap45: false,
      magnet: true,
      closeOnFirst: true,
      minPointDistance: DRAWING_POLYLINE_MIN_POINT_DISTANCE.mouse,
    },
    fill: true,
    text: false,
    alert: "no",
  },
  arrow: {
    type: "arrow",
    anchors: 2,
    handles: ["anchor", "anchor"],
    constraints: { snap45: true, magnet: true },
    fill: false,
    text: true,
    alert: "unverified",
  },
  text: {
    type: "text",
    anchors: 1,
    handles: [],
    constraints: { snap45: false, magnet: true },
    fill: false,
    text: true,
    alert: "no",
  },
  callout: {
    type: "callout",
    anchors: 2,
    handles: ["anchor", "anchor"],
    constraints: { snap45: false, magnet: true },
    fill: false,
    text: true,
    alert: "no",
  },
};

export function drawingGeometrySpec(type: DrawingType): DrawingGeometrySpec {
  return DRAWING_GEOMETRY_SPECS[type];
}

export function resolveDrawingPaneId(drawing: Drawing): string {
  return drawing.paneId ?? "main";
}

export function projectDrawingAnchor(
  point: { t: number; price: number },
  projection: DrawingProjection,
): ScreenPoint {
  return {
    x: projection.timeScale.xForIndex(projection.indexForTime(point.t)),
    y: projection.priceScale.toY(point.price),
  };
}

export function buildDrawingGeometry(
  drawing: Drawing,
  projection: DrawingProjection,
  options: DrawingGeometryOptions = {},
): DrawingGeometry {
  const paneId = resolveDrawingPaneId(drawing);
  const revision = options.revision ?? 0;
  const clip = projection.pane;
  const visible = !drawing.hidden && paneId === projection.paneId;
  const anchors = drawing.points.map((point) => projectDrawingAnchor(point, projection));
  if (!visible || !anchors.length) {
    return emptyGeometry(drawing, paneId, revision, clip, anchors);
  }

  const style = effectiveDrawingStyle(drawing);
  const textMeasurement = options.measureText ?? projection.measureText;
  const spec = DRAWING_GEOMETRY_SPECS[drawing.type];
  if (
    options.provisional === true &&
    (spec.anchors === "variable" ? anchors.length < 2 : anchors.length < spec.anchors)
  ) {
    return provisionalGeometry(drawing, paneId, anchors, clip, revision);
  }
  const primitives: DrawingPrimitive[] = [];
  const handles: DrawingHandle[] = [];
  let fill: ScreenPoint[] | null = null;
  let text: DrawingTextBox | null = null;

  const addHandles = (items: readonly DrawingHandle[]): void => {
    handles.push(...items);
  };
  const line = (
    a: ScreenPoint | undefined,
    b: ScreenPoint | undefined,
    role: DrawingLineRole = "stroke",
    extra: { level?: number; dashed?: boolean } = {},
  ): void => {
    if (!a || !b) return;
    const clipped = clipSegment(a, b, clip);
    if (clipped) primitives.push({ kind: "line", role, a: clipped[0], b: clipped[1], ...extra });
  };

  switch (drawing.type) {
    case "hline": {
      const point = anchors[0];
      if (point) {
        primitives.push({
          kind: "line",
          role: "stroke",
          a: { x: clip.left, y: point.y },
          b: { x: clip.right, y: point.y },
        });
        handles.push(handle("anchor", 0, { x: clip.left + (clip.right - clip.left) * 0.9, y: point.y }, "ns-resize"));
      }
      break;
    }
    case "vline": {
      const point = anchors[0];
      if (point) {
        primitives.push({
          kind: "line",
          role: "stroke",
          a: { x: point.x, y: clip.top },
          b: { x: point.x, y: clip.bottom },
        });
        handles.push(handle("anchor", 0, { x: point.x, y: clip.top + (clip.bottom - clip.top) * 0.9 }, "ew-resize"));
      }
      break;
    }
    case "cross": {
      const point = anchors[0];
      if (point) {
        primitives.push(
          { kind: "line", role: "stroke", a: { x: clip.left, y: point.y }, b: { x: clip.right, y: point.y } },
          { kind: "line", role: "stroke", a: { x: point.x, y: clip.top }, b: { x: point.x, y: clip.bottom } },
        );
        handles.push(handle("anchor", 0, point, "move"));
      }
      break;
    }
    case "trendline":
    case "arrow": {
      const [first, second] = anchors;
      if (first && second) {
        const extended = extendedTrendline(first, second, style, clip);
        const [start, end] = extended;
        if (start && end) {
          line(start, end);
          if (drawing.type === "arrow") {
            primitives.push({
              kind: "arrow",
              tip: end,
              angle: Math.atan2(end.y - start.y, end.x - start.x),
              size: style.arrowSize,
            });
          }
        }
        handles.push(handle("anchor", 0, first, "move"), handle("anchor", 1, second, "move"));
      }
      break;
    }
    case "ray": {
      const [first, second] = anchors;
      if (first && second) {
        const clipped = clipRay(first, second, style.extendLeft, clip);
        if (clipped) line(clipped[0], clipped[1]);
        handles.push(handle("anchor", 0, first, "move"), handle("anchor", 1, second, "move"));
      }
      break;
    }
    case "channel": {
      const channel = buildChannel(drawing, anchors, clip);
      primitives.push(...channel.primitives);
      fill = channel.fill;
      addHandles(channel.handles);
      break;
    }
    case "rect": {
      const [first, second] = anchors;
      if (first && second) {
        const rect = rectFromPoints(first, second);
        primitives.push({ kind: "box", rect, role: "shape" });
        fill = rectPolygon(rect);
        addHandles(rectHandles(rect));
      }
      break;
    }
    case "ellipse": {
      const ellipse = buildEllipse(anchors);
      if (ellipse) {
        primitives.push(ellipse.primitive);
        fill = ellipse.fill;
        addHandles(ellipse.handles);
      }
      break;
    }
    case "triangle": {
      const [a, b, c] = anchors;
      if (a && b && c) {
        primitives.push({ kind: "polyline", points: [a, b, c], closed: true, role: "stroke" });
        fill = [a, b, c];
        addHandles([a, b, c].map((point, index) => handle("anchor", index, point, "move")));
      }
      break;
    }
    case "arc": {
      const arc = buildArc(anchors);
      if (arc) {
        primitives.push(arc.primitive);
        fill = arc.fill;
        addHandles(arc.handles);
      }
      break;
    }
    case "polyline": {
      if (anchors.length) {
        const closed = drawing.filled === true;
        primitives.push({ kind: "polyline", points: anchors, closed, role: "stroke" });
        if (closed && anchors.length > 2) fill = anchors;
        addHandles(anchors.map((point, index) => handle("anchor", index, point, "move")));
      }
      break;
    }
    case "text":
    case "callout": {
      const result = buildTextGeometry(drawing, anchors, style, textMeasurement);
      if (result) {
        primitives.push(...result.primitives);
        text = result.text;
        addHandles(result.handles);
      }
      break;
    }
    default: {
      const [first, second] = anchors;
      line(first, second);
      if (first) addHandles([handle("anchor", 0, first, "move")]);
      if (second) addHandles([handle("anchor", 1, second, "move")]);
    }
  }

  const hitRegions = buildHitRegions(primitives, handles, fill, text);
  const bounds = geometryBounds(anchors, primitives, clip);
  return {
    drawingId: drawing.id,
    type: drawing.type,
    paneId,
    revision,
    visible: true,
    anchors,
    primitives,
    handles,
    bounds,
    clip,
    fill,
    text,
    stats: buildStats(drawing, anchors, style),
    hitRegions,
  };
}

export interface DrawingHitOptions {
  input?: "mouse" | "touch";
  lineWidth?: number;
  /** Handles are interactive only when hover/selected; callers opt in. */
  handlesVisible?: boolean;
  includeFill?: boolean;
}

export interface DrawingHit {
  drawingId: string;
  target: DrawingHitTarget;
  primitiveIndex?: number;
  handle?: DrawingHandle;
  point: ScreenPoint;
}

export function hitTestDrawingGeometry(
  geometry: DrawingGeometry,
  point: ScreenPoint,
  options: DrawingHitOptions = {},
): DrawingHit | null {
  if (!geometry.visible) return null;
  const mode = options.input ?? "mouse";
  const base = DRAWING_INTERACTION_TOLERANCE[mode];
  const lineWidth = options.lineWidth ?? 1.5;
  const handlesVisible = options.handlesVisible ?? false;
  const includeFill = options.includeFill ?? true;
  const best: { hit: DrawingHit | null; priority: number; order: number } = {
    hit: null,
    priority: -1,
    order: -1,
  };

  for (let order = 0; order < geometry.hitRegions.length; order += 1) {
    const region = geometry.hitRegions[order];
    if (!region) continue;
    if (region.target === "handle") {
      if (!handlesVisible) continue;
      const handle = region.handleIndex !== undefined ? geometry.handles[region.handleIndex] : undefined;
      if (!handle) continue;
      const tolerance = base.anchor;
      if (distance(point, handle.point) <= handle.hitRadius + tolerance) {
        consider({ drawingId: geometry.drawingId, target: "handle", handle, point }, 4, order);
      }
      continue;
    }
    if (region.target === "text") {
      if (geometry.text && pointInRect(point, geometry.text.rect)) {
        consider({ drawingId: geometry.drawingId, target: "text", point }, 3, order);
      }
      continue;
    }
    if (region.target === "fill") {
      if (includeFill && geometry.fill && pointInPolygon(point, geometry.fill)) {
        consider({ drawingId: geometry.drawingId, target: "fill", point }, 1, order);
      }
      continue;
    }
    if (region.target === "stroke" && region.primitiveIndex !== undefined) {
      const primitive = geometry.primitives[region.primitiveIndex];
      if (!primitive) continue;
      if (hitPrimitive(primitive, point, base, lineWidth)) {
        consider(
          {
            drawingId: geometry.drawingId,
            target: "stroke",
            primitiveIndex: region.primitiveIndex,
            point,
          },
          2,
          order,
        );
      }
    }
  }

  return best.hit;

  function consider(hit: DrawingHit, priority: number, order: number): void {
    if (priority > best.priority || (priority === best.priority && order > best.order)) {
      best.hit = hit;
      best.priority = priority;
      best.order = order;
    }
  }
}

export function shouldClosePolyline(
  points: readonly { x: number; y: number }[],
  threshold = DRAWING_POLYLINE_CLOSE_DISTANCE.mouse,
): boolean {
  if (points.length < 3) return false;
  const first = points[0];
  const last = points[points.length - 1];
  return !!first && !!last && distance(first, last) <= threshold;
}

export function pointInRect(point: ScreenPoint, rect: DrawingRect): boolean {
  return point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom;
}

export function pointInPolygon(point: ScreenPoint, polygon: readonly ScreenPoint[]): boolean {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index, index += 1) {
    const a = polygon[index];
    const b = polygon[previous];
    if (!a || !b) continue;
    const intersects =
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y || EPSILON) + a.x;
    if (intersects) inside = !inside;
  }
  return inside;
}

export function distancePointToSegment(
  point: ScreenPoint,
  a: ScreenPoint,
  b: ScreenPoint,
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) return distance(point, a);
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

export function clipSegmentToBounds(
  a: ScreenPoint,
  b: ScreenPoint,
  bounds: DrawingBounds,
): [ScreenPoint, ScreenPoint] | null {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const p = [-dx, dx, -dy, dy];
  const q = [a.x - bounds.left, bounds.right - a.x, a.y - bounds.top, bounds.bottom - a.y];
  for (let index = 0; index < 4; index += 1) {
    const pi = p[index]!;
    const qi = q[index]!;
    if (Math.abs(pi) < EPSILON) {
      if (qi < 0) return null;
      continue;
    }
    const ratio = qi / pi;
    if (pi < 0) {
      if (ratio > t1) return null;
      if (ratio > t0) t0 = ratio;
    } else {
      if (ratio < t0) return null;
      if (ratio < t1) t1 = ratio;
    }
  }
  return [
    { x: a.x + t0 * dx, y: a.y + t0 * dy },
    { x: a.x + t1 * dx, y: a.y + t1 * dy },
  ];
}

function provisionalGeometry(
  drawing: Drawing,
  paneId: string,
  anchors: readonly ScreenPoint[],
  clip: DrawingBounds,
  revision: number,
): DrawingGeometry {
  const primitives: DrawingPrimitive[] = [];
  if (anchors.length >= 2) {
    primitives.push({ kind: "polyline", points: [...anchors], closed: false, role: "stroke" });
  } else if (anchors[0]) {
    primitives.push({ kind: "ellipse", center: anchors[0], rx: 4, ry: 4, rotation: 0 });
  }
  const handles = anchors.map((point, index) => handle("anchor", index, point, "move"));
  const hitRegions = buildHitRegions(primitives, handles, null, null);
  return {
    drawingId: drawing.id,
    type: drawing.type,
    paneId,
    revision,
    visible: true,
    anchors,
    primitives,
    handles,
    bounds: geometryBounds(anchors, primitives, clip),
    clip,
    fill: null,
    text: null,
    stats: [],
    hitRegions,
  };
}

function emptyGeometry(
  drawing: Drawing,
  paneId: string,
  revision: number,
  clip: DrawingBounds,
  anchors: readonly ScreenPoint[],
): DrawingGeometry {
  return {
    drawingId: drawing.id,
    type: drawing.type,
    paneId,
    revision,
    visible: false,
    anchors,
    primitives: [],
    handles: [],
    bounds: NULL_BOUNDS,
    clip,
    fill: null,
    text: null,
    stats: [],
    hitRegions: [],
  };
}

function handle(
  role: DrawingHandleRole,
  index: number,
  point: ScreenPoint,
  cursor: DrawingCursor,
  hitRadius = DRAWING_HANDLE_RADIUS.mouse,
): DrawingHandle {
  return { id: `${role}-${index}`, role, index, point, cursor, hitRadius };
}

function distance(a: ScreenPoint, b: ScreenPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function rectFromPoints(a: ScreenPoint, b: ScreenPoint): DrawingRect {
  return {
    left: Math.min(a.x, b.x),
    right: Math.max(a.x, b.x),
    top: Math.min(a.y, b.y),
    bottom: Math.max(a.y, b.y),
  };
}

function rectPolygon(rect: DrawingRect): ScreenPoint[] {
  return [
    { x: rect.left, y: rect.top },
    { x: rect.right, y: rect.top },
    { x: rect.right, y: rect.bottom },
    { x: rect.left, y: rect.bottom },
  ];
}

function rectHandles(rect: DrawingRect): DrawingHandle[] {
  const midX = (rect.left + rect.right) / 2;
  const midY = (rect.top + rect.bottom) / 2;
  return [
    handle("corner-left-top", 0, { x: rect.left, y: rect.top }, "nwse-resize"),
    handle("corner-right-top", 1, { x: rect.right, y: rect.top }, "nesw-resize"),
    handle("corner-right-bottom", 2, { x: rect.right, y: rect.bottom }, "nwse-resize"),
    handle("corner-left-bottom", 3, { x: rect.left, y: rect.bottom }, "nesw-resize"),
    handle("edge-left", 4, { x: rect.left, y: midY }, "ew-resize"),
    handle("edge-right", 5, { x: rect.right, y: midY }, "ew-resize"),
    handle("edge-top", 6, { x: midX, y: rect.top }, "ns-resize"),
    handle("edge-bottom", 7, { x: midX, y: rect.bottom }, "ns-resize"),
  ];
}

function extendedTrendline(
  first: ScreenPoint,
  second: ScreenPoint,
  style: { extendLeft: boolean; extendRight: boolean },
  clip: DrawingBounds,
): ScreenPoint[] {
  if (!style.extendLeft && !style.extendRight) return [first, second];
  const dx = second.x - first.x;
  const dy = second.y - first.y;
  const length = Math.hypot(dx, dy) || 1;
  const reach = Math.max(clip.right - clip.left, clip.bottom - clip.top) * 4;
  return [
    style.extendLeft ? { x: first.x - (dx / length) * reach, y: first.y - (dy / length) * reach } : first,
    style.extendRight ? { x: second.x + (dx / length) * reach, y: second.y + (dy / length) * reach } : second,
  ];
}

function clipRay(
  origin: ScreenPoint,
  through: ScreenPoint,
  extendBackward: boolean,
  clip: DrawingBounds,
): [ScreenPoint, ScreenPoint] | null {
  const dx = through.x - origin.x;
  const dy = through.y - origin.y;
  const length = Math.hypot(dx, dy);
  if (length < EPSILON) return null;
  const reach = Math.max(clip.right - clip.left, clip.bottom - clip.top) * 4;
  const end = { x: origin.x + (dx / length) * reach, y: origin.y + (dy / length) * reach };
  if (!extendBackward) return clipSegment(origin, end, clip);
  const start = { x: origin.x - (dx / length) * reach, y: origin.y - (dy / length) * reach };
  return clipSegment(start, end, clip);
}

function clipSegment(a: ScreenPoint, b: ScreenPoint, clip: DrawingBounds): [ScreenPoint, ScreenPoint] | null {
  return clipSegmentToBounds(a, b, clip);
}

function buildChannel(
  drawing: Drawing,
  anchors: readonly ScreenPoint[],
  clip: DrawingBounds,
): { primitives: DrawingPrimitive[]; fill: ScreenPoint[] | null; handles: DrawingHandle[] } {
  const [a, b, c] = anchors;
  if (!a || !b || !c) return { primitives: [], fill: null, handles: [] };
  const base = channelBase(a, b, c);
  if (!base) return { primitives: [], fill: null, handles: [] };
  const { normal, offset } = base;
  const primitives: DrawingPrimitive[] = [];
  for (const level of DRAWING_CHANNEL_LEVELS) {
    const shift = offset * level;
    const first = { x: a.x + normal.x * shift, y: a.y + normal.y * shift };
    const second = { x: b.x + normal.x * shift, y: b.y + normal.y * shift };
    const role: DrawingLineRole =
      level === 0 ? "channel-base" : level === 0.5 ? "channel-median" : level === 1 ? "channel-far" : "channel-level";
    const clipped = clipSegment(first, second, clip);
    if (clipped) {
      primitives.push({
        kind: "line",
        role,
        a: clipped[0],
        b: clipped[1],
        level,
        dashed: level === 0.5,
      });
    }
  }
  const farA = { x: a.x + normal.x * offset, y: a.y + normal.y * offset };
  const farB = { x: b.x + normal.x * offset, y: b.y + normal.y * offset };
  const fill = [a, b, farB, farA];
  const handles = [
    handle("channel-base-start", 0, a, "move"),
    handle("channel-base-end", 1, b, "move"),
    handle("channel-far-start", 2, farA, "move"),
    handle("channel-far-end", 3, farB, "move"),
    handle("channel-base-midpoint", 4, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, "ns-resize"),
    handle("channel-far-midpoint", 5, { x: (farA.x + farB.x) / 2, y: (farA.y + farB.y) / 2 }, "ns-resize"),
  ];
  return { primitives, fill, handles };
}

function channelBase(
  a: ScreenPoint,
  b: ScreenPoint,
  c: ScreenPoint,
): { normal: ScreenPoint; offset: number } | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length < EPSILON) return null;
  const normal = { x: -dy / length, y: dx / length };
  const offset = (c.x - a.x) * normal.x + (c.y - a.y) * normal.y;
  return { normal, offset };
}

function buildEllipse(
  anchors: readonly ScreenPoint[],
): { primitive: DrawingPrimitive; fill: ScreenPoint[]; handles: DrawingHandle[] } | null {
  const [first, second, radius] = anchors;
  if (!first || !second || !radius) return null;
  const dx = second.x - first.x;
  const dy = second.y - first.y;
  const axisLength = Math.hypot(dx, dy);
  if (axisLength < EPSILON) return null;
  const normal = { x: -dy / axisLength, y: dx / axisLength };
  const semiMajor = axisLength / 2;
  const semiMinor = Math.max(
    EPSILON,
    Math.abs((radius.x - first.x) * normal.x + (radius.y - first.y) * normal.y),
  );
  const center = { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 };
  const rotation = Math.atan2(dy, dx);
  const opposite = {
    x: radius.x - normal.x * semiMinor * 2,
    y: radius.y - normal.y * semiMinor * 2,
  };
  const fill: ScreenPoint[] = [];
  for (let step = 0; step < 64; step += 1) {
    const angle = (step / 64) * Math.PI * 2;
    const localX = Math.cos(angle) * semiMajor;
    const localY = Math.sin(angle) * semiMinor;
    fill.push({
      x: center.x + localX * Math.cos(rotation) - localY * Math.sin(rotation),
      y: center.y + localX * Math.sin(rotation) + localY * Math.cos(rotation),
    });
  }
  return {
    primitive: { kind: "ellipse", center, rx: semiMajor, ry: semiMinor, rotation },
    fill,
    handles: [
      handle("axis-start", 0, first, "nwse-resize"),
      handle("axis-end", 1, second, "nwse-resize"),
      handle("radius", 2, radius, "crosshair"),
      handle("opposite-radius", 3, opposite, "crosshair"),
    ],
  };
}

function buildArc(
  anchors: readonly ScreenPoint[],
): { primitive: DrawingPrimitive; fill: ScreenPoint[] | null; handles: DrawingHandle[] } | null {
  const [first, second, bulge] = anchors;
  if (!first || !second || !bulge) return null;
  const circle = circumcircle(first, second, bulge);
  if (!circle) {
    return {
      primitive: { kind: "polyline", points: [first, second], closed: false, role: "stroke" },
      fill: null,
      handles: [
        handle("anchor", 0, first, "move"),
        handle("anchor", 1, second, "move"),
        handle("anchor", 2, bulge, "move"),
      ],
    };
  }
  const startAngle = Math.atan2(first.y - circle.center.y, first.x - circle.center.x);
  const endAngle = Math.atan2(second.y - circle.center.y, second.x - circle.center.x);
  const bulgeAngle = Math.atan2(bulge.y - circle.center.y, bulge.x - circle.center.x);
  const clockwise = !angleOnArc(bulgeAngle, startAngle, endAngle, false);
  const arcPoints = sampleArc(circle.center, circle.radius, startAngle, endAngle, clockwise, 32);
  const fill = arcPoints.length > 1 ? [...arcPoints, first, second] : null;
  return {
    primitive: {
      kind: "arc",
      center: circle.center,
      radius: circle.radius,
      startAngle,
      endAngle,
      clockwise,
    },
    fill,
    handles: [
      handle("anchor", 0, first, "move"),
      handle("anchor", 1, second, "move"),
      handle("anchor", 2, bulge, "move"),
    ],
  };
}

function circumcircle(
  a: ScreenPoint,
  b: ScreenPoint,
  c: ScreenPoint,
): { center: ScreenPoint; radius: number } | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < EPSILON) return null;
  const aSq = a.x * a.x + a.y * a.y;
  const bSq = b.x * b.x + b.y * b.y;
  const cSq = c.x * c.x + c.y * c.y;
  const center = {
    x: (aSq * (b.y - c.y) + bSq * (c.y - a.y) + cSq * (a.y - b.y)) / d,
    y: (aSq * (c.x - b.x) + bSq * (a.x - c.x) + cSq * (b.x - a.x)) / d,
  };
  return { center, radius: distance(center, a) };
}

function sampleArc(
  center: ScreenPoint,
  radius: number,
  startAngle: number,
  endAngle: number,
  clockwise: boolean,
  steps: number,
): ScreenPoint[] {
  const points: ScreenPoint[] = [];
  for (let step = 0; step <= steps; step += 1) {
    const angle = angleAt(startAngle, endAngle, clockwise, step / steps);
    points.push({ x: center.x + Math.cos(angle) * radius, y: center.y + Math.sin(angle) * radius });
  }
  return points;
}

function angleAt(start: number, end: number, clockwise: boolean, fraction: number): number {
  if (!clockwise) return start + positiveDelta(start, end) * fraction;
  return start - positiveDelta(end, start) * fraction;
}

function positiveDelta(from: number, to: number): number {
  return (to - from + Math.PI * 2) % (Math.PI * 2);
}

function angleOnArc(angle: number, start: number, end: number, clockwise: boolean): boolean {
  const sweep = clockwise ? positiveDelta(end, start) : positiveDelta(start, end);
  const fromStart = clockwise ? positiveDelta(angle, start) : positiveDelta(start, angle);
  return fromStart <= sweep + 1e-6;
}

function buildTextGeometry(
  drawing: Drawing,
  anchors: readonly ScreenPoint[],
  style: DrawingStyle,
  measureText?: (text: string, style: DrawingStyle) => { width: number; height: number },
): { primitives: DrawingPrimitive[]; text: DrawingTextBox; handles: DrawingHandle[] } | null {
  const first = anchors[0];
  if (!first) return null;
  const isCallout = drawing.type === "callout";
  const anchor = isCallout ? anchors[1] ?? first : first;
  const rawText = drawing.text ?? (isCallout ? "Note" : "Text");
  const lines = rawText.split("\n");
  const measured = measureText?.(rawText, style);
  const lineHeight = style.textSize + 3;
  const width = Math.max(
    44,
    measured?.width ?? Math.max(44, Math.max(...lines.map((line) => line.length)) * style.textSize * 0.62 + 16),
  );
  const height = Math.max(22, measured?.height ?? Math.max(lineHeight, lines.length * lineHeight + 8));
  const offsetX = isCallout ? 8 : 6;
  const offsetY = isCallout ? -8 : 0;
  const left =
    style.textAlign === "center"
      ? anchor.x - width / 2 + offsetX
      : style.textAlign === "right"
        ? anchor.x - width + offsetX
        : anchor.x + offsetX;
  const top = anchor.y + offsetY - height / 2;
  const rect = { left, top, right: left + width, bottom: top + height };
  const primitives: DrawingPrimitive[] = [];
  if (isCallout) {
    const tailEnd = closestPointOnRect(first, rect);
    primitives.push({ kind: "line", role: "tail", a: first, b: tailEnd });
    primitives.push({ kind: "box", rect, role: "bubble" });
  }
  primitives.push({ kind: "text", rect, lines, align: style.textAlign });
  return {
    primitives,
    text: { rect, lines, align: style.textAlign },
    handles: isCallout
      ? [handle("anchor", 0, first, "move"), handle("anchor", 1, anchor, "move")]
      : [],
  };
}

function closestPointOnRect(point: ScreenPoint, rect: DrawingRect): ScreenPoint {
  return {
    x: Math.max(rect.left, Math.min(rect.right, point.x)),
    y: Math.max(rect.top, Math.min(rect.bottom, point.y)),
  };
}

function buildHitRegions(
  primitives: readonly DrawingPrimitive[],
  handles: readonly DrawingHandle[],
  fill: readonly ScreenPoint[] | null,
  text: DrawingTextBox | null,
): DrawingHitRegion[] {
  const regions: DrawingHitRegion[] = [];
  handles.forEach((_, index) => regions.push({ target: "handle", handleIndex: index }));
  text && regions.push({ target: "text" });
  fill && regions.push({ target: "fill" });
  primitives.forEach((primitive, index) => {
    if (primitive.kind !== "text" && primitive.kind !== "arrow") {
      regions.push({ target: "stroke", primitiveIndex: index });
    }
  });
  return regions;
}

function hitPrimitive(
  primitive: DrawingPrimitive,
  point: ScreenPoint,
  tolerance: { line: number; curve: number; anchor: number },
  lineWidth: number,
): boolean {
  if (primitive.kind === "line") {
    return distancePointToSegment(point, primitive.a, primitive.b) <= tolerance.line + lineWidth / 2;
  }
  if (primitive.kind === "polyline") {
    const threshold = Math.max(tolerance.line, Math.ceil(lineWidth / 2));
    for (let index = 1; index < primitive.points.length; index += 1) {
      const a = primitive.points[index - 1];
      const b = primitive.points[index];
      if (a && b && distancePointToSegment(point, a, b) <= threshold) return true;
    }
    if (primitive.closed && primitive.points.length > 2) {
      const first = primitive.points[0];
      const last = primitive.points[primitive.points.length - 1];
      return !!first && !!last && distancePointToSegment(point, first, last) <= threshold;
    }
    return false;
  }
  if (primitive.kind === "box") {
    return distanceToRectEdges(point, primitive.rect) <= tolerance.line + lineWidth / 2;
  }
  if (primitive.kind === "ellipse") {
    return distanceToEllipse(point, primitive) <= tolerance.curve;
  }
  if (primitive.kind === "arc") {
    const radial = distance(point, primitive.center);
    if (Math.abs(radial - primitive.radius) > tolerance.curve) return false;
    const angle = Math.atan2(point.y - primitive.center.y, point.x - primitive.center.x);
    return angleOnArc(angle, primitive.startAngle, primitive.endAngle, primitive.clockwise);
  }
  return false;
}

function distanceToRectEdges(point: ScreenPoint, rect: DrawingRect): number {
  const left = distancePointToSegment(point, { x: rect.left, y: rect.top }, { x: rect.left, y: rect.bottom });
  const right = distancePointToSegment(point, { x: rect.right, y: rect.top }, { x: rect.right, y: rect.bottom });
  const top = distancePointToSegment(point, { x: rect.left, y: rect.top }, { x: rect.right, y: rect.top });
  const bottom = distancePointToSegment(point, { x: rect.left, y: rect.bottom }, { x: rect.right, y: rect.bottom });
  return Math.min(left, right, top, bottom);
}

function distanceToEllipse(
  point: ScreenPoint,
  ellipse: { center: ScreenPoint; rx: number; ry: number; rotation: number },
): number {
  const cos = Math.cos(-ellipse.rotation);
  const sin = Math.sin(-ellipse.rotation);
  const dx = point.x - ellipse.center.x;
  const dy = point.y - ellipse.center.y;
  const x = dx * cos - dy * sin;
  const y = dx * sin + dy * cos;
  const normalized = Math.hypot(x / Math.max(ellipse.rx, EPSILON), y / Math.max(ellipse.ry, EPSILON));
  return Math.abs(normalized - 1) * Math.min(ellipse.rx, ellipse.ry);
}

function buildStats(
  drawing: Drawing,
  anchors: readonly ScreenPoint[],
  style: DrawingStyle,
): DrawingStat[] {
  const stats: DrawingStat[] = anchors.map((point, index) => ({
    kind: "anchor",
    index,
    point,
    value: drawing.points[index]?.price ?? 0,
    label: String(drawing.points[index]?.price ?? ""),
  }));
  if (style.showMiddlePoint) {
    for (let index = 1; index < anchors.length; index += 1) {
      const a = anchors[index - 1];
      const b = anchors[index];
      if (!a || !b) continue;
      const priceA = drawing.points[index - 1]?.price ?? 0;
      const priceB = drawing.points[index]?.price ?? 0;
      stats.push({
        kind: "middle",
        index: index - 1,
        point: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        value: (priceA + priceB) / 2,
        label: String((priceA + priceB) / 2),
      });
    }
  }
  const prices = drawing.points.map((point) => point.price);
  if (style.showPriceRange && prices.length && anchors.length) {
    const last = anchors[anchors.length - 1]!;
    const low = Math.min(...prices);
    const high = Math.max(...prices);
    stats.push({
      kind: "range",
      index: anchors.length - 1,
      point: last,
      value: high - low,
      label: `${low}–${high}`,
    });
  }
  if (style.showPercentChange && prices.length >= 2 && anchors.length) {
    const last = anchors[anchors.length - 1]!;
    const start = prices[0] ?? 0;
    const end = prices[prices.length - 1] ?? start;
    const percent = start ? ((end - start) / start) * 100 : 0;
    stats.push({
      kind: "percent",
      index: anchors.length - 1,
      point: last,
      value: percent,
      label: `${percent >= 0 ? "+" : ""}${percent.toFixed(2)}%`,
    });
  }
  return stats;
}

function geometryBounds(
  anchors: readonly ScreenPoint[],
  primitives: readonly DrawingPrimitive[],
  clip: DrawingBounds,
): DrawingBounds {
  const points = [...anchors];
  for (const primitive of primitives) {
    points.push(...primitivePoints(primitive));
  }
  if (!points.length) return { ...clip };
  const raw = {
    left: Math.min(...points.map((point) => point.x)),
    right: Math.max(...points.map((point) => point.x)),
    top: Math.min(...points.map((point) => point.y)),
    bottom: Math.max(...points.map((point) => point.y)),
  };
  const left = Math.max(clip.left, raw.left);
  const right = Math.min(clip.right, raw.right);
  const top = Math.max(clip.top, raw.top);
  const bottom = Math.min(clip.bottom, raw.bottom);
  if (right < left || bottom < top) {
    return { left: clip.left, right: clip.left, top: clip.top, bottom: clip.top };
  }
  return { left, right, top, bottom };
}

function primitivePoints(primitive: DrawingPrimitive): ScreenPoint[] {
  switch (primitive.kind) {
    case "line":
      return [primitive.a, primitive.b];
    case "polyline":
      return [...primitive.points];
    case "box":
      return rectPolygon(primitive.rect);
    case "text":
      return rectPolygon(primitive.rect);
    case "ellipse": {
      const cos = Math.cos(primitive.rotation);
      const sin = Math.sin(primitive.rotation);
      const halfWidth = Math.hypot(primitive.rx * cos, primitive.ry * sin);
      const halfHeight = Math.hypot(primitive.rx * sin, primitive.ry * cos);
      return [
        { x: primitive.center.x - halfWidth, y: primitive.center.y - halfHeight },
        { x: primitive.center.x + halfWidth, y: primitive.center.y + halfHeight },
      ];
    }
    case "arc":
      return [
        { x: primitive.center.x - primitive.radius, y: primitive.center.y - primitive.radius },
        { x: primitive.center.x + primitive.radius, y: primitive.center.y + primitive.radius },
      ];
    case "arrow":
      return [primitive.tip];
    default:
      return [];
  }
}
