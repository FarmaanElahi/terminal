/** Anchored drawing primitives, hit testing, and a versioned document. */

import type {
  Command,
  Drawing,
  DrawingAnchor,
  DrawingBounds,
  DrawingDash,
  DrawingEndpoint,
  DrawingOwner,
  DrawingStyle,
  DrawingTextAlign,
  DrawingType,
  ScreenPoint,
  Timeframe,
} from "./types.js";
import { formatTimeframe, normalizeTimeframeList, timeframeEquals } from "./timeframe.js";

export type DrawingPatch = Partial<
  Pick<
    Drawing,
    | "points"
    | "color"
    | "width"
    | "style"
    | "text"
    | "locked"
    | "hidden"
    | "timeframes"
    | "paneId"
    | "zOrder"
    | "groupId"
    | "parentGroupId"
    | "owner"
    | "filled"
  >
>;

let drawingCounter = 0;

export interface DrawingToolDefinition {
  type: DrawingType;
  label: string;
  shortcut: string;
  /** Number of anchors required for a normal commit. */
  anchors: number;
  /** Polyline keeps accepting anchors until Enter/double-click. */
  variable?: boolean;
  /** Text and callout ask the shell for a label. */
  requiresText?: boolean;
}

/**
 * The Phase 3 core drawing set. Later waves can add definitions here without
 * changing the controller's click/drag state machine.
 */
export const DRAWING_TOOLS: readonly DrawingToolDefinition[] = [
  { type: "trendline", label: "Trend line", shortcut: "T", anchors: 2 },
  { type: "ray", label: "Ray", shortcut: "Y", anchors: 2 },
  { type: "hline", label: "Horizontal line", shortcut: "H", anchors: 1 },
  { type: "vline", label: "Vertical line", shortcut: "I", anchors: 1 },
  { type: "cross", label: "Cross", shortcut: "C", anchors: 1 },
  { type: "channel", label: "Parallel channel", shortcut: "P", anchors: 3 },
  { type: "rect", label: "Rectangle", shortcut: "R", anchors: 2 },
  { type: "ellipse", label: "Ellipse", shortcut: "O", anchors: 3 },
  { type: "triangle", label: "Triangle", shortcut: "G", anchors: 3 },
  { type: "arc", label: "Arc", shortcut: "A", anchors: 3 },
  { type: "polyline", label: "Polyline", shortcut: "L", anchors: 2, variable: true },
  { type: "arrow", label: "Arrow", shortcut: "W", anchors: 2 },
  { type: "text", label: "Text", shortcut: "X", anchors: 1, requiresText: true },
  { type: "callout", label: "Callout", shortcut: "Q", anchors: 2, requiresText: true },
];

export const DRAWING_TOOL_DEFS: Record<DrawingType, DrawingToolDefinition> = Object.fromEntries(
  DRAWING_TOOLS.map((tool) => [tool.type, tool]),
) as Record<DrawingType, DrawingToolDefinition>;

export function isDrawingType(value: unknown): value is DrawingType {
  return typeof value === "string" && value in DRAWING_TOOL_DEFS;
}

export function drawingTool(type: DrawingType): DrawingToolDefinition {
  return DRAWING_TOOL_DEFS[type];
}

export const DEFAULT_DRAWING_STYLE: DrawingStyle = {
  color: null,
  width: 1.5,
  dash: "solid",
  fillColor: null,
  fillOpacity: 0.1,
  textColor: null,
  textSize: 11,
  arrowSize: 8,
  bold: false,
  italic: false,
  textAlign: "left",
  textBackground: null,
  extendLeft: false,
  extendRight: false,
  endpointStart: "none",
  endpointEnd: "none",
  showMiddlePoint: false,
  showPriceLabels: false,
  showPriceRange: false,
  showPercentChange: false,
};

export interface DrawingCapabilities {
  /** The tool paints a line/leader/outline geometry. */
  line: boolean;
  /** A color control applies to the stroke or text-callout border. */
  strokeColor: boolean;
  /** Line width applies. */
  strokeWidth: boolean;
  /** Dashed/dotted line style applies. */
  dash: boolean;
  /** A closed region can be filled. */
  fill: boolean;
  /** Text appearance controls apply. */
  text: boolean;
  /** Arrowhead controls apply. */
  arrow: boolean;
  /** Extend-left/right controls apply. */
  extend: boolean;
  /** Start/end endpoint decorations apply. */
  endpoints: boolean;
  /** Price/percent/midpoint statistics apply. */
  stats: boolean;
}

