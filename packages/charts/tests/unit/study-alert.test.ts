import { describe, expect, it } from "vitest";

import { generateDailyBars, SESSION_INFO, SYMBOL_INFO } from "../../src/core/data.js";
import { studyRegistry } from "../../src/core/study-definitions.js";
import {
  createStudyPlotResolver,
  studyInputsForAlert,
  studyInputsHash,
} from "../../src/core/study-alert.js";
import { StudyEngine } from "../../src/core/study-engine.js";
import type { StudyContext } from "../../src/core/study-types.js";
import { profileOutput, seriesMap } from "../helpers/study-output.js";

const bars = generateDailyBars("NVDA", 300);

describe("study alert bridge", () => {
  it("hashes calculation inputs but ignores presentation colors", () => {
    const definition = studyRegistry.get("ema");
    expect(definition).toBeTruthy();
    if (!definition) return;
    const instance = studyRegistry.create("ema", { length: 20, source: "close" });
    const inputs = studyInputsForAlert(definition, instance);
    expect(inputs).toEqual({ source: "close", length: 20 });
    const first = studyInputsHash(definition, instance);
    const second = studyInputsHash(definition, { ...instance, inputs: { ...instance.inputs, length: 50 } });
    expect(second).not.toBe(first);
  });

  it("resolves native plot values without a chart instance", () => {
    const resolver = createStudyPlotResolver();
    const definition = studyRegistry.get("ema");
    expect(definition).toBeTruthy();
    if (!definition) return;
    const instance = studyRegistry.create("ema", { length: 20, source: "close" });
    const inputs = studyInputsForAlert(definition, instance);
    const hash = studyInputsHash(definition, instance);
    const result = resolver.resolve({
      symbol: "NVDA",
      timeframe: "1D",
      bars,
      studyType: "ema",
      studyName: "EMA",
      plotId: "ema",
      inputs,
      inputsHash: hash,
    });
    expect("values" in result).toBe(true);
    if (!("values" in result)) return;
    expect(result.values.length).toBe(bars.length);
    expect(result.values.some((value) => value != null)).toBe(true);
    expect(result.inputsHash).toBe(hash);

    const engine = new StudyEngine();
    const context: StudyContext = {
      bars,
      symbol: SYMBOL_INFO.NVDA ?? { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" },
      timeframe: "1D",
      session: SESSION_INFO,
      visible: { from: 0, to: bars.length - 1 },
    };
    const chartValues = seriesMap(engine.evaluate([instance], context)[0]).ema?.values ?? [];
    expect(result.values.at(-1)).toBe(chartValues.at(-1));
  });

  it("reports an unknown plot instead of silently evaluating another one", () => {
    const resolver = createStudyPlotResolver();
    const definition = studyRegistry.get("rsi");
    expect(definition).toBeTruthy();
    if (!definition) return;
    const instance = studyRegistry.create("rsi", { length: 14 });
    const result = resolver.resolve({
      symbol: "NVDA",
      timeframe: "1D",
      bars,
      studyType: "rsi",
      studyName: "RSI",
      plotId: "missing",
      inputs: studyInputsForAlert(definition, instance),
      inputsHash: studyInputsHash(definition, instance),
    });
    expect("error" in result && result.error.code).toBe("invalid-inputs");
  });
});
