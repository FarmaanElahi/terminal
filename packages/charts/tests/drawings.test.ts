import { describe, expect, it } from "vitest";

import {
  CommandStack,
  createDrawing,
  distanceToSegment,
  hitTest,
  screenPoints,
} from "../src/core/drawings.js";
import type { Command, Drawing, ScreenPoint } from "../src/core/types.js";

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
