import { describe, expect, it } from "vitest";

import { PriceScale, TimeScale } from "../../src/core/scale.js";
import type {
  StudyDefinition,
  StudyEvaluation,
  StudyInstance,
  StudyPlotType,
} from "../../src/core/study-types.js";
import { THEMES } from "../../src/render/renderer.js";
import type { RenderState } from "../../src/render/renderer.js";
import { hitTestStudyPlot } from "../../src/render/study-hit-test.js";
import { buildStudyRenderItems } from "../../src/render/study-renderer.js";
import { resolvedStudyPriceLabels } from "../../src/render/renderer.js";
import type { Bar, ChartLayout } from "../../src/core/types.js";
import type { PreparedSeries } from "../../src/core/chart-types.js";

const layout: ChartLayout = {
  width: 600,
  height: 240,
  top: 0,
  plotLeft: 0,
  plotRight: 500,
  plotWidth: 500,
  plotBottom: 210,
  priceAxisW: 70,
  timeAxisH: 30,
  main: { top: 0, bottom: 200, height: 200 },
  studyPanes: [{ id: "rsi-1", title: "RSI", top: 202, bottom: 210, height: 8 }],
  volumeHeight: 40,
};

const priceScale = new PriceScale();
priceScale.setBounds(0, 200);
priceScale.setPriceRange(0, 100, 0);
const timeScale = new TimeScale();
timeScale.setBounds(0, 500);
timeScale.barSpacing = 8;
timeScale.firstBar = 0;

function bars(length: number): Bar[] {
  return Array.from({ length }, (_, index) => ({
    t: index,
    o: 50,
    h: 51,
    l: 49,
    c: 50,
    v: 10,
  }));
}

function series(length: number): PreparedSeries {
  return {
    bars: bars(length),
    studyIndexAt: (index: number) => index,
  } as unknown as PreparedSeries;
}

function evaluation(
  type: string,
  plotType: StudyPlotType,
  values: (number | null)[],
  options: Partial<StudyInstance> & { band?: boolean; color?: string } = {},
): StudyEvaluation {
  const definition: StudyDefinition = {
    id: type,
    name: type,
    shortName: type.toUpperCase(),
    category: "custom",
    inputs: [],
    plots: [{
      id: "p",
      title: "Plot",
      type: plotType,
      color: options.color ?? "series",
      slotWidth: type === "volume",
    }],
    pane: options.band ? "main" : "main",
    scale: options.band ? "volume" : "price",
    band: options.band,
    warmup: 0,
    calculate: () => ({ plots: { p: { values } } }),
  };
  return {
    instance: {
      id: options.id ?? type,
      type,
      inputs: {},
      ...options,
    },
    definition,
    result: { plots: { p: { values } } },
    error: null,
    warning: null,
    durationMs: 0,
  };
}

function state(evaluations: StudyEvaluation[]): RenderState {
  const prepared = series(Math.max(...evaluations.map((item) => item.result.plots.p?.values.length ?? 1), 1));
  return {
    layout,
    theme: THEMES.dark,
    priceScale,
    timeScale,
    bars: prepared.bars,
    series: prepared,
    options: {},
    chartType: "candle",
    visible: { from: 0, to: prepared.bars.length - 1 },
    studyEvaluations: evaluations,
    timeframe: "1D",
    symbol: "NVDA",
    hover: null,
    lastBar: prepared.bars[prepared.bars.length - 1] ?? null,
    drawings: [],
    selectedId: null,
    hoveredHandle: null,
    pending: null,
    alerts: [],
    alertMarkers: [],
    showCurrentPrice: true,
    timeAt: (index) => prepared.bars[index]?.t ?? 0,
    screenFor: () => [],
  };
}

