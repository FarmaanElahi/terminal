import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { PriceScale } from "../../src/core/scale.js";
import {
  applyStudyRenderOperations,
  buildStudyDataWindow,
  buildStudyLegend,
  buildStudyRenderScene,
  createStudyScaleSources,
  createStudyTimeline,
  diffStudyRenderScene,
  formatStudyModelValue,
  resolveStudyPlacement,
  visibleTimeBounds,
} from "../../src/core/study-model/index.js";
import type {
  CandleSeriesOutput,
  MarkerOutput,
  StudyOutput,
  StudyRun,
  ValueSeriesOutput,
} from "../../src/core/study-model/index.js";

function loadFixture(): StudyRun {
  return JSON.parse(
    readFileSync(new URL("../fixtures/study-model/mixed-run.json", import.meta.url), "utf8"),
  ) as StudyRun;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function firstValue(output: StudyOutput): ValueSeriesOutput {
  const series = output.series.find((entry): entry is ValueSeriesOutput => entry.family === "value");
  if (series === undefined) throw new Error("fixture has no value series");
  return series;
}

function firstCandle(output: StudyOutput): CandleSeriesOutput {
  const series = output.series.find((entry): entry is CandleSeriesOutput => entry.family === "candle");
  if (series === undefined) throw new Error("fixture has no candle series");
  return series;
}

function firstMarker(output: StudyOutput): MarkerOutput {
  const marker = output.markers[0];
  if (marker === undefined) throw new Error("fixture has no marker");
  return marker;
}

const run = loadFixture();
const output = run.output;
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
} as const;