const ALL_CAPABILITIES: DrawingCapabilities = {
  line: true,
  strokeColor: true,
  strokeWidth: true,
  dash: true,
  fill: false,
  text: false,
  arrow: false,
  extend: false,
  endpoints: false,
  stats: true,
};

/** Capability matrix shared by the toolbar, settings dialog, and renderer. */
export function drawingCapabilities(type: DrawingType): DrawingCapabilities {
  if (type === "text") {
    return {
      ...ALL_CAPABILITIES,
      line: false,
      strokeWidth: false,
      dash: false,
      text: true,
      stats: false,
    };
  }
  if (type === "callout") return { ...ALL_CAPABILITIES, text: true };
  if (type === "arrow") return { ...ALL_CAPABILITIES, arrow: true };
  if (type === "rect" || type === "ellipse" || type === "triangle" || type === "channel") {
    return { ...ALL_CAPABILITIES, fill: true };
  }
  if (type === "trendline" || type === "ray") {
    return { ...ALL_CAPABILITIES, extend: true, endpoints: true };
  }
  if (type === "hline" || type === "vline" || type === "cross") {
    return { ...ALL_CAPABILITIES, stats: false };
  }
  return { ...ALL_CAPABILITIES };
}

export type DrawingSettingsTab = "style" | "text" | "coordinates" | "visibility";

/** Tabs with at least one applicable control for this tool. */
export function drawingSettingsTabs(type: DrawingType): DrawingSettingsTab[] {
  const tabs: DrawingSettingsTab[] = ["style"];
  if (drawingCapabilities(type).text) tabs.push("text");
  tabs.push("coordinates", "visibility");
  return tabs;
}

export function effectiveDrawingStyle(drawing: Drawing): DrawingStyle {
  return {
    ...DEFAULT_DRAWING_STYLE,
    color: drawing.color,
    width: drawing.width,
    ...drawing.style,
  };
}

export function isDrawingVisibleForTimeframe(drawing: Drawing, timeframe: Timeframe): boolean {
  return (
    !drawing.timeframes ||
    drawing.timeframes.length === 0 ||
    drawing.timeframes.some((value) => timeframeEquals(value, timeframe))
  );
}

export function copyDrawing(drawing: Drawing): Drawing {
  return {
    ...drawing,
    style: drawing.style ? { ...drawing.style } : undefined,
    points: drawing.points.map((point) => ({
      t: point.t,
      price: point.price,
      ...(point.paneId !== undefined ? { paneId: point.paneId } : {}),
    })),
    ...(drawing.timeframes ? { timeframes: [...drawing.timeframes] } : {}),
  };
}

function samePoints(a: readonly DrawingAnchor[], b: readonly DrawingAnchor[]): boolean {
  return (
    a.length === b.length &&
    a.every((point, index) => {
      const other = b[index];
      return !!other && point.t === other.t && point.price === other.price && point.paneId === other.paneId;
    })
  );
}

export function drawingsEqual(a: Drawing, b: Drawing): boolean {
  return (
    a.id === b.id &&
    a.type === b.type &&
    a.color === b.color &&
    a.width === b.width &&
    a.text === b.text &&
    !!a.locked === !!b.locked &&
    !!a.hidden === !!b.hidden &&
    a.paneId === b.paneId &&
    a.zOrder === b.zOrder &&
    a.groupId === b.groupId &&
    a.parentGroupId === b.parentGroupId &&
    a.owner === b.owner &&
    !!a.filled === !!b.filled &&
    samePoints(a.points, b.points) &&
    JSON.stringify(effectiveDrawingStyle(a)) === JSON.stringify(effectiveDrawingStyle(b)) &&
    JSON.stringify((a.timeframes ?? []).map(formatTimeframe)) ===
      JSON.stringify((b.timeframes ?? []).map(formatTimeframe))
  );
}

