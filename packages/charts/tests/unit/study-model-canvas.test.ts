import { readFileSync } from "node:fs";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { AtlasChart } from "../../src/chart.js";
import type { ChartFeed } from "../../src/chart.js";

import { PriceScale } from "../../src/core/scale.js";
import { createPreparedSeries } from "../../src/core/chart-types.js";
import { InvalidationMask } from "../../src/render/invalidation.js";
import { PaneViewRegistry, createStageATargets } from "../../src/render/render-source.js";
import type { FrameScope, LayerId, LayerSnapshot, RenderScope } from "../../src/render/render-source.js";
import {
  buildStudyRenderScene,
  createStudyTimeline,
  diffStudyRenderScene,
  applyStudyRenderOperations,
  paintStudyRenderScene,
  StudyCanvasTarget,
  StudyModelRenderSource,
  resolveStudyModelBarColorOverrides,
  validateOutput,
} from "../../src/core/study-model/index.js";
import type { StudyBar, StudyOutput, StudyRun } from "../../src/core/study-model/index.js";
import type { ChartLayout, ChartTheme } from "../../src/core/types.js";
import { FONT_STACK, THEMES } from "../../src/render/renderer.js";
import { studyTableLayout } from "../../src/render/study-text.js";
import { createHost, flushAnimationFrames, installFakeDom } from "../helpers/fake-dom.js";

function loadRun(): StudyRun {
  return JSON.parse(
    readFileSync(new URL("../fixtures/study-model/mixed-run.json", import.meta.url), "utf8"),
  ) as StudyRun;
}

