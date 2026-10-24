import { beforeEach, describe, expect, it } from "vitest";

import { AtlasChart } from "../../src/chart.js";
import type { ChartFeed } from "../../src/chart.js";
import type { PaneLayoutState, PaneScaleState } from "../../src/core/pane-layout.js";
import type { Bar } from "../../src/core/types.js";
import { createHost, flushAnimationFrames, installFakeDom } from "../helpers/fake-dom.js";

const bars: Bar[] = Array.from({ length: 20 }, (_, index) => ({
  t: Date.UTC(2024, 0, 1 + index),
  o: 100 + index,
  h: 101 + index,
  l: 99 + index,
  c: 100.5 + index,
  v: 1_000 + index,
}));

function feedFor(source: Bar[] = bars): ChartFeed {
  return {
    loadBars: async (request) => ({ bars: source, requestId: request.requestId }),
    timeframeConfig: {
      supportedTimeframes: ["1D", "1W"],
      defaultTimeframe: "1D",
      baseTimeframe: "1D",
    },
  };
}

async function createChart(options: ConstructorParameters<typeof AtlasChart>[1] = {}): Promise<AtlasChart> {
  const chart = new AtlasChart(createHost(), {
    feed: feedFor(),
    symbol: "NVDA",
    timeframe: "1D",
    ...options,
  });
  await chart.whenReady();
  flushAnimationFrames();
  return chart;
}

function mainScale(chart: AtlasChart): PaneScaleState {
  const pane = chart.getPaneLayout().panes.find((item) => item.main);
  const scale = pane?.scales.find((item) => item.mode === "price" || item.mode === "percent");
  if (!scale) throw new Error("missing main scale");
  return scale;
}

function setManualRange(chart: AtlasChart, min: number, max: number): void {
  const layout: PaneLayoutState = chart.getPaneLayout();
  const pane = layout.panes.find((item) => item.main);
  const scale = pane?.scales.find((item) => item.mode === "price" || item.mode === "percent");
  if (!pane || !scale) throw new Error("missing main scale");
  scale.min = min;
  scale.max = max;
  chart.setPaneLayout(layout);
  flushAnimationFrames();
}

beforeEach(() => {
  installFakeDom();
});

