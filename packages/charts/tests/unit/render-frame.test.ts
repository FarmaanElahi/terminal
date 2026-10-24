import { beforeEach, describe, expect, it } from "vitest";

import { AtlasChart } from "../../src/chart.js";
import type { ChartFeed } from "../../src/chart.js";
import type { Bar } from "../../src/core/types.js";
import { canvasesIn, flushAnimationFrames, installFakeDom } from "../helpers/fake-dom.js";

const bars: Bar[] = Array.from({ length: 24 }, (_, index) => ({
  t: Date.UTC(2024, 0, 1 + index),
  o: 100 + index,
  h: 101 + index,
  l: 99 + index,
  c: 100.5 + index,
  v: 1_000 + index,
}));

function feed(): ChartFeed {
  return {
    loadBars: async (request) => ({ bars, requestId: request.requestId }),
  };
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

describe("AtlasChart typed frame invalidation", () => {
  it("coalesces repeated cursor invalidations into one frame and leaves the base untouched", async () => {
    const chart = await readyChart();
    const frames = chart.stats.frames;
    const dataPaints = chart.stats.layerPaints.data;
    const gridPaints = chart.stats.layerPaints.grid;
    const overlayPaints = chart.stats.layerPaints.overlay;

    chart.invalidate("overlay");
    chart.invalidate("overlay");
    chart.invalidate("overlay");
    flushAnimationFrames();

    expect(chart.stats.frames).toBe(frames + 1);
    expect(chart.stats.layerPaints.data).toBe(dataPaints);
    expect(chart.stats.layerPaints.grid).toBe(gridPaints);
    expect(chart.stats.layerPaints.overlay).toBe(overlayPaints + 1);
  });

  it("paints the base only for a base-affecting hover", async () => {
    const chart = await readyChart();
    const dataPaints = chart.stats.layerPaints.data;
    const drawingPaints = chart.stats.layerPaints.drawings;
    const overlayPaints = chart.stats.layerPaints.overlay;

    chart.invalidateEvent({
      type: "hover",
      paneId: "main",
      sourceId: "series",
      affectsBase: false,
    });
    flushAnimationFrames();
    expect(chart.stats.layerPaints.data).toBe(dataPaints);
    expect(chart.stats.layerPaints.drawings).toBe(drawingPaints);
    expect(chart.stats.layerPaints.overlay).toBe(overlayPaints + 1);

    chart.invalidateEvent({
      type: "hover",
      paneId: "main",
      sourceId: "series",
      affectsBase: true,
    });
    flushAnimationFrames();
    expect(chart.stats.layerPaints.data).toBe(dataPaints + 1);
    expect(chart.stats.layerPaints.drawings).toBe(drawingPaints + 1);
    expect(chart.stats.layerPaints.overlay).toBe(overlayPaints + 2);
  });

  it("routes drawing invalidation to drawings and overlay without a data repaint", async () => {
    const chart = await readyChart();
    const dataPaints = chart.stats.layerPaints.data;
    const drawingPaints = chart.stats.layerPaints.drawings;
    chart.invalidate("drawings");
    flushAnimationFrames();
    expect(chart.stats.layerPaints.data).toBe(dataPaints);
    expect(chart.stats.layerPaints.drawings).toBe(drawingPaints + 1);
  });

  it("derives exact bitmap ratios from the bound canvas at DPR 2 and 1.25", async () => {
    dom.window.devicePixelRatio = 2;
    const chart = await readyChart();
    expect(chart.layers.rendering.bitmapWidth).toBe(1600);
    expect(chart.layers.rendering.bitmapHeight).toBe(1200);
    expect(chart.layers.rendering.hpr).toBe(2);
    expect(chart.layers.rendering.vpr).toBe(2);

    dom.window.devicePixelRatio = 1.25;
    chart.resize();
    expect(chart.layers.rendering.bitmapWidth).toBe(1000);
    expect(chart.layers.rendering.bitmapHeight).toBe(750);
    expect(chart.layers.rendering.hpr).toBe(1.25);
    expect(chart.layers.rendering.vpr).toBe(1.25);
    expect(canvasesIn(chart.host).find((canvas) => canvas.className.includes("data"))?.width).toBe(1000);
  });

  it("dedupes a repeated resize without touching the viewport or backing store", async () => {
    const chart = await readyChart();
    const before = {
      firstBar: chart.timeScale.firstBar,
      barSpacing: chart.timeScale.barSpacing,
      bitmap: chart.layers.bitmapWidth,
      skips: chart.stats.resizeSkipped,
    };
    chart.resize();
    chart.resize();
    expect(chart.timeScale.firstBar).toBe(before.firstBar);
    expect(chart.timeScale.barSpacing).toBe(before.barSpacing);
    expect(chart.layers.bitmapWidth).toBe(before.bitmap);
    expect(chart.stats.resizeSkipped).toBe(before.skips + 2);
  });
});
