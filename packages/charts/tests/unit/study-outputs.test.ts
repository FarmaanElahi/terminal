import { describe, expect, it } from "vitest";

import { generateDailyBars, SESSION_INFO, SYMBOL_INFO } from "../../src/core/data.js";
import { StudyEngine } from "../../src/core/study-engine.js";
import { StudyRegistry } from "../../src/core/study-definitions.js";
import {
  allowedStudyPlotTypes,
  studyPlotContributesToScale,
  studyPlotIsAlertable,
  studyPlotValueShape,
} from "../../src/core/study-types.js";
import type { StudyContext, StudyDefinition, StudyResult } from "../../src/core/study-types.js";
import {
  drawStudyBackgrounds,
  drawStudySyntheticSeries,
  resolvedStudyBarColors,
} from "../../src/render/study-renderer.js";
import type { StudyPaintState } from "../../src/render/study-renderer.js";
import type { PreparedSeries } from "../../src/core/chart-types.js";
import { PriceScale, TimeScale } from "../../src/core/scale.js";
import { THEMES } from "../../src/render/renderer.js";
import type { ChartLayout } from "../../src/core/types.js";

const bars = generateDailyBars("NVDA", 40);
const context: StudyContext = {
  bars,
  symbol: SYMBOL_INFO.NVDA ?? {
    symbol: "NVDA",
    name: "NVIDIA",
    exchange: "NASDAQ",
    currency: "USD",
    type: "equity",
  },
  timeframe: "1D",
  session: SESSION_INFO,
  visible: { from: 0, to: bars.length - 1 },
};

const series = {
  bars,
  studyIndexAt: (index: number) => index,
} as unknown as PreparedSeries;

function outputDefinition(): StudyDefinition {
  return {
    id: "output-lab",
    name: "Output Lab",
    shortName: "OUT",
    category: "custom",
    inputs: [],
    plots: [
      { id: "line", title: "Line", type: "line", color: "series" },
      {
        id: "markers",
        title: "Markers",
        type: "marker",
        color: "accent",
        markerShape: "arrow_up",
        markerLocation: "below_bar",
        size: 8,
      },
      { id: "chars", title: "Chars", type: "chars", color: "accent", markerLocation: "absolute" },
      { id: "background", title: "Background", type: "bgcolor", color: "upSoft" },
      { id: "source", title: "Source colors", type: "barcolor", color: "series" },
      { id: "synthetic", title: "Synthetic candle", type: "candle", color: "series" },
      { id: "ohlc", title: "Synthetic OHLC", type: "ohlc", color: "series" },
    ],
    pane: "main",
    scale: "price",
    warmup: 0,
    calculate: () => {
      const values = bars.map((bar) => bar.c);
      const result: StudyResult = {
        plots: {
          line: { values, colors: bars.map((_, index) => (index % 2 ? "#ff0000" : "#00ff00")) },
          markers: {
            values: bars.map((bar) => bar.h),
            colors: bars.map(() => "#ffcc00"),
            texts: bars.map((_, index) => (index % 5 === 0 ? "M" : null)),
          },
          chars: {
            values: bars.map((bar) => bar.h),
            texts: bars.map((_, index) => (index % 7 === 0 ? "A" : null)),
          },
          background: {
            values: bars.map((_, index) => (index % 3 === 0 ? 1 : 0)),
            colors: bars.map((_, index) => (index % 3 === 0 ? "rgba(255,0,0,0.1)" : null)),
          },
          source: {
            values: bars.map(() => 1),
            colors: bars.map((bar, index) => (index % 2 ? "#123456" : null)),
            bodyColors: bars.map((bar, index) => (index % 2 ? "#654321" : null)),
            wickColors: bars.map(() => "#abcdef"),
            borderColors: bars.map(() => "#fedcba"),
          },
          synthetic: {
            values,
            open: bars.map((bar) => bar.o),
            high: bars.map((bar) => bar.h),
            low: bars.map((bar) => bar.l),
            close: bars.map((bar) => bar.c),
            bodyColors: bars.map(() => "#111111"),
          },
          ohlc: {
            values,
            open: bars.map((bar) => bar.o),
            high: bars.map((bar) => bar.h),
            low: bars.map((bar) => bar.l),
            close: bars.map((bar) => bar.c),
          },
        },
        bands: [{ upper: 20, lower: 10, fillColor: "seriesSoft", lineColor: "muted", label: "band" }],
        levels: [{ value: 15, label: "mid", color: "muted" }],
        drawings: [
          { kind: "line", index1: 1, value1: 10, index2: 2, value2: 20, color: "#fff" },
          { kind: "label", index: 1, value: 10, text: "hello", style: "label_up" },
          { kind: "box", left: 1, right: -1, top: 20, bottom: 10, fillColor: "#000" },
          {
            kind: "table",
            id: "summary",
            position: "top_right",
            columns: 2,
            rows: 1,
            cells: [{ column: 0, row: 0, text: "close" }, { column: 1, row: 0, text: "10" }],
          },
        ],
      };
      return result;
    },
  };
}

const registry = new StudyRegistry([outputDefinition()]);
const engine = new StudyEngine({ registry });

