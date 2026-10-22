/** Anchored drawing primitives + hit testing. Points live in (time, price) space. */

import type {
  Command,
  Drawing,
  DrawingAnchor,
  DrawingBounds,
  DrawingType,
  ScreenPoint,
} from "./types.js";

let drawingCounter = 0;

export function createDrawing(
  type: DrawingType,
  points: readonly DrawingAnchor[],
  options: { color?: string | null; width?: number } = {},
): Drawing {
  drawingCounter += 1;
  return {
    id: `drawing-${drawingCounter}`,
    type,
    points: points.map((point) => ({ t: point.t, price: point.price })),
    color: options.color ?? null,
    width: options.width ?? 1.5,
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
  if (drawing.type === "trendline") {
    const second = points[1];
    if (!second) return Math.hypot(x - first.x, y - first.y) <= tolerance;
    return distanceToSegment(x, y, first.x, first.y, second.x, second.y) <= tolerance;
  }
  if (drawing.type === "rect") {
    const second = points[1];
    if (!second) return false;
    const left = Math.min(first.x, second.x);
    const right = Math.max(first.x, second.x);
    const top = Math.min(first.y, second.y);
    const bottom = Math.max(first.y, second.y);
    return x >= left - tolerance && x <= right + tolerance && y >= top - tolerance && y <= bottom + tolerance;
  }
  return false;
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