describe("study-model consumers", () => {
  it("resolves study and price pane intents without moving the instance", () => {
    const resolved = resolveStudyPlacement(output, placement);

    expect(resolved.paneId).toBe("study-pane");
    expect(resolved.scaleId).toBe("study-scale");
    expect(resolved.pricePaneId).toBe("price-pane");
    expect(resolved.elements.get("vs-line")?.paneId).toBe("study-pane");
    expect(resolved.elements.get("mk-absolute")?.paneId).toBe("price-pane");
    expect(resolved.elements.get("barcolor-main")?.paneId).toBe("price-pane");
    expect(resolved.elements.get("trade-entry")?.paneId).toBe("price-pane");
    expect(resolved.elements.get("draw-table")?.paneId).toBe("study-pane");
    expect(resolved.elements.get("draw-table")?.scaleId).toBe("study-scale");
  });

  it("projects scale sources and attaches them to a PriceScale", () => {
    const sources = createStudyScaleSources(output, { timeline, placement, domain: "price", priceDomain: "price" });
    const byElement = new Map(sources.map((source) => [source.elementId, source]));

    expect(sources).toHaveLength(16);
    expect(byElement.get("vs-line")?.rawRange({ from: 0, to: 3 })).toEqual({ min: 100, max: 103 });
    expect(byElement.get("cs-candle")?.rawRange({ from: 0, to: 3 })).toEqual({ min: 99, max: 107 });
    expect(byElement.get("band-scale")?.rawRange({ from: 0, to: 3 })).toEqual({ min: 92, max: 108 });
    expect(byElement.get("pl-upper")?.rawRange({ from: 0, to: 3 })).toEqual({ min: 105, max: 105 });
    expect(byElement.get("profile-session")?.rawRange({ from: 0, to: 3 })).toEqual({ min: 98, max: 104 });
    expect(byElement.get("mk-absolute")?.rawRange({ from: 0, to: 3 })).toEqual({ min: 102.5, max: 104.5 });
    expect(byElement.has("band-inner")).toBe(false);
    expect(byElement.has("fill-series-price")).toBe(false);
    expect(byElement.get("vs-line")?.firstVisibleValue({ from: 0, to: 3 })).toBe(100);

    const ratioSources = createStudyScaleSources(output, {
      timeline,
      placement,
      domain: "ratio",
      priceDomain: "price",
    });
    expect(ratioSources.find((source) => source.elementId === "vs-line")?.domain).toBe("ratio");
    expect(ratioSources.find((source) => source.elementId === "mk-absolute")?.domain).toBe("price");
    expect(ratioSources.find((source) => source.elementId === "band-scale")?.domain).toBe("price");
    const ratioScale = new PriceScale({ id: "study-scale", domain: "ratio" });
    for (const source of ratioSources.filter((source) => source.paneId === "study-pane")) {
      ratioScale.attach(source);
    }
    expect(ratioScale.sources.length).toBeGreaterThan(0);

    const scale = new PriceScale({ id: "study-scale", domain: "price", format: "number" });
    for (const source of sources.filter((source) => source.paneId === "study-pane")) {
      scale.attach(source);
    }
    scale.recalculate({ from: 0, to: 3 });
    expect(scale.sources.length).toBeGreaterThan(0);
    expect(scale.min).toBeLessThanOrEqual(95);
    expect(scale.max).toBeGreaterThanOrEqual(207);

    const withoutLine = clone(output);
    firstValue(withoutLine).scale = "none";
    const withoutLineSources = createStudyScaleSources(withoutLine, { timeline, placement, domain: "price", priceDomain: "price" });
    expect(withoutLineSources.some((source) => source.elementId === "vs-line")).toBe(false);

    const hidden = clone(output);
    firstValue(hidden).display = { pane: false, priceScale: false };
    const hiddenSources = createStudyScaleSources(hidden, { timeline, placement, domain: "price", priceDomain: "price" });
    expect(hiddenSources.some((source) => source.elementId === "vs-line")).toBe(false);
  });

  it("builds an ordered render scene and mount/patch operations", () => {
    const scene = buildStudyRenderScene(output, placement);

    expect(scene.layers).toHaveLength(33);
    expect(scene.layers[0]?.family).toBe("background");
    expect(scene.layers.at(-1)?.family).toBe("profile");
    expect(scene.layers.filter((layer) => layer.family === "value")).toHaveLength(10);
    expect(scene.layers.filter((layer) => layer.family === "candle")).toHaveLength(2);
    expect(scene.layers.filter((layer) => layer.family === "fill")).toHaveLength(2);
    expect(scene.layers.filter((layer) => layer.family === "background")).toHaveLength(2);
    expect(scene.layers.filter((layer) => layer.family === "priceLine")).toHaveLength(2);
    expect(scene.layers.filter((layer) => layer.family === "band")).toHaveLength(2);
    expect(scene.layers.filter((layer) => layer.family === "marker")).toHaveLength(3);
    expect(scene.layers.filter((layer) => layer.family === "drawing")).toHaveLength(5);
    expect(scene.layers.filter((layer) => layer.family === "table")).toHaveLength(1);
    expect(scene.layers.filter((layer) => layer.family === "barColor")).toHaveLength(1);
    expect(scene.layers.filter((layer) => layer.family === "trade")).toHaveLength(2);
    expect(scene.layers.filter((layer) => layer.family === "profile")).toHaveLength(1);
    expect(scene.layers.find((layer) => layer.id === "barcolor-main")?.paneId).toBe("price-pane");
    expect(scene.layers.find((layer) => layer.id === "trade-entry")?.paneId).toBe("price-pane");
    expect(scene.layers.find((layer) => layer.id === "draw-table")?.family).toBe("table");

    const hidden = clone(output);
    firstValue(hidden).display = { pane: false };
    const hiddenScene = buildStudyRenderScene(hidden, placement);
    expect(hiddenScene.layers.find((layer) => layer.id === "vs-line")?.visible).toBe(false);

    const mounts = diffStudyRenderScene(null, scene);
    expect(mounts.filter((operation) => operation.kind === "mount")).toHaveLength(23);
    expect(mounts.filter((operation) => operation.kind === "replaceSet")).toHaveLength(5);

    const mounted: string[] = [];
    const replaced: string[] = [];
    const paneAxes: unknown[] = [];
    const target = {
      mount(layer: { id: string }): void {
        mounted.push(layer.id);
      },
      update(): void {},
      unmount(): void {},
      replaceSet(family: string): void {
        replaced.push(family);
      },
      setPaneAxis(paneAxis: unknown): void {
        paneAxes.push(paneAxis);
      },
    };
    applyStudyRenderOperations(target, mounts);
    expect(mounted).toHaveLength(23);
    expect(replaced).toContain("drawing");

    const paneAxisOutput = clone(output);
    paneAxisOutput.meta.paneAxis = "none";
    applyStudyRenderOperations(target, diffStudyRenderScene(null, buildStudyRenderScene(paneAxisOutput, placement)));
    expect(paneAxes).toContain("none");

    const changed = clone(output);
    const changedValue = firstValue(changed);
    const firstPoint = changedValue.points[0];
    if (firstPoint !== undefined) firstPoint.value = 999;
    const changedScene = buildStudyRenderScene(changed, placement);
    const valueOps = diffStudyRenderScene(scene, changedScene);
    expect(valueOps.some(
      (operation) =>
        operation.kind === "update" &&
        operation.layer.id === "vs-line" &&
        operation.patch === "values",
    )).toBe(true);
    expect(valueOps.some(
      (operation) => operation.kind === "mount" || operation.kind === "unmount",
    )).toBe(false);

    const restyled = clone(output);
    firstValue(restyled).style.color = "#123456";
    const styleOps = diffStudyRenderScene(scene, buildStudyRenderScene(restyled, placement));
    expect(styleOps.some(
      (operation) =>
        operation.kind === "update" &&
        operation.layer.id === "vs-line" &&
        operation.patch === "replace",
    )).toBe(true);

    const added = clone(output);
    const addedMarker = clone(firstMarker(output));
    addedMarker.id = "mk-added";
    (added.markers as MarkerOutput[]).push(addedMarker);
    const addedOps = diffStudyRenderScene(scene, buildStudyRenderScene(added, placement));
    expect(addedOps.some((operation) => operation.kind === "mount" && operation.layer.id === "mk-added")).toBe(true);

    const removed = clone(output);
    (removed.drawings as StudyOutput["drawings"][number][]).splice(0, 1);
    const removedOps = diffStudyRenderScene(scene, buildStudyRenderScene(removed, placement));
    expect(removedOps.some((operation) => operation.kind === "replaceSet" && operation.family === "drawing")).toBe(true);

    const emptyScene = {
      ...scene,
      instanceId: "other-instance",
      layers: [],
    };
    const replacement = diffStudyRenderScene(scene, emptyScene);
    expect(replacement.filter((operation) => operation.kind === "unmount")).toHaveLength(23);
    expect(replacement.filter((operation) => operation.kind === "replaceSet")).toHaveLength(5);

    const paneAxis = clone(output);
    paneAxis.meta.paneAxis = "none";
    const paneAxisOps = diffStudyRenderScene(scene, buildStudyRenderScene(paneAxis, placement));
    expect(paneAxisOps.some((operation) => operation.kind === "setPaneAxis")).toBe(true);

    const zOrdered = clone(output);
    const firstSeries = zOrdered.series[0];
    const secondSeries = zOrdered.series[1];
    if (firstSeries !== undefined && secondSeries !== undefined) {
      firstSeries.zOrder = 2_000;
      secondSeries.zOrder = 1_000;
    }
    const orderedScene = buildStudyRenderScene(zOrdered, placement);
    const valueLayers = orderedScene.layers.filter((layer) => layer.family === "value");
    const secondIndex = valueLayers.findIndex((layer) => layer.id === secondSeries?.id);
    const firstIndex = valueLayers.findIndex((layer) => layer.id === firstSeries?.id);
    expect(secondIndex).toBeGreaterThanOrEqual(0);
    expect(firstIndex).toBeGreaterThanOrEqual(0);
    expect(secondIndex).toBeLessThan(firstIndex);
    expect(valueLayers[secondIndex]?.zOrder).toBe(1_000);
    expect(valueLayers[firstIndex]?.zOrder).toBe(2_000);

    const changedTrade = clone(output);
    const trade = changedTrade.trades[0];
    if (trade !== undefined) trade.price = 101;
    const tradeOps = diffStudyRenderScene(scene, buildStudyRenderScene(changedTrade, placement));
    expect(tradeOps.some((operation) => operation.kind === "replaceSet" && operation.family === "trade")).toBe(true);

    const paneHidden = clone(output);
    firstValue(paneHidden).display = { pane: false };
    const paneHiddenScene = buildStudyRenderScene(paneHidden, placement);
    expect(paneHiddenScene.layers.find((layer) => layer.id === "vs-line")?.visible).toBe(false);
    expect(createStudyScaleSources(paneHidden, { timeline, placement, domain: "price", priceDomain: "price" }).some(
      (source) => source.elementId === "vs-line",
    )).toBe(true);
    expect(buildStudyLegend(paneHidden, { timeline, placement }).entries.some(
      (entry) => entry.elementId === "vs-line",
    )).toBe(true);
    expect(buildStudyDataWindow(paneHidden, {
      timeline,
      placement,
      barTime: timeline.timeAt(1) ?? 0,
    }).rows.some((row) => row.elementId === "vs-line")).toBe(true);
  });

  it("projects legend entries and preserves null placeholders", () => {
    const legend = buildStudyLegend(output, {
      timeline,
      placement,
      formatting: {
        formatValue: (value, format, precision) => `F:${value ?? ""}:${format ?? ""}:${precision ?? ""}`,
        precisionFor: () => 3,
      },
    });

    expect(legend.visible).toBe(true);
    expect(legend.entries).toHaveLength(15);
    const line = legend.entries.find((entry) => entry.elementId === "vs-line");
    expect(line?.rawValue).toBe(103);
    expect(line?.value).toBe("F:103:number:3");
    const candle = legend.entries.find((entry) => entry.elementId === "cs-candle");
    expect(candle?.rawValue).toBe(106);
    const marker = legend.entries.find((entry) => entry.elementId === "mk-text");
    expect(marker?.rawValue).toBeNull();
    expect(marker?.value).toBe("S");

    const nullLast = clone(output);
    const point = firstValue(nullLast).points.at(-1);
    if (point !== undefined) point.value = null;
    const nullLegend = buildStudyLegend(nullLast, { timeline, placement });
    expect(nullLegend.entries.find((entry) => entry.elementId === "vs-line")?.value).toBe("");

    const laterOutput = clone(output);
    const laterPoint = firstValue(laterOutput).points.at(-1);
    if (laterPoint !== undefined) {
      laterPoint.value = 150;
      laterPoint.time = output.barSpace.endTime + output.barSpace.intervalMs;
    }
    const laterTimeline = createStudyTimeline(timeline.barTimes, {
      chartLastBarTime: output.barSpace.endTime + output.barSpace.intervalMs,
    });
    expect(buildStudyLegend(laterOutput, { timeline: laterTimeline, placement }).entries.find(
      (entry) => entry.elementId === "vs-line",
    )?.rawValue).toBe(150);

    const hidden = clone(output);
    firstValue(hidden).legend = false;
    expect(buildStudyLegend(hidden, { timeline, placement }).entries.some(
      (entry) => entry.elementId === "vs-line",
    )).toBe(false);

    const displayHidden = clone(output);
    firstValue(displayHidden).display = { legend: false };
    expect(buildStudyLegend(displayHidden, { timeline, placement }).entries.some(
      (entry) => entry.elementId === "vs-line",
    )).toBe(false);

    const explicit = clone(output);
    firstValue(explicit).display = { legend: false };
    firstValue(explicit).legend = true;
    expect(buildStudyLegend(explicit, { timeline, placement }).entries.some(
      (entry) => entry.elementId === "vs-line",
    )).toBe(true);
  });

  it("projects data-window rows for series and markers only", () => {
    const barTime = timeline.timeAt(1);
    if (barTime === null) throw new Error("missing fixture bar");
    const window = buildStudyDataWindow(output, { timeline, placement, barTime });

    expect(window.rows).toHaveLength(15);
    expect(window.barTime).toBe(barTime);
    expect(window.rows.some((row) => row.elementId === "fill-series-price")).toBe(false);
    expect(window.rows.find((row) => row.elementId === "vs-line")?.cells[0]?.rawValue).toBe(101);
    expect(window.rows.find((row) => row.elementId === "vs-linebreaks")?.cells[0]?.value).toBe("");
    const candle = window.rows.find((row) => row.elementId === "cs-candle");
    expect(candle?.cells.map((cell) => cell.key)).toEqual(["open", "high", "low", "close"]);
    expect(candle?.cells.find((cell) => cell.key === "open")?.rawValue).toBe(103);
    expect(candle?.cells.find((cell) => cell.key === "high")?.rawValue).toBe(105);
    expect(candle?.cells.find((cell) => cell.key === "low")?.rawValue).toBe(101);
    expect(candle?.cells.find((cell) => cell.key === "close")?.rawValue).toBe(102);
    expect(candle?.rawValue).toBe(102);
    expect(window.rows.find((row) => row.elementId === "mk-text")?.cells[0]?.value).toBe("S");

    const hidden = clone(output);
    firstValue(hidden).display = { dataWindow: false };
    const hiddenWindow = buildStudyDataWindow(hidden, { timeline, placement, barTime });
    expect(hiddenWindow.rows.some((row) => row.elementId === "vs-line")).toBe(false);

    const customWindow = buildStudyDataWindow(output, {
      timeline,
      placement,
      barTime,
      formatting: {
        formatValue: (value) => `D:${value ?? ""}`,
      },
    });
    expect(customWindow.rows.find((row) => row.elementId === "vs-line")?.value).toBe("D:101");

    const offGrid = buildStudyDataWindow(output, {
      timeline,
      placement,
      barTime: barTime + 1,
    });
    expect(offGrid.rows).toHaveLength(0);
    expect(formatStudyModelValue(1, "number", -1)).toBe("1");
    expect(formatStudyModelValue(1500, "volume", 1)).toBe("1.5K");
    expect(() => formatStudyModelValue(1, "number", 101)).not.toThrow();
    expect(visibleTimeBounds(timeline, { from: 10, to: 20 })).toBeNull();
    expect(timeline.indexAt(barTime)).toBe(1);
    expect(timeline.timeAt(1)).toBe(barTime);
    expect(timeline.indexAt(barTime + 1)).toBeNull();
    expect(() => createStudyTimeline([0, Number.NaN])).toThrow("finite");
  });
});