describe("study plot hit testing", () => {
  it("hits lines, steps, and area fills with the rendered geometry", () => {
    const line = evaluation("line-test", "line", [10, 20, 30]);
    const lineState = state([line]);
    expect(hitTestStudyPlot(lineState, { x: 10, y: priceScale.toY(20) })?.plotId).toBe("p");
    expect(hitTestStudyPlot(lineState, { x: 10, y: priceScale.toY(80) })).toBeNull();

    const step = evaluation("step-test", "step", [10, 20]);
    expect(hitTestStudyPlot(state([step]), { x: 5, y: priceScale.toY(10) })?.plotId).toBe("p");

    const area = evaluation("area-test", "area", [10, 20]);
    const areaState = state([area]);
    expect(hitTestStudyPlot(areaState, { x: 5, y: 190 })?.plotId).toBe("p");
  });

  it("hits filled bars, crosses, circles, and volume bands", () => {
    const columns = evaluation("columns-test", "columns", [20, 30]);
    const columnState = state([columns]);
    const x = columnState.timeScale.xForIndex(0);
    const y = priceScale.toY(20);
    expect(hitTestStudyPlot(columnState, { x, y })?.plotId).toBe("p");

    const circle = evaluation("circles-test", "circles", [20]);
    const circleState = state([circle]);
    expect(hitTestStudyPlot(circleState, { x: 0, y: priceScale.toY(20) })?.plotId).toBe("p");

    const cross = evaluation("cross-test", "cross", [20]);
    const crossState = state([cross]);
    expect(hitTestStudyPlot(crossState, { x: 0, y: priceScale.toY(20) })?.plotId).toBe("p");

    const volume = evaluation("volume", "columns", [100, 200], { band: true, id: "volume-1" });
    const volumeState = state([volume]);
    const bandY = 200 - (200 / 200) * (layout.volumeHeight - 2);
    expect(hitTestStudyPlot(volumeState, { x: 10, y: bandY })?.studyId).toBe("volume-1");

    const marker = evaluation("marker-test", "marker", [20, null, null]);
    const markerState = state([marker]);
    const markerY = priceScale.toY(51) - 9;
    expect(hitTestStudyPlot(markerState, { x: markerState.timeScale.xForIndex(0), y: markerY })?.plotId).toBe("p");
    expect(hitTestStudyPlot(markerState, { x: markerState.timeScale.xForIndex(2), y: markerY })).toBeNull();
  });

  it("returns the most recently painted overlapping plot and ignores hidden/error studies", () => {
    const first = evaluation("first", "line", [10, 20], { id: "first-id" });
    const second = evaluation("second", "line", [10, 20], { id: "second-id" });
    const overlapping = state([first, second]);
    expect(hitTestStudyPlot(overlapping, { x: 10, y: priceScale.toY(20) })?.studyId).toBe("second-id");

    const hidden = evaluation("hidden", "line", [10, 20], { id: "hidden-id", visible: false });
    expect(hitTestStudyPlot(state([hidden]), { x: 10, y: priceScale.toY(20) })).toBeNull();

    const error = { ...second, id: "error-id", error: { studyId: "x", code: "calculate" as const, message: "x" } };
    expect(hitTestStudyPlot(state([error]), { x: 10, y: priceScale.toY(20) })).toBeNull();
  });

  it("does not hit outside the relevant pane, but hits indicator price labels", () => {
    const line = evaluation("line-test", "line", [10, 20]);
    expect(hitTestStudyPlot(state([line]), { x: 10, y: 240 })).toBeNull();

    const labeled = evaluation("ema", "line", [10, 20], { id: "ema-id", labelsOnPriceScale: true, precision: 2 });
    const labeledState = state([labeled]);
    const label = resolvedStudyPriceLabels(labeledState)[0];
    if (!label) throw new Error("expected a price label");
    const hit = hitTestStudyPlot(labeledState, { x: layout.plotRight + 10, y: label.y });
    expect(hit?.studyId).toBe("ema-id");
    expect(hit?.kind).toBe("price-label");
  });
});

describe("study render-item hit parity", () => {
  it("hits the exact path items produced by the paint builder", () => {
    const line = evaluation("line-test", "line", [10, 20, 30]);
    const lineState = state([line]);
    const items = buildStudyRenderItems(lineState, line, layout.main, priceScale, 0);
    const item = items.find((entry) => entry.kind === "path");
    if (!item || item.kind !== "path") throw new Error("expected a path item");
    const a = item.points[0];
    const b = item.points[1];
    if (!a || !b) throw new Error("expected path points");
    const point = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    expect(hitTestStudyPlot(lineState, point)?.plotId).toBe("p");
  });
});
