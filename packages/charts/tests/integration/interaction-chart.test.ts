import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AtlasChart } from "../../src/chart.js";
import type { ChartFeed } from "../../src/chart.js";
import type { Bar, Drawing } from "../../src/core/types.js";
import { buildDrawingGeometry } from "../../src/core/drawing-geometry.js";
import { createHost, flushAnimationFrames, installFakeDom } from "../helpers/fake-dom.js";
import type { FakeElement } from "../helpers/fake-dom.js";

const bars: Bar[] = Array.from({ length: 200 }, (_, index) => ({
  t: Date.UTC(2024, 0, 1 + index),
  o: 100 + index * 0.1,
  h: 101 + index * 0.1,
  l: 99 + index * 0.1,
  c: 100.5 + index * 0.1,
  v: 1_000 + index,
}));

const feed: ChartFeed = {
  loadBars: async (request) => ({ bars, requestId: request.requestId }),
  timeframeConfig: {
    supportedTimeframes: ["1D", "1W"],
    defaultTimeframe: "1D",
    baseTimeframe: "1D",
  },
};

async function createChart(): Promise<AtlasChart> {
  const chart = new AtlasChart(createHost(), { feed, symbol: "NVDA", timeframe: "1D" });
  await chart.whenReady();
  flushAnimationFrames();
  return chart;
}

function canvas(chart: AtlasChart): FakeElement {
  return chart.layers.overlayCanvas as unknown as FakeElement;
}

function dispatch(
  target: FakeElement,
  type: string,
  properties: Record<string, unknown> = {},
): void {
  target.dispatchEvent({
    type,
    preventDefault: () => {},
    stopPropagation: () => {},
    ...properties,
  } as never);
}

function pointer(
  chart: AtlasChart,
  type: string,
  x: number,
  y: number,
  extra: Record<string, unknown> = {},
): void {
  dispatch(canvas(chart), type, {
    button: 0,
    pointerId: 1,
    clientX: x,
    clientY: y,
    ...extra,
  });
}

function wheel(chart: AtlasChart, x: number, y: number, extra: Record<string, unknown> = {}): void {
  dispatch(canvas(chart), "wheel", {
    clientX: x,
    clientY: y,
    deltaX: 0,
    deltaY: 0,
    deltaMode: 0,
    timeStamp: 0,
    ...extra,
  });
}