function recordingContext(
  calls: string[],
  layerCalls: Map<string, string[]>,
  currentLayer: () => string | null,
  styles: string[] = [],
  texts: Array<{ text: string; font: string; x: number; y: number; align: string }> = [],
): CanvasRenderingContext2D {
  const gradient = { addColorStop: () => {} };
  const record = (name: string): void => {
    calls.push(name);
    const layerId = currentLayer();
    if (layerId !== null) {
      layerCalls.get(layerId)?.push(name);
    }
  };
  const context = {
    canvas: { width: 800, height: 600 },
    save: () => record("save"),
    restore: () => record("restore"),
    beginPath: () => record("beginPath"),
    closePath: () => record("closePath"),
    rect: () => record("rect"),
    clip: () => record("clip"),
    moveTo: () => record("moveTo"),
    lineTo: () => record("lineTo"),
    stroke: () => record("stroke"),
    fill: () => record("fill"),
    fillRect: () => record("fillRect"),
    strokeRect: () => record("strokeRect"),
    clearRect: () => record("clearRect"),
    arc: () => record("arc"),
    setLineDash: () => record("setLineDash"),
    fillText: (text: string, x: number, y: number) => {
      texts.push({ text, font: currentFont, x, y, align: currentAlign });
      record("fillText");
    },
    measureText: (text: string) => ({ width: String(text).length * 7 }),
    createLinearGradient: () => gradient,
    globalAlpha: 1,
    lineWidth: 1,
    textBaseline: "alphabetic",
  };
  let currentFont = "";
  let currentAlign = "left";
  let fillStyle = "";
  let strokeStyle = "";
  Object.defineProperties(context, {
    fillStyle: {
      get: () => fillStyle,
      set: (value: string) => {
        fillStyle = value;
        styles.push(value);
      },
    },
    strokeStyle: {
      get: () => strokeStyle,
      set: (value: string) => {
        strokeStyle = value;
        styles.push(value);
      },
    },
    font: {
      get: () => currentFont,
      set: (value: string) => {
        currentFont = value;
      },
    },
    textAlign: {
      get: () => currentAlign,
      set: (value: string) => {
        currentAlign = value;
      },
    },
  });
  return context as unknown as CanvasRenderingContext2D;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function primaryBars(output: StudyOutput): StudyBar[] {
  const series = output.series.find((entry) => entry.family === "candle");
  if (series === undefined || series.family !== "candle") {
    return [];
  }
  return series.points.map((point) => ({
    time: point.time,
    open: point.open,
    high: point.high,
    low: point.low,
    close: point.close,
  }));
}

describe("study-model canvas renderer", () => {
  beforeEach(() => {
    installFakeDom();
  });

  it("paints every visible scene family without an engine", () => {
    const validated = validateOutput(loadRun().output);
    if (validated.value === null) throw new Error("fixture output did not validate");
    const output = validated.value;
    const timeline = createStudyTimeline([
      output.barSpace.startTime,
      output.barSpace.startTime + output.barSpace.intervalMs,
      output.barSpace.startTime + output.barSpace.intervalMs * 2,
      output.barSpace.endTime,
    ]);
    const placement = {
      paneId: "study-pane",
      scaleId: "study-scale",
      pricePaneId: "price-pane",
      priceScaleId: "price-scale",
    };
    const scene = buildStudyRenderScene(output, placement);
    const studyScale = new PriceScale({ id: "study-scale", domain: "price", format: "number" });
    studyScale.setBounds(420, 140);
    studyScale.setPriceRange(-20, 220, 0);
    const priceScale = new PriceScale({ id: "price-scale", domain: "price", format: "number" });
    priceScale.setBounds(0, 420);
    priceScale.setPriceRange(90, 210, 0);

    const calls: string[] = [];
    const layerCalls = new Map<string, string[]>();
    const painted: string[] = [];
    let currentLayer: string | null = null;
    let barColorPasses = 0;
    const layout = {
      width: 800,
      height: 600,
      top: 0,
      plotLeft: 60,
      plotRight: 760,
      plotWidth: 700,
      plotBottom: 560,
      priceAxisW: 40,
      timeAxisH: 40,
      main: { top: 0, bottom: 420, height: 420 },
      studyPanes: [{ id: "study-pane", title: "Study", top: 420, bottom: 560, height: 140 }],
      volumeHeight: 0,
    } as ChartLayout;

    paintStudyRenderScene({
      ctx: recordingContext(calls, layerCalls, () => currentLayer),
      scene,
      layout,
      theme: THEMES.dark as ChartTheme,
      timeline,
      visible: { from: 0, to: 3 },
      timeScale: {
        xForIndex: (index: number) => 60 + index * 80,
        barSpacing: 80,
      },
      paneForPane: (paneId: string) => {
        if (paneId === "study-pane") return { top: 420, bottom: 560, height: 140 };
        return { top: 0, bottom: 420, height: 420 };
      },
      scaleForPane: (paneId: string) => paneId === "study-pane" ? studyScale : priceScale,
      bars: primaryBars(output),
      applyBarColors: () => {
        barColorPasses += 1;
        if (currentLayer !== null) layerCalls.get(currentLayer)?.push("barColor");
      },
      onLayerPaintStart: (layer) => {
        currentLayer = layer.id;
        layerCalls.set(layer.id, []);
      },
      onLayerPaint: (layer) => {
        painted.push(layer.id);
        currentLayer = null;
      },
    });

    expect(barColorPasses).toBe(1);
    expect(painted).toHaveLength(33);
    expect(painted).toEqual(scene.layers.map((entry) => entry.id));
    expect(new Set(painted).size).toBe(painted.length);
    for (const layer of scene.layers) {
      const operations = layerCalls.get(layer.id) ?? [];
      const drawOperations = operations.filter(
        (operation) => operation === "fill" || operation === "fillRect" ||
          operation === "stroke" || operation === "strokeRect" ||
          operation === "fillText" || operation === "arc" ||
          operation === "barColor",
      );
      expect(drawOperations.length, layer.id).toBeGreaterThan(0);
    }
    expect(layerCalls.get("barcolor-main")).toContain("barColor");
    const saves = calls.filter((call) => call === "save").length;
    expect(saves).toBeGreaterThanOrEqual(33);
    expect(calls.filter((call) => call === "restore")).toHaveLength(saves);
    expect(calls).toContain("clip");
    expect(calls).toContain("fillRect");
    expect(calls).toContain("strokeRect");
    expect(calls).toContain("fillText");
    expect(calls).toContain("setLineDash");
    expect(calls).toContain("arc");

    const target = new StudyCanvasTarget(scene);
    expect(target.scene().layers).toHaveLength(33);
    const firstLayer = scene.layers[0]!;
    target.mount(firstLayer);
    target.mount(firstLayer);
    expect(target.scene().layers.filter((entry) => entry.id === firstLayer.id)).toHaveLength(1);
    target.replaceSet("value", scene.layers.filter((entry) => entry.family === "value"));
    expect(target.scene().layers.filter((entry) => entry.family === "value")).toHaveLength(10);
    target.replaceSet("value", scene.layers.filter((entry) => entry.family === "value"));
    expect(target.scene().layers.filter((entry) => entry.family === "value")).toHaveLength(10);
    const replacement = { ...scene, instanceId: "other-instance" };
    applyStudyRenderOperations(target, diffStudyRenderScene(scene, replacement));
    expect(target.scene().instanceId).toBe("other-instance");
    expect(target.scene().layers).toHaveLength(33);

    const sourceCalls: string[] = [];
    const source = new StudyModelRenderSource("study-source", scene, {
      paneId: "main",
      scaleId: "study-scale",
      pricePaneId: "price-pane",
      priceScaleId: "price-scale",
    });
    const view = source.views()[0];
    if (view === undefined) throw new Error("source has no view");
    expect(view.targetId).toBe("pane:main:base");
    expect(source.barColors()).toHaveLength(1);

    const renderTarget = createStageATargets("main").find((entry) => entry.id === "pane:main:base");
    if (renderTarget === undefined) throw new Error("missing data target");
    const sourceContext = recordingContext(sourceCalls, new Map(), () => null);
    const layer: LayerSnapshot = {
      mediaSize: { width: 800, height: 600 },
      bitmapSize: { width: 800, height: 600 },
      hpr: 1,
      vpr: 1,
      degraded: false,
      context: sourceContext,
    };
    const layers = new Map<LayerId, LayerSnapshot>([["data", layer]]);
    const scope = {
      viewport: {
        firstBar: 0,
        barSpacing: 80,
        visibleCount: 4,
        plotWidth: 700,
        plotHeight: 560,
        from: 0,
        to: 3,
      },
      revisions: { data: 1, style: 0, theme: 0, chartType: 0 },
      scales: { price: 1, time: 1 },
      timezone: "UTC",
      layoutRevision: 1,
      panes: new Map([["study-pane", { top: 420, bottom: 560, height: 140 }]]),
      targets: new Map([[renderTarget.id, renderTarget]]),
      layers,
      chartState: {
        layout,
        theme: THEMES.dark as ChartTheme,
        timeScale: { xForIndex: (index: number) => 60 + index * 80, barSpacing: 80 },
        visible: { from: 0, to: 3 },
        bars: primaryBars(output).map((bar) => ({ t: bar.time, o: bar.open, h: bar.high, l: bar.low, c: bar.close, v: 0 })),
        priceScale,
        paneScales: new Map([["study-scale", studyScale]]),
      },
    } as unknown as FrameScope;
    const registry = new PaneViewRegistry();
    registry.registerTarget(renderTarget);
    registry.registerSource(source);
    registry.registerView(source.id, renderTarget.id, view);
    const plan = registry.beginFrame(InvalidationMask.full(), scope);
    registry.paint(plan);
    expect(sourceCalls.filter((call) => call === "fillRect" || call === "stroke" || call === "fill").length).toBeGreaterThan(0);
    source.setScene(replacement);
    expect(source.revision).toBeGreaterThan(0);
    const customBars = primaryBars(output).map((bar) => ({
      t: bar.time,
      o: bar.open,
      h: bar.high,
      l: bar.low,
      c: bar.close,
      v: 1,
    }));
    let customRevision = 1;
    source.setPrimaryBarsProvider(() => customBars, () => customRevision);
    source.paint(sourceContext, scope as never);
    const sourceCache = (source as unknown as {
      barCache: ReadonlyArray<{ close: number }> | null;
    });
    const lastCustom = customBars[customBars.length - 1];
    if (lastCustom === undefined) throw new Error("missing custom bar");
    expect(sourceCache.barCache?.at(-1)?.close).toBe(lastCustom.c);
    customBars[customBars.length - 1] = { ...lastCustom, c: lastCustom.c + 1 };
    customRevision += 1;
    source.paint(sourceContext, scope as never);
    expect(sourceCache.barCache?.at(-1)?.close).toBe(lastCustom.c + 1);
    const hit = source.hitTest({ x: 60, y: 450 }, scope as never);
    expect(hit?.sourceId).toBe("study-source");
    expect(hit?.itemId).toBeDefined();

    const lowBackdrop = source.createPriceBackdrop("low-backdrop");
    const highSource = new StudyModelRenderSource("high-source", scene, {
      paneId: "main",
      zOrder: 200,
      pricePaneId: "main",
    });
    const highBackdrop = highSource.createPriceBackdrop("high-backdrop");
    expect(lowBackdrop?.zOrder).toBeLessThan(0);
    expect(highBackdrop?.zOrder).toBeLessThan(lowBackdrop?.zOrder ?? 0);
    const negativeNoStructure = new StudyModelRenderSource("negative", scene, {
      paneId: "main",
      zOrder: -1,
      pricePaneId: "main",
    });
    expect(() => negativeNoStructure.createPriceBackdrop("negative-backdrop")).not.toThrow();

    const themeRevision = source.revisions.theme;
    source.invalidate({ kind: "style", scope: "theme" });
    expect(source.revisions.theme).toBe(themeRevision + 1);
    const dataRevision = source.revisions.data;
    source.invalidate({ kind: "data", data: { revision: 1 } });
    expect(source.revisions.data).toBe(dataRevision + 1);
    const layoutRevision = source.revisions.style;
    source.invalidate({ kind: "layout" });
    expect(source.revisions.style).toBe(layoutRevision + 1);
    const styleRevision = source.revisions.style;
    source.invalidate({ kind: "style", scope: "chartType" });
    expect(source.revisions.style).toBe(styleRevision + 1);
    expect(source.revisions.chartType).toBeGreaterThan(0);
    const viewportRevision = source.revisions.data;
    source.invalidate({ kind: "viewport" });
    expect(source.revisions.data).toBe(viewportRevision + 1);
    const scaleRevision = source.revisions.data;
    source.invalidate({ kind: "scale", paneId: "study-pane" });
    expect(source.revisions.data).toBe(scaleRevision + 1);

    const prepared = createPreparedSeries(
      primaryBars(output).map((bar) => ({
        t: bar.time,
        o: bar.open,
        h: bar.high,
        l: bar.low,
        c: bar.close,
        v: 1,
      })),
      null,
      "source",
      1,
    );
    expect(source.barColorOverrides(prepared, { from: 0, to: 3 }).get(0)?.bodyColor).toBe("#089981");
    const changedScene = clone(scene);
    const barColorLayer = changedScene.layers.find((layer) => layer.family === "barColor");
    if (barColorLayer === undefined) throw new Error("missing bar color layer");
    const originalPoint = (barColorLayer.element as unknown as { points: Array<{ time: number; color?: string }> }).points[0];
    if (originalPoint === undefined) throw new Error("missing bar color point");
    (barColorLayer.element as unknown as { points: Array<{ time: number; color?: string }> }).points[0] = {
      time: originalPoint.time,
      color: "#ffffff",
    };
    const higher = new StudyModelRenderSource("higher", changedScene, {
      paneId: "main",
      zOrder: 200,
      pricePaneId: "main",
    });
    const lower = new StudyModelRenderSource("lower", scene, {
      paneId: "main",
      zOrder: 100,
      pricePaneId: "main",
    });
    expect(resolveStudyModelBarColorOverrides([higher, lower], prepared, { from: 0, to: 3 })?.get(0)?.bodyColor).toBe("#ffffff");
  });

  it("clips price layers at the volume pane and resolves scene pane/scale changes", () => {
    const validated = validateOutput(loadRun().output);
    if (validated.value === null) throw new Error("fixture output did not validate");
    const output = validated.value;
    const timeline = createStudyTimeline([
      output.barSpace.startTime,
      output.barSpace.startTime + output.barSpace.intervalMs,
      output.barSpace.startTime + output.barSpace.intervalMs * 2,
      output.barSpace.endTime,
    ]);
    const primary = primaryBars(output).map((bar) => ({
      t: bar.time,
      o: bar.open,
      h: bar.high,
      l: bar.low,
      c: bar.close,
      v: 1,
    }));
    const priceScale = new PriceScale({ id: "price-scale", domain: "price", format: "number" });
    priceScale.setBounds(0, 420);
    priceScale.setPriceRange(90, 210, 0);
    const studyScaleA = new PriceScale({ id: "study-scale", domain: "price", format: "number" });
    studyScaleA.setBounds(420, 140);
    studyScaleA.setPriceRange(-20, 220, 0);
    const studyScaleB = new PriceScale({ id: "study-scale-2", domain: "price", format: "number" });
    studyScaleB.setBounds(500, 100);
    studyScaleB.setPriceRange(0, 200, 0);
    const layout = {
      width: 800,
      height: 600,
      top: 0,
      plotLeft: 60,
      plotRight: 760,
      plotWidth: 700,
      plotBottom: 560,
      priceAxisW: 40,
      timeAxisH: 40,
      main: { top: 0, bottom: 420, height: 420 },
      studyPanes: [
        { id: "study-pane", title: "Study", top: 420, bottom: 560, height: 140 },
        { id: "study-pane-2", title: "Study 2", top: 500, bottom: 600, height: 100 },
      ],
      volumeHeight: 100,
    } as ChartLayout;
    const chartState = {
      layout,
      theme: THEMES.dark as ChartTheme,
      timeScale: { xForIndex: (index: number) => 60 + index * 80, barSpacing: 80 },
      visible: { from: 0, to: 3 },
      bars: primary,
      priceScale,
      paneScales: new Map([
        ["study-scale", studyScaleA],
        ["study-scale-2", studyScaleB],
      ]),
    };
    const scope = { chartState } as unknown as RenderScope;

    const placementA = {
      paneId: "study-pane",
      scaleId: "study-scale",
      pricePaneId: "price-pane",
      priceScaleId: "price-scale",
    };
    const priceScene = buildStudyRenderScene(output, placementA);
    const priceLineScene = {
      ...priceScene,
      layers: priceScene.layers.filter((layer) => layer.id === "pl-lower"),
    };
    const priceSource = new StudyModelRenderSource("volume-clip", priceLineScene, {
      paneId: "main",
      pricePaneId: "price-pane",
    });
    const pricePoint = { x: 400, y: priceScale.toY(95) };
    expect(priceSource.hitTest(pricePoint, scope)?.itemId).toBeUndefined();
    layout.volumeHeight = 0;
    expect(priceSource.hitTest(pricePoint, scope)?.itemId).toBe("pl-lower");

    const studySceneA = {
      ...buildStudyRenderScene(output, placementA),
      layers: buildStudyRenderScene(output, placementA).layers.filter((layer) => layer.id === "vs-line"),
    };
    const placementB = {
      paneId: "study-pane-2",
      scaleId: "study-scale-2",
      pricePaneId: "price-pane",
      priceScaleId: "price-scale",
    };
    const studySceneB = {
      ...buildStudyRenderScene(output, placementB),
      layers: buildStudyRenderScene(output, placementB).layers.filter((layer) => layer.id === "vs-line"),
    };
    const studySource = new StudyModelRenderSource("scene-rebind", studySceneA, {
      paneId: "main",
      pricePaneId: "price-pane",
    });
    const x = 60;
    expect(studySource.hitTest({ x, y: studyScaleA.toY(100) }, scope)?.itemId).toBe("vs-line");
    studySource.setScene(studySceneB);
    expect(studySource.hitTest({ x, y: studyScaleA.toY(100) }, scope)).toBeNull();
    expect(studySource.hitTest({ x, y: studyScaleB.toY(100) }, scope)?.itemId).toBe("vs-line");
  });

  it("hit-tests each scene family through its pane and scale", () => {
    const validated = validateOutput(loadRun().output);
    if (validated.value === null) throw new Error("fixture output did not validate");
    const output = validated.value;
    const timeline = createStudyTimeline([
      output.barSpace.startTime,
      output.barSpace.startTime + output.barSpace.intervalMs,
      output.barSpace.startTime + output.barSpace.intervalMs * 2,
      output.barSpace.endTime,
    ]);
    const primary = primaryBars(output).map((bar) => ({
      t: bar.time,
      o: bar.open,
      h: bar.high,
      l: bar.low,
      c: bar.close,
      v: 1,
    }));
    const priceScale = new PriceScale({ id: "price-scale", domain: "price", format: "number" });
    priceScale.setBounds(0, 420);
    priceScale.setPriceRange(90, 210, 0);
    const studyScale = new PriceScale({ id: "study-scale", domain: "price", format: "number" });
    studyScale.setBounds(420, 140);
    studyScale.setPriceRange(-20, 220, 0);
    const layout = {
      width: 800,
      height: 600,
      top: 0,
      plotLeft: 60,
      plotRight: 760,
      plotWidth: 700,
      plotBottom: 560,
      priceAxisW: 40,
      timeAxisH: 40,
      main: { top: 0, bottom: 420, height: 420 },
      studyPanes: [{ id: "study-pane", title: "Study", top: 420, bottom: 560, height: 140 }],
      volumeHeight: 0,
    } as ChartLayout;
    const scope = {
      chartState: {
        layout,
        theme: THEMES.dark as ChartTheme,
        timeScale: { xForIndex: (index: number) => 60 + index * 80, barSpacing: 80 },
        visible: { from: 0, to: 3 },
        bars: primary,
        priceScale,
        paneScales: new Map([["study-scale", studyScale]]),
      },
    } as unknown as RenderScope;
    const placement = {
      paneId: "study-pane",
      scaleId: "study-scale",
      pricePaneId: "price-pane",
      priceScaleId: "price-scale",
    };
    const scene = buildStudyRenderScene(output, placement);
    const hit = (
      ids: readonly string[],
      point: { x: number; y: number },
      baseScene = scene,
    ): string | undefined => {
      const isolated = {
        ...baseScene,
        layers: baseScene.layers.filter((layer) => ids.includes(layer.id)),
      };
      return new StudyModelRenderSource(`hit-${ids.join("-")}`, isolated, {
        paneId: "main",
        pricePaneId: "price-pane",
      }).hitTest(point, scope)?.itemId;
    };

    expect(hit(["vs-line"], { x: 60, y: studyScale.toY(100) })).toBe("vs-line");
    expect(hit(["cs-candle"], { x: 60, y: studyScale.toY(102) })).toBe("cs-candle");
    expect(hit(["mk-arrows"], { x: 60, y: studyScale.toY(104) - 10 })).toBe("mk-arrows");
    expect(hit(["mk-absolute"], { x: 140, y: priceScale.toY(102.5) })).toBe("mk-absolute");
    expect(hit(["pl-upper"], { x: 400, y: priceScale.toY(105) })).toBe("pl-upper");
    expect(hit(["band-scale"], { x: 400, y: priceScale.toY(100) })).toBe("band-scale");
    expect(hit(["draw-box"], { x: 160, y: studyScale.toY(101) })).toBe("draw-box");
    expect(hit(["draw-table"], { x: 700, y: 440 })).toBe("draw-table");
    expect(hit(["trade-entry"], { x: 60, y: priceScale.toY(100) })).toBe("trade-entry");
    expect(hit(["profile-session"], { x: 700, y: studyScale.toY(100) })).toBe("profile-session");
    expect(hit(["bg-session"], { x: 140, y: 500 })).toBe("bg-session");
    const wide = clone(output);
    const wideLine = wide.series.find((series) => series.id === "vs-line");
    if (wideLine?.family === "value") {
      for (const point of wideLine.points) point.value = 200;
    }
    expect(hit(
      ["fill-series-price", "vs-line"],
      { x: 100, y: studyScale.toY(96) },
      buildStudyRenderScene(wide, placement),
    )).toBe("fill-series-price");
    expect(hit(["barcolor-main"], { x: 60, y: 100 })).toBeUndefined();
  });

  it("registers and paints through the live AtlasChart frame loop", async () => {
    const validated = validateOutput(loadRun().output);
    if (validated.value === null) throw new Error("fixture output did not validate");
    const output = validated.value;
    const bars = primaryBars(output).map((bar) => ({
      t: bar.time,
      o: bar.open,
      h: bar.high,
      l: bar.low,
      c: bar.close,
      v: 1,
    }));
    const feed: ChartFeed = {
      loadBars: async (request) => ({ bars, requestId: request.requestId }),
    };
    const chart = new AtlasChart(createHost(), { feed, symbol: "NVDA", timeframe: "1m" });
    await chart.whenReady();

    const baseScene = buildStudyRenderScene(output, {
      paneId: "main",
      scaleId: "scale-main-price",
      pricePaneId: "main",
      priceScaleId: "scale-main-price",
    });
    const backgroundLayer = baseScene.layers.find((layer) => layer.family === "background");
    const scene = backgroundLayer === undefined
      ? baseScene
      : {
        ...baseScene,
        layers: [
          ...baseScene.layers,
          {
            ...backgroundLayer,
            id: "price-background",
            paneIntent: "price" as const,
            paneId: "main",
            element: { ...backgroundLayer.element, pane: "price" as const },
          },
        ],
      };
    let paints = 0;
    const source = new StudyModelRenderSource("live-study", scene, {
      paneId: "main",
      scaleId: "scale-main-price",
      pricePaneId: "main",
      priceScaleId: "scale-main-price",
      onPaint: () => {
        paints += 1;
      },
    });
    const unregister = chart.registerStudyModelSource(source);
    chart.invalidate("data");
    flushAnimationFrames();
    expect(paints).toBeGreaterThan(0);
    const overrides = (chart as unknown as {
      _studyModelBarColorOverrides(): ReadonlyMap<number, { bodyColor?: string }> | undefined;
    })._studyModelBarColorOverrides();
    expect(overrides?.get(0)?.bodyColor).toBe("#089981");
    const firstPaintCount = paints;

    const lastBar = bars[bars.length - 1];
    if (lastBar === undefined) throw new Error("missing last bar");
    chart.pushBar({ ...lastBar, t: lastBar.t + 60_000, c: lastBar.c + 1, h: lastBar.h + 1 });
    chart.invalidate("data");
    flushAnimationFrames();
    const cache = (source as unknown as {
      timelineCache: { barTimes: readonly number[] } | null;
      barCache: ReadonlyArray<{ time: number; close: number }> | null;
    });
    expect(cache.timelineCache?.barTimes).toContain(lastBar.t + 60_000);
    expect(cache.barCache?.at(-1)?.close).toBe(lastBar.c + 1);
    chart.pushBar({ ...lastBar, t: lastBar.t + 60_000, c: lastBar.c + 2, h: lastBar.h + 2 });
    chart.invalidate("data");
    flushAnimationFrames();
    expect(cache.barCache?.at(-1)?.close).toBe(lastBar.c + 2);

    source.setScene({ ...scene, instanceId: "live-study-2" });
    chart.invalidate("data");
    flushAnimationFrames();
    expect(paints).toBeGreaterThan(firstPaintCount);

    expect(() => chart.registerStudyModelSource(source)).toThrow();

    const invalidSource = new StudyModelRenderSource("invalid-target", scene, {
      paneId: "main",
      targetId: "pane:main:top",
      pricePaneId: "main",
    });
    expect(() => chart.registerStudyModelSource(invalidSource)).toThrow("data layer");

    unregister();
    const afterUnregister = paints;
    chart.invalidate("data");
    flushAnimationFrames();
    expect(paints).toBe(afterUnregister);
    const reRegister = chart.registerStudyModelSource(source);
    reRegister();

    const rollbackSource = new StudyModelRenderSource("rollback", scene, {
      paneId: "main",
      pricePaneId: "main",
    });
    const originalRegisterView = chart.registry.registerView.bind(chart.registry);
    let registerViewCalls = 0;
    const registerView = vi.spyOn(chart.registry, "registerView").mockImplementation((sourceId, targetId, view) => {
      registerViewCalls += 1;
      if (registerViewCalls === 2) throw new Error("main view failure");
      return originalRegisterView(sourceId, targetId, view);
    });
    expect(() => chart.registerStudyModelSource(rollbackSource)).toThrow("main view failure");
    registerView.mockRestore();
    const rollbackCleanup = chart.registerStudyModelSource(rollbackSource);
    rollbackCleanup();

    const dynamicSource = new StudyModelRenderSource("dynamic", baseScene, {
      paneId: "main",
      pricePaneId: "main",
    });
    const dynamicCleanup = chart.registerStudyModelSource(dynamicSource);
    dynamicSource.setScene(scene);
    expect((dynamicSource as unknown as { backdrop: unknown }).backdrop).not.toBeNull();
    dynamicCleanup();

    const paintOrder: string[] = [];
    const orderLow = new StudyModelRenderSource("order-low", scene, {
      paneId: "main",
      zOrder: 10,
      pricePaneId: "main",
      onPaint: () => paintOrder.push("low"),
    });
    const orderHigh = new StudyModelRenderSource("order-high", scene, {
      paneId: "main",
      zOrder: 200,
      pricePaneId: "main",
      onPaint: () => paintOrder.push("high"),
    });
    const unregisterLow = chart.registerStudyModelSource(orderLow);
    const unregisterHigh = chart.registerStudyModelSource(orderHigh);
    chart.invalidate("data");
    flushAnimationFrames();
    expect(paintOrder.filter((id, index) => paintOrder.indexOf(id) === index)).toEqual(["low", "high"]);
    unregisterLow();
    unregisterLow();
    unregisterHigh();

    const activeSource = new StudyModelRenderSource("active", scene, {
      paneId: "main",
      pricePaneId: "main",
    });
    chart.registerStudyModelSource(activeSource);
    chart.invalidate("data");
    flushAnimationFrames();
    const activeBackdrop = (activeSource as unknown as {
      backdrop: { primaryBarsProvider: unknown; timelineCache: unknown } | null;
    }).backdrop;
    expect(activeBackdrop).not.toBeNull();
    expect(() => new StudyModelRenderSource("negative", scene, {
      paneId: "main",
      zOrder: -1,
      pricePaneId: "main",
    }).createPriceBackdrop("negative-backdrop")).not.toThrow();
    chart.destroy();
    const cleanupMap = (chart as unknown as {
      _studyModelSourceCleanups: Map<string, unknown>;
    })._studyModelSourceCleanups;
    expect(cleanupMap.size).toBe(0);
    const sourceMap = (chart as unknown as {
      _studyModelSources: Map<string, unknown>;
    })._studyModelSources;
    expect(sourceMap.size).toBe(0);
    const remainingViews = chart.registry.viewsForTarget("pane:main:base")
      .filter((entry) => entry.sourceId === "active" || entry.sourceId === "active:price-backdrop");
    expect(remainingViews).toHaveLength(0);
    const provider = (activeSource as unknown as {
      primaryBarsProvider: unknown;
    }).primaryBarsProvider;
    expect(provider).toBeNull();
    expect(activeBackdrop?.primaryBarsProvider).toBeNull();
    expect(activeBackdrop?.timelineCache).toBeNull();
    expect(() => chart.registerStudyModelSource(source)).toThrow("destroyed");
  });

  it("resolves study color tokens before painting canvas styles", () => {
    const validated = validateOutput(loadRun().output);
    if (validated.value === null) throw new Error("fixture output did not validate");
    const output = structuredClone(validated.value);
    const valueSeries = output.series.find((series) => series.family === "value");
    if (!valueSeries || valueSeries.family !== "value") throw new Error("missing value series");
    valueSeries.style.color = "sma20";
    const timeline = createStudyTimeline([
      output.barSpace.startTime,
      output.barSpace.startTime + output.barSpace.intervalMs,
      output.barSpace.startTime + output.barSpace.intervalMs * 2,
      output.barSpace.endTime,
    ]);
    const scene = buildStudyRenderScene(output, {
      paneId: "study-pane",
      scaleId: "study-scale",
      pricePaneId: "price-pane",
      priceScaleId: "price-scale",
    });
    const studyScale = new PriceScale({ id: "study-scale", domain: "price", format: "number" });
    studyScale.setBounds(420, 140);
    studyScale.setPriceRange(-20, 220, 0);
    const styleValues: string[] = [];
    paintStudyRenderScene({
      ctx: recordingContext([], new Map(), () => null, styleValues),
      scene,
      layout: {
        width: 800,
        height: 600,
        top: 0,
        plotLeft: 60,
        plotRight: 760,
        plotWidth: 700,
        plotBottom: 560,
        priceAxisW: 40,
        timeAxisH: 40,
        main: { top: 0, bottom: 420, height: 420 },
        studyPanes: [{ id: "study-pane", title: "Study", top: 420, bottom: 560, height: 140 }],
        volumeHeight: 0,
      } as ChartLayout,
      theme: THEMES.dark as ChartTheme,
      timeline,
      visible: { from: 0, to: 3 },
      timeScale: {
        xForIndex: (index: number) => 60 + index * 80,
        barSpacing: 80,
      },
      paneForPane: () => ({ top: 420, bottom: 560, height: 140 }),
      scaleForPane: () => studyScale,
      bars: primaryBars(output),
    });
    expect(styleValues).toContain(THEMES.dark.sma20);
    expect(styleValues).not.toContain("sma20");
  });

  it("hit-tests the full multiline label bubble", () => {
    const validated = validateOutput(loadRun().output);
    if (validated.value === null) throw new Error("fixture output did not validate");
    const output = structuredClone(validated.value);
    const label = output.drawings.find((drawing) => drawing.family === "label");
    const table = output.drawings.find((drawing) => drawing.family === "table");
    if (label?.family !== "label" || table?.family !== "table") throw new Error("fixture is missing text drawings");
    label.text = "Upper\nLower";
    const firstCell = table.cells[0]?.[0];
    if (firstCell === null || firstCell === undefined) throw new Error("fixture is missing a table cell");
    firstCell.text = "Mixed\nCell";
    const scene = buildStudyRenderScene({
      ...output,
      series: [],
      markers: [],
      overlays: [],
      drawings: [label, table],
      barColors: [],
      trades: [],
      profiles: [],
    }, {
      paneId: "study-pane",
      scaleId: "study-scale",
      pricePaneId: "price-pane",
      priceScaleId: "price-scale",
    });
    const studyScale = new PriceScale({ id: "study-scale", domain: "price", format: "number" });
    studyScale.setBounds(420, 140);
    studyScale.setPriceRange(-20, 220, 0);
    const priceScale = new PriceScale({ id: "price-scale", domain: "price", format: "number" });
    priceScale.setBounds(0, 420);
    priceScale.setPriceRange(90, 210, 0);
    const source = new StudyModelRenderSource("label-source", scene, {
      paneId: "study-pane",
      scaleId: "study-scale",
      pricePaneId: "price-pane",
      priceScaleId: "price-scale",
      paneForPane: (paneId) => paneId === "study-pane" ? { top: 420, bottom: 560, height: 140 } : null,
      scaleForPane: (paneId) => paneId === "study-pane" ? studyScale : priceScale,
    });
    const scope = {
      target: { id: "pane:main:base" },
      chartState: {
        layout: {
          width: 800,
          height: 600,
          top: 0,
          plotLeft: 60,
          plotRight: 760,
          plotWidth: 700,
          plotBottom: 560,
          priceAxisW: 40,
          timeAxisH: 40,
          main: { top: 0, bottom: 420, height: 420 },
          studyPanes: [{ id: "study-pane", title: "Study", top: 420, bottom: 560, height: 140 }],
          volumeHeight: 0,
        } as ChartLayout,
        theme: THEMES.dark as ChartTheme,
        timeScale: { xForIndex: (index: number) => 60 + index * 80, barSpacing: 80 },
        visible: { from: 0, to: 3 },
        bars: primaryBars(output).map((bar) => ({ t: bar.time, o: bar.open, h: bar.high, l: bar.low, c: bar.close, v: 0 })),
        priceScale,
        paneScales: new Map([["study-scale", studyScale]]),
      },
    } as unknown as RenderScope;
    const hit = source.hitTest({ x: 60, y: 450 }, scope);
    expect(hit?.itemId).toBe(label.id);
    const tableHeight = studyTableLayout(table).height;
    const tableHit = source.hitTest({ x: 520, y: 428 + tableHeight - 2 }, scope);
    expect(tableHit?.itemId).toBe(table.id);
  });

  it("lays out indicator label, box, and table newlines in the app font", () => {
    const validated = validateOutput(loadRun().output);
    if (validated.value === null) throw new Error("fixture output did not validate");
    const output = structuredClone(validated.value);
    const label = output.drawings.find((drawing) => drawing.family === "label");
    const box = output.drawings.find((drawing) => drawing.family === "box");
    const table = output.drawings.find((drawing) => drawing.family === "table");
    if (label?.family !== "label" || box?.family !== "box" || table?.family !== "table") {
      throw new Error("fixture is missing text drawings");
    }
    label.text = "Upper\nLower";
    label.fontFamily = "default";
    box.text = "Zone\nTwo";
    box.fontFamily = "default";
    box.top = 99;
    box.bottom = 104;
    box.wrap = true;
    const markerIndex = output.markers.findIndex((marker) => marker.points.length > 0);
    const marker = output.markers[markerIndex];
    if (marker !== undefined) {
      const points = marker.points.map((point, index) => index === 0 ? { ...point, text: "Marker Up\nMarker Down" } : point);
      (output.markers as Array<typeof marker>)[markerIndex] = { ...marker, points };
    }
    const firstCell = table.cells[0]?.[0];
    if (firstCell === null || firstCell === undefined) throw new Error("fixture is missing a table cell");
    firstCell.text = "Mixed\nCell";
    firstCell.fontFamily = "default";

    const timeline = createStudyTimeline([
      output.barSpace.startTime,
      output.barSpace.startTime + output.barSpace.intervalMs,
      output.barSpace.startTime + output.barSpace.intervalMs * 2,
      output.barSpace.endTime,
    ]);
    const scene = buildStudyRenderScene(output, {
      paneId: "study-pane",
      scaleId: "study-scale",
      pricePaneId: "price-pane",
      priceScaleId: "price-scale",
    });
    const studyScale = new PriceScale({ id: "study-scale", domain: "price", format: "number" });
    studyScale.setBounds(420, 140);
    studyScale.setPriceRange(-20, 220, 0);
    const texts: Array<{ text: string; font: string; x: number; y: number; align: string }> = [];
    const paint = (fontFamily: "default" | "monospace") => {
      label.fontFamily = fontFamily;
      box.fontFamily = fontFamily;
      firstCell.fontFamily = fontFamily;
      texts.length = 0;
      paintStudyRenderScene({
        ctx: recordingContext([], new Map(), () => null, [], texts),
        scene,
        layout: {
          width: 800,
          height: 600,
          top: 0,
          plotLeft: 60,
          plotRight: 760,
          plotWidth: 700,
          plotBottom: 560,
          priceAxisW: 40,
          timeAxisH: 40,
          main: { top: 0, bottom: 420, height: 420 },
          studyPanes: [{ id: "study-pane", title: "Study", top: 420, bottom: 560, height: 140 }],
          volumeHeight: 0,
        } as ChartLayout,
        theme: THEMES.dark as ChartTheme,
        timeline,
        visible: { from: 0, to: 3 },
        timeScale: {
          xForIndex: (index: number) => 60 + index * 80,
          barSpacing: 80,
        },
        paneForPane: () => ({ top: 420, bottom: 560, height: 140 }),
        scaleForPane: () => studyScale,
        bars: primaryBars(output),
      });
    };

    paint("default");
    const labelLines = texts.filter((entry) => entry.text === "Upper" || entry.text === "Lower");
    const boxLines = texts.filter((entry) => entry.text === "Zone" || entry.text === "Two");
    const tableLines = texts.filter((entry) => entry.text === "Mixed" || entry.text === "Cell");
    const markerLines = texts.filter((entry) => entry.text === "Marker Up" || entry.text === "Marker Down");
    expect(labelLines.map((entry) => entry.text)).toEqual(["Upper", "Lower"]);
    expect(boxLines.map((entry) => entry.text)).toEqual(["Zone", "Two"]);
    expect(tableLines.map((entry) => entry.text)).toEqual(["Mixed", "Cell"]);
    expect(markerLines.map((entry) => entry.text)).toEqual(["Marker Up", "Marker Down"]);
    for (const entry of [...labelLines, ...boxLines, ...tableLines, ...markerLines]) {
      expect(entry.font).toContain(FONT_STACK);
      expect(entry.font).not.toContain("Trebuchet MS");
    }
    expect(labelLines[0]!.y).not.toBe(labelLines[1]!.y);
    expect(boxLines[0]!.y).not.toBe(boxLines[1]!.y);
    expect(tableLines[0]!.y).not.toBe(tableLines[1]!.y);
    expect(markerLines[0]!.y).not.toBe(markerLines[1]!.y);

    paint("monospace");
    const monospaceLabel = texts.find((entry) => entry.text === "Upper");
    const monospaceBox = texts.find((entry) => entry.text === "Zone");
    const monospaceTable = texts.find((entry) => entry.text === "Mixed");
    for (const entry of [monospaceLabel, monospaceBox, monospaceTable]) {
      expect(entry?.font).toContain("monospace");
      expect(entry?.font).not.toContain(FONT_STACK);
    }
  });
});
