import { describe, expect, it } from "vitest";

import { generateDailyBars, SESSION_INFO, SYMBOL_INFO } from "../../src/core/data.js";
import { PriceScale } from "../../src/core/scale.js";
import { studyRegistry } from "../../src/core/study-definitions.js";
import { StudyEngine } from "../../src/core/study-engine.js";
import { studyLegendRows } from "../../src/core/study-legend.js";
import type { StudyContext, StudyEvaluation, StudyInstance } from "../../src/core/study-types.js";
import {
  allowedStudyPlotTypes,
  effectiveStudyConfig,
  formatStudyValue,
  normalizeStudyPlotType,
  studyPlotIsAlertable,
  studyPlotValueShape,
} from "../../src/core/study-types.js";
import { THEMES } from "../../src/render/renderer.js";
import {
  layoutStudyPriceLabels,
  studyPriceLabels,
} from "../../src/render/study-output-labels.js";
import {
  studyAreaSegments,
  studyPlotGlyphs,
  studyPlotPath,
} from "../../src/render/study-plot-path.js";
import type { ChartLayout } from "../../src/core/types.js";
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

function withOutput(evaluation: StudyEvaluation): StudyEvaluation {
  return evaluation.outputDraft ? { ...evaluation, output: evaluation.outputDraft as never } : evaluation;
}
const series = { bars, studyIndexAt: (index: number) => index } as unknown as PreparedSeries;
const xFor = (index: number): number => index * 10;
const yFor = (value: number): number => 400 - value * 2;

const layout: ChartLayout = {
  width: 1200,
  height: 800,
  top: 8,
  plotLeft: 0,
  plotRight: 1136,
  plotWidth: 1136,
  plotBottom: 772,
  priceAxisW: 64,
  timeAxisH: 28,
  main: { top: 10, bottom: 600, height: 590 },
  studyPanes: [],
  volumeHeight: 40,
};

