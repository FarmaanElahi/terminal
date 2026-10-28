import type { DrawingPoint, DrawingRect } from "./geometry.js";

/** Pure hit-test geometry. No DOM, canvas, or renderer types. */

export function distanceToSegment(
  point: DrawingPoint,
  a: DrawingPoint,
  b: DrawingPoint,
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) return Math.hypot(point.x - a.x, point.y - a.y);
  const t = Math.max(
    0,
    Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq),
  );
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

export function pointInRect(point: DrawingPoint, rect: DrawingRect): boolean {
  return (
    point.x >= rect.left &&
    point.x <= rect.right &&
    point.y >= rect.top &&
    point.y <= rect.bottom
  );
}

export function pointInPolygon(
  point: DrawingPoint,
  points: readonly DrawingPoint[],
): boolean {
  let inside = false;
  for (
    let index = 0, previous = points.length - 1;
    index < points.length;
    previous = index, index += 1
  ) {
    const a = points[index];
    const b = points[previous];
    if (!a || !b) continue;
    if (
      (a.y > point.y) !== (b.y > point.y) &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y || 1e-9) + a.x
    ) {
      inside = !inside;
    }
  }
  return inside;
}

export function angleWithin(angle: number, start: number, end: number): boolean {
  const normalize = (value: number): number => {
    let result = value;
    while (result < 0) result += Math.PI * 2;
    while (result >= Math.PI * 2) result -= Math.PI * 2;
    return result;
  };
  const a = normalize(angle);
  const s = normalize(start);
  const e = normalize(end);
  return s <= e ? a >= s && a <= e : a >= s || a <= e;
}
