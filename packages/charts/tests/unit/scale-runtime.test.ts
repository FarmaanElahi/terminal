import { beforeEach, describe, expect, it } from "vitest";

import { AtlasChart } from "../../src/chart.js";
import type { ChartFeed } from "../../src/chart.js";
import type { PaneLayoutState, PaneScaleState } from "../../src/core/pane-layout.js";
import { toLog } from "../../src/core/scale-model.js";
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
  const scale = pane?.scales.find((item) => item.domain === "price");
  if (!scale) throw new Error("missing main scale");
  return scale;
}

function setManualRange(chart: AtlasChart, min: number, max: number): void {
  const layout: PaneLayoutState = chart.getPaneLayout();
  const pane = layout.panes.find((item) => item.main);
  const scale = pane?.scales.find((item) => item.domain === "price");
  if (!pane || !scale) throw new Error("missing main scale");
  scale.manualRange = { min, max };
  scale.autoScale = false;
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
    expect(mainScale(chart).manualRange?.min).toBe(100);

    chart.setScaleMode("percent");
    flushAnimationFrames();
    expect(chart.priceScale.mode).toBe("percent");
    expect(mainScale(chart).manualRange).toBeNull();
    expect(chart.priceScale.manual).toBe(false);

    chart.setScaleMode("linear");
    flushAnimationFrames();
    expect(chart.priceScale.mode).toBe("normal");
    expect(mainScale(chart).manualRange).toBeNull();
    expect(chart.priceScale.manual).toBe(false);

    setManualRange(chart, 100, 200);
    chart.setSettings({ scales: { mode: "percent" } });
    flushAnimationFrames();
    expect(chart.priceScale.mode).toBe("percent");
    expect(mainScale(chart).manualRange).toBeNull();

    chart.setSettings({ scales: { mode: "linear" } });
    flushAnimationFrames();
    expect(chart.priceScale.mode).toBe("normal");
    expect(mainScale(chart).manualRange).toBeNull();
  });

  it("converts a manual range across normal<->log", async () => {
    const chart = await createChart();
    setManualRange(chart, 100, 200);

    chart.setScaleMode("log");
    flushAnimationFrames();
    expect(chart.priceScale.mode).toBe("log");
    expect(mainScale(chart).manualRange?.min).toBe(100);
    expect(mainScale(chart).manualRange?.max).toBe(200);
    expect(chart.priceScale.min).toBeCloseTo(toLog(100) ?? Number.NaN, 8);
    expect(chart.priceScale.max).toBeCloseTo(toLog(200) ?? Number.NaN, 8);

    chart.setScaleMode("linear");
    flushAnimationFrames();
    expect(chart.priceScale.mode).toBe("normal");
    expect(mainScale(chart).manualRange?.min).toBe(100);
    expect(mainScale(chart).manualRange?.max).toBe(200);
    expect(chart.priceScale.min).toBeCloseTo(100, 8);
    expect(chart.priceScale.max).toBeCloseTo(200, 8);
  });

  it("clears the same raw range on symbol, timeframe, and chart-type changes", async () => {
    const chart = await createChart();
    setManualRange(chart, 100, 200);
    chart.setSymbol("MSFT");
    expect(mainScale(chart).manualRange).toBeNull();
    await chart.loadData();
    flushAnimationFrames();

    setManualRange(chart, 100, 200);
    chart.setTimeframe("1W");
    expect(mainScale(chart).manualRange).toBeNull();
    await chart.loadData();
    flushAnimationFrames();

    setManualRange(chart, 100, 200);
    chart.setChartType("line");
    expect(mainScale(chart).manualRange).toBeNull();
    flushAnimationFrames();
  });

  it("keeps a manual range through streaming replace and append updates", async () => {
    const chart = await createChart();
    setManualRange(chart, 100, 200);
    const latest = bars[bars.length - 1]!;

    chart.pushBar({ ...latest, c: latest.c + 1, h: latest.h + 2 });
    flushAnimationFrames();
    expect(mainScale(chart).manualRange).toEqual({ min: 100, max: 200 });
    expect(chart.priceScale.min).toBeCloseTo(100, 8);
    expect(chart.priceScale.max).toBeCloseTo(200, 8);

    chart.pushBar({
      ...latest,
      t: latest.t + 86_400_000,
      o: latest.c,
      h: latest.c + 2,
      l: latest.c - 1,
      c: latest.c + 1,
    });
    flushAnimationFrames();
    expect(mainScale(chart).manualRange).toEqual({ min: 100, max: 200 });
    expect(chart.priceScale.min).toBeCloseTo(100, 8);
    expect(chart.priceScale.max).toBeCloseTo(200, 8);
    expect(chart.getPaneScaleControls().find((control) => control.paneId === "main")?.auto).toBe(false);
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
    expect(mainScale(chart).manualRange?.min).toBe(100);
    expect(mainScale(chart).manualRange?.max).toBe(200);
    expect(chart.getPaneScaleControls().find((control) => control.paneId === "main")?.auto).toBe(false);

    // A price gesture after the empty pan must persist the shifted raw range,
    // not the -0.5..0.5 empty-viewport fallback.
    (chart as unknown as { _panPriceByPixels(dy: number): void })._panPriceByPixels(10);
    const persisted = mainScale(chart);
    expect(persisted.manualRange?.min).toBeGreaterThan(90);
    expect(persisted.manualRange?.max).toBeGreaterThan(200);
    expect(persisted.manualRange?.min).not.toBeCloseTo(-0.5, 3);
    expect(persisted.manualRange?.max).not.toBeCloseTo(0.5, 3);
    expect(chart.priceScale.manual).toBe(true);

    const persistedMin = persisted.manualRange?.min;
    const persistedMax = persisted.manualRange?.max;
    if (persistedMin == null || persistedMax == null) {
      throw new Error("manual range was not persisted");
    }
    flushAnimationFrames();
    expect(mainScale(chart).manualRange?.min).toBeCloseTo(persistedMin, 8);
    expect(mainScale(chart).manualRange?.max).toBeCloseTo(persistedMax, 8);
    expect(chart.priceScale.min).toBeCloseTo(persistedMin, 8);
    expect(chart.priceScale.max).toBeCloseTo(persistedMax, 8);
  });


  it("places study scales in separate axis columns and keeps main autoscale independent", async () => {
    const chart = await createChart();
    const ema = chart.addStudy("ema");
    flushAnimationFrames();
    const mainPane = chart.paneLayout.panes.find((pane) => pane.main);
    expect(mainPane?.scales).toHaveLength(1);
    expect(chart.priceScale.sources.map((source) => source.id).some((id) => id.startsWith(`${ema}:`))).toBe(true);

    expect(chart.createStudyScale(ema, "right", "price")).toBe(true);
    flushAnimationFrames();
    const pane = chart.paneLayout.panes.find((item) => item.main);
    const scales = pane?.scales ?? [];
    expect(scales).toHaveLength(2);
    expect(scales.filter((scale) => scale.side === "right")).toHaveLength(2);
    const emaScaleId = scales.find((scale) => scale.id !== "scale-main-price")?.id;
    if (!emaScaleId) throw new Error("missing study scale");
    expect(chart.paneScales.get(emaScaleId)?.sources.map((source) => source.id).some((id) => id.startsWith(`${ema}:`))).toBe(true);
    expect(chart.priceScale.sources.map((source) => source.id).some((id) => id.startsWith(`${ema}:`))).toBe(false);

    const layoutPane = chart.layout?.panes?.find((item) => item.main);
    expect(layoutPane?.scales).toHaveLength(2);
    expect(layoutPane?.scales.map((scale) => scale.axisX)).toEqual([
      layoutPane?.plotRight,
      (layoutPane?.plotRight ?? 0) + 64,
    ]);
    expect(chart.layout?.rightAxisW).toBe(128);
  });

  it("keeps main-pane volume on a hidden overlay outside price autoscale", async () => {
    const chart = await createChart();
    const volume = chart.addStudy("volume");
    flushAnimationFrames();
    const mainPane = chart.paneLayout.panes.find((pane) => pane.main);
    const overlay = mainPane?.overlayScales?.[volume];
    if (!overlay) throw new Error("missing volume overlay scale");
    expect(mainPane?.scales.some((scale) => scale.id === overlay.id)).toBe(false);
    expect(overlay.axisVisible).toBe(false);
    expect(overlay.domain).toBe("volume");
    expect(chart.priceScale.sources.map((source) => source.id)).not.toContain(volume);
    expect(chart.paneScales.get(overlay.id)?.sources.map((source) => source.id).some((id) => id.startsWith(`${volume}:`))).toBe(true);
    expect(chart.layout?.panes?.find((pane) => pane.main)?.scales.some((scale) => scale.id === overlay.id)).toBe(false);
  });



});
