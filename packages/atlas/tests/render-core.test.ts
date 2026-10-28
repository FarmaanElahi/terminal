import { describe, expect, it } from "vitest";

import { CoordinateSystem } from "../src/render/native/core/CoordinateSystem.js";
import { clampBarSpacing, defaultViewport } from "../src/render/native/core/ViewportState.js";

describe("CoordinateSystem", () => {
  it("maps logical bars and time to pixels", () => {
    const coords = new CoordinateSystem();
    coords.setSize(800, 400, 2);
    coords.setBars([0, 60_000, 120_000, 180_000, 240_000, 300_000, 360_000, 420_000, 480_000, 540_000]);
    coords.setViewport({ barSpacing: 10, rightOffset: 0, leftOffsetPx: 500 });

    expect(coords.barCount).toBe(10);
    expect(coords.logicalToX(9)).toBe(800);
    expect(coords.xToLogical(800)).toBe(9);
    expect(coords.logicalToX(8)).toBe(790);
    expect(coords.timeToLogical(30_000)).toBeCloseTo(0.5, 8);
    expect(coords.logicalToTime(0.5)).toBeCloseTo(30_000, 8);
  });

  it("maps linear, log, and inverted price windows", () => {
    const coords = new CoordinateSystem();
    const bounds = { top: 0, height: 400 };

    expect(coords.priceToY(200, { min: 100, max: 200 }, bounds)).toBe(0);
    expect(coords.priceToY(100, { min: 100, max: 200 }, bounds)).toBe(400);
    expect(coords.yToPrice(200, { min: 100, max: 200 }, bounds)).toBe(150);

    const logMid = coords.priceToY(100, { min: 10, max: 1000, log: true }, bounds);
    expect(logMid).toBeCloseTo(200, 8);
    expect(coords.yToPrice(200, { min: 10, max: 1000, log: true }, bounds)).toBeCloseTo(100, 8);

    expect(coords.priceToY(100, { min: 100, max: 200, invert: true }, bounds)).toBe(0);
    expect(coords.priceToY(200, { min: 100, max: 200, invert: true }, bounds)).toBe(400);

    expect(
      coords.priceToY(100, { min: 90, max: 110, mode: "percent", base: 100 }, bounds),
    ).toBeCloseTo(200, 8);
    expect(
      coords.yToPrice(0, { min: 90, max: 110, mode: "percent", base: 100 }, bounds),
    ).toBeCloseTo(110, 8);
  });

  it("clamps viewport spacing and exposes a default viewport", () => {
    expect(clampBarSpacing(0)).toBe(0.5);
    expect(clampBarSpacing(10_000)).toBe(1000);
    expect(defaultViewport()).toEqual({ barSpacing: 8, rightOffset: 6, leftOffsetPx: 500 });
  });
});