describe("T02 Step 2 runtime autoscale", () => {
  it("uses height margins (10/8), clamps to 30, and honors explicit margins", async () => {
    const chart = await createChart();
    const layout = chart.layout;
    if (!layout) throw new Error("missing layout");

    const highY = chart.priceScale.toY(120);
    const lowY = chart.priceScale.toY(99);
    expect((highY - layout.main.top) / layout.main.height).toBeCloseTo(0.1, 3);
    expect((lowY - layout.main.top) / layout.main.height).toBeCloseTo(0.92, 3);

    chart.setSettings({ margins: { topPercent: 0, bottomPercent: 0 } });
    flushAnimationFrames();
    expect(chart.priceScale.toY(120)).toBeCloseTo(layout.main.top, 5);
    expect(chart.priceScale.toY(99)).toBeCloseTo(layout.main.top + layout.main.height, 5);

    chart.setSettings({ margins: { topPercent: 100, bottomPercent: 100 } });
    flushAnimationFrames();
    expect(chart.getSettings().margins.topPercent).toBe(30);
    expect(chart.getSettings().margins.bottomPercent).toBe(30);
    // Non-default settings keep legacy range-padding semantics: 30/30 range
    // converts to 18.75% height margins.
    expect((chart.priceScale.toY(120) - layout.main.top) / layout.main.height).toBeCloseTo(0.1875, 3);
    expect((chart.priceScale.toY(99) - layout.main.top) / layout.main.height).toBeCloseTo(0.8125, 3);
  });

  it("includes finite zero in log autoscale", async () => {
    const zeroBars: Bar[] = [
      { t: Date.UTC(2024, 0, 1), o: 0, h: 1, l: 0, c: 0.5, v: 1 },
      { t: Date.UTC(2024, 0, 2), o: 1, h: 2, l: 0.5, c: 1.5, v: 1 },
    ];
    const chart = await createChart({ feed: feedFor(zeroBars) });
    chart.setScaleMode("log");
    flushAnimationFrames();
    const layout = chart.layout;
    if (!layout) throw new Error("missing layout");
    expect(chart.priceScale.mode).toBe("log");
    const zeroY = chart.priceScale.toY(0);
    expect(zeroY).toBeGreaterThanOrEqual(layout.main.top);
    expect(zeroY).toBeLessThanOrEqual(layout.main.top + layout.main.height);
  });

  it("excludes compare sources when scaleSeriesOnly is enabled", async () => {
    const chart = await createChart();
    const compareBars = bars.map((bar) => ({
      ...bar,
      o: 1000,
      h: 1001,
      l: 999,
      c: 1000,
    }));
    chart.setCompareSeries([{ id: "cmp", symbol: "CMP", bars: compareBars, normalization: "price" }]);
    flushAnimationFrames();
    expect(chart.priceScale.max).toBeGreaterThan(500);

    const layout = chart.getPaneLayout();
    const main = layout.panes.find((pane) => pane.main);
    const scale = main?.scales.find((item) => item.mode === "price");
    if (!scale) throw new Error("missing main scale");
    scale.scaleSeriesOnly = true;
    chart.setPaneLayout(layout);
    flushAnimationFrames();
    expect(chart.priceScale.max).toBeLessThan(200);
  });

  it("excludes raw-price compare/studies from a drawdown axis", async () => {
    const chart = await createChart();
    chart.addStudy("sma", { length: 3 });
    chart.setCompareSeries([{
      id: "cmp",
      symbol: "CMP",
      bars: bars.map((bar) => ({ ...bar, o: 1000, h: 1001, l: 999, c: 1000 })),
      normalization: "price",
    }]);
    chart.setChartType("drawdown");
    flushAnimationFrames();
    expect(chart.priceScale.mode).toBe("linear");
    expect(chart.priceScale.max).toBeLessThan(10);
    expect(chart.priceScale.min).toBeLessThanOrEqual(0);
  });

  it("resolves percent base rightward from a zero first bar", async () => {
    const zeroFirst: Bar[] = [
      { t: Date.UTC(2024, 0, 1), o: 0, h: 0, l: 0, c: 0, v: 1 },
      { t: Date.UTC(2024, 0, 2), o: 100, h: 101, l: 99, c: 100, v: 1 },
      { t: Date.UTC(2024, 0, 3), o: 105, h: 111, l: 104, c: 110, v: 1 },
    ];
    const chart = await createChart({ feed: feedFor(zeroFirst) });
    chart.setScaleMode("percent");
    flushAnimationFrames();
    expect(chart.priceScale.mode).toBe("percent");
    expect(Number.isFinite(chart.priceScale.min)).toBe(true);
    expect(Number.isFinite(chart.priceScale.max)).toBe(true);
    // Base 100 gives roughly -100..+10 before margins; base 1 would collapse
    // into a five-digit percentage range.
    expect(chart.priceScale.max - chart.priceScale.min).toBeLessThan(500);
  });

  it("discards manual range on entering percent and does not restore it on leaving", async () => {
    const chart = await createChart();
    setManualRange(chart, 100, 200);
    expect(mainScale(chart).min).toBe(100);

    chart.setScaleMode("percent");
    flushAnimationFrames();
    expect(chart.priceScale.mode).toBe("percent");
    expect(mainScale(chart).min).toBeNull();
    expect(mainScale(chart).max).toBeNull();
    expect(chart.priceScale.manual).toBe(false);

    chart.setScaleMode("linear");
    flushAnimationFrames();
    expect(chart.priceScale.mode).toBe("linear");
    expect(mainScale(chart).min).toBeNull();
    expect(mainScale(chart).max).toBeNull();
    expect(chart.priceScale.manual).toBe(false);

    setManualRange(chart, 100, 200);
    chart.setSettings({ scales: { mode: "percent" } });
    flushAnimationFrames();
    expect(chart.priceScale.mode).toBe("percent");
    expect(mainScale(chart).min).toBeNull();
    expect(mainScale(chart).max).toBeNull();

    chart.setSettings({ scales: { mode: "linear" } });
    flushAnimationFrames();
    expect(chart.priceScale.mode).toBe("linear");
    expect(mainScale(chart).min).toBeNull();
    expect(mainScale(chart).max).toBeNull();
  });

  it("converts a manual range across normal<->log", async () => {
    const chart = await createChart();
    setManualRange(chart, 100, 200);

    chart.setScaleMode("log");
    flushAnimationFrames();
    expect(chart.priceScale.mode).toBe("log");
    expect(mainScale(chart).min).toBe(100);
    expect(mainScale(chart).max).toBe(200);
    expect(chart.priceScale.min).toBeCloseTo(Math.log(100), 8);
    expect(chart.priceScale.max).toBeCloseTo(Math.log(200), 8);

    chart.setScaleMode("linear");
    flushAnimationFrames();
    expect(chart.priceScale.mode).toBe("linear");
    expect(mainScale(chart).min).toBe(100);
    expect(mainScale(chart).max).toBe(200);
    expect(chart.priceScale.min).toBeCloseTo(100, 8);
    expect(chart.priceScale.max).toBeCloseTo(200, 8);
  });

  it("clears the same raw range on symbol, timeframe, and chart-type changes", async () => {
    const chart = await createChart();
    setManualRange(chart, 100, 200);
    chart.setSymbol("MSFT");
    expect(mainScale(chart).min).toBeNull();
    expect(mainScale(chart).max).toBeNull();
    await chart.loadData();
    flushAnimationFrames();

    setManualRange(chart, 100, 200);
    chart.setTimeframe("1W");
    expect(mainScale(chart).min).toBeNull();
    expect(mainScale(chart).max).toBeNull();
    await chart.loadData();
    flushAnimationFrames();

    setManualRange(chart, 100, 200);
    chart.setChartType("line");
    expect(mainScale(chart).min).toBeNull();
    expect(mainScale(chart).max).toBeNull();
    flushAnimationFrames();
  });

  it("keeps a manual range when the strict viewport is empty and persists it on a gesture", async () => {
    const chart = await createChart();
    setManualRange(chart, 100, 200);

    // Pan fully past the last bar. The strict visible range is empty, but the
    // raw pane range must still own the projected scale.
    chart.panByBars(10_000);
    flushAnimationFrames();
    expect(chart.priceScale.manual).toBe(true);
    expect(chart.priceScale.min).toBeCloseTo(100, 8);
    expect(chart.priceScale.max).toBeCloseTo(200, 8);
    expect(mainScale(chart).min).toBe(100);
    expect(mainScale(chart).max).toBe(200);
    expect(chart.getPaneScaleControls().find((control) => control.paneId === "main")?.auto).toBe(false);

    // A price gesture after the empty pan must persist the shifted raw range,
    // not the -0.5..0.5 empty-viewport fallback.
    (chart as unknown as { _panPriceByPixels(dy: number): void })._panPriceByPixels(10);
    const persisted = mainScale(chart);
    expect(persisted.min).toBeGreaterThan(90);
    expect(persisted.max).toBeGreaterThan(200);
    expect(persisted.min).not.toBeCloseTo(-0.5, 3);
    expect(persisted.max).not.toBeCloseTo(0.5, 3);
    expect(chart.priceScale.manual).toBe(true);

    const persistedMin = persisted.min;
    const persistedMax = persisted.max;
    if (persistedMin == null || persistedMax == null) {
      throw new Error("manual range was not persisted");
    }
    flushAnimationFrames();
    expect(mainScale(chart).min).toBeCloseTo(persistedMin, 8);
    expect(mainScale(chart).max).toBeCloseTo(persistedMax, 8);
    expect(chart.priceScale.min).toBeCloseTo(persistedMin, 8);
    expect(chart.priceScale.max).toBeCloseTo(persistedMax, 8);
  });
  it("autoscales independent compare sources on their own pane scale", async () => {
    const chart = await createChart();
    const studyId = chart.addStudy("sma");
    expect(chart.createStudyScale(studyId, "right", "price")).toBe(true);
    flushAnimationFrames();
    const study = chart.getStudies().find((instance) => instance.id === studyId);
    const scaleId = study?.scaleId;
    if (!scaleId) throw new Error("missing study scale");

    chart.setCompareSeries([{
      id: "cmp",
      symbol: "CMP",
      scaleId,
      normalization: "price",
      bars: bars.map((bar) => ({ ...bar, o: 1000, h: 1001, l: 999, c: 1000 })),
    }]);
    flushAnimationFrames();

    const scale = chart.paneScales.get(scaleId);
    expect(chart.compareOverlays[0]?.scaleId).toBe(scaleId);
    expect(scale?.max).toBeGreaterThan(1000);
    expect(chart.priceScale.max).toBeLessThan(200);
  });

  it("autoscales compare in a separate study pane", async () => {
    const chart = await createChart();
    const studyId = chart.addStudy("rsi");
    expect(chart.createStudyScale(studyId, "right", "price")).toBe(true);
    flushAnimationFrames();
    const pane = chart.getPaneLayout().panes.find((item) => !item.main);
    const scale = pane?.scales.filter((item) => item.side === "right").at(-1) ?? pane?.scales[0];
    if (!pane || !scale) throw new Error("missing study pane scale");

    chart.setCompareSeries([{
      id: "cmp",
      symbol: "CMP",
      paneId: pane.id,
      scaleId: scale.id,
      normalization: "price",
      bars: bars.map((bar) => ({ ...bar, o: 1000, h: 1001, l: 999, c: 1000 })),
    }]);
    flushAnimationFrames();

    expect(chart.compareOverlays[0]).toMatchObject({ paneId: pane.id, scaleId: scale.id });
    expect(chart.paneScales.get(scale.id)?.max).toBeGreaterThan(1000);
    expect(chart.priceScale.max).toBeLessThan(200);
  });

  it("creates and prunes compare-only panes", async () => {
    const chart = await createChart();
    chart.setCompareSeries([{
      id: "cmp",
      symbol: "CMP",
      normalization: "percent",
      bars: bars.map((bar) => ({ ...bar, o: 1000, h: 1001, l: 999, c: 1000 })),
    }]);
    expect(chart.createComparePane("cmp")).toBe(true);
    flushAnimationFrames();
    const series = chart.compareSeries[0];
    if (!series?.paneId || !series.scaleId) throw new Error("missing compare pane target");
    expect(series.paneId).not.toBe("main");
    expect(chart.compareOverlays[0]?.paneId).toBe(series.paneId);
    expect(chart.paneScales.get(series.scaleId)?.max).toBeGreaterThan(1000);
    expect(chart.renderTargets.some((target) => target.id === `pane:${series.paneId}:compare`)).toBe(true);
    expect(chart.chartSources.some((entry) => entry.source.id === `compare:${series.paneId}`)).toBe(true);

    chart.setCompareSeries([]);
    flushAnimationFrames();
    expect(chart.getPaneLayout().panes.some((pane) => pane.id === series.paneId)).toBe(false);
  });

});
