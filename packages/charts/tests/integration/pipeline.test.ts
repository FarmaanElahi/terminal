import { describe, expect, it } from "vitest";

import { buildCompareOverlay } from "../../src/core/compare.js";
import { createChartDocument, parseChartDocument, serializeChartDocument } from "../../src/core/document.js";
import { MockFeed, SESSION_INFO, SYMBOL_INFO } from "../../src/core/data.js";
import { ReplayController } from "../../src/core/replay.js";
import { StudyEngine } from "../../src/core/study-engine.js";
import { studyRegistry } from "../../src/core/study-definitions.js";
import type { StudyContext } from "../../src/core/study-types.js";

describe("chart data → studies → document pipeline", () => {
  const bars = new MockFeed({ count: 500, delay: 0 }).snapshot("NVDA", "1D");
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
    expect(evaluations[0]?.result.plots.sma?.values.length).toBe(bars.length);
    expect(evaluations[3]?.result.profile?.bins.length).toBe(20);
    expect(evaluations[0]?.result.plots.sma?.values).not.toBe(evaluations[2]?.result.plots.macd?.values);
  });

  it("builds replay, compare, and document state from one fixture", () => {
    const replay = new ReplayController(bars, 399);
    expect(replay.bars).toHaveLength(400);
    const comparison = bars.map((bar) => ({ ...bar, c: bar.c * 1.05, o: bar.o * 1.05, h: bar.h * 1.05, l: bar.l * 1.05 }));
    const overlay = buildCompareOverlay(replay.bars, { id: "spy", symbol: "SPY", bars: comparison }, 300);
    expect(overlay.points).toHaveLength(400);
    expect(overlay.points.some((point) => point.value != null)).toBe(true);

    const document = createChartDocument({
      symbol: "NVDA",
      timeframe: "1D",
      chartType: "candle",
      theme: "dark",
      studies: [{ id: "sma-1", type: "sma", inputs: { source: "close", length: 20 } }],
      drawings: { "NVDA|1D": [] },
      compare: [{ id: "spy", symbol: "SPY", normalization: "percent", color: "#7DA9D8" }],
    });
    const restored = parseChartDocument(serializeChartDocument(document));
    expect(restored?.studies[0]?.inputs["length"]).toBe(20);
    expect(restored?.compare[0]?.symbol).toBe("SPY");
  });
});