describe("study plot renderer contract", () => {
  it("maps legacy plot types to explicit renderers", () => {
    expect(normalizeStudyPlotType("steps")).toBe("stepline");
    expect(normalizeStudyPlotType("step")).toBe("stepline");
    expect(normalizeStudyPlotType("markers")).toBe("circles");
    expect(normalizeStudyPlotType("band")).toBe("area");
    expect(normalizeStudyPlotType("line-breaks")).toBe("line-breaks");
    expect(normalizeStudyPlotType("marker")).toBe("marker");
    expect(normalizeStudyPlotType("bgcolor")).toBe("bgcolor");
    expect(normalizeStudyPlotType("barcolor")).toBe("barcolor");
    expect(normalizeStudyPlotType(undefined)).toBe("line");
  });

  it("derives renderer capabilities from the supplied data shape", () => {
    const scalar = { id: "p", title: "P", type: "line" as const, color: "series" };
    const ohlc = { ...scalar, type: "candle" as const };
    expect(studyPlotValueShape(scalar)).toBe("scalar");
    expect(studyPlotValueShape(ohlc)).toBe("ohlc");
    expect(studyPlotValueShape({ ...scalar, type: "barcolor" as const })).toBe("none");

    expect(allowedStudyPlotTypes(scalar)).toContain("marker");
    expect(allowedStudyPlotTypes(scalar)).not.toContain("candle");
    expect(allowedStudyPlotTypes(ohlc)).toContain("candle");
    expect(allowedStudyPlotTypes(ohlc)).toContain("ohlc");
    expect(studyPlotIsAlertable(scalar)).toBe(true);
    expect(studyPlotIsAlertable(scalar, undefined, "marker")).toBe(false);
    expect(studyPlotIsAlertable(scalar, undefined, "columns")).toBe(true);
    expect(studyPlotIsAlertable(ohlc)).toBe(false);
    expect(studyPlotIsAlertable({ ...scalar, type: "marker" })).toBe(false);
    expect(studyPlotIsAlertable({ ...scalar, type: "barcolor" })).toBe(false);
  });

  it("resolves marker shape, location, size, and offset from the plot definition", () => {
    const definition = {
      id: "marker-test",
      name: "Marker",
      shortName: "MARK",
      category: "custom" as const,
      inputs: [],
      plots: [{
        id: "p",
        title: "P",
        type: "marker" as const,
        color: "series",
        markerShape: "arrow_up" as const,
        markerLocation: "below_bar" as const,
        size: 9,
        offset: 2,
      }],
      pane: "main" as const,
      scale: "price" as const,
      warmup: 0,
      calculate: () => ({ series: { p: { values: [] } } }),
    };
    const config = effectiveStudyConfig({ id: "m", type: "marker-test", inputs: {} }, definition);
    expect(config.plots.p?.type).toBe("marker");
    expect(config.plots.p?.markerShape).toBe("arrow_up");
    expect(config.plots.p?.markerLocation).toBe("below_bar");
    expect(config.plots.p?.size).toBe(9);
    expect(config.plots.p?.offset).toBe(2);
  });

  it("bridges plain line/step/area gaps but splits break variants", () => {
    const values = [1, null, 3];
    expect(studyPlotPath(values, "line", xFor, yFor)).toHaveLength(1);
    expect(studyPlotPath(values, "line", xFor, yFor)[0]).toHaveLength(2);
    expect(studyPlotPath(values, "line-breaks", xFor, yFor)).toHaveLength(2);
    expect(studyPlotPath(values, "area", xFor, yFor)).toHaveLength(1);
    expect(studyPlotPath(values, "area-breaks", xFor, yFor)).toHaveLength(2);
    expect(studyAreaSegments(values, "area").flat()).toHaveLength(2);
    expect(studyAreaSegments(values, "area-breaks")).toHaveLength(2);
  });

  it("emits true horizontal-then-vertical step geometry", () => {
    const points = studyPlotPath([1, 3], "stepline", xFor, yFor)[0] ?? [];
    expect(points).toEqual([
      { x: 0, y: 398 },
      { x: 10, y: 398 },
      { x: 10, y: 394 },
    ]);
    expect(studyPlotPath([1, 3], "step", xFor, yFor)[0]).toEqual(points);
    expect(studyPlotPath([1, null, 3], "step-breaks", xFor, yFor)).toHaveLength(2);
  });

  it("draws point glyphs without a connected path", () => {
    expect(studyPlotPath([1, 2, 3], "circles", xFor, yFor)).toEqual([]);
    expect(studyPlotPath([1, 2, 3], "cross", xFor, yFor)).toEqual([]);
    expect(studyPlotGlyphs([1, null, 3], "circles", xFor, yFor).map((glyph) => glyph.shape)).toEqual(["circle", "circle"]);
    expect(studyPlotGlyphs([1, 2], "cross", xFor, yFor).map((glyph) => glyph.shape)).toEqual(["cross", "cross"]);
    expect(studyPlotGlyphs([1, 2], "step-diamonds", xFor, yFor).map((glyph) => glyph.shape)).toEqual(["diamond", "diamond"]);
  });

  it("keeps columns/histograms on the shared bar-slot contract", () => {
    expect(studyPlotPath([1, 2], "columns", xFor, yFor)).toEqual([]);
    expect(studyPlotGlyphs([1, 2], "histogram", xFor, yFor)).toEqual([]);
  });
});

