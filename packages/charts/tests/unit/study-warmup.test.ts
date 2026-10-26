import { describe, expect, it } from "vitest";

import { generateDailyBars, SESSION_INFO, SYMBOL_INFO } from "../../src/core/data.js";
import { studyRegistry } from "../../src/core/study-definitions.js";
import { StudyEngine } from "../../src/core/study-engine.js";
import { studyPlotWarmup } from "../../src/core/study-types.js";
import type { StudyContext, StudyEvaluation } from "../../src/core/study-types.js";
import { profileOutput, seriesMap } from "../helpers/study-output.js";

const bars = generateDailyBars("NVDA", 400);
const context: StudyContext = {
  bars,
  symbol: SYMBOL_INFO.NVDA ?? { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" },
  timeframe: "1D",
  session: SESSION_INFO,
  visible: { from: 0, to: bars.length - 1 },
};
const engine = new StudyEngine();

function firstFinite(evaluation: StudyEvaluation, plotId: string): number {
  const values = seriesMap(evaluation)[plotId]?.values ?? [];
  return values.findIndex((value) => value != null && Number.isFinite(value));
}

describe("study warm-up metadata and behavior", () => {
  it("declares and emits HMA at 22", () => {
    const definition = studyRegistry.get("hma");
    expect(definition?.warmup).toBe(22);
    expect(definition && studyPlotWarmup(definition, "hma")).toBe(22);
    const evaluation = engine.evaluateOne(studyRegistry.create("hma"), context);
    expect(firstFinite(evaluation, "hma")).toBe(22);
  });

  it("declares per-plot Ichimoku warm-up and emits Span B at 77", () => {
    const definition = studyRegistry.get("ichimoku");
    expect(definition?.warmup).toBe(77);
    expect(definition && studyPlotWarmup(definition, "tenkan")).toBe(8);
    expect(definition && studyPlotWarmup(definition, "kijun")).toBe(25);
    expect(definition && studyPlotWarmup(definition, "spanA")).toBe(51);
    expect(definition && studyPlotWarmup(definition, "spanB")).toBe(77);
    const evaluation = engine.evaluateOne(studyRegistry.create("ichimoku"), context);
    expect(firstFinite(evaluation, "tenkan")).toBe(8);
    expect(firstFinite(evaluation, "kijun")).toBe(25);
    expect(firstFinite(evaluation, "spanA")).toBe(51);
    expect(firstFinite(evaluation, "spanB")).toBe(77);
  });

  it("requires a complete RSI window for StochRSI and emits K/D at 27/29", () => {
    const definition = studyRegistry.get("stochrsi");
    expect(definition?.warmup).toBe(29);
    expect(definition && studyPlotWarmup(definition, "k")).toBe(27);
    expect(definition && studyPlotWarmup(definition, "d")).toBe(29);
    const evaluation = engine.evaluateOne(studyRegistry.create("stochrsi"), context);
    expect(firstFinite(evaluation, "k")).toBe(27);
    expect(firstFinite(evaluation, "d")).toBe(29);
    // The old implementation emitted a synthetic 50 at the first RSI value.
    expect(seriesMap(evaluation).k?.values[14] ?? null).toBeNull();
  });
});
