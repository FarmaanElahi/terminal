import { describe, expect, it } from "vitest";

import { generateDailyBars, SESSION_INFO, SYMBOL_INFO } from "../../src/core/data.js";
import { studyRegistry } from "../../src/core/study-definitions.js";
import { StudyEngine } from "../../src/core/study-engine.js";
import type { StudyEvaluation } from "../../src/core/study-types.js";
import {
  createStudyPlotResolver,
  studyAlertAnchorId,
  studyInputsForAlert,
  studyInputsHash,
  studyInstancePlotIsAlertable,
} from "../../src/core/study-alert.js";
import type { StudyContext } from "../../src/core/study-types.js";
import { profileOutput, seriesMap } from "../helpers/study-output.js";

const bars = generateDailyBars("NVDA", 300);
const baseContext: StudyContext = {
  bars,
  symbol: SYMBOL_INFO.NVDA ?? { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" },
  timeframe: "1D",
  session: SESSION_INFO,
  visible: { from: 0, to: bars.length - 1 },
};
const engine = new StudyEngine();

function withOutput(evaluation: StudyEvaluation): StudyEvaluation {
  return evaluation.outputDraft ? { ...evaluation, output: evaluation.outputDraft as never } : evaluation;
}

describe("study alert policy", () => {
  it("uses a stable AVWAP anchor and ignores the visible range", () => {
    const instance = studyRegistry.create("avwap");
    const left = engine.evaluateOne(instance, { ...baseContext, visible: { from: 100, to: 250 } });
    const full = engine.evaluateOne(instance, baseContext);
    expect(seriesMap(left).avwap?.values.at(-1)).toBeCloseTo(seriesMap(full).avwap?.values.at(-1) ?? NaN, 8);
    expect(studyAlertAnchorId(studyRegistry.get("avwap")!, instance)).toBe("mode:first-bar");

    const fixed = { ...instance, inputs: { ...instance.inputs, anchorTime: bars[120]!.t } };
    expect(studyAlertAnchorId(studyRegistry.get("avwap")!, fixed)).toBe(`time:${bars[120]!.t}`);

    const unstable = { ...instance, inputs: { ...instance.inputs, anchor: "visible-start" } };
    expect(studyAlertAnchorId(studyRegistry.get("avwap")!, unstable)).toBeNull();
    expect(studyInstancePlotIsAlertable(withOutput(engine.evaluateOne(unstable, baseContext)), "avwap")).toBe(false);
  });

  it("rejects profiles that have no plot-alert operands", () => {
    const definition = studyRegistry.get("vpvr");
    expect(definition).toBeTruthy();
    if (!definition) return;
    const instance = studyRegistry.create("vpvr", { bins: 12 });
    const resolver = createStudyPlotResolver();
    const result = resolver.resolve({
      symbol: "NVDA",
      timeframe: "1D",
      bars,
      studyType: "vpvr",
      studyName: "VPVR",
      plotId: "profile",
      inputs: studyInputsForAlert(definition, instance),
      inputsHash: studyInputsHash(definition, instance),
    });
    expect("error" in result).toBe(true);
    if ("error" in result) expect(result.error.code).toBe("invalid-inputs");
    expect(studyInstancePlotIsAlertable(withOutput(engine.evaluateOne(instance, baseContext)), "profile")).toBe(false);
  });

  it("excludes structural and hidden outputs", () => {
    const supertrend = withOutput(engine.evaluateOne(studyRegistry.create("supertrend"), baseContext));
    const bases = withOutput(engine.evaluateOne(studyRegistry.create("bases"), baseContext));
    const rsi = withOutput(engine.evaluateOne(studyRegistry.create("rsi"), baseContext));
    expect(studyInstancePlotIsAlertable(supertrend, "direction")).toBe(false);
    expect(studyInstancePlotIsAlertable(bases, "base")).toBe(false);
    expect(studyInstancePlotIsAlertable(rsi, "rsi")).toBe(true);
    expect(studyInstancePlotIsAlertable({ ...rsi, instance: { ...rsi.instance, visible: false } }, "rsi")).toBe(false);
    expect(studyInstancePlotIsAlertable({
      ...rsi,
      instance: { ...rsi.instance, plots: { rsi: { visible: false } } },
    }, "rsi")).toBe(false);
  });
});