function key(chart: AtlasChart, type: string, extra: Record<string, unknown> = {}): void {
  dispatch(chart.host as unknown as FakeElement, type, {
    key: "",
    code: "",
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    ...extra,
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe("chart gesture wiring", () => {
  let chart: AtlasChart;
  let plot: { left: number; right: number; midX: number; midY: number; bottom: number };

  beforeEach(async () => {
    installFakeDom();
    chart = await createChart();
    chart.setViewport({ firstBar: 100, barSpacing: 10 });
    flushAnimationFrames();
    const layout = chart.layout;
    if (!layout) throw new Error("missing layout");
    const left = layout.plotLeft;
    plot = {
      left,
      right: layout.plotRight,
      midX: (left + layout.plotRight) / 2,
      midY: (layout.main.top + layout.main.bottom) / 2,
      bottom: layout.plotBottom,
    };
  });

  it("requires 6 px to pan, discards the pre-threshold delta and pushes one undo", () => {
    pointer(chart, "pointerdown", plot.midX, plot.midY);
    pointer(chart, "pointermove", plot.midX + 4, plot.midY);
    expect(chart.timeScale.firstBar).toBe(100);
    pointer(chart, "pointermove", plot.midX + 5, plot.midY);
    expect(chart.timeScale.firstBar).toBe(100);
    pointer(chart, "pointermove", plot.midX + 6, plot.midY);
    expect(chart.timeScale.firstBar).toBe(100);
    pointer(chart, "pointermove", plot.midX + 7, plot.midY);
    expect(chart.timeScale.firstBar).toBeCloseTo(99.9, 6);
    pointer(chart, "pointerup", plot.midX + 7, plot.midY);

    expect(chart.history.canUndo).toBe(true);
    chart.undo();
    expect(chart.timeScale.firstBar).toBeCloseTo(100, 6);
  });

  it("keeps the right edge for plain wheel and anchors Mod wheel at the cursor", () => {
    // Settle any resize/layout frame still queued by chart construction before
    // capturing the baseline. A late frame between capture and wheel would
    // change barSpacing and invalidate the semantic 1.1x assertion below.
    flushAnimationFrames();
    flushAnimationFrames();
    const before = chart.timeScale.barSpacing;
    const rightBefore = chart.timeScale.firstBar + chart.timeScale.visibleCount;
    wheel(chart, plot.midX, plot.midY, { deltaY: -100 });
    flushAnimationFrames();
    expect(chart.timeScale.barSpacing).toBeCloseTo(before * 1.1, 6);
    expect(chart.timeScale.firstBar + chart.timeScale.visibleCount).toBeCloseTo(rightBefore, 6);

    chart.setViewport({ firstBar: 100, barSpacing: 10 });
    flushAnimationFrames();
    flushAnimationFrames();
    const indexBefore = chart.timeScale.indexForX(plot.midX);
    wheel(chart, plot.midX, plot.midY, { deltaY: -100, ctrlKey: true, metaKey: true });
    flushAnimationFrames();
    expect(chart.timeScale.indexForX(plot.midX)).toBeCloseTo(indexBefore, 0);
  });

  it("scales the price axis by drag, ignores percent axes and resets on double-click", () => {
    const axisX = plot.right + 12;
    const before = chart.priceScale.max - chart.priceScale.min;
    pointer(chart, "pointerdown", axisX, plot.midY);
    pointer(chart, "pointermove", axisX, plot.midY + 60);
    pointer(chart, "pointerup", axisX, plot.midY + 60);
    expect(chart.priceScale.manual).toBe(true);
    expect(chart.priceScale.max - chart.priceScale.min).toBeGreaterThan(before);

    expect(chart.history.canUndo).toBe(true);
    chart.undo();
    expect(chart.priceScale.manual).toBe(false);

    dispatch(canvas(chart), "dblclick", { clientX: axisX, clientY: plot.midY });
    expect(chart.priceScale.manual).toBe(false);

    chart.setScaleMode("percent");
    flushAnimationFrames();
    const percentBefore = chart.priceScale.max - chart.priceScale.min;
    pointer(chart, "pointerdown", axisX, plot.midY);
    pointer(chart, "pointermove", axisX, plot.midY + 60);
    pointer(chart, "pointerup", axisX, plot.midY + 60);
    expect(chart.priceScale.max - chart.priceScale.min).toBeCloseTo(percentBefore, 6);
  });

  it("scales time from the time axis with a fixed right edge and resets on double-click", () => {
    const y = plot.bottom + 6;
    const rightBefore = chart.timeScale.firstBar + chart.timeScale.visibleCount;
    const spacingBefore = chart.timeScale.barSpacing;
    const defaultVisible = (
      chart as unknown as { _defaultVisibleBars(): number }
    )._defaultVisibleBars();
    const defaultSpacing = chart.timeScale.clampBarSpacing(
      chart.timeScale.plotWidth / defaultVisible,
    );
    pointer(chart, "pointerdown", plot.midX, y);
    pointer(chart, "pointermove", plot.midX + 120, y);
    pointer(chart, "pointerup", plot.midX + 120, y);
    expect(chart.timeScale.barSpacing).not.toBeCloseTo(spacingBefore, 3);
    expect(chart.timeScale.firstBar + chart.timeScale.visibleCount).toBeCloseTo(rightBefore, 5);

    dispatch(canvas(chart), "dblclick", { clientX: plot.midX, clientY: y });
    expect(chart.timeScale.barSpacing).toBeCloseTo(defaultSpacing, 6);
  });

  it("cancels pan on pointercancel and lost capture without leaving a stuck gesture", () => {
    pointer(chart, "pointerdown", plot.midX, plot.midY);
    pointer(chart, "pointermove", plot.midX + 40, plot.midY);
    pointer(chart, "pointermove", plot.midX + 41, plot.midY);
    expect(chart.timeScale.firstBar).not.toBe(100);
    pointer(chart, "pointercancel", plot.midX + 41, plot.midY);
    expect(chart.panning).toBeNull();
    expect(chart.timeScale.firstBar).toBeCloseTo(100, 6);

    pointer(chart, "pointerdown", plot.midX, plot.midY);
    pointer(chart, "pointermove", plot.midX + 2, plot.midY);
    dispatch(canvas(chart), "lostpointercapture", { pointerId: 1 });
    expect(chart.panning).toBeNull();
    expect(chart.timeScale.firstBar).toBe(100);
  });

  it("resolves axis and plot cursors through the cursor controller", () => {
    pointer(chart, "pointermove", plot.right + 12, plot.midY);
    expect(chart.layers.overlayCanvas.style.cursor).toBe("ns-resize");

    pointer(chart, "pointermove", plot.midX, plot.bottom + 6);
    expect(chart.layers.overlayCanvas.style.cursor).toBe("ew-resize");

    pointer(chart, "pointermove", plot.midX, plot.midY);
    expect(chart.layers.overlayCanvas.style.cursor).toBe("crosshair");
  });

  it("routes navigation and tool keys through the keyboard controller", () => {
    const before = chart.timeScale.firstBar;
    key(chart, "keydown", { key: "ArrowRight" });
    expect(chart.timeScale.firstBar).toBeCloseTo(before + 1, 6);
    key(chart, "keyup", { key: "ArrowRight" });

    key(chart, "keydown", { key: "ArrowLeft" });
    key(chart, "keyup", { key: "ArrowLeft" });
    expect(chart.timeScale.firstBar).toBeCloseTo(before, 6);

    const spacing = chart.timeScale.barSpacing;
    key(chart, "keydown", { key: "ArrowUp", metaKey: true });
    expect(chart.timeScale.barSpacing).toBeCloseTo(spacing * 1.18, 6);

    chart.setTool("trendline");
    key(chart, "keydown", { key: "Escape" });
    expect(chart.tool).toBe("cursor");
  });

  it("supports keyboard-only drawing placement and undo", () => {
    key(chart, "keydown", { key: "t" });
    expect(chart.tool).toBe("trendline");

    key(chart, "keydown", { key: " " });
    expect(chart.pending).not.toBeNull();

    key(chart, "keydown", { key: "ArrowLeft", shiftKey: true });
    key(chart, "keydown", { key: " " });
    flushAnimationFrames();
    expect(chart.drawings).toHaveLength(1);

    key(chart, "keydown", { key: "z", metaKey: true });
    flushAnimationFrames();
    expect(chart.drawings).toHaveLength(0);
  });

  it("hit-tests three-anchor ellipse geometry instead of raw anchor points", () => {
    const layout = chart.layout;
    if (!layout) throw new Error("missing layout");
    const indexA = 110;
    const indexB = 140;
    const indexR = 125;
    const first = bars[indexA];
    const second = bars[indexB];
    const radiusBar = bars[indexR];
    if (!first || !second || !radiusBar) throw new Error("missing bar");
    const price = first.c;
    const drawing: Drawing = {
      id: "ellipse-hit",
      type: "ellipse",
      points: [
        { t: first.t, price },
        { t: second.t, price },
        { t: radiusBar.t, price: radiusBar.c + 3 },
      ],
      color: null,
      width: 1.5,
      style: { fillColor: null, fillOpacity: 0 },
    };
    chart.addDrawing(drawing);
    chart.selectDrawing(null);
    flushAnimationFrames();

    const x1 = chart.timeScale.xForIndex(indexA);
    const x2 = chart.timeScale.xForIndex(indexB);
    const y = chart.priceScale.toY(price);
    const edgeX = (x1 + x2) / 2 + Math.abs(x2 - x1) / 2;
    pointer(chart, "pointerdown", edgeX, y);
    pointer(chart, "pointerup", edgeX, y);
    flushAnimationFrames();
    expect(chart.selectedId).toBe("ellipse-hit");
  });


  it("merges rapid wheel gestures into one undo entry inside the 1 s window", () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    wheel(chart, plot.midX, plot.midY, { deltaY: -100, timeStamp: 0 });
    wheel(chart, plot.midX, plot.midY, { deltaY: -100, timeStamp: 120 });
    expect(chart.history.undoDepth).toBe(1);
    vi.setSystemTime(1500);
    wheel(chart, plot.midX, plot.midY, { deltaY: -100, timeStamp: 1600 });
    expect(chart.history.undoDepth).toBe(2);
    chart.undo();
    expect(chart.timeScale.barSpacing).toBeGreaterThan(0);
  });


  it("builds the pending ellipse preview from data anchors", () => {
    chart.setTool("ellipse");
    const firstX = plot.midX - 70;
    const secondX = plot.midX + 70;
    const thirdY = plot.midY - 55;
    pointer(chart, "pointerdown", firstX, plot.midY);
    pointer(chart, "pointerup", firstX, plot.midY);
    pointer(chart, "pointermove", secondX, plot.midY);
    let state = (chart as unknown as { _renderState(): { pending: { anchors: { t: number; price: number }[] } | null } })._renderState();
    expect(state.pending?.anchors).toHaveLength(2);

    pointer(chart, "pointerdown", secondX, plot.midY);
    pointer(chart, "pointerup", secondX, plot.midY);
    pointer(chart, "pointermove", plot.midX, thirdY);
    state = (chart as unknown as { _renderState(): { pending: { anchors: { t: number; price: number }[] } | null } })._renderState();
    expect(state.pending?.anchors).toHaveLength(3);
    const anchors = state.pending?.anchors;
    if (!anchors) throw new Error("missing preview anchors");
    const render = (chart as unknown as {
      _renderState(): {
        layout: NonNullable<AtlasChart["layout"]>;
        timeScale: AtlasChart["timeScale"];
        priceScale: AtlasChart["priceScale"];
      };
    })._renderState();
    const geometry = buildDrawingGeometry(
      { id: "preview", type: "ellipse", points: anchors, color: null, width: 1.5 },
      {
        paneId: "main",
        pane: {
          left: render.layout.plotLeft ?? 0,
          top: render.layout.main.top,
          right: render.layout.plotRight,
          bottom: render.layout.main.bottom,
        },
        timeScale: render.timeScale,
        priceScale: render.priceScale,
        indexForTime: (time) => chart.getIndexForTime(time),
      },
    );
    expect(geometry.primitives.some((primitive) => primitive.kind === "ellipse")).toBe(true);
    key(chart, "keydown", { key: "Escape" });
  });

  it("resizes a study pane splitter as one undoable gesture", () => {
    chart.addStudy("rsi");
    flushAnimationFrames();
    const panes = chart.layout?.panes?.filter((pane) => pane.visible && !pane.collapsed) ?? [];
    expect(panes.length).toBeGreaterThanOrEqual(2);
    const boundary = panes[1]?.top;
    if (boundary == null) throw new Error("missing pane boundary");
    const before = chart.paneLayout.panes.map((pane) => ({ id: pane.id, height: pane.height }));
    const depth = chart.history.undoDepth;

    pointer(chart, "pointerdown", plot.midX, boundary);
    pointer(chart, "pointermove", plot.midX, boundary + 24);
    pointer(chart, "pointerup", plot.midX, boundary + 24);
    flushAnimationFrames();

    expect(chart.history.undoDepth).toBe(depth + 1);
    expect(chart.paneLayout.panes).not.toEqual(before);
    chart.undo();
    flushAnimationFrames();
    expect(chart.paneLayout.panes.map((pane) => ({ id: pane.id, height: pane.height }))).toEqual(before);
  });

  it("pinches two touch pointers into one undoable zoom", () => {
    const beforeSpacing = chart.timeScale.barSpacing;
    const beforeFirst = chart.timeScale.firstBar;
    pointer(chart, "pointerdown", plot.midX - 80, plot.midY, { pointerId: 11, pointerType: "touch" });
    pointer(chart, "pointerdown", plot.midX + 80, plot.midY, { pointerId: 12, pointerType: "touch" });
    pointer(chart, "pointermove", plot.midX + 160, plot.midY, { pointerId: 12, pointerType: "touch" });
    pointer(chart, "pointerup", plot.midX + 160, plot.midY, { pointerId: 12, pointerType: "touch" });
    pointer(chart, "pointerup", plot.midX - 80, plot.midY, { pointerId: 11, pointerType: "touch" });
    flushAnimationFrames();

    expect(chart.timeScale.barSpacing).toBeGreaterThan(beforeSpacing);
    expect(chart.history.undoDepth).toBe(1);
    chart.undo();
    expect(chart.timeScale.barSpacing).toBeCloseTo(beforeSpacing, 6);
    expect(chart.timeScale.firstBar).toBeCloseTo(beforeFirst, 6);
  });

  it("pans instead of zooming when wheelMode is pan", () => {
    chart.setSettings({ interaction: { wheelMode: "pan" } });
    const spacing = chart.timeScale.barSpacing;
    const firstBar = chart.timeScale.firstBar;
    wheel(chart, plot.midX, plot.midY, { deltaY: 100, timeStamp: 0 });
    flushAnimationFrames();
    expect(chart.timeScale.barSpacing).toBeCloseTo(spacing, 6);
    expect(chart.timeScale.firstBar).not.toBeCloseTo(firstBar, 6);
    expect(chart.history.undoDepth).toBe(1);
  });

  it("collapses a pane on Mod+double-click", () => {
    chart.addStudy("rsi");
    flushAnimationFrames();
    const main = chart.paneLayout.panes.find((pane) => pane.main);
    if (!main) throw new Error("missing main pane");
    dispatch(canvas(chart), "dblclick", {
      clientX: plot.midX,
      clientY: plot.midY,
      metaKey: true,
      ctrlKey: false,
    });
    flushAnimationFrames();
    expect(chart.paneLayout.panes.find((pane) => pane.id === main.id)?.collapsed).toBe(true);
    expect(chart.togglePaneCollapsed(main.id)).toBe(true);
    expect(chart.paneLayout.panes.find((pane) => pane.id === main.id)?.collapsed).toBe(false);
  });

});