/** Merge a patch into a copy of the drawing without touching the original. */
export function mergeDrawingPatch(drawing: Drawing, patch: DrawingPatch): Drawing {
  const next = copyDrawing(drawing);
  if (patch.points !== undefined) {
    next.points = patch.points.map((point) => ({
      t: point.t,
      price: point.price,
      ...(point.paneId !== undefined ? { paneId: point.paneId } : {}),
    }));
  }
  if (patch.color !== undefined) next.color = patch.color;
  if (patch.width !== undefined) next.width = patch.width;
  if (patch.text !== undefined) next.text = patch.text;
  if (patch.locked !== undefined) next.locked = patch.locked;
  if (patch.hidden !== undefined) next.hidden = patch.hidden;
  if (patch.timeframes !== undefined) next.timeframes = [...patch.timeframes];
  if (patch.paneId !== undefined) next.paneId = patch.paneId;
  if (patch.zOrder !== undefined) next.zOrder = patch.zOrder;
  if (patch.groupId !== undefined) next.groupId = patch.groupId;
  if (patch.parentGroupId !== undefined) next.parentGroupId = patch.parentGroupId;
  if (patch.owner !== undefined) next.owner = patch.owner;
  if (patch.filled !== undefined) next.filled = patch.filled;
  if (patch.style) {
    const style: Partial<DrawingStyle> = { ...(next.style ?? {}) };
    for (const [key, value] of Object.entries(patch.style)) {
      if (value !== undefined) (style as Record<string, unknown>)[key] = value;
    }
    next.style = style;
  }
  return next;
}

/**
 * Coalesces live preview patches into a single before/after pair so the shell
 * can commit one undo command per editing gesture.
 */
export class DrawingEditSession {
  private readonly original: Drawing;
  private working: Drawing;

  constructor(drawing: Drawing) {
    this.original = copyDrawing(drawing);
    this.working = copyDrawing(drawing);
  }

  get before(): Drawing {
    return copyDrawing(this.original);
  }

  get current(): Drawing {
    return copyDrawing(this.working);
  }

  get changed(): boolean {
    return !drawingsEqual(this.original, this.working);
  }

  apply(patch: DrawingPatch): Drawing {
    this.working = mergeDrawingPatch(this.working, patch);
    return this.current;
  }

  cancel(): Drawing {
    this.working = copyDrawing(this.original);
    return this.current;
  }

  commit(): { before: Drawing; after: Drawing } | null {
    if (!this.changed) return null;
    return { before: this.before, after: this.current };
  }
}

/** Move a drawing one slot in paint/hit order without mutating the input. */
export function reorderDrawing(drawings: readonly Drawing[], id: string, delta: -1 | 1): Drawing[] {
  const next = [...drawings];
  const index = next.findIndex((drawing) => drawing.id === id);
  if (index < 0) return next;
  const target = Math.max(0, Math.min(next.length - 1, index + delta));
  if (target === index) return next;
  const [drawing] = next.splice(index, 1);
  if (drawing) next.splice(target, 0, drawing);
  return next;
}

/** `datetime-local` value in UTC, suitable for the coordinates editor. */
export function drawingTimeInputValue(t: number): string {
  return new Date(t).toISOString().slice(0, 16);
}

/** Parse a `datetime-local` value as UTC. Returns null for incomplete input. */
export function parseDrawingTimeInput(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)) return null;
  const time = Date.parse(`${value.length === 16 ? `${value}:00` : value}Z`);
  return Number.isFinite(time) ? time : null;
}

