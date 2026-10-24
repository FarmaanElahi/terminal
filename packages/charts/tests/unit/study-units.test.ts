import { describe, expect, it } from "vitest";

import { generateDailyBars, SESSION_INFO, SYMBOL_INFO } from "../../src/core/data.js";
import { studyRegistry } from "../../src/core/study-definitions.js";
import { StudyEngine } from "../../src/core/study-engine.js";
import { formatStudyValue, studyValueDomain } from "../../src/core/study-types.js";
import type { PreparedSeries } from "../../src/core/chart-types.js";
import type { StudyContext } from "../../src/core/study-types.js";
import { createStudyScale } from "../../src/render/study-renderer.js";

const bars = generateDailyBars("NVDA", 400);
const context: StudyContext = {
  bars,
  symbol: SYMBOL_INFO.NVDA ?? { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" },
  timeframe: "1D",
  session: SESSION_INFO,
  visible: { from: 0, to: bars.length - 1 },
};
const engine = new StudyEngine();
const series = { studyIndexAt: (index: number) => index } as unknown as PreparedSeries;
const pane = { top: 0, bottom: 200, height: 200 };

function scaleOf(id: string) {
  const evaluation = engine.evaluateOne(studyRegistry.create(id), context);
  return createStudyScale(evaluation, pane, context.visible, series);
}

describe("study unit and scale metadata", () => {
  it("uses signed auto-scale for WPR, TSI, CCI, OBV, and CHO instead of clipping at 0..100", () => {
    for (const id of ["wpr", "tsi", "cci", "obv", "cho"]) {
      const scale = scaleOf(id);
      expect(scale.labelMode, id).toBe("price");
      expect(scale.min, id).toBeLessThan(0);
    }
    expect(scaleOf("wpr").max).toBeLessThan(10);
    expect(scaleOf("tsi").max).toBeGreaterThan(0);
    expect(scaleOf("cci").min).toBeLessThan(-100);
  });

  it("uses price-domain scales for MACD and CMF, not percent", () => {
    expect(studyRegistry.get("macd")?.scale).toBe("price");
    expect(studyRegistry.get("cmf")?.scale).toBe("price");
    expect(scaleOf("macd").labelMode).toBe("price");
    expect(scaleOf("cmf").labelMode).toBe("price");
    expect(studyValueDomain(studyRegistry.get("macd")!)).toBe("price");
    expect(studyValueDomain(studyRegistry.get("cmf")!)).toBe("ratio");
  });

  it("keeps BBP/BBW as explicitly declared percent series", () => {
    expect(studyRegistry.get("bbp")?.scale).toBe("percent");
    expect(studyRegistry.get("bbw")?.scale).toBe("percent");
    expect(studyValueDomain(studyRegistry.get("bbp")!)).toBe("percent");
    expect(studyValueDomain(studyRegistry.get("bbw")!)).toBe("percent");
    expect(scaleOf("bbp").labelMode).toBe("percent");
    expect(scaleOf("bbw").labelMode).toBe("percent");
  });

  it("uses a flag/price scale for Bases and formats it without a percent sign", () => {
    expect(studyRegistry.get("bases")?.scale).toBe("price");
    expect(studyValueDomain(studyRegistry.get("bases")!)).toBe("flag");
    expect(scaleOf("bases").labelMode).toBe("price");
    expect(formatStudyValue(0, "price", 0)).toBe("0");
    expect(formatStudyValue(1, "price", 0)).toBe("1");
    expect(formatStudyValue(0, "percent", 0)).toBe("0%");
  });

  it("formats price-difference and ratio values without a percent sign", () => {
    expect(formatStudyValue(-3.435, "price", 2)).toBe("-3.44");
    expect(formatStudyValue(-0.392, "price", 3)).toBe("-0.392");
    expect(formatStudyValue(39.99, "percent", 2)).toBe("39.99%");
  });
});
