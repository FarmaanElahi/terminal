import { describe, expect, it } from "vitest";

import { generateDailyBars, SESSION_INFO, SYMBOL_INFO } from "../../src/core/data.js";
import { studyRegistry } from "../../src/core/study-definitions.js";
import { StudyEngine } from "../../src/core/study-engine.js";
import {
  StudyPlotDisplayTarget,
  effectiveStudyConfig,
  studyPlotContributesToScale,
  studyPlotDisplay,
  studyPlotIsAlertable,
  studyPlotIsAlertableForInstance,
  studyPlotOutputKind,
  studyValueDomain,
} from "../../src/core/study-types.js";
import type { StudyContext } from "../../src/core/study-types.js";
import { profileOutput, seriesMap } from "../helpers/study-output.js";

const bars = generateDailyBars("NVDA", 200);
const context: StudyContext = {
  bars,
  symbol: SYMBOL_INFO.NVDA ?? { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" },
  timeframe: "1D",
  session: SESSION_INFO,
  visible: { from: 0, to: bars.length - 1 },
};
const engine = new StudyEngine();

describe("study descriptor and output taxonomy", () => {
  it("resolves display targets for series and structural outputs", () => {
    const supertrend = studyRegistry.get("supertrend");
    expect(supertrend).toBeTruthy();
    if (!supertrend) return;
    const line = supertrend.plots.find((plot) => plot.id === "line");
    const direction = supertrend.plots.find((plot) => plot.id === "direction");
    expect(line).toBeTruthy();
    expect(direction).toBeTruthy();
    if (!line || !direction) return;

    const seriesDisplay = studyPlotDisplay(line);
    expect(seriesDisplay & StudyPlotDisplayTarget.Pane).toBe(StudyPlotDisplayTarget.Pane);
    expect(seriesDisplay & StudyPlotDisplayTarget.DataWindow).toBe(StudyPlotDisplayTarget.DataWindow);
    expect(seriesDisplay & StudyPlotDisplayTarget.PriceScale).toBe(StudyPlotDisplayTarget.PriceScale);
    expect(seriesDisplay & StudyPlotDisplayTarget.StatusLine).toBe(StudyPlotDisplayTarget.StatusLine);

    expect(studyPlotDisplay(direction)).toBe(StudyPlotDisplayTarget.None);
    expect(studyPlotDisplay(direction) & StudyPlotDisplayTarget.Pane).toBe(0);
  });

  it("marks structural outputs non-visual and excludes them from scale and alerts", () => {
    const supertrend = studyRegistry.get("supertrend");
    const bases = studyRegistry.get("bases");
    expect(supertrend).toBeTruthy();
    expect(bases).toBeTruthy();
    if (!supertrend || !bases) return;

    const direction = supertrend.plots.find((plot) => plot.id === "direction");
    const base = bases.plots.find((plot) => plot.id === "base");
    expect(direction).toBeTruthy();
    expect(base).toBeTruthy();
    if (!direction || !base) return;

    expect(studyPlotOutputKind(direction)).toBe("structural");
    expect(studyPlotDisplay(direction)).toBe(StudyPlotDisplayTarget.None);
    expect(studyPlotContributesToScale(direction)).toBe(false);
    expect(studyPlotIsAlertable(direction)).toBe(false);
    expect(studyPlotContributesToScale(base)).toBe(false);
    expect(studyPlotIsAlertable(base)).toBe(false);
    expect(studyPlotContributesToScale(supertrend.plots[0]!)).toBe(true);
  });

  it("scales price-bearing plots but not relative markers or hidden surfaces", () => {
    const relative = {
      id: "marker",
      title: "Marker",
      type: "marker" as const,
      color: "accent",
      markerLocation: "above_bar" as const,
      scaleContribution: "none" as const,
    };
    const absolute = {
      id: "absolute",
      title: "Absolute marker",
      type: "marker" as const,
      color: "accent",
      markerLocation: "absolute" as const,
      scaleContribution: "price" as const,
    };
    const line = { id: "line", title: "Line", type: "line" as const, color: "series" };
    expect(studyPlotContributesToScale(relative)).toBe(false);
    expect(studyPlotContributesToScale(absolute)).toBe(true);
    expect(studyPlotContributesToScale({ ...line, display: StudyPlotDisplayTarget.DataWindow })).toBe(false);
    expect(studyPlotContributesToScale({ ...line, display: StudyPlotDisplayTarget.Pane })).toBe(true);
    expect(studyPlotContributesToScale({ ...line, scaleContribution: "none" })).toBe(false);
  });

  it("keeps ordinary scalar plots alertable and rejects hidden/structural instances", () => {
    const rsi = studyRegistry.get("rsi");
    const supertrend = studyRegistry.get("supertrend");
    expect(rsi).toBeTruthy();
    expect(supertrend).toBeTruthy();
    if (!rsi || !supertrend) return;

    const rsiEvaluation = engine.evaluateOne(studyRegistry.create("rsi"), context);
    const stEvaluation = engine.evaluateOne(studyRegistry.create("supertrend"), context);
    expect(studyPlotIsAlertableForInstance(rsi, rsiEvaluation.instance, "rsi", seriesMap(rsiEvaluation).rsi)).toBe(true);
    expect(studyPlotIsAlertableForInstance(supertrend, stEvaluation.instance, "direction", seriesMap(stEvaluation).direction)).toBe(false);
    expect(studyPlotIsAlertableForInstance(rsi, { ...rsiEvaluation.instance, visible: false }, "rsi", seriesMap(rsiEvaluation).rsi)).toBe(false);
    expect(studyPlotIsAlertableForInstance(
      rsi,
      { ...rsiEvaluation.instance, plots: { rsi: { visible: false } } },
      "rsi",
      seriesMap(rsiEvaluation).rsi,
    )).toBe(false);
  });

  it("exposes value-domain and unit metadata", () => {
    expect(studyValueDomain(studyRegistry.get("macd")!)).toBe("price");
    expect(studyValueDomain(studyRegistry.get("cmf")!)).toBe("ratio");
    expect(studyValueDomain(studyRegistry.get("wpr")!)).toBe("oscillator");
    expect(studyValueDomain(studyRegistry.get("obv")!)).toBe("volume");
    expect(studyValueDomain(studyRegistry.get("bases")!)).toBe("flag");
    expect(studyRegistry.get("wpr")?.unit).toBe("%R");
    expect(studyRegistry.get("cmf")?.unit).toBe("ratio");
    const config = effectiveStudyConfig(studyRegistry.create("cmf"), studyRegistry.get("cmf")!);
    expect(config.valueDomain).toBe("ratio");
    expect(config.unit).toBe("ratio");
  });
});