export function createDrawing(
  type: DrawingType,
  points: readonly DrawingAnchor[],
  options: {
    color?: string | null;
    width?: number;
    text?: string;
    locked?: boolean;
    style?: Partial<DrawingStyle>;
    timeframes?: Timeframe[];
    paneId?: string;
    zOrder?: number;
    groupId?: string;
    parentGroupId?: string;
    owner?: DrawingOwner;
    filled?: boolean;
  } = {},
): Drawing {
  drawingCounter += 1;
  return {
    id: `drawing-${Date.now().toString(36)}-${drawingCounter}`,
    type,
    points: points.map((point) => ({
      t: point.t,
      price: point.price,
      ...(point.paneId !== undefined ? { paneId: point.paneId } : {}),
    })),
    color: options.color ?? null,
    width: options.width ?? 1.5,
    ...(options.style ? { style: { ...options.style } } : {}),
    ...(options.text !== undefined ? { text: options.text } : {}),
    ...(options.locked ? { locked: true } : {}),
    ...(options.timeframes ? { timeframes: [...options.timeframes] } : {}),
    ...(options.paneId !== undefined ? { paneId: options.paneId } : {}),
    ...(options.zOrder !== undefined ? { zOrder: options.zOrder } : {}),
    ...(options.groupId !== undefined ? { groupId: options.groupId } : {}),
    ...(options.parentGroupId !== undefined ? { parentGroupId: options.parentGroupId } : {}),
    ...(options.owner !== undefined ? { owner: options.owner } : {}),
    ...(options.filled !== undefined ? { filled: options.filled } : {}),
  };
}

export function screenPoints(
  drawing: Drawing,
  timeScale: { xForIndex(index: number): number },
  priceScale: { toY(price: number): number },
  indexForTime: (ts: number) => number,
): ScreenPoint[] {
  return drawing.points.map((point) => {
    const index = indexForTime(point.t);
    return {
      x: timeScale.xForIndex(index),
      y: priceScale.toY(point.price),
    };
  });
}

export function distanceToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lengthSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function distanceToRay(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, ((px - x1) * dx + (py - y1) * dy) / lengthSq);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function pointsDistance(points: readonly ScreenPoint[], x: number, y: number, closed = false): number {
  let best = Infinity;
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1];
    const b = points[index];
    if (!a || !b) continue;
    best = Math.min(best, distanceToSegment(x, y, a.x, a.y, b.x, b.y));
  }
  if (closed && points.length > 2) {
    const first = points[0];
    const last = points[points.length - 1];
    if (first && last) best = Math.min(best, distanceToSegment(x, y, first.x, first.y, last.x, last.y));
  }
  return best;
}

function insideRect(points: readonly ScreenPoint[], x: number, y: number, tolerance: number): boolean {
  const [a, b] = points;
  if (!a || !b) return false;
  const left = Math.min(a.x, b.x);
  const right = Math.max(a.x, b.x);
  const top = Math.min(a.y, b.y);
  const bottom = Math.max(a.y, b.y);
  return x >= left - tolerance && x <= right + tolerance && y >= top - tolerance && y <= bottom + tolerance;
}

function insideTriangle(points: readonly ScreenPoint[], x: number, y: number): boolean {
  const [a, b, c] = points;
  if (!a || !b || !c) return false;
  const sign = (p1: ScreenPoint, p2: ScreenPoint, p3: ScreenPoint): number =>
    (p1.x - p3.x) * (p2.y - p3.y) - (p2.x - p3.x) * (p1.y - p3.y);
  const d1 = sign({ x, y }, a, b);
  const d2 = sign({ x, y }, b, c);
  const d3 = sign({ x, y }, c, a);
  const hasNegative = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPositive = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNegative && hasPositive);
}

function arcSamples(points: readonly ScreenPoint[]): ScreenPoint[] {
  const [start, end, control] = points;
  if (!start || !end || !control) return points.slice(0, 2);
  const samples: ScreenPoint[] = [];
  for (let step = 0; step <= 24; step += 1) {
    const t = step / 24;
    const one = 1 - t;
    samples.push({
      x: one * one * start.x + 2 * one * t * control.x + t * t * end.x,
      y: one * one * start.y + 2 * one * t * control.y + t * t * end.y,
    });
  }
  return samples;
}

function offsetParallelLine(points: readonly ScreenPoint[]): [ScreenPoint, ScreenPoint] | null {
  const [a, b, c] = points;
  if (!a || !b || !c) return null;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length < 1e-6) return null;
  const nx = -dy / length;
  const ny = dx / length;
  const offset = (c.x - a.x) * nx + (c.y - a.y) * ny;
  return [
    { x: a.x + nx * offset, y: a.y + ny * offset },
    { x: b.x + nx * offset, y: b.y + ny * offset },
  ];
}

