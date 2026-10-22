import { describe, expect, it } from "vitest";

import {
  CHART_TYPE_OPTIONS,
  barsForChartType,
  chartTypeOption,
  createPreparedSeries,
  isChartType,
  isCloseOnlyChartType,
  prepareChartSeries,
  toHeikinAshi,
} from "../src/core/chart-types.js";
import {
  CHART_TYPE_RENDERERS,
  PRICE_SERIES_PAINTERS,
} from "../src/render/price-series.js";
import type { Bar } from "../src/core/types.js";

const sample: Bar[] = [
  { t: 1, o: 10, h: 13, l: 9, c: 12, v: 100 },
  { t: 2, o: 12, h: 15, l: 11, c: 14, v: 200 },
  { t: 3, o: 14, h: 14, l: 8, c: 9, v: 300 },
];

const closeTo = (actual: number | undefined, expected: number, epsilon = 1e-9): void => {
  if (actual == null) throw new Error("expected a number, received undefined");
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(epsilon);
};

describe("chart types", () => {
  it("exposes a unique, complete option set", () => {
    const ids = CHART_TYPE_OPTIONS.map((option) => option.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("candle");
    expect(ids).toContain("heikin-ashi");
    expect(ids).toContain("area");
    for (const id of ids) {
      expect(chartTypeOption(id).id).toBe(id);
    }
  });

  it("validates chart type identifiers at the runtime boundary", () => {
    expect(isChartType("candle")).toBe(true);
    expect(isChartType("renko")).toBe(false);
    expect(isChartType(null)).toBe(false);
    expect(isChartType(12)).toBe(false);
  });

  it("uses close-only scaling for line, step, and area", () => {
    expect(isCloseOnlyChartType("line")).toBe(true);
    expect(isCloseOnlyChartType("step")).toBe(true);
    expect(isCloseOnlyChartType("area")).toBe(true);
    expect(isCloseOnlyChartType("candle")).toBe(false);
    expect(isCloseOnlyChartType("heikin-ashi")).toBe(false);
  });

  it("transforms the first Heikin Ashi bar from its seed", () => {
    const firstBar = sample[0];
    if (!firstBar) throw new Error("sample is missing its first bar");
    const [first] = toHeikinAshi([firstBar]);
    expect(first).toBeDefined();
    if (!first) throw new Error("expected a transformed bar");
    closeTo(first.o, 11);
    closeTo(first.c, 11);
    closeTo(first.h, 13);
    closeTo(first.l, 9);
    expect(first.t).toBe(1);
    expect(first.v).toBe(100);
  });

  it("applies the recursive Heikin Ashi open and preserves invariants", () => {
    const transformed = toHeikinAshi(sample);
    expect(transformed).toHaveLength(sample.length);
    expect(transformed.map((bar) => bar.t)).toEqual(sample.map((bar) => bar.t));
    expect(transformed.map((bar) => bar.v)).toEqual(sample.map((bar) => bar.v));

    // Bar 0: HA close = (10 + 13 + 9 + 12) / 4 = 11; HA open = (10 + 12) / 2 = 11.
    // Bar 1: HA close = (12 + 15 + 11 + 14) / 4 = 13; HA open = (11 + 11) / 2 = 11.
    closeTo(transformed[0]?.c, 11);
    closeTo(transformed[1]?.o, 11);
    closeTo(transformed[1]?.c, 13);
    closeTo(transformed[1]?.h, 15);
    closeTo(transformed[1]?.l, 11);
    closeTo(transformed[2]?.o, 12);
    closeTo(transformed[2]?.c, 11.25);
    closeTo(transformed[2]?.h, 14);
    closeTo(transformed[2]?.l, 8);

    for (const bar of transformed) {
      expect(bar.h).toBeGreaterThanOrEqual(Math.max(bar.o, bar.c));
      expect(bar.l).toBeLessThanOrEqual(Math.min(bar.o, bar.c));
    }
  });

  it("returns only a transformed series for Heikin Ashi", () => {
    expect(barsForChartType(sample, "candle")).toBe(sample);
    expect(barsForChartType(sample, "line")).toBe(sample);
    const transformed = barsForChartType(sample, "heikin-ashi");
    expect(transformed).not.toBe(sample);
    expect(transformed).toEqual(toHeikinAshi(sample));
  });

  it("prepares a bar-aligned series with identity index and time mapping", () => {
    const prepared = prepareChartSeries(sample, "candle");
    expect(prepared.bars).toBe(sample);
    expect(prepared.barAligned).toBe(true);
    expect(prepared.sourceIndex).toBeNull();
    expect(prepared.sourceIndexAt(0)).toBe(0);
    expect(prepared.sourceIndexAt(2)).toBe(2);
    expect(prepared.sourceIndexAt(-4)).toBe(0);
    expect(prepared.sourceIndexAt(99)).toBe(2);
    expect(prepared.displayIndexForTime(2)).toBe(1);
    expect(prepared.displayIndexForTime(3)).toBe(2);
    expect(prepared.timeAt(1)).toBe(2);
    expect(prepared.timeAt(99)).toBe(3);
  });

  it("keeps Heikin Ashi display bars mapped to their source bars", () => {
    const prepared = prepareChartSeries(sample, "heikin-ashi");
    expect(prepared.bars).not.toBe(sample);
    expect(prepared.bars).toEqual(toHeikinAshi(sample));
    expect(prepared.barAligned).toBe(true);
    expect(prepared.sourceIndexAt(1)).toBe(1);
    expect(prepared.timeAt(1)).toBe(2);
    expect(prepared.displayIndexForTime(1)).toBe(0);
  });

  it("allows sequence chart types to map display bars to source bars", () => {
    const brickA = sample[0];
    const brickB = sample[2];
    if (!brickA || !brickB) throw new Error("sample is incomplete");
    const prepared = createPreparedSeries([brickA, brickB], [0, 2]);
    expect(prepared.barAligned).toBe(false);
    expect(prepared.sourceIndex).toEqual([0, 2]);
    expect(prepared.sourceIndexAt(0)).toBe(0);
    expect(prepared.sourceIndexAt(1)).toBe(2);
    expect(prepared.sourceIndexAt(99)).toBe(2);
    expect(prepared.displayIndexForTime(3)).toBe(1);
  });

  it("rejects a prepared-series mapping with the wrong length", () => {
    expect(() => createPreparedSeries(sample, [0, 1])).toThrow(/mapping length/i);
  });

  it("has exactly one renderer registered for every option", () => {
    const optionIds = CHART_TYPE_OPTIONS.map((option) => option.id).sort();
    const rendererIds = Object.keys(CHART_TYPE_RENDERERS).sort();
    expect(rendererIds).toEqual(optionIds);
    for (const option of CHART_TYPE_OPTIONS) {
      const renderer = CHART_TYPE_RENDERERS[option.id];
      expect(renderer.id).toBe(option.id);
      expect(renderer.closeOnly).toBe(option.closeOnly);
      expect(renderer.prepare(sample).bars.length).toBe(sample.length);
    }
  });

  it("has exactly one painter registered for every option", () => {
    const optionIds = CHART_TYPE_OPTIONS.map((option) => option.id).sort();
    const painterIds = Object.keys(PRICE_SERIES_PAINTERS).sort();
    expect(painterIds).toEqual(optionIds);
  });

  it("handles an empty bar array", () => {
    expect(toHeikinAshi([])).toEqual([]);
    expect(barsForChartType([], "heikin-ashi")).toEqual([]);
    const prepared = prepareChartSeries([], "candle");
    expect(prepared.bars).toEqual([]);
    expect(prepared.sourceIndexAt(0)).toBe(-1);
    expect(prepared.displayIndexForTime(1)).toBe(-1);
    expect(prepared.timeAt(0)).toBe(0);
  });
});