const layout: ChartLayout = {
  width: 600,
  height: 400,
  top: 0,
  plotLeft: 0,
  plotRight: 500,
  plotWidth: 500,
  plotBottom: 372,
  priceAxisW: 64,
  timeAxisH: 28,
  main: { top: 0, bottom: 300, height: 300 },
  studyPanes: [],
  panes: [{
    id: "main",
    main: true,
    collapsed: false,
    visible: true,
    studyIds: ["lab-1"],
    scales: [],
    top: 0,
    bottom: 300,
    height: 300,
    plotLeft: 0,
    plotRight: 500,
  }],
  volumeHeight: 0,
};

function paintState(evaluation: ReturnType<StudyEngine["evaluateOne"]>): StudyPaintState {
  const priceScale = new PriceScale();
  priceScale.setBounds(0, 300);
  priceScale.setPriceRange(0, 200, 0);
  const timeScale = new TimeScale();
  timeScale.setBounds(0, 500);
  timeScale.barSpacing = 20;
  timeScale.firstBar = 0;
  return {
    layout,
    theme: THEMES.dark,
    priceScale,
    timeScale,
    series,
    visible: { from: 0, to: 4 },
    studyEvaluations: [evaluation],
    chartType: "candle",
  };
}

function recordingContext(calls: string[]): CanvasRenderingContext2D {
  const target: Record<string, unknown> = {};
  return new Proxy(target, {
    get(object, property) {
      if (property === "fillRect" || property === "strokeRect") {
        return () => { calls.push(String(property)); };
      }
      if (property === "fill" || property === "stroke") {
        return () => { calls.push(String(property)); };
      }
      if (typeof Reflect.get(object, property) !== "undefined") return Reflect.get(object, property);
      return () => {};
    },
    set(object, property, value) {
      object[String(property)] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

describe("rich study output contract", () => {
  it("preserves per-bar colors, text, OHLC, and drawing events", () => {
    const evaluation = engine.evaluateOne({ id: "lab-1", type: "output-lab", inputs: {} }, context);
    expect(evaluation.error).toBeNull();
    expect(evaluation.result.plots.line?.colors?.[0]).toBe("#00ff00");
    expect(evaluation.result.plots.markers?.texts?.[0]).toBe("M");
    expect(evaluation.result.plots.chars?.texts?.[0]).toBe("A");
    expect(evaluation.result.plots.synthetic?.open?.[0]).toBe(bars[0]?.o);
    expect(evaluation.result.plots.synthetic?.bodyColors?.[0]).toBe("#111111");
    expect(evaluation.result.bands?.[0]?.upper).toBe(20);
    expect(evaluation.result.levels?.[0]?.label).toBe("mid");
    expect(evaluation.result.drawings?.map((drawing) => drawing.kind)).toEqual([
      "line",
      "label",
      "box",
      "table",
    ]);
  });

  it("classifies outputs by data shape and blocks non-plot alerts", () => {
    const evaluation = engine.evaluateOne({ id: "lab-1", type: "output-lab", inputs: {} }, context);
    const synthetic = evaluation.definition.plots.find((plot) => plot.id === "synthetic");
    const line = evaluation.definition.plots.find((plot) => plot.id === "line");
    const markers = evaluation.definition.plots.find((plot) => plot.id === "markers");
    expect(synthetic && studyPlotValueShape(synthetic, evaluation.result.plots.synthetic)).toBe("ohlc");
    expect(synthetic && studyPlotIsAlertable(synthetic, evaluation.result.plots.synthetic)).toBe(false);
    expect(line && studyPlotIsAlertable(line, evaluation.result.plots.line)).toBe(true);
    expect(markers && studyPlotIsAlertable(markers, evaluation.result.plots.markers)).toBe(false);
    expect(synthetic && allowedStudyPlotTypes(synthetic, evaluation.result.plots.synthetic)).toContain("candle");
    const background = evaluation.definition.plots.find((plot) => plot.id === "background");
    const source = evaluation.definition.plots.find((plot) => plot.id === "source");
    expect(background && studyPlotContributesToScale(background)).toBe(false);
    expect(source && studyPlotContributesToScale(source)).toBe(false);
    expect(line && studyPlotContributesToScale(line)).toBe(true);
  });

  it("resolves source bar colors with component precedence", () => {
    const evaluation = engine.evaluateOne({ id: "lab-1", type: "output-lab", inputs: {} }, context);
    const colors = resolvedStudyBarColors([evaluation], series, { from: 0, to: 4 });
    expect(colors).toBeTruthy();
    expect(colors?.get(0)?.bodyColor).toBeUndefined();
    expect(colors?.get(1)?.color).toBe("#123456");
    expect(colors?.get(1)?.bodyColor).toBe("#654321");
    expect(colors?.get(1)?.wickColor).toBe("#abcdef");
    expect(colors?.get(1)?.borderColor).toBe("#fedcba");
  });

  it("paints structural backgrounds and synthetic candles without confusing their flags", () => {
    const evaluation = engine.evaluateOne(
      { id: "lab-1", type: "output-lab", inputs: {}, paneId: "main" },
      context,
    );
    const state = paintState(evaluation);
    const backgroundCalls: string[] = [];
    drawStudyBackgrounds(recordingContext(backgroundCalls), state);
    expect(backgroundCalls.filter((call) => call === "fillRect").length).toBeGreaterThan(0);

    const syntheticCalls: string[] = [];
    drawStudySyntheticSeries(recordingContext(syntheticCalls), state);
    expect(syntheticCalls.filter((call) => call === "fillRect").length).toBeGreaterThan(0);
    expect(syntheticCalls.filter((call) => call === "stroke").length).toBeGreaterThan(0);
  });
});