export function hitTest(
  drawing: Drawing,
  points: readonly ScreenPoint[],
  x: number,
  y: number,
  tolerance = 6,
  measuredTextWidth?: number,
): boolean {
  const first = points[0];
  if (!first) return false;
  if (drawing.type === "hline") return Math.abs(y - first.y) <= tolerance;
  if (drawing.type === "vline") return Math.abs(x - first.x) <= tolerance;
  if (drawing.type === "cross") {
    return Math.abs(y - first.y) <= tolerance || Math.abs(x - first.x) <= tolerance;
  }
  if (drawing.type === "trendline") {
    const second = points[1];
    if (!second) return Math.hypot(x - first.x, y - first.y) <= tolerance;
    const style = effectiveDrawingStyle(drawing);
    if (style.extendLeft || style.extendRight) {
      const dx = second.x - first.x;
      const dy = second.y - first.y;
      const length = Math.hypot(dx, dy) || 1;
      const reach = 1e6;
      const startX = style.extendLeft ? first.x - (dx / length) * reach : first.x;
      const startY = style.extendLeft ? first.y - (dy / length) * reach : first.y;
      const endX = style.extendRight ? second.x + (dx / length) * reach : second.x;
      const endY = style.extendRight ? second.y + (dy / length) * reach : second.y;
      return distanceToSegment(x, y, startX, startY, endX, endY) <= tolerance;
    }
    return distanceToSegment(x, y, first.x, first.y, second.x, second.y) <= tolerance;
  }
  if (drawing.type === "ray") {
    const second = points[1];
    if (!second) return Math.hypot(x - first.x, y - first.y) <= tolerance;
    const style = effectiveDrawingStyle(drawing);
    if (style.extendLeft) {
      const dx = second.x - first.x;
      const dy = second.y - first.y;
      const length = Math.hypot(dx, dy) || 1;
      return distanceToSegment(x, y, first.x - (dx / length) * 1e6, first.y - (dy / length) * 1e6, second.x, second.y) <= tolerance;
    }
    return distanceToRay(x, y, first.x, first.y, second.x, second.y) <= tolerance;
  }
  if (drawing.type === "channel") {
    const parallel = offsetParallelLine(points);
    if (!parallel) return false;
    return (
      pointsDistance(points.slice(0, 2), x, y) <= tolerance ||
      distanceToSegment(x, y, parallel[0].x, parallel[0].y, parallel[1].x, parallel[1].y) <= tolerance
    );
  }
  if (drawing.type === "rect") return insideRect(points, x, y, tolerance);
  if (drawing.type === "ellipse") {
    const second = points[1];
    if (!second) return false;
    const cx = (first.x + second.x) / 2;
    const cy = (first.y + second.y) / 2;
    const rx = Math.max(1, Math.abs(second.x - first.x) / 2);
    const ry = Math.max(1, Math.abs(second.y - first.y) / 2);
    const normalized = Math.hypot((x - cx) / rx, (y - cy) / ry);
    return Math.abs(normalized - 1) * Math.min(rx, ry) <= tolerance || normalized < 1;
  }
  if (drawing.type === "triangle") {
    return insideTriangle(points, x, y) || pointsDistance(points, x, y, true) <= tolerance;
  }
  if (drawing.type === "arc") {
    return pointsDistance(arcSamples(points), x, y) <= tolerance;
  }
  if (drawing.type === "polyline") return pointsDistance(points, x, y) <= tolerance;
  if (drawing.type === "arrow") {
    const second = points[1];
    const bounds = drawingBounds(points);
    if (second && Math.hypot(x - second.x, y - second.y) <= tolerance * 2) return true;
    return !!bounds && distanceToSegment(x, y, first.x, first.y, points[1]?.x ?? first.x, points[1]?.y ?? first.y) <= tolerance;
  }
  if (drawing.type === "text" || drawing.type === "callout") {
    const bounds = drawingBounds(points);
    if (!bounds) return false;
    const style = effectiveDrawingStyle(drawing);
    const width = Math.max(
      44,
      measuredTextWidth ?? Math.max(44, (drawing.text?.length ?? 4) * style.textSize * 0.62 + 16),
    );
    const height = Math.max(22, style.textSize + 11);
    const last = points[points.length - 1] ?? first;
    const anchor = drawing.type === "callout" ? last : first;
    const offsetX = drawing.type === "callout" ? 8 : 6;
    const offsetY = drawing.type === "callout" ? -8 : 0;
    const left =
      style.textAlign === "center" ? anchor.x - width / 2 + offsetX :
        style.textAlign === "right" ? anchor.x - width + offsetX :
          anchor.x + offsetX;
    const top = anchor.y + offsetY - height / 2;
    return x >= left - tolerance && x <= left + width + tolerance &&
      y >= top - tolerance && y <= top + height + tolerance;
  }
  return drawingBounds(points) !== null && pointsDistance(points, x, y, true) <= tolerance;
}

