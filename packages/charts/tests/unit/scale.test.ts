import { describe, expect, it } from "vitest";

import { CoordinateSpace, PriceScale, TimeScale, timeTicks } from "../../src/core/scale.js";
import { niceStep, niceTicks } from "../../src/core/utils.js";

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
    closeTo(d1, d2, 1e-3);
    closeTo(d2, d3, 1e-3);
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
    closeTo(scale.indexForX(anchorX), Math.round(before), 1e-8);
    closeTo(scale.xForIndex(Math.round(before)), anchorX, 1e-8);
    expect(scale.barSpacing).toBe(18);
  });

  it("clamps bar spacing to two visible bars and the reference platform minimum", () => {
    const scale = new TimeScale();
    scale.setBounds(0, 800);
    scale.barSpacing = 10;
    scale.firstBar = 100;
    scale.zoomAt(100, 400, 1000);
    expect(scale.barSpacing).toBe(400);
    expect(scale.maxBarSpacing()).toBe(400);
    expect(scale.maxBarSpacing(true)).toBe(800);
    scale.zoomAt(0.0001, 400, 1000);
    expect(scale.barSpacing).toBe(0.5);
    expect(scale.minBarSpacing()).toBe(0.5);
  });

  it("translates bars by pixels and clamps at the configured scroll limits", () => {
    const scale = new TimeScale();
    scale.setBounds(0, 500);
    scale.barSpacing = 10;
    scale.firstBar = 50;
    scale.panByPixels(30);
    closeTo(scale.firstBar, 47);
    scale.firstBar = -1000;
    scale.clampToData(1000);
    expect(scale.firstBar).toBe(-500);
    scale.firstBar = 10_000;
    scale.clampToData(1000);
    expect(scale.firstBar).toBe(1000 - 50 + 500);

    scale.limitLeft = 12;
    scale.limitRight = 8;
    scale.firstBar = -100;
    scale.clampToData(1000);
    expect(scale.firstBar).toBe(-12);
    scale.firstBar = 10_000;
    scale.clampToData(1000);
    expect(scale.firstBar).toBe(1000 - 50 + 8);
  });

  it("keeps a configurable right margin when scrolling to latest", () => {
    const scale = new TimeScale();
    scale.setBounds(0, 800);
    scale.scrollToLatest(500, 100);
    closeTo(scale.barSpacing, 8);
    closeTo(scale.firstBar, 500 - 100 + 5);
    expect(scale.isAtLatest(500)).toBe(true);
    expect(scale.isAtRight(500)).toBe(true);

    scale.marginRight = 18;
    scale.scrollToLatest(500, 100);
    closeTo(scale.firstBar, 500 - 100 + 18);
    expect(scale.isAtLatest(500)).toBe(true);

    scale.firstBar += 2;
    expect(scale.isAtLatest(500)).toBe(false);
  });

  it("allows a 500-bar scroll range on both sides of the data", () => {
    const scale = new TimeScale();
    scale.setBounds(0, 800);
    scale.scrollToLatest(500, 100);
    scale.firstBar = 10_000;
    scale.clampToData(500);
    expect(scale.isAtLatest(500)).toBe(false);
    closeTo(scale.firstBar + scale.visibleCount - 500, 500);
    scale.firstBar = -10_000;
    scale.clampToData(500);
    expect(scale.firstBar).toBe(-500);
  });

  it("maps reference platform height margins to pixel bounds", () => {
    const scale = new PriceScale();
    scale.setBounds(0, 100);
    scale.setPriceRangeWithHeightMargins(100, 200, 0.1, 0.08);
    closeTo(scale.toY(200), 10, 1e-9);
    closeTo(scale.toY(100), 92, 1e-9);
    closeTo(scale.fromY(10), 200, 1e-9);
    closeTo(scale.fromY(92), 100, 1e-9);
    expect(scale.manual).toBe(false);
  });

  it("applies asymmetric price margins", () => {
    const scale = new PriceScale();
    scale.setBounds(0, 100);
    scale.setPriceRangeWithMargins(100, 200, 20, 10);
    expect(scale.min).toBe(90);
    expect(scale.max).toBe(220);
    expect(scale.toY(200)).toBeGreaterThan(0);
    expect(scale.toY(100)).toBeLessThan(100);
    scale.setPriceRangeWithMargins(100, 200, 0, 0);
    expect(scale.min).toBe(100);
    expect(scale.max).toBe(200);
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

  it("tracks manual ranges until autoscale is requested", () => {
    const scale = new PriceScale();
    scale.setBounds(0, 100);
    scale.setPriceRange(100, 200, 0);
    expect(scale.manual).toBe(false);
    scale.setManualRange(120, 180);
    expect(scale.manual).toBe(true);
    closeTo(scale.fromY(100), 120);
    closeTo(scale.fromY(0), 180);
    scale.setPriceRange(100, 200, 0);
    expect(scale.manual).toBe(false);
    scale.setManualRange(120, 180);
    scale.clearManualRange();
    expect(scale.manual).toBe(false);
  });

  it("formats raw percent-valued series without changing their transform", () => {
    const scale = new PriceScale();
    scale.setBounds(0, 100);
    scale.labelMode = "percent";
    scale.setPriceRange(-25, 0, 0);
    expect(scale.mode).toBe("normal");
    expect(scale.label(-12.345)).toBe("-12.35%");
    expect(scale.toY(-12.345)).toBeGreaterThan(0);
  });

  it("exposes a shared coordinate space for renderers and hit-testing", () => {
    const time = new TimeScale();
    time.setBounds(0, 500);
    time.barSpacing = 10;
    time.firstBar = 5;
    const price = new PriceScale();
    price.setBounds(10, 200);
    price.setPriceRange(100, 200, 0);
    const layout = {
      width: 560,
      height: 240,
      top: 8,
      plotLeft: 0,
      plotRight: 500,
      plotWidth: 500,
      plotBottom: 210,
      priceAxisW: 60,
      timeAxisH: 30,
      main: { top: 10, bottom: 200, height: 190 },
      studyPanes: [],
      volumeHeight: 30,
    };
    const space = new CoordinateSpace(layout, time, price);
    const point = space.pointFor(10, 150);
    closeTo(point.x, 55);
    closeTo(space.indexAtX(point.x), 10);
    closeTo(space.priceAtY(point.y), 150);
    expect(space.isInMain(55, 50)).toBe(true);
    expect(space.isInMain(520, 50)).toBe(false);
    expect(space.isInPlot(55, 205)).toBe(true);
    expect(space.chartToScreen(10, 150)).toEqual(point);
    const chart = space.screenToChart(point.x, point.y);
    closeTo(chart.index, 10);
    closeTo(chart.price, 150);
  });

  it("bumps price and time revisions only for real projection changes", () => {
    const price = new PriceScale();
    const time = new TimeScale();
    const priceStart = price.revision;
    const timeStart = time.revision;

    price.setBounds(10, 200);
    price.setBounds(10, 200);
    expect(price.revision).toBe(priceStart + 1);
    price.setPriceRange(100, 200, 0);
    expect(price.revision).toBeGreaterThan(priceStart + 1);
    price.clearManualRange();
    expect(price.revision).toBeGreaterThan(priceStart + 1);

    time.setBounds(0, 800);
    time.setBounds(0, 800);
    expect(time.revision).toBe(timeStart + 1);
    time.panByPixels(0);
    expect(time.revision).toBe(timeStart + 1);
    time.panByPixels(-10);
    expect(time.revision).toBe(timeStart + 2);
    time.zoomAt(1.2, 400, 1000);
    expect(time.revision).toBeGreaterThan(timeStart + 2);
  });
});
