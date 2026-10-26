import { describe, expect, it } from "vitest";

import {
  buildCompareStudyOutput,
  compareCandlePoints,
  compareSeriesRequirement,
} from "../../src/core/study-model/compare.js";
import { resolveStudyPlacement } from "../../src/core/study-model/consumers/placement.js";
import { assembleStudyRun } from "../../src/core/study-model/index.js";
import { generateDailyBars } from "../../src/core/data.js";
import type { Bar } from "../../src/core/types.js";

const primary = generateDailyBars("NVDA", 40);
const secondary = generateDailyBars("SPY", 40).map((bar, index) => ({
  ...bar,
  c: bar.c + index,
}));

describe("Compare as a normal study", () => {
  it("emits exact-time raw secondary closes as an ordinary value series", () => {
    const result = buildCompareStudyOutput(primary, secondary, { symbol: "SPY" });
    expect(result.output.series).toHaveLength(1);
    const series = result.output.series[0]!;
    expect(series.family).toBe("value");
    expect(series.family === "value" ? series.render : null).toBe("line");
    expect(series.family === "value" ? series.points[0]?.value : null).toBe(secondary[0]!.c);
    expect(series.family === "value" ? series.points.at(-1)?.value : null).toBe(secondary.at(-1)!.c);
    expect(series.pane).toBe("study");
    const run = assembleStudyRun(result.output, {
      instanceId: "compare-1",
      runId: "compare-run-1",
      sequence: 0,
      cause: "initial",
      mode: "static",
      dataRevision: "compare-data",
      barTimes: primary.map((bar) => bar.t),
      startedAt: 0,
    });
    expect(run.run).not.toBeNull();
    expect(run.diagnostics).toEqual([]);
  });

  it("emits null for missing primary times rather than zero", () => {
    const shifted = secondary.map((bar) => ({ ...bar, t: bar.t + 1 }));
    const result = buildCompareStudyOutput(primary, shifted, { symbol: "SPY" });
    const series = result.output.series[0]!;
    expect(series.family === "value" ? series.points.every((point) => point.value === null) : false).toBe(true);
    expect(result.missingTimes).toHaveLength(primary.length);
    expect(result.unusedSecondaryTimes).toHaveLength(secondary.length);
  });

  it("changes placement only; the output is identical for same pane, new scale, and new pane", () => {
    const output = buildCompareStudyOutput(primary, secondary, { symbol: "SPY" }).output;
    const samePane = { ...output, instanceId: "c", revision: { runId: "r", sequence: 0, dataRevision: "d" }, barSpace: withIndices(output.barSpace) };
    const same = resolveStudyPlacement(samePane, {
      paneId: "main",
      scaleId: "main-scale",
      pricePaneId: "main",
      priceScaleId: "main-scale",
    });
    const newScale = resolveStudyPlacement(samePane, {
      paneId: "main",
      scaleId: "compare-scale",
      pricePaneId: "main",
      priceScaleId: "compare-scale",
    });
    const newPane = resolveStudyPlacement(samePane, {
      paneId: "compare-pane",
      scaleId: "compare-scale",
      pricePaneId: "compare-pane",
      priceScaleId: "compare-scale",
    });
    expect(newScale.elements.get(same.elements.keys().next().value!)?.scaleId).toBe("compare-scale");
    expect(newPane.elements.get(same.elements.keys().next().value!)?.paneId).toBe("compare-pane");
    expect(JSON.stringify(output)).not.toContain("percent");
    expect(JSON.stringify(output)).not.toContain("cached");
  });

  it("keeps Same % out of the output and preserves raw values", () => {
    const result = buildCompareStudyOutput(primary, secondary, { symbol: "SPY" });
    const values = result.output.series[0]!.family === "value"
      ? result.output.series[0]!.points.map((point) => point.value)
      : [];
    expect(values).toEqual(primary.map((bar) => secondary.find((item) => item.t === bar.t)?.c ?? null));
    expect(JSON.stringify(result.output)).not.toContain("compareRestoreMode");
    expect(JSON.stringify(result.output)).not.toContain("_compareSeries");
  });

  it("uses secondary OHLC only when a candle presentation is explicitly requested", () => {
    const points = compareCandlePoints(primary, secondary);
    expect(points[0]).toEqual({
      time: primary[0]!.t,
      open: secondary[0]!.o,
      high: secondary[0]!.h,
      low: secondary[0]!.l,
      close: secondary[0]!.c,
    });
    expect(compareSeriesRequirement("SPY", "1D").kind).toBe("series");
  });
});

function withIndices(barSpace: Bar["t"] extends never ? never : ReturnType<typeof buildCompareStudyOutput>["output"]["barSpace"]) {
  return {
    ...barSpace,
    startIndex: 0,
    endIndex: primary.length - 1,
    chartBarCount: primary.length,
  };
}