export function drawingBounds(points: readonly ScreenPoint[]): DrawingBounds | null {
  if (!points.length) return null;
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
}

/**
 * T08a keeps the existing v2 wire version. v1/v2 records whose arc/ellipse has
 * two points are upgraded to the 3-point geometry on parse; the document
 * version is not bumped, so existing readers/writers remain compatible.
 */
export const DRAWING_DOCUMENT_VERSION = 2 as const;

export interface DrawingDocument {
  version: typeof DRAWING_DOCUMENT_VERSION;
  byKey: Record<string, Drawing[]>;
}

const DASHES = new Set<DrawingDash>(["solid", "dashed", "dotted"]);
const ALIGNS = new Set<DrawingTextAlign>(["left", "center", "right"]);
const ENDPOINTS = new Set<DrawingEndpoint>(["none", "arrow", "circle", "square"]);

/** Serialize all per-symbol/timeframe drawing buckets into a versioned document. */
export function serializeDrawingDocument(byKey: ReadonlyMap<string, Drawing[]>): string {
  const document: DrawingDocument = { version: DRAWING_DOCUMENT_VERSION, byKey: {} };
  for (const [key, drawings] of byKey) {
    document.byKey[key] = drawings.map((drawing) => ({
      id: drawing.id,
      type: drawing.type,
      points: drawing.points.map((point) => ({
        t: point.t,
        price: point.price,
        ...(point.paneId !== undefined ? { paneId: point.paneId } : {}),
      })),
      color: drawing.color,
      width: drawing.width,
      ...(drawing.style ? { style: { ...drawing.style } } : {}),
      ...(drawing.text !== undefined ? { text: drawing.text } : {}),
      ...(drawing.locked ? { locked: true } : {}),
      ...(drawing.hidden ? { hidden: true } : {}),
      ...(drawing.timeframes ? { timeframes: drawing.timeframes.map(formatTimeframe) } : {}),
      ...(drawing.paneId !== undefined ? { paneId: drawing.paneId } : {}),
      ...(drawing.zOrder !== undefined ? { zOrder: drawing.zOrder } : {}),
      ...(drawing.groupId !== undefined ? { groupId: drawing.groupId } : {}),
      ...(drawing.parentGroupId !== undefined ? { parentGroupId: drawing.parentGroupId } : {}),
      ...(drawing.owner !== undefined ? { owner: drawing.owner } : {}),
      ...(drawing.filled !== undefined ? { filled: drawing.filled } : {}),
    }));
  }
  return JSON.stringify(document);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function finiteNumber(value: unknown, min: number, max: number): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : undefined;
}

