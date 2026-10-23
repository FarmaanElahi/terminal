/** Anchored drawing primitives, hit testing, and a versioned document. */

import type {
  Command,
  Drawing,
  DrawingAnchor,
  DrawingBounds,
  DrawingStyle,
  DrawingType,
  ScreenPoint,
} from "./types.js";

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
  { type: "ellipse", label: "Ellipse", shortcut: "O", anchors: 2 },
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
};

export function effectiveDrawingStyle(drawing: Drawing): DrawingStyle {
  return {
    ...DEFAULT_DRAWING_STYLE,
    color: drawing.color,
    width: drawing.width,
    ...drawing.style,
  };
}

export function createDrawing(
  type: DrawingType,
  points: readonly DrawingAnchor[],
  options: { color?: string | null; width?: number; text?: string; locked?: boolean; style?: Partial<DrawingStyle> } = {},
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
    return distanceToSegment(x, y, first.x, first.y, second.x, second.y) <= tolerance;
  }
  if (drawing.type === "ray") {
    const second = points[1];
    if (!second) return Math.hypot(x - first.x, y - first.y) <= tolerance;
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
    const width = Math.max(54, (drawing.text?.length ?? 4) * 7 + 16);
    const height = 22;
    const last = points[points.length - 1] ?? first;
    const left = drawing.type === "callout" ? last.x + 8 : bounds.left;
    const top = (drawing.type === "callout" ? last.y - height - 8 : bounds.top) - tolerance;
    return x >= left - tolerance && x <= left + width + tolerance && y >= top && y <= top + height + tolerance;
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

export interface DrawingDocument {
  version: 1;
  byKey: Record<string, Drawing[]>;
}

/** Serialize all per-symbol/timeframe drawing buckets into a versioned document. */
export function serializeDrawingDocument(byKey: ReadonlyMap<string, Drawing[]>): string {
  const document: DrawingDocument = { version: 1, byKey: {} };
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
    }));
  }
  return JSON.stringify(document);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseStyle(value: unknown): Partial<DrawingStyle> | undefined {
  if (!isRecord(value)) return undefined;
  const style: Partial<DrawingStyle> = {};
  if (typeof value.color === "string" || value.color === null) style.color = value.color;
  if (typeof value.width === "number" && value.width > 0) style.width = value.width;
  if (value.dash === "solid" || value.dash === "dashed" || value.dash === "dotted") style.dash = value.dash;
  if (typeof value.fillColor === "string" || value.fillColor === null) style.fillColor = value.fillColor;
  if (typeof value.fillOpacity === "number") style.fillOpacity = Math.max(0, Math.min(1, value.fillOpacity));
  if (typeof value.textColor === "string" || value.textColor === null) style.textColor = value.textColor;
  if (typeof value.textSize === "number" && value.textSize > 0) style.textSize = value.textSize;
  if (typeof value.arrowSize === "number" && value.arrowSize > 0) style.arrowSize = value.arrowSize;
  return Object.keys(style).length ? style : undefined;
}

function parseDrawing(value: unknown): Drawing | null {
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
  return {
    id: value.id,
    type: value.type,
    points,
    color: typeof value.color === "string" ? value.color : null,
    width: typeof value.width === "number" && value.width > 0 ? value.width : 1.5,
    ...(parseStyle(value.style) ? { style: parseStyle(value.style) } : {}),
    ...(typeof value.text === "string" ? { text: value.text } : {}),
    ...(value.locked === true ? { locked: true } : {}),
    ...(value.hidden === true ? { hidden: true } : {}),
  };
}

/** Parse and validate a drawing document. Unknown entries are ignored. */
export function parseDrawingDocument(raw: string | null): DrawingDocument | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== 1 || !isRecord(parsed.byKey)) return null;
    const byKey: Record<string, Drawing[]> = {};
    for (const [key, value] of Object.entries(parsed.byKey)) {
      if (!Array.isArray(value)) continue;
      const drawings = value.map(parseDrawing).filter((drawing): drawing is Drawing => drawing !== null);
      if (drawings.length) byKey[key] = drawings;
    }
    return { version: 1, byKey };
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
