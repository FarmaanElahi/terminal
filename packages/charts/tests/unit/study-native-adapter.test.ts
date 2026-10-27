import { describe, expect, it } from "vitest";

import { calculateNativeStudyOutput } from "../../src/study-native/adapter.js";
import { assembleStudyRun, validateOutput } from "../../src/core/study-model/index.js";
import { generateDailyBars, SESSION_INFO, SYMBOL_INFO } from "../../src/core/data.js";
import type { StudyContext, StudyDefinition } from "../../src/core/study-types.js";

const bars = generateDailyBars("NVDA", 160);
const context: StudyContext = {
  bars,
  symbol: SYMBOL_INFO.NVDA!,
  timeframe: "1D",
  session: SESSION_INFO,
  visible: { from: 40, to: 159 },
};

const definition: StudyDefinition = {
  id: "native-contract",
  name: "Native contract",
  shortName: "NATIVE",
  category: "custom",
  inputs: [],
  plots: [{
    id: "close",
    title: "Close",
    type: "line",
    color: "#2962ff",
    width: 2,
    opacity: 0.5,
  }],
  fills: [{ from: "close", to: "close", color: "#2962ff33" }],
  pane: "separate",
  scale: "price",
  warmup: 0,
  calculate: () => ({
    series: {
      close: {
        values: bars.map((bar) => bar.c),
        colors: bars.map((bar) => (bar.c >= bar.o ? "#089981" : "#f23645")),
      },
    },
    levels: [{ value: 120, label: "Level", dashed: true }],
    bands: [{ upper: 130, lower: 110, fillColor: "#2962ff22" }],
    profile: {
      bins: [
        { price: 100, volume: 10 },
        { price: 110, volume: 20 },
        { price: 120, volume: 30 },
      ],
      pointOfControl: 120,
      valueAreaHigh: 120,
      valueAreaLow: 100,
    },
  }),
};

describe("native study output adapter", () => {
  it("maps native calculator results into a valid study run and omits bespoke fields", () => {
    const result = calculateNativeStudyOutput(
      definition,
      { id: "native-1", type: "native-contract", inputs: {} },
      context,
    );
    expect(result.output.contractVersion).toBe("atlas.study-output/1");
    expect(result.output.series).toHaveLength(1);
    expect(result.output.series[0]?.family).toBe("value");
    expect(result.output.series[0]?.family === "value" ? result.output.series[0].render : null).toBe("line");
    const firstOutput = result.output.series[0];
    expect(firstOutput?.family).toBe("value");
    if (firstOutput?.family !== "value") throw new Error("missing value series");
    expect(firstOutput.style.opacity).toBe(0.5);
    expect(result.output.overlays.some((overlay) => overlay.family === "priceLine")).toBe(true);
    expect(result.output.overlays.some((overlay) => overlay.family === "band")).toBe(true);
    expect(result.output.profiles).toHaveLength(1);
    expect(Object.keys(result.output)).not.toContain("plots");
    expect(JSON.stringify(result.output)).not.toContain("bespoke");
    const withBespoke = definition.calculate(context, {});
    (withBespoke as unknown as Record<string, unknown>).bespokeLayer = { id: "custom" };
    const bespokeDraft = calculateNativeStudyOutput(
      { ...definition, calculate: () => withBespoke },
      { id: "native-3", type: "native-contract", inputs: {} },
      context,
    ).output;
    expect(JSON.stringify(bespokeDraft)).not.toContain("bespokeLayer");

    const run = assembleStudyRun(result.output, {
      instanceId: "native-1",
      runId: "native-run-1",
      sequence: 0,
      cause: "initial",
      mode: "static",
      dataRevision: "native-data",
      barTimes: bars.map((bar) => bar.t),
      startedAt: 0,
    });
    expect(run.run).not.toBeNull();
    expect(run.diagnostics).toEqual([]);
    expect(run.run?.output.barSpace.chartBarCount).toBe(bars.length);
    expect(validateOutput(run.run!.output, { barTimes: bars.map((bar) => bar.t) }).ok).toBe(true);
  });

  it("produces the same series shape as a script-style value output", () => {
    const native = calculateNativeStudyOutput(
      definition,
      { id: "native-2", type: "native-contract", inputs: {} },
      context,
    ).output;
    const nativeSeries = native.series[0];
    expect(nativeSeries).toBeDefined();
    const shape = {
      family: nativeSeries?.family,
      render: nativeSeries?.family === "value" ? nativeSeries.render : null,
      pane: nativeSeries?.pane,
      scale: nativeSeries?.scale,
      firstPoint: nativeSeries?.points[0],
      lastPoint: nativeSeries?.points.at(-1),
    };
    expect(shape).toEqual({
      family: "value",
      render: "line",
      pane: "study",
      scale: "auto",
      firstPoint: { time: bars[0]!.t, value: bars[0]!.c, color: bars[0]!.c >= bars[0]!.o ? "#089981" : "#f23645" },
      lastPoint: {
        time: bars.at(-1)!.t,
        value: bars.at(-1)!.c,
        color: bars.at(-1)!.c >= bars.at(-1)!.o ? "#089981" : "#f23645",
      },
    });
  });
});
