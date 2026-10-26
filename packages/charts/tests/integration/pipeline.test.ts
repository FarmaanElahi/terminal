import { describe, expect, it } from "vitest";

import { createChartDocument, parseChartDocument, serializeChartDocument } from "../../src/core/document.js";
import { MockFeed, SESSION_INFO, SYMBOL_INFO } from "../../src/core/data.js";
import { ReplayController } from "../../src/core/replay.js";
import { StudyEngine } from "../../src/core/study-engine.js";
import { studyRegistry } from "../../src/core/study-definitions.js";
import type { StudyContext } from "../../src/core/study-types.js";
import { profileOutput, seriesMap } from "../helpers/study-output.js";

describe("chart data → studies → document pipeline", () => {
  const bars = new MockFeed({ count: 500, delay: 0 }).barsFor("NVDA", "1D");
  const context: StudyContext = {
    bars,
    symbol: SYMBOL_INFO.NVDA ?? { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" },
    timeframe: "1D",
    session: SESSION_INFO,
    visible: { from: 250, to: 499 },
  };

  it("evaluates multiple independent studies without cross-contamination", () => {
    const engine = new StudyEngine();
    const instances = [
      studyRegistry.create("sma", { length: 20 }),
      studyRegistry.create("rsi", { length: 14 }),
      studyRegistry.create("macd"),
      studyRegistry.create("vpvr", { bins: 20 }),
    ];
    const evaluations = engine.evaluate(instances, context);
    expect(evaluations).toHaveLength(4);
    expect(evaluations.every((evaluation) => evaluation.error == null)).toBe(true);
    expect(seriesMap(evaluations[0]).sma?.values.length).toBe(bars.length);
    expect(profileOutput(evaluations[3])?.bins.length).toBe(20);
    expect(seriesMap(evaluations[0]).sma?.values).not.toBe(seriesMap(evaluations[2]).macd?.values);
  });

  it("builds replay and document state from one fixture", () => {
    const replay = new ReplayController(bars, 399);
    expect(replay.bars).toHaveLength(400);
    const document = createChartDocument({
      symbol: "NVDA",
      timeframe: "1D",
      chartType: "candle",
      theme: "dark",
      studies: [{ id: "sma-1", type: "sma", inputs: { source: "close", length: 20 } }],
      drawings: { "NVDA|1D": [] },
    });
    const restored = parseChartDocument(serializeChartDocument(document));
    expect(restored?.studies[0]?.inputs["length"]).toBe(20);
  });
});