describe("indicator-level output settings", () => {
  it("resolves indicator flags on the study, not individual plots", () => {
    const ema = studyRegistry.get("ema");
    if (!ema) throw new Error("missing EMA");
    const instance: StudyInstance = {
      id: "ema-flags",
      type: "ema",
      inputs: { length: 10 },
      precision: 3,
      labelsOnPriceScale: true,
      valuesInStatusLine: false,
      inputsInStatusLine: true,
      plots: { ema: { type: "columns", color: "#ff0000" } },
    };
    const config = effectiveStudyConfig(instance, ema);
    expect(config.precision).toBe(3);
    expect(config.labelsOnPriceScale).toBe(true);
    expect(config.valuesInStatusLine).toBe(false);
    expect(config.inputsInStatusLine).toBe(true);
    expect(config.plots.ema?.type).toBe("columns");
    expect(config.plots.ema?.color).toBe("#ff0000");
    expect("precision" in (config.plots.ema ?? {})).toBe(false);
    expect("labelsOnPriceScale" in (config.plots.ema ?? {})).toBe(false);
    expect("valuesInStatusLine" in (config.plots.ema ?? {})).toBe(false);
    expect("inputsInStatusLine" in (config.plots.ema ?? {})).toBe(false);
  });

  it("formats values with the indicator precision", () => {
    expect(formatStudyValue(12.34567, "price", null)).toBe("12.35");
    expect(formatStudyValue(12.34567, "price", 4)).toBe("12.3457");
    expect(formatStudyValue(12.34567, "percent", 1)).toBe("12.3%");
    expect(formatStudyValue(1234, "volume", null)).toBe("1.2K");
  });

  it("exposes indicator flags and precision through legend rows", () => {
    const evaluation = engine.evaluateOne({
      ...studyRegistry.create("ema", { length: 10 }),
      precision: 3,
      valuesInStatusLine: true,
      inputsInStatusLine: true,
    }, context);
    const row = studyLegendRows([withOutput(evaluation)], THEMES.dark, 120)[0];
    expect(row?.precision).toBe(3);
    expect(row?.valuesInStatusLine).toBe(true);
    expect(row?.inputsInStatusLine).toBe(true);
    expect(row?.inputsLabel).toContain("10");
    expect(row?.plots[0]?.type).toBe("line");
    expect(row?.plots[0]?.value).toMatch(/^\d+\.\d{3}$/);

    const silent = studyLegendRows([withOutput(engine.evaluateOne({
      ...studyRegistry.create("ema", { length: 10 }),
      valuesInStatusLine: false,
      inputsInStatusLine: false,
    }, context))], THEMES.dark, 120)[0];
    expect(silent?.valuesInStatusLine).toBe(false);
    expect(silent?.inputsInStatusLine).toBe(false);
    expect(silent?.inputsLabel).toBeUndefined();
  });

  it("emits price labels only when the indicator enables them", () => {
    const priceScale = new PriceScale();
    priceScale.setBounds(layout.main.top, layout.main.height);
    priceScale.setPriceRange(0, 200, 0);
    const ema = studyRegistry.get("ema");
    if (!ema) throw new Error("missing EMA");

    const off = withOutput(engine.evaluateOne({ ...studyRegistry.create("ema"), labelsOnPriceScale: false }, context));
    expect(studyPriceLabels([off], THEMES.dark, { from: 100, to: 299 }, series, priceScale, layout)).toEqual([]);

    const on = withOutput(engine.evaluateOne({
      ...studyRegistry.create("ema"),
      labelsOnPriceScale: true,
      precision: 3,
    }, context));
    const labels = studyPriceLabels([on], THEMES.dark, { from: 100, to: 299 }, series, priceScale, layout);
    expect(labels).toHaveLength(1);
    expect(labels[0]?.plotId).toBe("ema");
    expect(labels[0]?.text).toMatch(/^\d+\.\d{3}$/);
    expect(labels[0]?.y).toBeGreaterThanOrEqual(layout.main.top);
    expect(labels[0]?.y).toBeLessThanOrEqual(layout.main.bottom);
  });

  it("avoids collisions between indicator labels and a reserved last-price chip", () => {
    const priceScale = new PriceScale();
    priceScale.setBounds(layout.main.top, layout.main.height);
    priceScale.setPriceRange(0, 200, 0);
    const evaluation = withOutput(engine.evaluateOne({
      ...studyRegistry.create("ema"),
      labelsOnPriceScale: true,
    }, context));
    const labels = studyPriceLabels([evaluation], THEMES.dark, { from: 100, to: 299 }, series, priceScale, layout);
    if (!labels[0]) throw new Error("expected a label");
    const placed = layoutStudyPriceLabels(
      [labels[0], { ...labels[0], plotId: "second" }],
      layout.main.top + 8,
      layout.main.bottom - 8,
      [{ top: labels[0].y - 9, bottom: labels[0].y + 9 }],
    );
    expect(placed.length).toBeGreaterThan(0);
    for (let index = 1; index < placed.length; index += 1) {
      expect(Math.abs((placed[index]?.y ?? 0) - (placed[index - 1]?.y ?? 0))).toBeGreaterThanOrEqual(14);
    }
  });
});
