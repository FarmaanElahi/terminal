import { describe, expect, it } from "vitest";

import { generateDailyBars, SESSION_INFO, SYMBOL_INFO } from "../../src/core/data.js";
import { ema, sma } from "../../src/core/indicators.js";
import { createChartDocument, parseChartDocument, serializeChartDocument } from "../../src/core/document.js";
import { STUDY_DEFINITIONS, StudyRegistry, studyRegistry } from "../../src/core/study-definitions.js";
import { StudyEngine } from "../../src/core/study-engine.js";
import { studyLegendRows } from "../../src/core/study-legend.js";
import type { StudyContext, StudyEvaluation, StudyInstance } from "../../src/core/study-types.js";
import type { PreparedSeries } from "../../src/core/chart-types.js";
import { studyBandRect } from "../../src/render/study-band.js";
import {
  effectiveStudyConfig,
  normalizeStudyConfig,
  studyContributesToMainAutoscale,
  studyUsesVolumeBand,
} from "../../src/core/study-types.js";
import { THEMES } from "../../src/render/renderer.js";
import { profileOutput, seriesMap } from "../helpers/study-output.js";

const bars = generateDailyBars("NVDA", 320);
const context: StudyContext = {
  bars,
  symbol: SYMBOL_INFO.NVDA ?? { symbol: "NVDA", name: "NVIDIA", exchange: "NASDAQ", currency: "USD", type: "equity" },
  timeframe: "1D",
  session: SESSION_INFO,
  visible: { from: 100, to: 299 },
};
const engine = new StudyEngine();

function withOutput(evaluation: StudyEvaluation): StudyEvaluation {
  return evaluation.outputDraft ? { ...evaluation, output: evaluation.outputDraft as never } : evaluation;
}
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

    const volume = definitionOf("volume");
    const autoVolume = effectiveStudyConfig({ id: "v1", type: "volume", inputs: {}, pane: "auto" }, volume);
    expect(autoVolume.pane).toBe("main");
    expect(autoVolume.scale).toBe("volume");
    expect(autoVolume.band).toBe(true);
    expect(autoVolume.warnings).toEqual([]);

    const forced = effectiveStudyConfig({ id: "v2", type: "volume", inputs: {}, pane: "main", scale: "price" }, volume);
    expect(forced.pane).toBe("main");
    expect(forced.scale).toBe("volume");
    expect(forced.band).toBe(true);
    expect(forced.warnings).toEqual([]);
    const normalizedVolume = normalizeStudyConfig(
      { id: "v3", type: "volume", inputs: {}, pane: "main", scale: "price" },
      volume,
    );
    expect(normalizedVolume.instance.scale).toBe("volume");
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

});

