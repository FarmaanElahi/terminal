import { describe, expect, it } from "vitest";

import { PriceScale, TimeScale, timeTicks } from "../src/core/scale.js";
import { niceStep, niceTicks } from "../src/core/utils.js";

const closeTo = (actual: number, expected: number, epsilon = 1e-8): void => {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(epsilon);
};

describe("scale", () => {
  it("maps a linear range to pixel bounds", () => {
    const scale = new PriceScale();
    scale.setBounds(10, 200);
    scale.setPriceRange(100, 200, 0);
    closeTo(scale.toY(200), 10);
    closeTo(scale.toY(100), 210);
    closeTo(scale.fromY(10), 200);
    closeTo(scale.fromY(210), 100);
  });

  it("expands both ends with price padding", () => {
    const scale = new PriceScale();
    scale.setBounds(0, 100);
    scale.setPriceRange(100, 200, 0.1);
    expect(scale.min).toBe(90);
    expect(scale.max).toBe(210);
    expect(scale.toY(100)).toBeGreaterThan(0);
    expect(scale.toY(200)).toBeLessThan(100);
  });

  it("anchors the percent scale to the provided base", () => {
    const scale = new PriceScale();
    scale.setBounds(0, 100);
    scale.setMode("percent", 100);
    scale.setPriceRange(100, 120, 0);
    closeTo(scale.project(100), 0);
    closeTo(scale.project(120), 20);
    closeTo(scale.toY(100), 100);
    closeTo(scale.fromY(50), 110);
    expect(scale.label(20)).toBe("+20.00%");
  });

  it("gives equal pixel distance to equal ratios in log mode", () => {
    const scale = new PriceScale();
    scale.setBounds(0, 300);
    scale.setMode("log");
    scale.setPriceRange(10, 160, 0);
    const d1 = scale.toY(10) - scale.toY(20);
    const d2 = scale.toY(20) - scale.toY(40);
    const d3 = scale.toY(40) - scale.toY(80);
    closeTo(d1, d2, 1e-6);
    closeTo(d2, d3, 1e-6);
  });

  it("collapses a flat range without NaN", () => {
    const scale = new PriceScale();
    scale.setBounds(0, 100);
    scale.setPriceRange(50, 50);
    expect(Number.isFinite(scale.min)).toBe(true);
    expect(Number.isFinite(scale.max)).toBe(true);
    expect(scale.max).toBeGreaterThan(scale.min);
    closeTo(scale.toY(50), 50, 5);
  });

  it("keeps nice ticks inside the domain with a 1/2/2.5/5 step", () => {
    const ticks = niceTicks(97.2, 143.8, 6);
    expect(ticks.length).toBeGreaterThanOrEqual(4);
    expect(ticks.every((value) => value >= 97.2 && value <= 143.8)).toBe(true);
    const first = ticks[0];
    const second = ticks[1];
    if (first === undefined || second === undefined) throw new Error("expected at least two ticks");
    const step = second - first;
    const normalized = step / 10 ** Math.floor(Math.log10(step));
    expect([1, 2, 2.5, 5, 10]).toContain(Number(normalized.toFixed(6)));
    expect(niceStep(0.034)).toBe(0.05);
  });

  it("round-trips time scale x/index", () => {
    const scale = new TimeScale();
    scale.setBounds(0, 800);
    scale.barSpacing = 10;
    scale.firstBar = 5;
    const x = scale.xForIndex(10);
    closeTo(x, 55);
    closeTo(scale.indexForX(x), 10);
    closeTo(scale.indexForX(scale.xForIndex(123.25)), 123.25);
  });

  it("keeps the anchor bar under the cursor while zooming", () => {
    const scale = new TimeScale();
    scale.setBounds(0, 800);
    scale.barSpacing = 10;
    scale.firstBar = 100;
    const anchorX = 400;
    const before = scale.indexForX(anchorX);
    const changed = scale.zoomAt(1.8, anchorX, 1000);
    expect(changed).toBe(true);
    closeTo(scale.indexForX(anchorX), before, 1e-8);
    expect(scale.barSpacing).toBe(18);
  });

  it("clamps bar spacing", () => {
    const scale = new TimeScale();
    scale.setBounds(0, 800);
    scale.barSpacing = 10;
    scale.firstBar = 100;
    scale.zoomAt(100, 400, 1000);
    expect(scale.barSpacing).toBe(42);
    scale.zoomAt(0.0001, 400, 1000);
    expect(scale.barSpacing).toBe(2);
  });

  it("translates bars by pixels and clamps at both edges", () => {
    const scale = new TimeScale();
    scale.setBounds(0, 500);
    scale.barSpacing = 10;
    scale.firstBar = 50;
    scale.panByPixels(30);
    closeTo(scale.firstBar, 47);
    scale.firstBar = -100;
    scale.clampToData(1000);
    expect(scale.firstBar).toBe(-4);
    scale.firstBar = 10_000;
    scale.clampToData(1000);
    expect(scale.firstBar).toBe(1000 - 50 + 4);
  });

  it("leaves a right margin when scrolling to latest", () => {
    const scale = new TimeScale();
    scale.setBounds(0, 800);
    scale.scrollToLatest(500, 100, 4);
    closeTo(scale.barSpacing, 8);
    closeTo(scale.firstBar, 500 - 100 + 4);
    expect(scale.isAtRight(500)).toBe(true);
  });

  it("keeps time ticks inside the plot", () => {
    const scale = new TimeScale();
    scale.setBounds(0, 600);
    scale.barSpacing = 6;
    scale.firstBar = 20;
    const ticks = timeTicks(scale, { from: 0, to: 200 });
    expect(ticks.length).toBeGreaterThan(0);
    expect(ticks.every((tick) => tick.x >= 0 && tick.x <= 600)).toBe(true);
  });
});
