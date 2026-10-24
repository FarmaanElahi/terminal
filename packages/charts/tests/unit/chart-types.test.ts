import { describe, expect, it } from "vitest";

import {
  CHART_TYPE_OPTIONS,
  barsForChartType,
  chartTypeOption,
  createPreparedSeries,
  isChartType,
  isCloseOnlyChartType,
  prepareChartSeries,
  toDrawdown,
  toHeikinAshi,
} from "../../src/core/chart-types.js";
import {
  CHART_TYPE_RENDERERS,
  PRICE_SERIES_PAINTERS,
} from "../../src/render/price-series.js";
import type { Bar } from "../../src/core/types.js";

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
    expect(ids).toContain("columns");
    expect(ids).toContain("baseline");
    expect(ids).toContain("renko");
    expect(ids).toContain("candle-volume");
    expect(ids).toContain("classic-hlc");
    expect(ids).toContain("hlc-area");
    expect(ids).toContain("line-markers");
    expect(ids).toContain("line-break");
    expect(ids).toContain("kagi");
    expect(ids).toContain("point-figure");
    for (const id of ids) {
      expect(chartTypeOption(id).id).toBe(id);
    }
  });

  it("has exactly 20 chart types and marks drawdowns as percent-valued", () => {
    expect(CHART_TYPE_OPTIONS).toHaveLength(20);
    const drawdown = chartTypeOption("drawdown");
    expect(drawdown.label).toBe("Drawdowns");
    expect(drawdown.axisFormat).toBe("percent");
    expect(drawdown.closeOnly).toBe(true);
    expect(isCloseOnlyChartType("drawdown")).toBe(true);
    expect(CHART_TYPE_OPTIONS.filter((option) => option.axisFormat === "percent").map((option) => option.id)).toEqual([
      "drawdown",
    ]);
  });

  it("computes drawdowns from the running close peak", () => {
    const drawdowns = toDrawdown(sample);
    expect(drawdowns).toHaveLength(sample.length);
    closeTo(drawdowns[0]?.c, 0);
    closeTo(drawdowns[1]?.c, 0);
    closeTo(drawdowns[2]?.c, (9 / 14 - 1) * 100);
    expect(drawdowns[2]?.h).toBe(0);
    expect(drawdowns[2]?.l).toBeCloseTo((9 / 14 - 1) * 100);

    const prepared = prepareChartSeries(sample, "drawdown");
    expect(prepared.barAligned).toBe(true);
    expect(prepared.studySource).toBe("source");
    expect(prepared.sourceIndexAt(2)).toBe(2);
    expect(prepared.bars[2]?.t).toBe(3);
  });

  it("validates chart type identifiers at the runtime boundary", () => {
    expect(isChartType("candle")).toBe(true);
    expect(isChartType("renko")).toBe(true);
    expect(isChartType("point-figure")).toBe(true);
    expect(isChartType("footprint")).toBe(false);
    expect(isChartType("drawdowns")).toBe(false);
    expect(isChartType(null)).toBe(false);
    expect(isChartType(12)).toBe(false);
  });

  it("uses close-only scaling for line-family chart types", () => {
    expect(isCloseOnlyChartType("line")).toBe(true);
    expect(isCloseOnlyChartType("line-markers")).toBe(true);
    expect(isCloseOnlyChartType("step")).toBe(true);
    expect(isCloseOnlyChartType("area")).toBe(true);
    expect(isCloseOnlyChartType("baseline")).toBe(true);
    expect(isCloseOnlyChartType("columns")).toBe(false);
    expect(isCloseOnlyChartType("renko")).toBe(false);
    expect(isCloseOnlyChartType("candle-volume")).toBe(false);
    expect(isCloseOnlyChartType("classic-hlc")).toBe(false);
    expect(isCloseOnlyChartType("hlc-area")).toBe(false);
    expect(isCloseOnlyChartType("line-break")).toBe(false);
    expect(isCloseOnlyChartType("kagi")).toBe(false);
    expect(isCloseOnlyChartType("point-figure")).toBe(false);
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
    expect(barsForChartType(sample, "candle-volume")).toBe(sample);
    expect(barsForChartType(sample, "classic-hlc")).toBe(sample);
    expect(barsForChartType(sample, "hlc-area")).toBe(sample);
    expect(barsForChartType(sample, "line-markers")).toBe(sample);
    const transformed = barsForChartType(sample, "heikin-ashi");
    expect(transformed).not.toBe(sample);
    expect(transformed).toEqual(toHeikinAshi(sample));
  });

  it("prepares a bar-aligned series with identity index and time mapping", () => {
    const prepared = prepareChartSeries(sample, "candle");
    expect(prepared.bars).toBe(sample);
    expect(prepared.barAligned).toBe(true);
    expect(prepared.sourceIndex).toBeNull();
    expect(prepared.studySource).toBe("source");
    expect(prepared.studyIndexAt(1)).toBe(1);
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
    expect(prepared.studySource).toBe("display");
    expect(prepared.sourceIndexAt(1)).toBe(1);
    expect(prepared.timeAt(1)).toBe(2);
    expect(prepared.displayIndexForTime(1)).toBe(0);
  });

  it("selects display studies for bar-set styles and source studies otherwise", () => {
    const displayTypes = ["renko", "line-break", "kagi", "point-figure", "heikin-ashi"] as const;
    for (const type of displayTypes) {
      expect(prepareChartSeries(sample, type).studySource).toBe("display");
    }
    for (const type of ["candle", "line", "columns", "drawdown"] as const) {
      expect(prepareChartSeries(sample, type).studySource).toBe("source");
    }
  });

  it("prepares close-based Renko bricks with a source mapping", () => {
    const prepared = prepareChartSeries(sample, "renko", { renkoBrickSize: 1 });
    expect(prepared.barAligned).toBe(false);
    expect(prepared.studySource).toBe("display");
    expect(prepared.studyIndexAt(2)).toBe(2);
    expect(prepared.bars).toHaveLength(7);
    expect(prepared.sourceIndex).toEqual([1, 1, 2, 2, 2, 2, 2]);
    expect(prepared.bars.map((bar) => [bar.o, bar.c])).toEqual([
      [12, 13],
      [13, 14],
      [14, 13],
      [13, 12],
      [12, 11],
      [11, 10],
      [10, 9],
    ]);
    expect(prepared.bars.map((bar) => bar.t)).toEqual([2, 2, 3, 3, 3, 3, 3]);
    expect(prepared.bars.map((bar) => bar.v)).toEqual([100, 100, 60, 60, 60, 60, 60]);
    expect(prepared.sourceIndexAt(2)).toBe(2);
    expect(prepared.sourceIndexAt(99)).toBe(2);
    expect(prepared.timeAt(2)).toBe(3);
  });

  it("uses a deterministic default Renko brick size", () => {
    const prepared = prepareChartSeries(sample, "renko");
    expect(prepared.bars.length).toBeGreaterThan(0);
    expect(prepared.barAligned).toBe(false);
    expect(prepared.sourceIndexAt(0)).toBeGreaterThan(0);
  });

  it("prepares N-line break lines with a source mapping", () => {
    const prepared = prepareChartSeries(sample, "line-break");
    expect(prepared.barAligned).toBe(false);
    expect(prepared.studySource).toBe("display");
    expect(prepared.bars).toHaveLength(3);
    expect(prepared.sourceIndex).toEqual([0, 1, 2]);
    expect(prepared.bars.map((bar) => [bar.o, bar.c])).toEqual([
      [10, 12],
      [12, 14],
      [14, 9],
    ]);
    expect(prepared.bars.map((bar) => bar.t)).toEqual([1, 2, 3]);
    expect(prepared.sourceIndexAt(1)).toBe(1);
    expect(prepared.timeAt(2)).toBe(3);
  });

  it("prepares Kagi lines and changes direction at the reversal amount", () => {
    const prepared = prepareChartSeries(sample, "kagi", { kagiReversal: 1 });
    expect(prepared.barAligned).toBe(false);
    expect(prepared.studySource).toBe("display");
    expect(prepared.bars).toHaveLength(2);
    expect(prepared.sourceIndex).toEqual([1, 2]);
    expect(prepared.bars.map((bar) => [bar.o, bar.c, bar.h, bar.l])).toEqual([
      [12, 14, 14, 12],
      [14, 9, 14, 9],
    ]);

    const delayed = prepareChartSeries(sample, "kagi", { kagiReversal: 3 });
    expect(delayed.bars).toHaveLength(1);
    expect(delayed.bars.map((bar) => [bar.o, bar.c])).toEqual([[12, 9]]);
  });

  it("prepares point & figure columns with box counts and reversal logic", () => {
    const prepared = prepareChartSeries(sample, "point-figure", {
      pointFigureBoxSize: 1,
      pointFigureReversal: 3,
    });
    expect(prepared.barAligned).toBe(false);
    expect(prepared.studySource).toBe("display");
    expect(prepared.bars).toHaveLength(2);
    expect(prepared.sourceIndex).toEqual([1, 2]);
    expect(prepared.bars.map((bar) => [bar.o, bar.c, bar.h, bar.l, bar.v])).toEqual([
      [12, 15, 15, 12, 3],
      [14, 9, 14, 9, 5],
    ]);
    expect(prepared.bars.map((bar) => bar.t)).toEqual([2, 3]);
  });

  it("allows sequence chart types to map display bars to source bars", () => {
    const brickA = sample[0];
    const brickB = sample[2];
    if (!brickA || !brickB) throw new Error("sample is incomplete");
    const prepared = createPreparedSeries([brickA, brickB], [0, 2]);
    expect(prepared.barAligned).toBe(false);
    expect(prepared.sourceIndex).toEqual([0, 2]);
    expect(prepared.studySource).toBe("source");
    expect(prepared.studyIndexAt(1)).toBe(2);
    expect(prepared.sourceIndexAt(0)).toBe(0);
    expect(prepared.sourceIndexAt(1)).toBe(2);
    expect(prepared.sourceIndexAt(99)).toBe(2);
    expect(prepared.displayIndexForTime(3)).toBe(1);
  });

  it("carries a monotonic prepared revision supplied by the controller", () => {
    const prepared = createPreparedSeries(sample, null, "source", 7);
    expect(prepared.revision).toBe(7);
    expect(prepareChartSeries(sample, "candle").revision).toBe(0);
    expect(prepareChartSeries(sample, "renko", { renkoBrickSize: 1 }, 11).revision).toBe(11);
  });

  it("resolves duplicate sequence timestamps deterministically by occurrence", () => {
    const brick = sample[0];
    const later = sample[1];
    if (!brick || !later) throw new Error("sample is incomplete");
    const first = { ...brick, t: 100, o: 10, c: 12 };
    const second = { ...brick, t: 100, o: 12, c: 14 };
    const third = { ...brick, t: 200, o: 14, c: 13 };
    const prepared = createPreparedSeries([first, second, third], [0, 0, 1], "display", 3);

    expect(prepared.timeAt(0)).toBe(100);
    expect(prepared.timeAt(1)).toBe(100);
    expect(prepared.displayIndexForTime(100)).toBe(0);
    expect(prepared.displayIndexForTime(100, 1)).toBe(1);
    expect(prepared.displayIndexForTime(100, 99)).toBe(1);
    expect(prepared.displayIndexForTime(150)).toBe(1);
    expect(prepared.displayIndexForTime(200)).toBe(2);

    expect(prepared.displayIdentityAt(0)).toEqual({
      displayIndex: 0,
      sourceIndex: 0,
      time: 100,
      occurrence: 0,
    });
    expect(prepared.displayIdentityAt(1)).toEqual({
      displayIndex: 1,
      sourceIndex: 0,
      time: 100,
      occurrence: 1,
    });
    expect(prepared.displayIdentityAt(2)).toEqual({
      displayIndex: 2,
      sourceIndex: 1,
      time: 200,
      occurrence: 0,
    });
    expect(prepared.displayIdentityAt(99).displayIndex).toBe(2);
    expect(createPreparedSeries([]).displayIdentityAt(0)).toEqual({
      displayIndex: -1,
      sourceIndex: -1,
      time: 0,
      occurrence: 0,
    });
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
      expect(Array.isArray(renderer.prepare(sample).bars)).toBe(true);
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
    expect(prepared.studyIndexAt(0)).toBe(-1);
    expect(prepared.displayIndexForTime(1)).toBe(-1);
    expect(prepared.timeAt(0)).toBe(0);
    expect(prepareChartSeries([], "renko").bars).toEqual([]);
    expect(prepareChartSeries([], "line-break").bars).toEqual([]);
    expect(prepareChartSeries([], "kagi").bars).toEqual([]);
    expect(prepareChartSeries([], "point-figure").bars).toEqual([]);
  });
});