function parseStyle(value: unknown): Partial<DrawingStyle> | undefined {
  if (!isRecord(value)) return undefined;
  const style: Partial<DrawingStyle> = {};
  const width = finiteNumber(value.width, 0.5, 12);
  const fillOpacity = finiteNumber(value.fillOpacity, 0, 1);
  const textSize = finiteNumber(value.textSize, 6, 72);
  const arrowSize = finiteNumber(value.arrowSize, 4, 40);
  if (typeof value.color === "string" || value.color === null) style.color = value.color;
  if (width !== undefined) style.width = width;
  if (typeof value.dash === "string" && DASHES.has(value.dash as DrawingDash)) style.dash = value.dash as DrawingDash;
  if (typeof value.fillColor === "string" || value.fillColor === null) style.fillColor = value.fillColor;
  if (fillOpacity !== undefined) style.fillOpacity = fillOpacity;
  if (typeof value.textColor === "string" || value.textColor === null) style.textColor = value.textColor;
  if (textSize !== undefined) style.textSize = textSize;
  if (arrowSize !== undefined) style.arrowSize = arrowSize;
  if (typeof value.bold === "boolean") style.bold = value.bold;
  if (typeof value.italic === "boolean") style.italic = value.italic;
  if (typeof value.textAlign === "string" && ALIGNS.has(value.textAlign as DrawingTextAlign)) {
    style.textAlign = value.textAlign as DrawingTextAlign;
  }
  if (typeof value.textBackground === "string" || value.textBackground === null) {
    style.textBackground = value.textBackground;
  }
  if (typeof value.extendLeft === "boolean") style.extendLeft = value.extendLeft;
  if (typeof value.extendRight === "boolean") style.extendRight = value.extendRight;
  if (typeof value.endpointStart === "string" && ENDPOINTS.has(value.endpointStart as DrawingEndpoint)) {
    style.endpointStart = value.endpointStart as DrawingEndpoint;
  }
  if (typeof value.endpointEnd === "string" && ENDPOINTS.has(value.endpointEnd as DrawingEndpoint)) {
    style.endpointEnd = value.endpointEnd as DrawingEndpoint;
  }
  if (typeof value.showMiddlePoint === "boolean") style.showMiddlePoint = value.showMiddlePoint;
  if (typeof value.showPriceLabels === "boolean") style.showPriceLabels = value.showPriceLabels;
  if (typeof value.showPriceRange === "boolean") style.showPriceRange = value.showPriceRange;
  if (typeof value.showPercentChange === "boolean") style.showPercentChange = value.showPercentChange;
  return Object.keys(style).length ? style : undefined;
}

function copyAnchor(point: DrawingAnchor, overrides: Partial<DrawingAnchor> = {}): DrawingAnchor {
  return {
    t: point.t,
    price: point.price,
    ...(point.paneId !== undefined ? { paneId: point.paneId } : {}),
    ...overrides,
  };
}

/**
 * Legacy ellipse/arc records stored a 2-point representation. The current
 * geometry is 3-point (ellipse: axis + radius; arc: chord + bulge). Upgrades are
 * explicit and deterministic; they preserve the two legacy anchors and add a
 * third point. This is a best-effort migration, not a promise of pixel parity
 * with the old bounding-box/quadratic rendering.
 */
export function migrateLegacyDrawingPoints(
  type: DrawingType,
  points: readonly DrawingAnchor[],
  documentVersion: number,
): DrawingAnchor[] {
  if (documentVersion > 2 || points.length !== 2 || (type !== "ellipse" && type !== "arc")) {
    return points.map((point) => copyAnchor(point));
  }
  const first = points[0];
  const second = points[1];
  if (!first || !second) return points.map((point) => copyAnchor(point));
  const paneId = first.paneId ?? second.paneId;

  if (type === "ellipse") {
    // Legacy 2-point ellipses were axis-aligned bounding boxes. Use the first
    // point and the adjacent bbox corner as the new axis/radius pair.
    const candidates: DrawingAnchor[] = [
      { t: first.t, price: second.price },
      { t: second.t, price: first.price },
      { t: first.t + 1, price: first.price },
    ];
    const third = candidates.find(
      (candidate) =>
        candidate.t !== first.t &&
        candidate.price !== first.price &&
        candidate.t !== second.t &&
        candidate.price !== second.price,
    ) ?? { t: first.t + 1, price: first.price + 1 };
    return [
      copyAnchor(first),
      copyAnchor(second),
      copyAnchor(third, paneId !== undefined ? { paneId } : {}),
    ];
  }

  // Legacy 2-point arcs were quadratic/line-like. Synthesize a bulge above the
  // chord midpoint using 10% of the price span (or a small absolute offset).
  const mid = { t: (first.t + second.t) / 2, price: (first.price + second.price) / 2 };
  const span = Math.abs(second.price - first.price);
  const bulge = span > 0 ? span * 0.1 : Math.max(Math.abs(first.price) * 0.01, 1);
  return [
    copyAnchor(first),
    copyAnchor(second),
    copyAnchor({ t: mid.t, price: mid.price + bulge }, paneId !== undefined ? { paneId } : {}),
  ];
}

