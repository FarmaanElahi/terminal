import { beforeEach, describe, expect, it } from "vitest";

import { AtlasChart } from "../../src/chart.js";
import type { ChartFeed } from "../../src/chart.js";
import { createDrawing } from "../../src/core/drawings.js";
import type { Bar } from "../../src/core/types.js";
import type { RenderScope } from "../../src/render/render-source.js";
import type { RenderState } from "../../src/render/renderer.js";
import { flushAnimationFrames, installFakeDom } from "../helpers/fake-dom.js";

const bars: Bar[] = Array.from({ length: 24 }, (_, index) => ({
  t: Date.UTC(2024, 0, 1 + index),
  o: 100 + index,
  h: 101 + index,
  l: 99 + index,
  c: 100.5 + index,
  v: 1_000 + index,
}));

function feed(): ChartFeed {
  return { loadBars: async (request) => ({ bars, requestId: request.requestId }) };
}

function recordingContext(): { ctx: CanvasRenderingContext2D; clears: () => number } {
  let clears = 0;
  const ctx = new Proxy(
    {},
    {
      get: (_target, property: string) => {
        if (property === "clearRect") return () => { clears += 1; };
        if (property === "measureText") return () => ({ width: 10 });
        if (property === "getTransform") return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
        if (property === "canvas") return {};
        return () => {};
      },
      set: () => true,
    },
  ) as unknown as CanvasRenderingContext2D;
  return { ctx, clears: () => clears };
}

let dom: ReturnType<typeof installFakeDom>;
beforeEach(() => {
  dom = installFakeDom();
});

async function readyChart(): Promise<AtlasChart> {
  const chart = new AtlasChart(document.createElement("div") as unknown as HTMLElement, {
    feed: feed(),
    symbol: "NVDA",
    timeframe: "1D",
  });
  await chart.whenReady();
  flushAnimationFrames();
  return chart;
}

function stateOf(chart: AtlasChart): RenderState {
  return (chart as unknown as { _renderState(): RenderState })._renderState();
}

function scopeFor(chart: AtlasChart, state: RenderState, targetId: string): RenderScope {
  const target = chart.renderTargets.find((item) => item.id === targetId);
  if (!target) throw new Error(`missing target ${targetId}`);
  const info = chart.layers.rendering;
  return {
    target,
    mediaSize: { width: info.mediaWidth, height: info.mediaHeight },
    bitmapSize: { width: info.bitmapWidth, height: info.bitmapHeight },
    hpr: info.hpr,
    vpr: info.vpr,
    degraded: info.degraded,
    pane: state.layout.main,
    viewport: {
      firstBar: state.timeScale.firstBar,
      barSpacing: state.timeScale.barSpacing,
      visibleCount: state.timeScale.visibleCount,
      plotWidth: state.layout.plotWidth,
      plotHeight: state.layout.main.height,
      from: state.visible.from,
      to: state.visible.to,
    },
    revisions: { data: chart.store.revision, style: 0, theme: 0, chartType: 0 },
    scales: { price: 0, time: 0 },
    layoutRevision: 1,
    timezone: "UTC",
    chartState: state,
  };
}

describe("stage-A chart sources", () => {
  it("registers grid/axis/series/studies/drawings/overlay in stack order", async () => {
    const chart = await readyChart();
    expect(chart.chartSources.map((entry) => entry.source.id)).toEqual([
      "grid",
      "axis",
      "study-background",
      "study-band",
      "series",
      "compare",
      "study-plots",
      "drawings",
      "price-lines",
      "crosshair",
    ]);
    const base = chart.registry.viewsForTarget("pane:main:base").map((entry) => entry.sourceId);
    expect(base).toEqual(["study-background", "study-band", "series", "compare", "study-plots"]);
    const top = chart.registry.viewsForTarget("pane:main:top").map((entry) => entry.sourceId);
    expect(top).toEqual(["price-lines", "crosshair"]);
    chart.destroy();
  });

  it("shares one item array between paint-time items and hit testing", async () => {
    const chart = await readyChart();
    const state = stateOf(chart);
    const registration = chart.chartSources.find((entry) => entry.source.id === "series");
    if (!registration) throw new Error("missing series source");
    const scope = scopeFor(chart, state, registration.targetId);
    const renderer = registration.source.renderer(scope);
    if (!renderer) throw new Error("series renderer missing");
    const items = renderer.items();
    expect(renderer.items()).toBe(items);
    const index = Math.max(0, state.visible.from);
    const bar = state.bars[index];
    if (!bar) throw new Error("missing bar");
    const hit = renderer.hitTest?.(
      { x: state.timeScale.xForIndex(index), y: state.priceScale.toY(bar.c) },
      scope,
    );
    expect(hit?.itemId).toBe(`bar:${index}`);
    expect(registration.source.itemsFor(scope)).toBe(items);

    for (const id of ["study-plots", "drawings"]) {
      const entry = chart.chartSources.find((item) => item.source.id === id);
      if (!entry) continue;
      const rendererForSource = entry.source.renderer(scopeFor(chart, state, entry.targetId));
      expect(rendererForSource?.items()).toBe(rendererForSource?.items());
    }

    const first = state.bars[state.visible.from];
    if (first) {
      chart.addDrawing(createDrawing("hline", [{ t: first.t, price: first.c }]));
      const drawingState = stateOf(chart);
      const drawingSource = chart.chartSources.find((entry) => entry.source.id === "drawings");
      if (!drawingSource) throw new Error("missing drawing source");
      const drawingScope = scopeFor(chart, drawingState, drawingSource.targetId);
      const drawingRenderer = drawingSource.source.renderer(drawingScope);
      const drawingHit = drawingRenderer?.hitTest?.(
        { x: drawingState.layout.plotLeft + 20, y: drawingState.priceScale.toY(first.c) },
        drawingScope,
      );
      expect(drawingHit?.itemId).toBe(drawingState.drawings[0]?.id);
    }
    chart.destroy();
  });

  it("paints every source without any layer clear (registry owns clearing)", async () => {
    const chart = await readyChart();
    const state = stateOf(chart);
    for (const registration of chart.chartSources) {
      const scope = scopeFor(chart, state, registration.targetId);
      const renderer = registration.source.renderer(scope);
      if (!renderer) continue;
      const recorder = recordingContext();
      renderer.paint(recorder.ctx, scope);
      expect(recorder.clears()).toBe(0);
    }
    chart.destroy();
  });

  it("keeps cursor invalidation top-only through the real source registry", async () => {
    const chart = await readyChart();
    const frames = chart.stats.frames;
    const data = chart.stats.layerPaints.data;
    const grid = chart.stats.layerPaints.grid;
    const overlay = chart.stats.layerPaints.overlay;
    chart.invalidate("overlay");
    flushAnimationFrames();
    expect(chart.stats.frames).toBe(frames + 1);
    expect(chart.stats.layerPaints.data).toBe(data);
    expect(chart.stats.layerPaints.grid).toBe(grid);
    expect(chart.stats.layerPaints.overlay).toBe(overlay + 1);
    chart.destroy();
  });
});