describe("study instances and persistence", () => {
  it("creates unique ids when the same study is added repeatedly", () => {
    const ids = Array.from({ length: 24 }, () => studyRegistry.create("volume").id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("audits volume as a generic main-pane band study", () => {
    const volume = STUDY_DEFINITIONS.find((definition) => definition.id === "volume");
    expect(volume).toBeDefined();
    if (!volume) return;
    expect(volume.pane).toBe("main");
    expect(volume.scale).toBe("volume");
    expect(volume.warmup).toBe(0);
    expect(volume.inputs.map((input) => input.id)).toEqual(["colorByDirection", "maType", "maLength", "showMA"]);
    expect(volume.plots[0]?.type).toBe("columns");
    expect(volume.plots[0]?.slotWidth).toBe(true);
    expect(volume.plots[0]?.slotGap).toBe(1);
    expect(volume.plots[0]?.opacity).toBe(0.5);
    expect(volume.plots[1]?.type).toBe("line");
    expect(volume.plots[1]?.color).toBe("series");
    expect(volume.plots[1]?.opacity).toBe(0.5);
    const evaluation = engine.evaluateOne(studyRegistry.create("volume"), context);
    expect(evaluation.error).toBeNull();
    expect(evaluation.warning).toBeNull();
    const volumes = bars.map((bar) => bar.v);
    expect(seriesMap(evaluation).volume?.values).toEqual(volumes);
    expect(seriesMap(evaluation).volume?.colors).toEqual(
      bars.map((bar) => (bar.c >= bar.o ? "up" : "down")),
    );
    expect(seriesMap(evaluation).ma?.values).toEqual(sma(volumes, 20));
    const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
    expect(config.pane).toBe("main");
    expect(config.band).toBe(true);
    expect(config.plots.volume?.opacity).toBe(0.5);
    expect(config.plots.ma?.opacity).toBe(0.5);
    expect(studyUsesVolumeBand(evaluation)).toBe(true);
    expect(studyContributesToMainAutoscale(evaluation)).toBe(false);

    const emaEval = engine.evaluateOne({
      ...studyRegistry.create("volume"),
      inputs: { maType: "EMA", maLength: 5 },
    }, context);
    expect(seriesMap(emaEval).ma?.values).toEqual(ema(volumes, 5));

    const noMa = engine.evaluateOne({
      ...studyRegistry.create("volume"),
      inputs: { showMA: false },
    }, context);
    expect(seriesMap(noMa).ma).toBeUndefined();
  });

  it("keeps the volume band inside the main chart pane", () => {
    const main = { top: 10, bottom: 410, height: 400 };
    const band = studyBandRect({
      width: 1200,
      height: 800,
      top: 10,
      plotLeft: 0,
      plotRight: 1136,
      plotWidth: 1136,
      plotBottom: 772,
      priceAxisW: 64,
      timeAxisH: 28,
      main,
      studyPanes: [],
      volumeHeight: 56,
    });
    expect(band.top).toBe(main.bottom - 56);
    expect(band.bottom).toBe(main.bottom);
    expect(band.height).toBe(56);
    expect(band.top).toBeGreaterThan(main.top);
  });

  it("round trips volume config, plot styles, and duplicate instances", () => {
    const studies: StudyInstance[] = [
      {
        id: "volume-1",
        type: "volume",
        inputs: {},
        visible: true,
        pane: "main",
        scale: "volume",
        precision: 2,
        labelsOnPriceScale: true,
        valuesInStatusLine: true,
        inputsInStatusLine: true,
        plots: { volume: { type: "columns", color: "#ff0000", width: 3, dash: "dashed", visible: false } },
      },
      {
        id: "volume-2",
        type: "volume",
        inputs: {},
        visible: false,
        pane: "main",
        scale: "volume",
        precision: null,
        labelsOnPriceScale: false,
        valuesInStatusLine: false,
        inputsInStatusLine: false,
        plots: { volume: { type: "columns", color: "#00ff00", opacity: 0.5 } },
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
    expect(parsed?.studies).toHaveLength(2);
    expect(parsed?.studies[0]?.pane).toBe("main");
    expect(parsed?.studies[0]?.scale).toBe("volume");
    expect(parsed?.studies[0]?.precision).toBe(2);
    expect(parsed?.studies[0]?.labelsOnPriceScale).toBe(true);
    expect(parsed?.studies[0]?.valuesInStatusLine).toBe(true);
    expect(parsed?.studies[0]?.inputsInStatusLine).toBe(true);
    expect(parsed?.studies[0]?.styleOverrides?.volume?.render).toBe("columns");
    expect(parsed?.studies[0]?.outputVisibility?.volume).toBe(false);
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
    const evaluations: StudyEvaluation[] = [smaShort, smaLong, hidden, error, isolated, profile].map(withOutput);
    const index = 120;
    const rows = studyLegendRows(evaluations, THEMES.dark, index);

    expect(rows).toHaveLength(6);
    expect(rows[0]?.label).toBe("SMA 5");
    expect(rows[1]?.label).toBe("SMA 10");
    expect(rows[0]?.plots[0]?.value).toMatch(/^-?\d+\.\d{2}$/);
    expect(rows[0]?.value).not.toBe(rows[1]?.value);
    expect(rows[2]?.visible).toBe(false);
    expect(rows[3]?.error).toContain("Unknown study type");
    expect(rows[4]?.warning).toContain("main price scale");
    expect(rows[4]?.pane).toBe("separate");
    expect(rows[5]?.value).toContain("POC");
    expect(rows[0]?.color.startsWith("#")).toBe(true);
  });

  it("uses plot style overrides for legend colors", () => {
    const evaluation = engine.evaluateOne({
      ...studyRegistry.create("ema", { length: 10 }),
      plots: { ema: { color: "#ff0000" } },
    }, context);
    const row = studyLegendRows([withOutput(evaluation)], THEMES.dark, 120)[0];
    expect(row?.color).toBe("#ff0000");
    expect(row?.plots[0]?.color).toBe("#ff0000");
  });

  it("exposes authoritative pane ownership and band status", () => {
    const attached = engine.evaluateOne({
      ...studyRegistry.create("ema"),
      pane: "separate",
      scale: "price",
      paneId: "pane-9",
      scaleId: "scale-9",
    }, context);
    const volume = engine.evaluateOne({
      ...studyRegistry.create("volume"),
      pane: "main",
      scale: "volume",
      paneId: "main",
      scaleId: null,
    }, context);
    const rows = studyLegendRows([attached, volume].map(withOutput), THEMES.dark, 120);
    expect(rows[0]?.paneId).toBe("pane-9");
    expect(rows[0]?.band).toBe(false);
    expect(rows[1]?.paneId).toBe("main");
    expect(rows[1]?.band).toBe(true);
  });
});
