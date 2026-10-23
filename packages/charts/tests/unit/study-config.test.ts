import { describe, expect, it } from "vitest";

import { generateDailyBars, SESSION_INFO, SYMBOL_INFO } from "../../src/core/data.js";
import { createChartDocument, parseChartDocument, serializeChartDocument } from "../../src/core/document.js";
import { PriceScale } from "../../src/core/scale.js";
import { STUDY_DEFINITIONS, StudyRegistry, studyRegistry } from "../../src/core/study-definitions.js";
import { StudyEngine } from "../../src/core/study-engine.js";
import { studyLegendRows } from "../../src/core/study-legend.js";
import type { StudyContext, StudyEvaluation, StudyInstance } from "../../src/core/study-types.js";
import {
  effectiveStudyConfig,
  normalizeStudyConfig,
  studyContributesToMainAutoscale,
} from "../../src/core/study-types.js";
import { THEMES } from "../../src/render/renderer.js";
import { createStudyScale } from "../../src/render/study-renderer.js";
import type { PreparedSeries } from "../../src/core/chart-types.js";

const bars = generateDailyBars("NVDA", 320);
const context: StudyContext = {
  bars,
  symbol: SYMBOL_INFO.NVDA ?? { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" },
  timeframe: "1D",
  session: SESSION_INFO,
  visible: { from: 100, to: 299 },
};
const engine = new StudyEngine();
const series = { studyIndexAt: (index: number) => index } as unknown as PreparedSeries;
const pane = { top: 100, bottom: 300, height: 200 };

function definitionOf(type: string) {
  const definition = studyRegistry.get(type);
  if (!definition) throw new Error(`missing ${type}`);
  return definition;
}

describe("study pane and scale policy", () => {
  it("resolves auto placement and keeps main studies on the price scale", () => {
    const sma = definitionOf("sma");
    const autoSma = effectiveStudyConfig({ id: "s1", type: "sma", inputs: {}, pane: "auto" }, sma);
    expect(autoSma.pane).toBe("main");
    expect(autoSma.warnings).toEqual([]);

    const rsi = definitionOf("rsi");
    const autoRsi = effectiveStudyConfig({ id: "r1", type: "rsi", inputs: {}, pane: "auto" }, rsi);
    expect(autoRsi.pane).toBe("separate");
    expect(autoRsi.warnings).toEqual([]);
  });

  it("isolates non-price scales forced onto the main pane and surfaces a warning", () => {
    const rsi = definitionOf("rsi");
    const instance: StudyInstance = {
      id: "r-main",
      type: "rsi",
      inputs: {},
      pane: "main",
      scale: "bounded",
    };
    const config = effectiveStudyConfig(instance, rsi);
    expect(config.pane).toBe("separate");
    expect(config.scale).toBe("bounded");
    expect(config.warnings[0]?.code).toBe("pane-scale");
    expect(config.warnings[0]?.message).toContain("main price scale");

    const normalized = normalizeStudyConfig(instance, rsi);
    expect(normalized.instance.pane).toBe("separate");
    expect(normalized.warnings).toHaveLength(1);

    const evaluation = engine.evaluateOne(instance, context);
    expect(evaluation.warning?.code).toBe("pane-scale");
    expect(studyContributesToMainAutoscale(evaluation)).toBe(false);
  });

  it("only lets visible main-pane price studies contribute to main autoscale", () => {
    const sma = engine.evaluateOne(studyRegistry.create("sma"), context);
    expect(studyContributesToMainAutoscale(sma)).toBe(true);

    const separate = engine.evaluateOne({ ...studyRegistry.create("sma"), pane: "separate" }, context);
    expect(studyContributesToMainAutoscale(separate)).toBe(false);

    const hidden = engine.evaluateOne({ ...studyRegistry.create("sma"), visible: false }, context);
    expect(studyContributesToMainAutoscale(hidden)).toBe(false);

    for (const type of ["rsi", "macd", "volume"]) {
      const evaluation = engine.evaluateOne(studyRegistry.create(type), context);
      expect(studyContributesToMainAutoscale(evaluation), type).toBe(false);
    }
  });

  it("builds isolated scales without touching the main price scale", () => {
    const main = new PriceScale();
    main.setBounds(0, 400);
    main.setPriceRange(100, 200, 0.08);
    const before = { min: main.min, max: main.max, manual: main.manual };

    const rsi = engine.evaluateOne(studyRegistry.create("rsi"), context);
    const bounded = createStudyScale(rsi, pane, { from: 0, to: bars.length - 1 }, series);
    expect(bounded.labelMode).toBe("price");
    expect(bounded.min).toBeLessThan(0);
    expect(bounded.max).toBeGreaterThan(100);
    expect({ min: main.min, max: main.max, manual: main.manual }).toEqual(before);

    const volume = engine.evaluateOne(studyRegistry.create("volume"), context);
    const volumeScale = createStudyScale(volume, pane, { from: 0, to: bars.length - 1 }, series);
    expect(volumeScale.labelMode).toBe("volume");
    expect(volumeScale.max).toBeGreaterThan(1000);
    expect({ min: main.min, max: main.max, manual: main.manual }).toEqual(before);

    const macd = engine.evaluateOne(studyRegistry.create("macd"), context);
    const percent = createStudyScale(macd, pane, { from: 0, to: bars.length - 1 }, series);
    expect(percent.labelMode).toBe("percent");
    expect({ min: main.min, max: main.max, manual: main.manual }).toEqual(before);

    const sma = engine.evaluateOne({ ...studyRegistry.create("sma"), pane: "separate", scale: "price" }, context);
    const price = createStudyScale(sma, pane, { from: 0, to: bars.length - 1 }, series);
    expect(price.labelMode).toBe("price");
    expect(price.min).toBeGreaterThan(0);
    expect({ min: main.min, max: main.max, manual: main.manual }).toEqual(before);
  });

  it("uses a price axis for profile panes even when the profile definition is volume-scaled", () => {
    const profile = engine.evaluateOne(studyRegistry.create("vpvr", { bins: 12 }), context);
    const scale = createStudyScale(profile, pane, { from: 100, to: 299 }, series);
    const prices = profile.result.profile?.bins.map((bin) => bin.price) ?? [];
    expect(prices.length).toBe(12);
    expect(scale.labelMode).toBe("price");
    expect(scale.min).toBeLessThanOrEqual(Math.min(...prices));
    expect(scale.max).toBeGreaterThanOrEqual(Math.max(...prices));
  });
});

describe("study instances and persistence", () => {
  it("creates unique ids when the same study is added repeatedly", () => {
    const ids = Array.from({ length: 24 }, () => studyRegistry.create("volume").id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("audits volume as a generic separate-pane volume study", () => {
    const volume = STUDY_DEFINITIONS.find((definition) => definition.id === "volume");
    expect(volume).toBeDefined();
    if (!volume) return;
    expect(volume.pane).toBe("separate");
    expect(volume.scale).toBe("volume");
    expect(volume.warmup).toBe(0);
    expect(volume.inputs.map((input) => input.id)).toEqual(["colorByDirection"]);
    expect(volume.plots[0]?.type).toBe("columns");
    const evaluation = engine.evaluateOne(studyRegistry.create("volume"), context);
    expect(evaluation.error).toBeNull();
    expect(evaluation.result.plots.volume?.values).toEqual(bars.map((bar) => bar.v));
  });

  it("round trips volume config, plot styles, and duplicate instances", () => {
    const studies: StudyInstance[] = [
      {
        id: "volume-1",
        type: "volume",
        inputs: {},
        visible: true,
        pane: "separate",
        scale: "volume",
        plots: { volume: { color: "#ff0000", width: 3, dash: "dashed", visible: false } },
      },
      {
        id: "volume-2",
        type: "volume",
        inputs: {},
        visible: false,
        pane: "separate",
        scale: "volume",
        plots: { volume: { color: "#00ff00", fillOpacity: 0.4 } },
      },
    ];
    const document = createChartDocument({
      symbol: "NVDA",
      timeframe: "1D",
      chartType: "candle",
      theme: "dark",
      studies,
      createdAt: 123,
    });
    const parsed = parseChartDocument(serializeChartDocument(document));
    expect(parsed).not.toBeNull();
    expect(parsed?.studies).toEqual(studies);
    expect(parsed?.studies[0]?.pane).toBe("separate");
    expect(parsed?.studies[0]?.scale).toBe("volume");
    expect(parsed?.studies[1]?.visible).toBe(false);
  });

  it("reports unknown plot overrides as warnings without dropping the study", () => {
    const ema = definitionOf("ema");
    const config = effectiveStudyConfig({
      id: "ema-x",
      type: "ema",
      inputs: {},
      plots: { missing: { color: "#ff0000" } },
    }, ema);
    expect(config.warnings[0]?.code).toBe("unknown-plot");
    expect(config.pane).toBe("main");
  });
});

describe("generic study legend", () => {
  it("includes values, visibility, errors, warnings, and duplicate instance labels", () => {
    const smaShort = engine.evaluateOne(studyRegistry.create("sma", { length: 5 }), context);
    const smaLong = engine.evaluateOne(studyRegistry.create("sma", { length: 10 }), context);
    const hidden = engine.evaluateOne({ ...studyRegistry.create("rsi"), visible: false }, context);
    const error = engine.evaluateOne({ id: "bad", type: "missing", inputs: {} }, context);
    const isolated = engine.evaluateOne(
      { ...studyRegistry.create("rsi"), pane: "main", scale: "bounded" },
      context,
    );
    const profile = engine.evaluateOne(studyRegistry.create("vpvr", { bins: 12 }), context);
    const evaluations: StudyEvaluation[] = [smaShort, smaLong, hidden, error, isolated, profile];
    const index = 120;
    const rows = studyLegendRows(evaluations, THEMES.dark, index);

    expect(rows).toHaveLength(6);
    expect(rows[0]?.label).toBe("SMA 5");
    expect(rows[1]?.label).toBe("SMA 10");
    expect(rows[0]?.plots[0]?.value).toBe(smaShort.result.plots.sma?.values[index]?.toFixed(2));
    expect(rows[0]?.value).not.toBe(rows[1]?.value);
    expect(rows[2]?.visible).toBe(false);
    expect(rows[3]?.error).toContain("Unknown study type");
    expect(rows[4]?.warning).toContain("main price scale");
    expect(rows[4]?.pane).toBe("separate");
    expect(rows[5]?.value).toContain("POC");
    expect(rows[0]?.color.startsWith("#")).toBe(true);
  });
});