function parseDrawing(value: unknown, documentVersion: number = DRAWING_DOCUMENT_VERSION): Drawing | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || !isDrawingType(value.type)) return null;
  if (!Array.isArray(value.points)) return null;
  const points: DrawingAnchor[] = [];
  for (const point of value.points) {
    if (!isRecord(point) || typeof point.t !== "number" || typeof point.price !== "number") return null;
    if (!Number.isFinite(point.t) || !Number.isFinite(point.price)) return null;
    points.push({
      t: point.t,
      price: point.price,
      ...(typeof point.paneId === "string" ? { paneId: point.paneId } : {}),
    });
  }
  if (!points.length) return null;
  const migratedPoints = migrateLegacyDrawingPoints(value.type, points, documentVersion);
  const style = parseStyle(value.style);
  const timeframes = normalizeTimeframeList(
    Array.isArray(value.timeframes) ? value.timeframes : [],
  );
  return {
    id: value.id,
    type: value.type,
    points: migratedPoints,
    color: typeof value.color === "string" ? value.color : null,
    width: typeof value.width === "number" && value.width > 0 ? finiteNumber(value.width, 0.5, 12) ?? 1.5 : 1.5,
    ...(style ? { style } : {}),
    ...(typeof value.text === "string" ? { text: value.text } : {}),
    ...(value.locked === true ? { locked: true } : {}),
    ...(value.hidden === true ? { hidden: true } : {}),
    ...(timeframes.length ? { timeframes } : {}),
    ...(typeof value.paneId === "string" ? { paneId: value.paneId } : {}),
    ...(typeof value.zOrder === "number" && Number.isFinite(value.zOrder) ? { zOrder: value.zOrder } : {}),
    ...(typeof value.groupId === "string" ? { groupId: value.groupId } : {}),
    ...(typeof value.parentGroupId === "string" ? { parentGroupId: value.parentGroupId } : {}),
    ...(value.owner === "user" || value.owner === "indicator" || value.owner === "study" ? { owner: value.owner } : {}),
    ...(value.filled === true ? { filled: true } : {}),
  };
}

/**
 * Parse and validate a v1/v2 drawing document. Legacy 2-point arc/ellipse
 * records are upgraded to 3 points; unknown entries are ignored.
 */
export function parseDrawingDocument(raw: string | null): DrawingDocument | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || (parsed.version !== 1 && parsed.version !== DRAWING_DOCUMENT_VERSION) || !isRecord(parsed.byKey)) {
      return null;
    }
    const byKey: Record<string, Drawing[]> = {};
    for (const [key, value] of Object.entries(parsed.byKey)) {
      if (!Array.isArray(value)) continue;
      const drawings = value
        .map((drawing) => parseDrawing(drawing, parsed.version as number))
        .filter((drawing): drawing is Drawing => drawing !== null);
      if (drawings.length) byKey[key] = drawings;
    }
    return { version: DRAWING_DOCUMENT_VERSION, byKey };
  } catch {
    return null;
  }
}

/** Undo/redo over reversible command objects. */
export class CommandStack {
  private undoStack: Command[] = [];
  private redoStack: Command[] = [];
  private readonly onChange: ((stack: CommandStack) => void) | null;

  constructor(onChange: ((stack: CommandStack) => void) | null = null) {
    this.onChange = onChange;
  }

  run(command: Command): void {
    command.do();
    this.undoStack.push(command);
    this.redoStack = [];
    this.notify();
  }

  undo(): boolean {
    const command = this.undoStack.pop();
    if (!command) return false;
    command.undo();
    this.redoStack.push(command);
    this.notify();
    return true;
  }

  redo(): boolean {
    const command = this.redoStack.pop();
    if (!command) return false;
    command.do();
    this.undoStack.push(command);
    this.notify();
    return true;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.notify();
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  notify(): void {
    if (this.onChange) this.onChange(this);
  }
}
