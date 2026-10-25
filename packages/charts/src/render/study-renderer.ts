/** Declarative study painters. Renderer-agnostic; receives screen/value scales. */

import { clamp } from "../core/utils.js";
import { resolveStudyColor } from "../core/study-definitions.js";
import { collectStudyScaleValues, studyPaneFor } from "./study-scale.js";
import { barSlotWidth, deviceCandlePixels, gappedBarSlotWidth } from "./bar-width.js";
import {
  studyAreaSegments,
  studyPlotGlyphs,
  studyPlotHasBreaks,
  studyPlotIsStep,
  studyPlotPath,
} from "./study-plot-path.js";
import { PriceScale } from "../core/scale.js";
import type { PreparedSeries } from "../core/chart-types.js";
import type {
  EffectiveStudyPlotStyle,
  StudyBarColorOverride,
  StudyDrawing,
  StudyEvaluation,
  StudyFillSchema,
  StudyMarker,
  StudyMarkerLocation,
  StudyMarkerShape,
  StudyPlotResult,
  StudyPlotSchema,
  StudyTableDrawing,
} from "../core/study-types.js";
import {
  effectiveStudyConfig,
  formatStudyValue,
  normalizeStudyPlotType,
  studyPlotContributesToScale,
} from "../core/study-types.js";
import type {
  ChartLayout,
  ChartTheme,
  ChartType,
  PaneRect,
  StudyPaneRect,
  VisibleRange,
} from "../core/types.js";

const FONT_STACK = '"Avenir Next", Avenir, "Helvetica Neue", Helvetica, Arial, sans-serif';
const MONO_FONT_STACK = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

function horizontalPixelRatio(ctx: CanvasRenderingContext2D): number {
  try {
    const transform = typeof ctx.getTransform === "function" ? ctx.getTransform() : null;
    return transform && Number.isFinite(transform.a) && transform.a > 0 ? transform.a : 1;
  } catch {
    return 1;
  }
}

export interface StudyPaintState {
  layout: ChartLayout;
  theme: ChartTheme;
  priceScale: PriceScale;
  timeScale: { xForIndex(index: number): number; barSpacing: number; revision?: number };
  series: PreparedSeries;
  visible: VisibleRange;
  studyEvaluations: readonly StudyEvaluation[];
  chartType: ChartType;
  /** Runtime scales keyed by internal pane scale id. */
  paneScales?: ReadonlyMap<string, PriceScale>;
}

export interface StudyRenderPoint {
  x: number;
  y: number;
}

const PATH_RENDER_TYPES = new Set<EffectiveStudyPlotStyle["type"]>([
  "line",
  "line-breaks",
  "stepline",
  "step-breaks",
  "area",
  "area-breaks",
]);

export interface StudyRenderBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface StudyRenderItemBase {
  studyId: string;
  type: string;
  plotId: string;
  plotType: string;
  z: number;
  bounds: StudyRenderBounds;
}

/** Screen-space items shared by study paint and hit testing. */
export type StudyRenderItem =
  | (StudyRenderItemBase & {
      kind: "path";
      points: StudyRenderPoint[];
      color: string;
      width: number;
      dash: number[];
      opacity?: number;
    })
  | (StudyRenderItemBase & {
      kind: "area";
      points: StudyRenderPoint[];
      color: string;
      opacity: number;
    })
  | (StudyRenderItemBase & {
      kind: "column";
      x: number;
      y: number;
      width: number;
      height: number;
      color: string;
      opacity: number;
    })
  | (StudyRenderItemBase & {
      kind: "glyph";
      x: number;
      y: number;
      shape: "circle" | "cross" | "diamond";
      radius: number;
      color: string;
      width: number;
      opacity?: number;
    })
  | (StudyRenderItemBase & {
      kind: "marker";
      x: number;
      y: number;
      shape: StudyMarkerShape;
      size: number;
      color: string;
      text: string | null;
      textColor: string;
      backgroundColor: string | null;
    })
  | (StudyRenderItemBase & {
      kind: "chars";
      x: number;
      y: number;
      text: string;
      size: number;
      color: string;
      backgroundColor: string | null;
    })
  | (StudyRenderItemBase & {
      kind: "background";
      x: number;
      y: number;
      width: number;
      height: number;
      color: string;
      opacity: number;
    })
  | (StudyRenderItemBase & {
      kind: "level";
      x1: number;
      x2: number;
      y: number;
      color: string;
      width: number;
      dash: number[];
      label: string | null;
      labelX: number;
      labelY: number;
    })
  | (StudyRenderItemBase & {
      kind: "profile";
      bins: { x: number; y: number; width: number; height: number; color: string; opacity: number }[];
      lines: { x1: number; x2: number; y: number; color: string; dash: number[] }[];
    })
  | (StudyRenderItemBase & {
      kind: "hit-area";
      x: number;
      y: number;
      width: number;
      height: number;
    })
  | (StudyRenderItemBase & {
      kind: "static-band";
      fill: { x: number; y: number; width: number; height: number; color: string; opacity: number } | null;
      lines: { x1: number; x2: number; y: number; color: string; width: number; dash: number[] }[];
      label: { text: string; x: number; y: number; color: string } | null;
    })
  | (StudyRenderItemBase & {
      kind: "fill";
      polygons: { points: StudyRenderPoint[]; color: string; opacity: number }[];
    })
  | (StudyRenderItemBase & {
      kind: "synthetic";
      mode: "ohlc" | "candle";
      center: number;
      bodyLeft: number;
      bodyWidth: number;
      wickLeft: number;
      wickWidth: number;
      openY: number;
      highY: number;
      lowY: number;
      closeY: number;
      bodyColor: string;
      wickColor: string;
      borderColor: string;
      width: number;
      tick: number;
    })
  | (StudyRenderItemBase & {
      kind: "drawing-line";
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      color: string;
      width: number;
      dash: number[];
    })
  | (StudyRenderItemBase & {
      kind: "drawing-box";
      x: number;
      y: number;
      width: number;
      height: number;
      fillColor: string | null;
      borderColor: string | null;
      borderWidth: number;
      dash: number[];
    })
  | (StudyRenderItemBase & {
      kind: "drawing-label";
      x: number;
      y: number;
      width: number;
      height: number;
      lines: string[];
      lineHeight: number;
      fontSize: number;
      fontWeight: string;
      fontFamily: string;
      italic: boolean;
      tooltip: string | null;
      textAlign: CanvasTextAlign;
      textColor: string;
      backgroundColor: string | null;
      borderColor: string | null;
      boxed: boolean;
      textY: number;
    })
  | (StudyRenderItemBase & {
      kind: "drawing-table";
      x: number;
      y: number;
      width: number;
      height: number;
      columnWidths: number[];
      rowHeights: number[];
      rows: number;
      columns: number;
      backgroundColor: string;
      borderColor: string;
      borderWidth: number;
      frameColor: string | null;
      frameWidth: number;
      textSize: number;
      cells: {
        x: number;
        y: number;
        width: number;
        height: number;
        backgroundColor: string | null;
        bottomBorderColor: string;
        bottomBorderWidth: number;
        leftBorderColor: string;
        leftBorderWidth: number;
        lines: string[];
        lineHeight: number;
        font: string;
        textColor: string;
        textAlign: "left" | "center" | "right";
        verticalAlign: "top" | "middle" | "bottom";
        tooltip: string | null;
      }[];
    });

function styleFor(evaluation: StudyEvaluation, plotId: string): EffectiveStudyPlotStyle | null {
  return effectiveStudyConfig(evaluation.instance, evaluation.definition).plots[plotId] ?? null;
}

function sampleIndex(series: PreparedSeries, displayIndex: number, offset = 0): number {
  return series.studyIndexAt(displayIndex) - Math.trunc(offset);
}

function sample<T>(series: readonly T[] | undefined, index: number): T | null {
  if (!series || index < 0 || index >= series.length) return null;
  return series[index] ?? null;
}

function finiteSample(series: readonly (number | null)[] | undefined, index: number): number | null {
  const value = sample(series, index);
  return value != null && Number.isFinite(value) ? value : null;
}

function valueAt(evaluation: StudyEvaluation, plotId: string, displayIndex: number, series: PreparedSeries): number | null {
  const plot = evaluation.result.plots[plotId];
  if (!plot) return null;
  const index = series.studyIndexAt(displayIndex);
  return finiteSample(plot.values, index) ?? finiteSample(plot.close, index);
}

function collectPlotValues(plot: StudyPlotResult | undefined): number[] {
  if (!plot) return [];
  const values: number[] = [];
  for (const series of [plot.values, plot.open, plot.high, plot.low, plot.close]) {
    if (!series) continue;
    for (const value of series) if (value != null && Number.isFinite(value)) values.push(value);
  }
  return values;
}

function collectValues(evaluation: StudyEvaluation): number[] {
  const values: number[] = [];
  for (const plot of Object.values(evaluation.result.plots)) values.push(...collectPlotValues(plot));
  return values;
}

/** Resolve source-bar color overrides from visible main-pane `barcolor` outputs. */
export function resolvedStudyBarColors(
  evaluations: readonly StudyEvaluation[],
  series: PreparedSeries,
  visible: VisibleRange,
): ReadonlyMap<number, StudyBarColorOverride> | undefined {
  let result: Map<number, StudyBarColorOverride> | null = null;
  for (const evaluation of evaluations) {
    if (evaluation.error) continue;
    const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
    if (!config.visible || config.band || config.pane !== "main") continue;
    for (const plot of evaluation.definition.plots) {
      const style = config.plots[plot.id];
      if (!style || style.visible === false || style.type !== "barcolor") continue;
      const output = evaluation.result.plots[plot.id];
      if (!output) continue;
      for (let displayIndex = visible.from; displayIndex <= visible.to; displayIndex += 1) {
        const sourceIndex = sampleIndex(series, displayIndex, style.offset ?? 0);
        const whole = sample(output.colors, sourceIndex);
        const body = sample(output.bodyColors, sourceIndex) ?? whole;
        const wick = sample(output.wickColors, sourceIndex) ?? whole;
        const border = sample(output.borderColors, sourceIndex) ?? whole;
        if (!whole && !body && !wick && !border) continue;
        result ??= new Map();
        const existing = result.get(displayIndex) ?? {};
        result.set(displayIndex, {
          ...existing,
          ...(whole ? { color: whole } : {}),
          ...(body ? { bodyColor: body } : {}),
          ...(wick ? { wickColor: wick } : {}),
          ...(border ? { borderColor: border } : {}),
        });
      }
    }
  }
  return result ?? undefined;
}

/**
 * Build an isolated scale for a separate pane. The main price scale is never
 * passed in or mutated here, so bounded/percent/volume studies stay contained.
 */
export function createStudyScale(
  evaluation: StudyEvaluation,
  pane: PaneRect,
  visible: VisibleRange,
  series: PreparedSeries,
): PriceScale {
  const scale = new PriceScale();
  scale.setBounds(pane.top, pane.height);
  const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
  const profile = evaluation.result.profile;

  // A profile's vertical axis is price even though its horizontal magnitude is
  // volume. Treat it separately from a volume histogram.
  if (profile && evaluation.definition.plots.length === 0) {
    const prices = profile.bins.map((bin) => bin.price);
    if (prices.length) scale.setPriceRange(Math.min(...prices), Math.max(...prices), 0.06);
    else scale.setPriceRange(0, 1, 0.04);
    return scale;
  }

  const values = collectStudyScaleValues(evaluation, visible, series);
  if (config.scale === "bounded") {
    scale.setPriceRange(0, 100, 0.04);
    return scale;
  }
  if (config.scale === "volume") {
    scale.setPriceRange(0, Math.max(1, ...values), 0.04);
    scale.labelMode = "volume";
    return scale;
  }
  if (config.scale === "percent") scale.labelMode = "percent";
  if (!values.length) {
    const fallback = collectValues(evaluation);
    if (!fallback.length) {
      scale.setPriceRange(0, 1, 0.04);
      return scale;
    }
    scale.setPriceRange(Math.min(...fallback), Math.max(...fallback), 0.08);
    return scale;
  }
  scale.setPriceRange(Math.min(...values), Math.max(...values), 0.08);
  return scale;
}

function paneFor(layout: ChartLayout, evaluation: StudyEvaluation): (PaneRect & { visible?: boolean }) | null {
  return studyPaneFor(layout, evaluation);
}

/** Shared scale resolution for painting, hit-testing, bands, and labels. */
export interface StudyScaleState {
  layout: ChartLayout;
  priceScale: PriceScale;
  series: PreparedSeries;
  visible: VisibleRange;
  paneScales?: ReadonlyMap<string, PriceScale>;
}

export function studyScaleFor(
  evaluation: StudyEvaluation,
  pane: PaneRect,
  state: StudyScaleState,
): PriceScale {
  if (evaluation.instance.scaleId === null) {
    return normalizedStudyScale(evaluation, pane, state.visible, state.series);
  }
  if (evaluation.instance.scaleId) {
    return state.paneScales?.get(evaluation.instance.scaleId)
      ?? createStudyScale(evaluation, pane, state.visible, state.series);
  }
  const mainPane = state.layout.panes?.find((item) => item.main && item.visible);
  if (pane === mainPane || (pane.top === state.layout.main.top && pane.bottom === state.layout.main.bottom)) {
    return state.priceScale;
  }
  return createStudyScale(evaluation, pane, state.visible, state.series);
}

export function normalizedStudyScale(
  evaluation: StudyEvaluation,
  pane: PaneRect,
  visible: VisibleRange,
  series: PreparedSeries,
): PriceScale {
  const scale = new PriceScale();
  scale.setBounds(pane.top, pane.height);
  const values = collectStudyScaleValues(evaluation, visible, series);
  if (!values.length) scale.setPriceRange(0, 1, 0.04);
  else scale.setPriceRange(Math.min(...values), Math.max(...values), 0.06);
  return scale;
}

function plotValues(
  state: StudyPaintState,
  evaluation: StudyEvaluation,
  plotId: string,
  offset = 0,
): (number | null)[] {
  const values: (number | null)[] = [];
  const output = evaluation.result.plots[plotId];
  for (let index = state.visible.from; index <= state.visible.to; index += 1) {
    const sampleAt = sampleIndex(state.series, index, offset);
    values.push(finiteSample(output?.values, sampleAt) ?? finiteSample(output?.close, sampleAt));
  }
  return values;
}

function tracePath(
  ctx: CanvasRenderingContext2D,
  points: { x: number; y: number }[],
): void {
  const first = points[0];
  if (!first) return;
  ctx.moveTo(first.x, first.y);
  for (let index = 1; index < points.length; index += 1) {
    const point = points[index];
    if (point) ctx.lineTo(point.x, point.y);
  }
}

function drawGlyphs(
  ctx: CanvasRenderingContext2D,
  glyphs: { x: number; y: number; shape: "circle" | "cross" | "diamond" }[],
  color: string,
  width: number,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1, width);
  for (const glyph of glyphs) {
    const radius = 2.5 + Math.min(1.5, width * 0.4);
    ctx.beginPath();
    if (glyph.shape === "circle") {
      ctx.arc(glyph.x, glyph.y, radius, 0, Math.PI * 2);
      ctx.stroke();
    } else if (glyph.shape === "diamond") {
      ctx.moveTo(glyph.x, glyph.y - radius);
      ctx.lineTo(glyph.x + radius, glyph.y);
      ctx.lineTo(glyph.x, glyph.y + radius);
      ctx.lineTo(glyph.x - radius, glyph.y);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.moveTo(glyph.x - radius, glyph.y - radius);
      ctx.lineTo(glyph.x + radius, glyph.y + radius);
      ctx.moveTo(glyph.x + radius, glyph.y - radius);
      ctx.lineTo(glyph.x - radius, glyph.y + radius);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function markerLocation(
  location: StudyMarkerLocation | undefined,
  value: number | null,
  bar: { h: number; l: number } | undefined,
  yFor: (value: number) => number,
  pane: PaneRect,
): number | null {
  switch (location ?? "above_bar") {
    case "absolute":
      return value == null ? null : yFor(value);
    case "top":
      return pane.top + 10;
    case "bottom":
      return pane.bottom - 10;
    case "below_bar":
      return bar ? yFor(bar.l) + 9 : null;
    case "above_bar":
    default:
      return bar ? yFor(bar.h) - 9 : null;
  }
}

function drawMarkerShape(
  ctx: CanvasRenderingContext2D,
  shape: StudyMarkerShape,
  x: number,
  y: number,
  size: number,
  color: string,
  label?: string | null,
  textColor = "#0b1014",
  backgroundColor: string | null = null,
): void {
  const half = Math.max(2, size / 2);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1, size * 0.12);
  ctx.beginPath();
  switch (shape) {
    case "circle":
      ctx.arc(x, y, half, 0, Math.PI * 2);
      ctx.fill();
      break;
    case "square":
      ctx.rect(x - half, y - half, size, size);
      ctx.fill();
      break;
    case "diamond":
      ctx.moveTo(x, y - half);
      ctx.lineTo(x + half, y);
      ctx.lineTo(x, y + half);
      ctx.lineTo(x - half, y);
      ctx.closePath();
      ctx.fill();
      break;
    case "triangle_up":
      ctx.moveTo(x, y - half);
      ctx.lineTo(x + half, y + half);
      ctx.lineTo(x - half, y + half);
      ctx.closePath();
      ctx.fill();
      break;
    case "triangle_down":
      ctx.moveTo(x, y + half);
      ctx.lineTo(x + half, y - half);
      ctx.lineTo(x - half, y - half);
      ctx.closePath();
      ctx.fill();
      break;
    case "cross":
      ctx.moveTo(x - half, y);
      ctx.lineTo(x + half, y);
      ctx.moveTo(x, y - half);
      ctx.lineTo(x, y + half);
      ctx.stroke();
      break;
    case "xcross":
      ctx.moveTo(x - half, y - half);
      ctx.lineTo(x + half, y + half);
      ctx.moveTo(x + half, y - half);
      ctx.lineTo(x - half, y + half);
      ctx.stroke();
      break;
    case "arrow_up":
      ctx.moveTo(x, y + half);
      ctx.lineTo(x, y - half);
      ctx.moveTo(x - half * 0.65, y - half * 0.2);
      ctx.lineTo(x, y - half);
      ctx.lineTo(x + half * 0.65, y - half * 0.2);
      ctx.stroke();
      break;
    case "arrow_down":
      ctx.moveTo(x, y - half);
      ctx.lineTo(x, y + half);
      ctx.moveTo(x - half * 0.65, y + half * 0.2);
      ctx.lineTo(x, y + half);
      ctx.lineTo(x + half * 0.65, y + half * 0.2);
      ctx.stroke();
      break;
    case "flag":
      ctx.moveTo(x - half * 0.55, y + half);
      ctx.lineTo(x - half * 0.55, y - half);
      ctx.lineTo(x + half * 0.7, y - half * 0.4);
      ctx.lineTo(x - half * 0.55, y);
      ctx.stroke();
      break;
    case "label_up":
    case "label_down": {
      const text = label ?? "";
      ctx.font = `600 ${Math.max(9, size)}px ${FONT_STACK}`;
      const width = Math.max(size, ctx.measureText(text).width + 8);
      const height = Math.max(14, size + 4);
      const top = shape === "label_up" ? y - height : y;
      ctx.beginPath();
      ctx.rect(x - width / 2, top, width, height);
      ctx.fillStyle = backgroundColor ?? color;
      ctx.fill();
      if (text) {
        ctx.fillStyle = textColor;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(text, x, top + height / 2);
      }
      break;
    }
  }
  if (shape !== "label_up" && shape !== "label_down" && label) {
    ctx.font = `600 10px ${FONT_STACK}`;
    ctx.textAlign = "center";
    ctx.textBaseline = shape === "arrow_down" || shape === "triangle_down" ? "top" : "bottom";
    const textY = shape === "arrow_down" || shape === "triangle_down" ? y + half + 2 : y - half - 2;
    if (backgroundColor) {
      const width = ctx.measureText(label).width + 4;
      ctx.fillStyle = backgroundColor;
      ctx.fillRect(
        x - width / 2,
        ctx.textBaseline === "top" ? textY - 1 : textY - 11,
        width,
        12,
      );
    }
    ctx.fillStyle = textColor;
    ctx.fillText(label, x, textY);
  }
  ctx.restore();
}

function outputBarColor(
  result: StudyPlotResult,
  index: number,
  fallback: string,
  part: "body" | "wick" | "border" | "whole" = "whole",
): string {
  const whole = sample(result.colors, index);
  if (part === "body") return sample(result.bodyColors, index) ?? whole ?? fallback;
  if (part === "wick") return sample(result.wickColors, index) ?? whole ?? fallback;
  if (part === "border") return sample(result.borderColors, index) ?? whole ?? fallback;
  return whole ?? fallback;
}

export function drawStudyBackgrounds(ctx: CanvasRenderingContext2D, state: StudyPaintState): void {
  for (const evaluation of state.studyEvaluations) {
    if (evaluation.error) continue;
    const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
    if (!config.visible || config.band) continue;
    const pane = paneFor(state.layout, evaluation);
    if (!pane || pane.visible === false) continue;
    drawStudyRenderItems(ctx, buildStudyBackgroundItems(state, evaluation, pane));
  }
}

/** Main-pane synthetic candle/OHLC outputs are painted beneath the source series. */
export function drawStudySyntheticSeries(ctx: CanvasRenderingContext2D, state: StudyPaintState): void {
  const mainPane = state.layout.panes?.find((pane) => pane.main && pane.visible) ?? null;
  if (!mainPane) return;
  const hpr = horizontalPixelRatio(ctx);
  ctx.save();
  ctx.beginPath();
  ctx.rect(
    state.layout.plotLeft ?? 0,
    mainPane.top,
    state.layout.plotRight - (state.layout.plotLeft ?? 0),
    Math.max(0, Math.min(mainPane.bottom, state.layout.plotBottom) - mainPane.top),
  );
  ctx.clip();
  for (const evaluation of state.studyEvaluations) {
    if (evaluation.error) continue;
    const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
    if (!config.visible || config.band) continue;
    const pane = paneFor(state.layout, evaluation);
    if (!pane || pane !== mainPane) continue;
    for (const plot of evaluation.definition.plots) {
      const style = config.plots[plot.id];
      if (!style || style.visible === false) continue;
      if (style.type !== "ohlc" && style.type !== "candle") continue;
      drawStudyRenderItems(ctx, buildStudySyntheticItems(state, evaluation, plot, state.priceScale, hpr));
    }
  }
  ctx.restore();
}

export function buildStudyLegacyMarkerItems(
  state: StudyPaintState,
  evaluation: StudyEvaluation,
  pane: PaneRect,
  scale: PriceScale,
): StudyRenderItem[] {
  const markers = evaluation.result.markers;
  if (!markers?.length || evaluation.error) return [];
  const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
  if (!config.visible || config.band) return [];
  const items: StudyRenderItem[] = [];
  let z = 0;
  for (const marker of markers) {
    if (marker.index < state.visible.from || marker.index > state.visible.to) continue;
    const bar = state.series.bars[marker.index];
    const x = state.timeScale.xForIndex(marker.index);
    const y = marker.price == null
      ? markerLocation(marker.location, null, bar, (value) => scale.toY(value), pane)
      : scale.toY(marker.price);
    if (y == null) continue;
    const size = marker.size ?? 6;
    items.push({
      kind: "marker",
      studyId: evaluation.instance.id,
      type: evaluation.instance.type,
      plotId: "__markers",
      plotType: "marker",
      z: z++,
      bounds: paddedBounds(x, y, size + 4),
      x,
      y,
      shape: marker.shape ?? "circle",
      size,
      color: resolveStudyColor(state.theme, marker.color ?? "accent"),
      text: marker.label ?? null,
      textColor: "#0b1014",
      backgroundColor: null,
    });
  }
  return items;
}

function renderBounds(points: readonly StudyRenderPoint[]): StudyRenderBounds {
  if (!points.length) return { left: 0, top: 0, right: 0, bottom: 0 };
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const point of points) {
    left = Math.min(left, point.x);
    top = Math.min(top, point.y);
    right = Math.max(right, point.x);
    bottom = Math.max(bottom, point.y);
  }
  return { left, top, right, bottom };
}

function paddedBounds(x: number, y: number, radius: number): StudyRenderBounds {
  return { left: x - radius, top: y - radius, right: x + radius, bottom: y + radius };
}

/**
 * Project one study evaluation into per-plot screen-space items. Paint and hit
 * testing both consume this builder; neither re-derives plot geometry.
 */
export function buildStudyRenderItems(
  state: StudyPaintState,
  evaluation: StudyEvaluation,
  pane: PaneRect,
  scale: PriceScale,
  zOrigin = 0,
): StudyRenderItem[] {
  if (evaluation.error) return [];
  const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
  if (!config.visible) return [];
  const items: StudyRenderItem[] = [];
  const yFor = (value: number): number => scale.toY(value);
  const base = scale.toY(0);
  const xFor = (index: number): number => state.timeScale.xForIndex(index);

  for (let plotIndex = 0; plotIndex < evaluation.definition.plots.length; plotIndex += 1) {
    const plot = evaluation.definition.plots[plotIndex];
    if (!plot) continue;
    const style = config.plots[plot.id];
    if (!style || style.visible === false) continue;
    const type = style.type;
    if (
      type === "bgcolor" ||
      type === "barcolor" ||
      type === "ohlc" ||
      type === "candle"
    ) continue;
    const result = evaluation.result.plots[plot.id];
    const color = resolveStudyColor(state.theme, style.color ?? plot.color);
    const values = plotValues(state, evaluation, plot.id, style.offset ?? 0);
    const zBase = zOrigin + plotIndex * 1000;
    let sequence = 0;
    const nextZ = (): number => zBase + sequence++;
    const common = {
      studyId: evaluation.instance.id,
      type: evaluation.instance.type,
      plotId: plot.id,
      plotType: type,
    };

    if (type === "marker" || type === "chars") {
      const shape = style.markerShape ?? plot.markerShape ?? "circle";
      const size = Math.max(type === "chars" ? 8 : 4, style.size ?? plot.size ?? (type === "chars" ? 11 : 6));
      const location = style.markerLocation ?? plot.markerLocation ?? "above_bar";
      for (let offset = 0; offset < values.length; offset += 1) {
        const displayIndex = state.visible.from + offset;
        const index = sampleIndex(state.series, displayIndex, style.offset ?? 0);
        const text = sample(result?.texts, index) ?? plot.label ?? null;
        if (type === "chars" && !text) continue;
        const value = finiteSample(result?.values, index);
        if (type === "marker" && value == null) continue;
        const bar = state.series.bars[displayIndex];
        const y = markerLocation(location, value, bar, yFor, pane);
        if (y == null) continue;
        const x = xFor(displayIndex);
        const markerColor = sample(result?.colors, index) ?? color;
        if (type === "marker") {
          const textColor = style.textColor ? resolveStudyColor(state.theme, style.textColor) : "#0b1014";
          const backgroundColor = style.backgroundColor
            ? resolveStudyColor(state.theme, style.backgroundColor)
            : null;
          items.push({
            ...common,
            kind: "marker",
            z: nextZ(),
            bounds: paddedBounds(x, y, size + 4),
            x,
            y,
            shape,
            size,
            color: markerColor,
            text,
            textColor,
            backgroundColor,
          });
        } else {
          const backgroundColor = style.backgroundColor
            ? resolveStudyColor(state.theme, style.backgroundColor)
            : null;
          items.push({
            ...common,
            kind: "chars",
            z: nextZ(),
            bounds: paddedBounds(x, y, size + 4),
            x,
            y,
            text: text ?? "",
            size,
            color: style.textColor
              ? resolveStudyColor(state.theme, style.textColor)
              : markerColor,
            backgroundColor,
          });
        }
      }
      continue;
    }

    if (type === "columns" || type === "histogram") {
      const widthScale = (style.width ?? 1) / Math.max(0.5, plot.width ?? 1);
      const width = plot.slotWidth
        ? gappedBarSlotWidth(state.timeScale.barSpacing, plot.slotGap ?? 0)
        : barSlotWidth(state.timeScale.barSpacing, widthScale);
      const opacity = clamp(style.opacity ?? 1, 0, 1) * (type === "histogram" ? 0.7 : 0.85);
      const colorByDirection =
        plot.colorByDirection === true &&
        evaluation.instance.inputs.colorByDirection !== false &&
        evaluation.instance.plots?.[plot.id]?.color === undefined;
      for (let offset = 0; offset < values.length; offset += 1) {
        const value = values[offset];
        if (value == null) continue;
        const displayIndex = state.visible.from + offset;
        const bar = state.series.bars[displayIndex];
        const index = sampleIndex(state.series, displayIndex, style.offset ?? 0);
        const x = xFor(displayIndex);
        const y = yFor(value);
        const directional = value >= 0
          ? resolveStudyColor(state.theme, style.colorUp ?? style.color ?? plot.color)
          : resolveStudyColor(state.theme, style.colorDown ?? style.color ?? plot.color);
        const fill = sample(result?.colors, index)
          ?? (colorByDirection && bar ? (bar.c >= bar.o ? state.theme.upSoft : state.theme.downSoft) : directional || color);
        const top = Math.min(y, base);
        items.push({
          ...common,
          kind: "column",
          z: nextZ(),
          bounds: { left: x - width / 2, top, right: x + width / 2, bottom: top + Math.abs(base - y) },
          x: x - width / 2,
          y: top,
          width,
          height: Math.abs(base - y),
          color: fill,
          opacity,
        });
      }
      continue;
    }

    if (type === "area" || type === "area-breaks") {
      const baseline = plot.baseline != null ? yFor(plot.baseline) : pane.bottom;
      const fillColor = resolveStudyColor(state.theme, style.fillColor ?? "seriesSoft");
      const opacity = clamp(style.fillOpacity ?? 0.7, 0, 1);
      for (const segment of studyAreaSegments(values, type)) {
        const first = segment[0];
        const last = segment[segment.length - 1];
        if (!first || !last) continue;
        const points: StudyRenderPoint[] = [
          { x: xFor(state.visible.from + first.index), y: baseline },
          ...segment.map((point) => ({ x: xFor(state.visible.from + point.index), y: yFor(point.value) })),
          { x: xFor(state.visible.from + last.index), y: baseline },
        ];
        items.push({
          ...common,
          kind: "area",
          z: nextZ(),
          bounds: renderBounds(points),
          points,
          color: fillColor,
          opacity,
        });
      }
    }

    const width = style.width ?? 1.5;
    if (PATH_RENDER_TYPES.has(type)) {
      const breaks = studyPlotHasBreaks(type);
      const step = studyPlotIsStep(type);
      const fallbackDash = style.dash === "dashed" ? [6, 4] : style.dash === "dotted" ? [2, 3] : [];
      let previous: StudyRenderPoint | null = null;
      for (let offset = 0; offset < values.length; offset += 1) {
        const value = values[offset];
        if (value == null || !Number.isFinite(value)) {
          if (breaks) previous = null;
          continue;
        }
        const displayIndex = state.visible.from + offset;
        const x = xFor(displayIndex);
        const y = yFor(value);
        if (previous) {
          const index = sampleIndex(state.series, displayIndex, style.offset ?? 0);
          const points = [
            previous,
            ...(step ? [{ x, y: previous.y }] : []),
            { x, y },
          ];
          items.push({
            ...common,
            kind: "path",
            z: nextZ(),
            bounds: renderBounds(points),
            points,
            color: sample(result?.colors, index) ?? color,
            width,
            dash: [...(sample(result?.dashes, index) ?? fallbackDash)],
          });
        }
        previous = { x, y };
      }
    }

    for (const glyph of studyPlotGlyphs(values, type, xFor, yFor)) {
      const radius = 2.5 + Math.min(1.5, width * 0.4);
      items.push({
        ...common,
        kind: "glyph",
        z: nextZ(),
        bounds: paddedBounds(glyph.x, glyph.y, radius),
        x: glyph.x,
        y: glyph.y,
        shape: glyph.shape,
        radius,
        color,
        width,
      });
    }
  }

  return items;
}

/** Paint the exact items that hit testing consumes. */

export function buildStudyBackgroundItems(
  state: StudyPaintState,
  evaluation: StudyEvaluation,
  pane: PaneRect,
): StudyRenderItem[] {
  if (evaluation.error) return [];
  const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
  if (!config.visible || config.band) return [];
  const width = Math.max(1, Math.round(barSlotWidth(state.timeScale.barSpacing)));
  const height = Math.max(0, Math.min(pane.bottom, state.layout.plotBottom) - pane.top);
  const items: StudyRenderItem[] = [];
  let z = 0;
  for (const plot of evaluation.definition.plots) {
    const style = config.plots[plot.id];
    if (!style || style.visible === false || style.type !== "bgcolor") continue;
    const result = evaluation.result.plots[plot.id];
    if (!result) continue;
    const hasFlags = result.values.some((value) => value != null);
    for (let displayIndex = state.visible.from; displayIndex <= state.visible.to; displayIndex += 1) {
      const index = sampleIndex(state.series, displayIndex, style.offset ?? 0);
      const flag = finiteSample(result.values, index);
      if (hasFlags && (flag == null || flag <= 0)) continue;
      const color = sample(result.colors, index) ?? (hasFlags ? style.color : null);
      if (!color) continue;
      items.push({
        kind: "background",
        studyId: evaluation.instance.id,
        type: evaluation.instance.type,
        plotId: plot.id,
        plotType: "bgcolor",
        z: z++,
        bounds: {
          left: state.timeScale.xForIndex(displayIndex) - width / 2,
          top: pane.top,
          right: state.timeScale.xForIndex(displayIndex) + width / 2,
          bottom: pane.top + height,
        },
        x: state.timeScale.xForIndex(displayIndex) - width / 2,
        y: pane.top,
        width,
        height,
        color: resolveStudyColor(state.theme, color),
        opacity: clamp(style.opacity ?? 1, 0, 1),
      });
    }
  }
  return items;
}

export function buildStudyLevelItems(
  state: StudyPaintState,
  evaluation: StudyEvaluation,
  pane: PaneRect,
  scale: PriceScale,
): StudyRenderItem[] {
  if (evaluation.error || !evaluation.result.levels) return [];
  const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
  if (!config.visible || config.band) return [];
  const items: StudyRenderItem[] = [];
  let z = 0;
  for (const level of evaluation.result.levels) {
    const y = scale.toY(level.value);
    if (y < pane.top || y > pane.bottom) continue;
    const color = resolveStudyColor(state.theme, level.color ?? "muted");
    items.push({
      kind: "level",
      studyId: evaluation.instance.id,
      type: evaluation.instance.type,
      plotId: "",
      plotType: "level",
      z: z++,
      bounds: { left: 0, top: y, right: state.layout.plotRight, bottom: y },
      x1: 0,
      x2: state.layout.plotRight,
      y,
      color,
      width: level.width ?? 1,
      dash: level.dashed === false ? [] : [4, 4],
      label: level.label ?? null,
      labelX: state.layout.plotRight - 8,
      labelY: y - 3,
    });
  }
  return items;
}

export function buildStudyProfileItems(
  state: StudyPaintState,
  evaluation: StudyEvaluation,
  pane: PaneRect,
  scale: PriceScale,
): StudyRenderItem[] {
  const profile = evaluation.result.profile;
  if (!profile || evaluation.error || !profile.bins.length) return [];
  const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
  if (!config.visible || config.band) return [];
  const max = Math.max(1, ...profile.bins.map((bin) => bin.volume));
  const width = Math.max(40, state.layout.plotRight * 0.22);
  const left = state.layout.plotRight - width - 8;
  const low = profile.valueAreaLow;
  const high = profile.valueAreaHigh;
  const inValueArea = (price: number): boolean =>
    low != null && high != null && price >= Math.min(low, high) && price <= Math.max(low, high);
  const bins = profile.bins.map((bin) => {
    const barWidth = (bin.volume / max) * width;
    const active = inValueArea(bin.price);
    return {
      x: state.layout.plotRight - barWidth,
      y: scale.toY(bin.price) - 1.5,
      width: barWidth,
      height: 3,
      color: active ? state.theme.accentSoft : state.theme.seriesSoft,
      opacity: active ? 1 : 0.5,
    };
  });
  const lines: { x1: number; x2: number; y: number; color: string; dash: number[] }[] = [];
  for (const value of [low, high]) {
    if (value == null) continue;
    lines.push({
      x1: left,
      x2: state.layout.plotRight,
      y: scale.toY(value),
      color: state.theme.accent,
      dash: [3, 3],
    });
  }
  if (profile.pointOfControl != null) {
    lines.push({
      x1: left,
      x2: state.layout.plotRight,
      y: scale.toY(profile.pointOfControl),
      color: state.theme.accentText,
      dash: [3, 3],
    });
  }
  return [{
    kind: "profile",
    studyId: evaluation.instance.id,
    type: evaluation.instance.type,
    plotId: "profile",
    plotType: "profile",
    z: 0,
    bounds: {
      left: Math.min(left, state.layout.plotRight - width),
      top: pane.top,
      right: state.layout.plotRight,
      bottom: pane.bottom,
    },
    bins,
    lines,
  }];
}

export function buildStudyBandItems(
  state: StudyPaintState,
  evaluation: StudyEvaluation,
  band: PaneRect,
): StudyRenderItem[] {
  if (evaluation.error) return [];
  const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
  if (!config.visible || !config.band) return [];
  const plots = evaluation.definition.plots.filter((plot) => config.plots[plot.id]?.visible !== false);
  if (!plots.length) return [];
  let max = 1;
  for (let index = state.visible.from; index <= state.visible.to; index += 1) {
    const sourceIndex = state.series.studyIndexAt(index);
    for (const plot of plots) {
      const value = evaluation.result.plots[plot.id]?.values?.[sourceIndex];
      if (value != null && Number.isFinite(value)) max = Math.max(max, value);
    }
  }
  const items: StudyRenderItem[] = [];
  items.push({
    kind: "hit-area",
    studyId: evaluation.instance.id,
    type: evaluation.instance.type,
    plotId: plots[0]?.id ?? "",
    plotType: "band",
    z: -1,
    bounds: { left: 0, top: band.top, right: state.layout.plotRight, bottom: band.bottom },
    x: 0,
    y: band.top,
    width: state.layout.plotRight,
    height: band.height,
  });
  const yFor = (value: number): number =>
    band.bottom - (Math.max(0, value) / max) * (band.height - 2);
  const xFor = (index: number): number => state.timeScale.xForIndex(index);
  let z = 0;
  let drew = false;
  for (const plot of plots) {
    const style = config.plots[plot.id];
    if (!style) continue;
    const type = style.type;
    const baseColor = resolveStudyColor(state.theme, style.color ?? plot.color);
    const colorByDirection =
      plot.colorByDirection === true &&
      evaluation.instance.inputs.colorByDirection !== false &&
      evaluation.instance.plots?.[plot.id]?.color === undefined;
    const opacity = clamp(style.opacity ?? 1, 0, 1);
    const values = plotValues(state, evaluation, plot.id);
    const common = {
      studyId: evaluation.instance.id,
      type: evaluation.instance.type,
      plotId: plot.id,
      plotType: type,
    };
    if (type === "columns" || type === "histogram") {
      const widthScale = (style.width ?? 1) / Math.max(0.5, plot.width ?? 1);
      const width = plot.slotWidth
        ? gappedBarSlotWidth(state.timeScale.barSpacing, plot.slotGap ?? 0)
        : barSlotWidth(state.timeScale.barSpacing, widthScale);
      for (let offset = 0; offset < values.length; offset += 1) {
        const value = values[offset];
        if (value == null) continue;
        const displayIndex = state.visible.from + offset;
        const bar = state.series.bars[displayIndex];
        const x = xFor(displayIndex);
        const height = (Math.max(0, value) / max) * (band.height - 2);
        const color = colorByDirection && bar
          ? bar.c >= bar.o ? state.theme.volumeUp ?? state.theme.upSoft : state.theme.volumeDown ?? state.theme.downSoft
          : baseColor;
        items.push({
          ...common,
          kind: "column",
          z: z++,
          bounds: { left: x - width / 2, top: band.bottom - height, right: x + width / 2, bottom: band.bottom },
          x: x - width / 2,
          y: band.bottom - height,
          width,
          height,
          color,
          opacity,
        });
      }
      drew = true;
      continue;
    }

    if (type === "area" || type === "area-breaks") {
      for (const segment of studyAreaSegments(values, type)) {
        const first = segment[0];
        const last = segment[segment.length - 1];
        if (!first || !last) continue;
        const points: StudyRenderPoint[] = [
          { x: xFor(state.visible.from + first.index), y: band.bottom },
          ...segment.map((point) => ({ x: xFor(state.visible.from + point.index), y: yFor(point.value) })),
          { x: xFor(state.visible.from + last.index), y: band.bottom },
        ];
        items.push({
          ...common,
          kind: "area",
          z: z++,
          bounds: renderBounds(points),
          points,
          color: baseColor,
          opacity: opacity * 0.75,
        });
      }
    }

    const segments = studyPlotPath(values, type, xFor, yFor);
    for (const segment of segments) {
      if (segment.length < 2) continue;
      items.push({
        ...common,
        kind: "path",
        z: z++,
        bounds: renderBounds(segment),
        points: segment,
        color: baseColor,
        width: style.width ?? 1.5,
        dash: style.dash === "dashed" ? [6, 4] : style.dash === "dotted" ? [2, 3] : [],
        opacity,
      });
      drew = true;
    }
    for (const glyph of studyPlotGlyphs(values, type, xFor, yFor)) {
      const radius = 2.5 + Math.min(1.5, (style.width ?? 1.5) * 0.4);
      items.push({
        ...common,
        kind: "glyph",
        z: z++,
        bounds: paddedBounds(glyph.x, glyph.y, radius),
        x: glyph.x,
        y: glyph.y,
        shape: glyph.shape,
        radius,
        color: baseColor,
        width: style.width ?? 1.5,
        opacity,
      });
      drew = true;
    }
  }
  if (drew) {
    items.push({
      kind: "level",
      studyId: evaluation.instance.id,
      type: evaluation.instance.type,
      plotId: "",
      plotType: "band-edge",
      z: z++,
      bounds: { left: 0, top: band.top, right: state.layout.plotRight, bottom: band.top },
      x1: 0,
      x2: state.layout.plotRight,
      y: Math.round(band.top) + 0.5,
      color: state.theme.grid,
      width: 1,
      dash: [],
      label: null,
      labelX: state.layout.plotRight,
      labelY: band.top,
    });
  }
  return items;
}

export function buildStudyStaticBandItems(
  state: StudyPaintState,
  evaluation: StudyEvaluation,
  scale: PriceScale,
): StudyRenderItem[] {
  const bands = evaluation.result.bands;
  if (!bands?.length || evaluation.error) return [];
  const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
  if (!config.visible || config.band) return [];
  const items: StudyRenderItem[] = [];
  const left = state.layout.plotLeft ?? 0;
  let z = 0;
  for (const band of bands) {
    const upper = scale.toY(band.upper);
    const lower = scale.toY(band.lower);
    const top = Math.min(upper, lower);
    const bottom = Math.max(upper, lower);
    const fill = band.fillColor !== undefined
      ? {
          x: left,
          y: top,
          width: state.layout.plotRight - left,
          height: bottom - top,
          color: resolveStudyColor(state.theme, band.fillColor),
          opacity: clamp(band.opacity ?? 0.12, 0, 1),
        }
      : null;
    const lineColor = band.lineColor;
    const lines = lineColor !== undefined
      ? [upper, lower].map((y) => ({
          x1: left,
          x2: state.layout.plotRight,
          y: Math.round(y) + 0.5,
          color: resolveStudyColor(state.theme, lineColor),
          width: band.width ?? 1,
          dash: [4, 4],
        }))
      : [];
    const label = band.label
      ? {
          text: band.label,
          x: state.layout.plotRight - 8,
          y: top - 3,
          color: resolveStudyColor(state.theme, band.lineColor ?? band.fillColor ?? "muted"),
        }
      : null;
    items.push({
      kind: "static-band",
      studyId: evaluation.instance.id,
      type: evaluation.instance.type,
      plotId: "band",
      plotType: "band",
      z: z++,
      bounds: { left, top, right: state.layout.plotRight, bottom },
      fill,
      lines,
      label,
    });
  }
  return items;
}

export function buildStudyFillItems(
  state: StudyPaintState,
  evaluation: StudyEvaluation,
  scale: PriceScale,
): StudyRenderItem[] {
  if (evaluation.error) return [];
  const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
  if (!config.visible || config.band) return [];
  const items: StudyRenderItem[] = [];
  const xFor = (index: number): number => state.timeScale.xForIndex(index);
  const yFor = (value: number): number => scale.toY(value);
  let z = 0;
  for (const fill of evaluation.definition.fills ?? []) {
    const from = evaluation.definition.plots.find((plot) => plot.id === fill.from);
    const to = evaluation.definition.plots.find((plot) => plot.id === fill.to);
    if (!from || !to) continue;
    const fromStyle = config.plots[from.id];
    const toStyle = config.plots[to.id];
    if (fromStyle?.visible === false || toStyle?.visible === false) continue;
    const color = resolveStudyColor(state.theme, fromStyle?.fillColor ?? fill.color);
    const above = fill.aboveColor ? resolveStudyColor(state.theme, fill.aboveColor) : null;
    const below = fill.belowColor ? resolveStudyColor(state.theme, fill.belowColor) : null;
    const opacity = fromStyle?.fillOpacity ?? fill.opacity ?? 1;
    const polygons: { points: StudyRenderPoint[]; color: string; opacity: number }[] = [];
    if (above && below) {
      for (let index = state.visible.from + 1; index <= state.visible.to; index += 1) {
        const previousFrom = valueAt(evaluation, from.id, index - 1, state.series);
        const previousTo = valueAt(evaluation, to.id, index - 1, state.series);
        const currentFrom = valueAt(evaluation, from.id, index, state.series);
        const currentTo = valueAt(evaluation, to.id, index, state.series);
        if (previousFrom == null || previousTo == null || currentFrom == null || currentTo == null) continue;
        const x0 = xFor(index - 1);
        const x1 = xFor(index);
        polygons.push({
          points: [
            { x: x0, y: yFor(previousFrom) },
            { x: x1, y: yFor(currentFrom) },
            { x: x1, y: yFor(currentTo) },
            { x: x0, y: yFor(previousTo) },
          ],
          color: (previousFrom + currentFrom) / 2 >= (previousTo + currentTo) / 2 ? above : below,
          opacity,
        });
      }
    } else {
      const top: StudyRenderPoint[] = [];
      for (let index = state.visible.from; index <= state.visible.to; index += 1) {
        const value = valueAt(evaluation, from.id, index, state.series);
        if (value == null) continue;
        top.push({ x: xFor(index), y: yFor(value) });
      }
      const bottom: StudyRenderPoint[] = [];
      for (let index = state.visible.to; index >= state.visible.from; index -= 1) {
        const value = valueAt(evaluation, to.id, index, state.series);
        if (value == null) continue;
        bottom.push({ x: xFor(index), y: yFor(value) });
      }
      if (top.length && bottom.length) {
        polygons.push({ points: [...top, ...bottom], color, opacity });
      }
    }
    if (polygons.length) {
      items.push({
        kind: "fill",
        studyId: evaluation.instance.id,
        type: evaluation.instance.type,
        plotId: fill.from,
        plotType: "fill",
        z: z++,
        bounds: renderBounds(polygons.flatMap((polygon) => polygon.points)),
        polygons,
      });
    }
  }
  return items;
}

export function buildStudySyntheticItems(
  state: StudyPaintState,
  evaluation: StudyEvaluation,
  plot: StudyPlotSchema,
  scale: PriceScale,
  hpr: number,
): StudyRenderItem[] {
  if (evaluation.error) return [];
  const style = styleFor(evaluation, plot.id);
  if (!style || style.visible === false) return [];
  const mode = style.type;
  if (mode !== "ohlc" && mode !== "candle") return [];
  const result = evaluation.result.plots[plot.id];
  if (!result) return [];
  const tick = Math.max(2, Math.min(5, state.timeScale.barSpacing * 0.34));
  const width = Math.max(1, style.width ?? 1);
  const items: StudyRenderItem[] = [];
  let z = 0;
  for (let displayIndex = state.visible.from; displayIndex <= state.visible.to; displayIndex += 1) {
    const index = sampleIndex(state.series, displayIndex, style.offset ?? 0);
    const open = finiteSample(result.open, index);
    const high = finiteSample(result.high, index);
    const low = finiteSample(result.low, index);
    const close = finiteSample(result.close, index);
    if (open == null || high == null || low == null || close == null) continue;
    const { center, bodyWidth, left, wickLeft, wickWidth } = deviceCandlePixels(
      state.timeScale.xForIndex(displayIndex),
      state.timeScale.barSpacing,
      hpr,
    );
    const rise = close >= open;
    const fallback = rise
      ? resolveStudyColor(state.theme, style.colorUp ?? style.color)
      : resolveStudyColor(state.theme, style.colorDown ?? style.color);
    const bodyColor = outputBarColor(result, index, fallback, "body");
    const wickColor = outputBarColor(result, index, fallback, "wick");
    const borderColor = outputBarColor(result, index, fallback, "border");
    const openY = scale.toY(open);
    const highY = scale.toY(high);
    const lowY = scale.toY(low);
    const closeY = scale.toY(close);
    items.push({
      kind: "synthetic",
      studyId: evaluation.instance.id,
      type: evaluation.instance.type,
      plotId: plot.id,
      plotType: mode,
      z: z++,
      bounds: {
        left: Math.min(left, wickLeft),
        top: Math.min(highY, lowY),
        right: Math.max(left + bodyWidth, wickLeft + wickWidth),
        bottom: Math.max(highY, lowY),
      },
      mode,
      center,
      bodyLeft: left,
      bodyWidth,
      wickLeft,
      wickWidth,
      openY,
      highY,
      lowY,
      closeY,
      bodyColor,
      wickColor,
      borderColor,
      width,
      tick,
    });
  }
  return items;
}

export type StudyMeasureText = (text: string, font: string) => number;

export function buildStudyDrawingItems(
  state: StudyPaintState,
  evaluation: StudyEvaluation,
  pane: PaneRect,
  scale: PriceScale,
  measureText: StudyMeasureText,
): StudyRenderItem[] {
  const drawings = evaluation.result.drawings;
  if (!drawings?.length || evaluation.error) return [];
  const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
  if (!config.visible || config.band) return [];
  const items: StudyRenderItem[] = [];
  const ordered = [...drawings].sort((a, b) => (a.zOrder ?? 0) - (b.zOrder ?? 0));
  let z = 0;
  for (const drawing of ordered) {
    const plotId = drawing.id ?? "drawing";
    if (drawing.kind === "line") {
      let x1 = state.timeScale.xForIndex(drawing.index1);
      let x2 = state.timeScale.xForIndex(drawing.index2);
      let y1 = scale.toY(drawing.value1);
      let y2 = scale.toY(drawing.value2);
      const extend = drawing.extend ?? "none";
      if (extend !== "none" && x1 !== x2) {
        const dx = x2 - x1;
        const dy = y2 - y1;
        if (extend === "left" || extend === "both") {
          const reach = (x1 - (state.layout.plotLeft ?? 0)) / dx;
          x1 -= dx * reach;
          y1 -= dy * reach;
        }
        if (extend === "right" || extend === "both") {
          const reach = (state.layout.plotRight - x2) / dx;
          x2 += dx * reach;
          y2 += dy * reach;
        }
      }
      items.push({
        kind: "drawing-line",
        studyId: evaluation.instance.id,
        type: evaluation.instance.type,
        plotId,
        plotType: "drawing-line",
        z: z++,
        bounds: { left: Math.min(x1, x2), top: Math.min(y1, y2), right: Math.max(x1, x2), bottom: Math.max(y1, y2) },
        x1,
        y1,
        x2,
        y2,
        color: resolveStudyColor(state.theme, drawing.color ?? "drawing"),
        width: drawing.width ?? 1.5,
        dash: drawing.dash ? [...drawing.dash] : [],
      });
      continue;
    }
    if (drawing.kind === "box") {
      const left = state.timeScale.xForIndex(drawing.left);
      const right = drawing.right === -1 ? state.layout.plotRight : state.timeScale.xForIndex(drawing.right);
      const top = scale.toY(drawing.top);
      const bottom = scale.toY(drawing.bottom);
      const x = Math.min(left, right);
      const y = Math.min(top, bottom);
      items.push({
        kind: "drawing-box",
        studyId: evaluation.instance.id,
        type: evaluation.instance.type,
        plotId,
        plotType: "drawing-box",
        z: z++,
        bounds: { left: x, top: y, right: x + Math.abs(right - left), bottom: y + Math.abs(bottom - top) },
        x,
        y,
        width: Math.abs(right - left),
        height: Math.abs(bottom - top),
        fillColor: drawing.fillColor ? resolveStudyColor(state.theme, drawing.fillColor) : null,
        borderColor: drawing.borderColor ? resolveStudyColor(state.theme, drawing.borderColor) : null,
        borderWidth: drawing.borderWidth ?? 1,
        dash: drawing.borderStyle === "dashed" ? [6, 4] : drawing.borderStyle === "dotted" ? [2, 3] : [],
      });
      continue;
    }
    if (drawing.kind === "label") {
      const anchorX = state.timeScale.xForIndex(drawing.index);
      const anchorY = scale.toY(drawing.value);
      const size = Math.max(9, drawing.size ?? 11);
      const lines = drawing.text.split("\n");
      const lineHeight = size * (drawing.lineHeightFactor ?? 1.2);
      const style = drawing.style ?? "label_up";
      const offsetX = drawing.offsetX ?? 0;
      const offsetY = drawing.offsetY ?? 0;
      const fontWeight = drawing.bold ? "700" : String(drawing.fontWeight ?? 500);
      const fontFamily = drawing.fontType === "monospace" ? MONO_FONT_STACK : FONT_STACK;
      const italic = drawing.italic === true;
      const font = `${italic ? "italic " : ""}${fontWeight} ${size}px ${fontFamily}`;
      if (style === "none") {
        items.push({
          kind: "drawing-label",
          studyId: evaluation.instance.id,
          type: evaluation.instance.type,
          plotId,
          plotType: "drawing-label",
          z: z++,
          bounds: { left: anchorX + offsetX, top: anchorY + offsetY, right: anchorX + offsetX, bottom: anchorY + offsetY + lines.length * lineHeight },
          x: anchorX + offsetX,
          y: anchorY + offsetY,
          width: 0,
          height: 0,
          lines,
          lineHeight,
          fontSize: size,
          fontWeight,
          fontFamily,
          italic,
          tooltip: drawing.tooltip ?? null,
          textAlign: drawing.textAlign ?? "center",
          textColor: resolveStudyColor(state.theme, drawing.textColor ?? drawing.color ?? "text"),
          backgroundColor: null,
          borderColor: null,
          boxed: false,
          textY: anchorY + offsetY,
        });
        continue;
      }
      const width = Math.max(...lines.map((line) => measureText(line, font))) + 12;
      const height = Math.max(size + 6, lines.length * lineHeight + 4);
      const left =
        style.includes("left") ? anchorX - width - 8 :
          style.includes("right") ? anchorX + 8 :
            anchorX - width / 2;
      const top =
        style === "label_down" || style.includes("lower") ? anchorY + 8 :
          style === "label_up" || style.includes("upper") ? anchorY - height - 8 :
            anchorY - height / 2;
      const x = left + offsetX;
      const y = top + offsetY;
      const boxed = !!(drawing.backgroundColor || drawing.color);
      items.push({
        kind: "drawing-label",
        studyId: evaluation.instance.id,
        type: evaluation.instance.type,
        plotId,
        plotType: "drawing-label",
        z: z++,
        bounds: { left: x, top: y, right: x + width, bottom: y + height },
        x,
        y,
        width,
        height,
        lines,
        lineHeight,
        fontSize: size,
        fontWeight,
        fontFamily,
        italic,
        tooltip: drawing.tooltip ?? null,
        textAlign: "center",
        textColor: resolveStudyColor(state.theme, drawing.textColor ?? "chipText"),
        backgroundColor: boxed ? resolveStudyColor(state.theme, drawing.backgroundColor ?? state.theme.chip) : null,
        borderColor: boxed ? resolveStudyColor(state.theme, drawing.color ?? "drawing") : null,
        boxed: true,
        textY: y + height / 2 - ((lines.length - 1) * lineHeight) / 2,
      });
      continue;
    }
    if (drawing.kind === "table") {
      const columns = Math.max(1, Math.trunc(drawing.columns));
      const rows = Math.max(1, Math.trunc(drawing.rows));
      const textSize = Math.max(9, drawing.textSize ?? 11);
      const availableWidth = state.layout.plotRight - (state.layout.plotLeft ?? 0) - 20;
      const availableHeight = pane.height - 20;
      const columnWidths = Array.from({ length: columns }, () => 54);
      const rowHeights = Array.from({ length: rows }, () => Math.max(16, textSize + 8));
      const cellData = new Map<string, {
        lines: string[];
        lineHeight: number;
        font: string;
        textColor: string;
        textAlign: "left" | "center" | "right";
        verticalAlign: "top" | "middle" | "bottom";
        tooltip: string | null;
        backgroundColor: string | null;
        bottomBorderColor: string;
        bottomBorderWidth: number;
        leftBorderColor: string;
        leftBorderWidth: number;
      }>();
      for (const cell of drawing.cells) {
        if (cell.merged) continue;
        const column = Math.max(0, Math.min(columns - 1, Math.trunc(cell.column)));
        const row = Math.max(0, Math.min(rows - 1, Math.trunc(cell.row)));
        const fontSize = Math.max(9, cell.fontSize ?? textSize);
        const family = cell.fontType === "monospace" ? MONO_FONT_STACK : FONT_STACK;
        const weight = cell.bold ? "700" : "400";
        const font = `${cell.italic ? "italic " : ""}${weight} ${fontSize}px ${family}`;
        const lines = cell.text.split("\n");
        const lineHeight = fontSize * 1.2;
        const measured = Math.max(54, Math.max(...lines.map((line) => measureText(line, font))) + 14);
        const width = cell.widthInPercent != null ? availableWidth * cell.widthInPercent / 100 : measured;
        const height = cell.heightInPercent != null ? availableHeight * cell.heightInPercent / 100 : lines.length * lineHeight + 8;
        columnWidths[column] = Math.max(columnWidths[column] ?? 54, width);
        rowHeights[row] = Math.max(rowHeights[row] ?? 16, height);
        const border = resolveStudyColor(state.theme, drawing.borderColor ?? "separator");
        cellData.set(`${column}:${row}`, {
          lines,
          lineHeight,
          font,
          textColor: resolveStudyColor(state.theme, cell.textColor ?? drawing.textColor ?? "chipText"),
          textAlign: cell.textAlign ?? "left",
          verticalAlign: cell.verticalAlign ?? "middle",
          tooltip: cell.tooltip ?? null,
          backgroundColor: cell.backgroundColor ? resolveStudyColor(state.theme, cell.backgroundColor) : null,
          bottomBorderColor: cell.bottomBorderColor ? resolveStudyColor(state.theme, cell.bottomBorderColor) : border,
          bottomBorderWidth: cell.bottomBorderWidth ?? drawing.borderWidth ?? 1,
          leftBorderColor: cell.leftBorderColor ? resolveStudyColor(state.theme, cell.leftBorderColor) : border,
          leftBorderWidth: cell.leftBorderWidth ?? drawing.borderWidth ?? 1,
        });
      }
      const width = columnWidths.reduce((sum, value) => sum + value, 0);
      const height = rowHeights.reduce((sum, value) => sum + value, 0);
      const margin = 12;
      const left =
        drawing.position.endsWith("_left") ? (state.layout.plotLeft ?? 0) + margin :
          drawing.position.endsWith("_right") ? state.layout.plotRight - width - margin :
            (state.layout.plotLeft ?? 0) + (state.layout.plotRight - (state.layout.plotLeft ?? 0) - width) / 2;
      const top = drawing.position.startsWith("bottom") ? pane.bottom - height - margin : pane.top + margin;
      const border = resolveStudyColor(state.theme, drawing.borderColor ?? "separator");
      const cells: Extract<StudyRenderItem, { kind: "drawing-table" }>["cells"] = [];
      let cellX = left;
      for (let column = 0; column < columns; column += 1) {
        let cellY = top;
        for (let row = 0; row < rows; row += 1) {
          const data = cellData.get(`${column}:${row}`);
          cells.push({
            x: cellX,
            y: cellY,
            width: columnWidths[column] ?? 54,
            height: rowHeights[row] ?? 16,
            backgroundColor: data?.backgroundColor ?? null,
            bottomBorderColor: data?.bottomBorderColor ?? border,
            bottomBorderWidth: data?.bottomBorderWidth ?? drawing.borderWidth ?? 1,
            leftBorderColor: data?.leftBorderColor ?? border,
            leftBorderWidth: data?.leftBorderWidth ?? drawing.borderWidth ?? 1,
            lines: data?.lines ?? [],
            lineHeight: data?.lineHeight ?? textSize * 1.2,
            font: data?.font ?? `${textSize}px ${FONT_STACK}`,
            textColor: data?.textColor ?? resolveStudyColor(state.theme, drawing.textColor ?? "chipText"),
            textAlign: data?.textAlign ?? "left",
            verticalAlign: data?.verticalAlign ?? "middle",
            tooltip: data?.tooltip ?? null,
          });
          cellY += rowHeights[row] ?? 16;
        }
        cellX += columnWidths[column] ?? 54;
      }
      items.push({
        kind: "drawing-table",
        studyId: evaluation.instance.id,
        type: evaluation.instance.type,
        plotId,
        plotType: "drawing-table",
        z: z++,
        bounds: { left, top, right: left + width, bottom: top + height },
        x: left,
        y: top,
        width,
        height,
        columnWidths,
        rowHeights,
        rows,
        columns,
        backgroundColor: resolveStudyColor(state.theme, drawing.backgroundColor ?? state.theme.chip),
        borderColor: border,
        borderWidth: drawing.borderWidth ?? 1,
        frameColor: drawing.frameColor ? resolveStudyColor(state.theme, drawing.frameColor) : null,
        frameWidth: drawing.frameWidth ?? 1,
        textSize,
        cells,
      });
    }
  }
  return items;
}

interface StudyRenderCacheEntry {
  layout: ChartLayout;
  theme: ChartTheme;
  series: PreparedSeries;
  seriesRevision: number;
  timeScale: StudyPaintState["timeScale"];
  timeRevision: number;
  barSpacing: number;
  scale: PriceScale;
  scaleRevision: number;
  pane: PaneRect;
  from: number;
  to: number;
  chartType: ChartType;
  items: StudyRenderItem[];
}

const studyRenderCache = new WeakMap<StudyEvaluation, StudyRenderCacheEntry>();

/** Reuse one projected item array across paint and pointer hit testing. */
export function cachedStudyRenderItems(
  state: StudyPaintState,
  evaluation: StudyEvaluation,
  pane: PaneRect,
  scale: PriceScale,
): StudyRenderItem[] {
  const cached = studyRenderCache.get(evaluation);
  const timeRevision = state.timeScale.revision ?? 0;
  if (
    cached &&
    cached.layout === state.layout &&
    cached.theme === state.theme &&
    cached.series === state.series &&
    cached.seriesRevision === state.series.revision &&
    cached.timeScale === state.timeScale &&
    cached.timeRevision === timeRevision &&
    cached.barSpacing === state.timeScale.barSpacing &&
    cached.scale === scale &&
    cached.scaleRevision === scale.revision &&
    cached.pane === pane &&
    cached.from === state.visible.from &&
    cached.to === state.visible.to &&
    cached.chartType === state.chartType
  ) {
    return cached.items;
  }
  const items = buildStudyRenderItems(state, evaluation, pane, scale, 0);
  studyRenderCache.set(evaluation, {
    layout: state.layout,
    theme: state.theme,
    series: state.series,
    seriesRevision: state.series.revision,
    timeScale: state.timeScale,
    timeRevision,
    barSpacing: state.timeScale.barSpacing,
    scale,
    scaleRevision: scale.revision,
    pane,
    from: state.visible.from,
    to: state.visible.to,
    chartType: state.chartType,
    items,
  });
  return items;
}

export function drawStudyRenderItems(
  ctx: CanvasRenderingContext2D,
  items: readonly StudyRenderItem[],
): void {
  for (const item of items) {
    if (item.kind === "path") {
      ctx.save();
      ctx.globalAlpha = item.opacity ?? 1;
      ctx.lineWidth = item.width;
      ctx.strokeStyle = item.color;
      ctx.setLineDash(item.dash);
      ctx.beginPath();
      tracePath(ctx, item.points);
      ctx.stroke();
      ctx.restore();
    } else if (item.kind === "area") {
      ctx.save();
      ctx.globalAlpha = item.opacity;
      ctx.fillStyle = item.color;
      ctx.beginPath();
      tracePath(ctx, item.points);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (item.kind === "column") {
      ctx.save();
      ctx.globalAlpha = item.opacity;
      ctx.fillStyle = item.color;
      ctx.fillRect(item.x, item.y, item.width, item.height);
      ctx.restore();
    } else if (item.kind === "glyph") {
      ctx.save();
      ctx.globalAlpha = item.opacity ?? 1;
      drawGlyphs(ctx, [{ x: item.x, y: item.y, shape: item.shape }], item.color, item.width);
      ctx.restore();
    } else if (item.kind === "background") {
      ctx.save();
      ctx.globalAlpha = item.opacity;
      ctx.fillStyle = item.color;
      ctx.fillRect(item.x, item.y, item.width, item.height);
      ctx.restore();
    } else if (item.kind === "level") {
      ctx.save();
      ctx.strokeStyle = item.color;
      ctx.lineWidth = item.width;
      ctx.setLineDash(item.dash);
      ctx.beginPath();
      ctx.moveTo(item.x1, item.y);
      ctx.lineTo(item.x2, item.y);
      ctx.stroke();
      ctx.setLineDash([]);
      if (item.label) {
        ctx.fillStyle = item.color;
        ctx.font = `600 10px ${FONT_STACK}`;
        ctx.textAlign = "right";
        ctx.textBaseline = "bottom";
        ctx.fillText(item.label, item.labelX, item.labelY);
      }
      ctx.restore();
    } else if (item.kind === "profile") {
      ctx.save();
      for (const bin of item.bins) {
        ctx.globalAlpha = bin.opacity;
        ctx.fillStyle = bin.color;
        ctx.fillRect(bin.x, bin.y, bin.width, bin.height);
      }
      ctx.globalAlpha = 1;
      for (const line of item.lines) {
        ctx.strokeStyle = line.color;
        ctx.setLineDash(line.dash);
        ctx.beginPath();
        ctx.moveTo(line.x1, line.y);
        ctx.lineTo(line.x2, line.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
    } else if (item.kind === "hit-area") {
      // Hit-only region; no paint.
    } else if (item.kind === "static-band") {
      ctx.save();
      if (item.fill) {
        ctx.globalAlpha = item.fill.opacity;
        ctx.fillStyle = item.fill.color;
        ctx.fillRect(item.fill.x, item.fill.y, item.fill.width, item.fill.height);
        ctx.globalAlpha = 1;
      }
      for (const line of item.lines) {
        ctx.strokeStyle = line.color;
        ctx.lineWidth = line.width;
        ctx.setLineDash(line.dash);
        ctx.beginPath();
        ctx.moveTo(line.x1, line.y);
        ctx.lineTo(line.x2, line.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      if (item.label) {
        ctx.fillStyle = item.label.color;
        ctx.font = `600 10px ${FONT_STACK}`;
        ctx.textAlign = "right";
        ctx.textBaseline = "bottom";
        ctx.fillText(item.label.text, item.label.x, item.label.y);
      }
      ctx.restore();
    } else if (item.kind === "fill") {
      ctx.save();
      for (const polygon of item.polygons) {
        ctx.globalAlpha = polygon.opacity;
        ctx.fillStyle = polygon.color;
        ctx.beginPath();
        tracePath(ctx, polygon.points);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    } else if (item.kind === "synthetic") {
      ctx.save();
      ctx.lineWidth = Math.max(1, item.width);
      if (item.mode === "ohlc") {
        ctx.fillStyle = item.wickColor;
        ctx.fillRect(
          item.wickLeft,
          Math.round(item.highY),
          item.wickWidth,
          Math.max(0, Math.round(item.lowY) - Math.round(item.highY)),
        );
        ctx.strokeStyle = item.bodyColor;
        ctx.beginPath();
        ctx.moveTo(item.center - item.tick, item.openY);
        ctx.lineTo(item.center, item.openY);
        ctx.moveTo(item.center, item.closeY);
        ctx.lineTo(item.center + item.tick, item.closeY);
        ctx.stroke();
      } else {
        const top = Math.round(Math.min(item.openY, item.closeY));
        const bottom = Math.round(Math.max(item.openY, item.closeY));
        const body = Math.max(1, bottom - top);
        ctx.fillStyle = item.wickColor;
        ctx.fillRect(
          item.wickLeft,
          Math.round(item.highY),
          item.wickWidth,
          Math.max(0, Math.round(item.lowY) - Math.round(item.highY)),
        );
        ctx.fillStyle = item.bodyColor;
        ctx.fillRect(item.bodyLeft, top, Math.max(1, item.bodyWidth), body);
        ctx.strokeStyle = item.borderColor;
        ctx.lineWidth = Math.max(0.5, item.width);
        ctx.strokeRect(
          item.bodyLeft + 0.5,
          top + 0.5,
          Math.max(1, item.bodyWidth - 1),
          Math.max(1, body - 1),
        );
      }
      ctx.restore();
    } else if (item.kind === "drawing-line") {
      ctx.save();
      ctx.strokeStyle = item.color;
      ctx.lineWidth = item.width;
      ctx.setLineDash(item.dash);
      ctx.beginPath();
      ctx.moveTo(item.x1, item.y1);
      ctx.lineTo(item.x2, item.y2);
      ctx.stroke();
      ctx.restore();
    } else if (item.kind === "drawing-box") {
      ctx.save();
      if (item.fillColor) {
        ctx.fillStyle = item.fillColor;
        ctx.fillRect(item.x, item.y, item.width, item.height);
      }
      if (item.borderColor) {
        ctx.strokeStyle = item.borderColor;
        ctx.lineWidth = item.borderWidth;
        ctx.setLineDash(item.dash);
        ctx.strokeRect(item.x, item.y, item.width, item.height);
      }
      ctx.restore();
    } else if (item.kind === "drawing-label") {
      ctx.save();
      ctx.font = `${item.italic ? "italic " : ""}${item.fontWeight} ${item.fontSize}px ${item.fontFamily}`;
      ctx.textBaseline = "middle";
      ctx.textAlign = item.textAlign;
      if (item.boxed && (item.backgroundColor || item.borderColor)) {
        ctx.fillStyle = item.backgroundColor ?? "transparent";
        ctx.fillRect(item.x, item.y, item.width, item.height);
        if (item.borderColor) {
          ctx.strokeStyle = item.borderColor;
          ctx.lineWidth = 1;
          ctx.strokeRect(item.x, item.y, item.width, item.height);
        }
      }
      ctx.fillStyle = item.textColor;
      ctx.textAlign = item.boxed ? "center" : item.textAlign;
      let cursor = item.textY;
      for (const line of item.lines) {
        ctx.fillText(line, item.boxed ? item.x + item.width / 2 : item.x, cursor);
        cursor += item.lineHeight;
      }
      ctx.restore();
    } else if (item.kind === "drawing-table") {
      ctx.save();
      ctx.fillStyle = item.backgroundColor;
      ctx.globalAlpha = 0.95;
      ctx.fillRect(item.x, item.y, item.width, item.height);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = item.borderColor;
      ctx.lineWidth = item.borderWidth;
      for (const cell of item.cells) {
        if (cell.backgroundColor) {
          ctx.fillStyle = cell.backgroundColor;
          ctx.fillRect(cell.x, cell.y, cell.width, cell.height);
        }
        ctx.strokeStyle = cell.bottomBorderColor;
        ctx.lineWidth = cell.bottomBorderWidth;
        ctx.beginPath();
        ctx.moveTo(cell.x, cell.y + cell.height - 0.5);
        ctx.lineTo(cell.x + cell.width, cell.y + cell.height - 0.5);
        ctx.stroke();
        ctx.strokeStyle = cell.leftBorderColor;
        ctx.lineWidth = cell.leftBorderWidth;
        ctx.beginPath();
        ctx.moveTo(cell.x + 0.5, cell.y);
        ctx.lineTo(cell.x + 0.5, cell.y + cell.height);
        ctx.stroke();
        if (cell.lines.length) {
          ctx.fillStyle = cell.textColor;
          ctx.font = cell.font;
          ctx.textAlign = cell.textAlign;
          ctx.textBaseline = cell.verticalAlign === "top" ? "top" : cell.verticalAlign === "bottom" ? "bottom" : "middle";
          const lineX = cell.textAlign === "right" ? cell.x + cell.width - 6 : cell.textAlign === "center" ? cell.x + cell.width / 2 : cell.x + 6;
          let lineY = cell.verticalAlign === "top"
            ? cell.y + 4
            : cell.verticalAlign === "bottom"
              ? cell.y + cell.height - 4 - (cell.lines.length - 1) * cell.lineHeight
              : cell.y + cell.height / 2 - ((cell.lines.length - 1) * cell.lineHeight) / 2;
          for (const line of cell.lines) {
            ctx.fillText(line, lineX, lineY);
            lineY += cell.lineHeight;
          }
        }
      }
      ctx.strokeStyle = item.borderColor;
      ctx.lineWidth = item.borderWidth;
      ctx.strokeRect(item.x + 0.5, item.y + 0.5, item.width, item.height);
      if (item.frameColor) {
        ctx.strokeStyle = item.frameColor;
        ctx.lineWidth = item.frameWidth;
        ctx.strokeRect(item.x + 0.5, item.y + 0.5, item.width, item.height);
      }
      ctx.restore();
    } else if (item.kind === "marker") {
      drawMarkerShape(
        ctx,
        item.shape,
        item.x,
        item.y,
        item.size,
        item.color,
        item.text,
        item.textColor,
        item.backgroundColor,
      );
    } else {
      ctx.save();
      ctx.font = `600 ${item.size}px ${FONT_STACK}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      if (item.backgroundColor) {
        const width = ctx.measureText(item.text).width + 4;
        ctx.fillStyle = item.backgroundColor;
        ctx.fillRect(item.x - width / 2, item.y - item.size / 2 - 1, width, item.size + 2);
      }
      ctx.fillStyle = item.color;
      ctx.fillText(item.text, item.x, item.y);
      ctx.restore();
    }
  }
}

function drawStudy(
  ctx: CanvasRenderingContext2D,
  state: StudyPaintState,
  evaluation: StudyEvaluation,
  pane: PaneRect,
  scale: PriceScale,
): void {
  const yFor = (value: number): number => scale.toY(value);
  const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
  ctx.save();
  ctx.beginPath();
  ctx.rect(
    state.layout.plotLeft ?? 0,
    pane.top,
    state.layout.plotRight - (state.layout.plotLeft ?? 0),
    Math.max(0, Math.min(pane.bottom, state.layout.plotBottom) - pane.top),
  );
  ctx.clip();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  drawStudyRenderItems(ctx, buildStudyStaticBandItems(state, evaluation, scale));
  drawStudyRenderItems(ctx, buildStudyFillItems(state, evaluation, scale));
  drawStudyRenderItems(ctx, buildStudyProfileItems(state, evaluation, pane, scale));

  const isMainPane = pane.top === state.layout.main.top && pane.bottom === state.layout.main.bottom;
  drawStudyRenderItems(ctx, cachedStudyRenderItems(state, evaluation, pane, scale));
  if (!isMainPane) {
    const hpr = horizontalPixelRatio(ctx);
    for (const plot of evaluation.definition.plots) {
      const style = config.plots[plot.id];
      if (!style || style.visible === false) continue;
      if (style.type !== "ohlc" && style.type !== "candle") continue;
      drawStudyRenderItems(ctx, buildStudySyntheticItems(state, evaluation, plot, scale, hpr));
    }
  }

  drawStudyRenderItems(ctx, buildStudyLegacyMarkerItems(state, evaluation, pane, scale));
  drawStudyRenderItems(
    ctx,
    buildStudyDrawingItems(state, evaluation, pane, scale, (text, font) => {
      ctx.save();
      ctx.font = font;
      const width = ctx.measureText(text).width;
      ctx.restore();
      return width;
    }),
  );

  drawStudyRenderItems(ctx, buildStudyLevelItems(state, evaluation, pane, scale));

  ctx.restore();
}

export interface StudyPriceLabel {
  studyId: string;
  plotId: string;
  title: string;
  text: string;
  color: string;
  value: number;
  y: number;
}

/**
 * Price-axis labels requested by indicator-level `labelsOnPriceScale`.
 * Only visible main-pane plots are eligible; separate panes keep their own
 * compact axis ticks.
 */
export function studyPriceLabels(
  evaluations: readonly StudyEvaluation[],
  theme: ChartTheme,
  visible: VisibleRange,
  series: PreparedSeries,
  priceScale: PriceScale,
  layout: ChartLayout,
): StudyPriceLabel[] {
  const labels: StudyPriceLabel[] = [];
  for (const evaluation of evaluations) {
    if (evaluation.error) continue;
    const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
    if (!config.visible || !config.labelsOnPriceScale || config.pane !== "main" || config.band) continue;
    for (const plot of evaluation.definition.plots) {
      const style = config.plots[plot.id];
      if (style?.visible === false || !studyPlotContributesToScale(plot)) continue;
      let value: number | null = null;
      for (let index = visible.to; index >= visible.from; index -= 1) {
        const sourceIndex = series.studyIndexAt(index);
        const candidate = evaluation.result.plots[plot.id]?.values?.[sourceIndex]
          ?? evaluation.result.plots[plot.id]?.close?.[sourceIndex];
        if (candidate != null && Number.isFinite(candidate)) {
          value = candidate;
          break;
        }
      }
      if (value == null) continue;
      const y = priceScale.toY(value);
      if (y < layout.main.top || y > layout.main.bottom) continue;
      labels.push({
        studyId: evaluation.instance.id,
        plotId: plot.id,
        title: plot.title,
        text: formatStudyValue(
          value,
          plot.format === "volume" ? "volume" : plot.format === "percent" ? "percent" : config.scale,
          plot.precision ?? config.precision,
        ),
        color: resolveStudyColor(theme, style?.color ?? plot.color),
        value,
        y,
      });
    }
  }
  return labels;
}

export interface StudyLabelReservation {
  top: number;
  bottom: number;
}

/**
 * Nudge labels vertically until they fit without overlapping each other or a
 * reserved chip (the main last-price label). Unplaceable labels are dropped.
 */
export function layoutStudyPriceLabels(
  labels: readonly StudyPriceLabel[],
  minY: number,
  maxY: number,
  reserved: readonly StudyLabelReservation[] = [],
): StudyPriceLabel[] {
  const occupied: StudyLabelReservation[] = [...reserved];
  const placed: StudyPriceLabel[] = [];
  const half = 7;
  for (const label of [...labels].sort((a, b) => a.y - b.y)) {
    let candidate: number | null = null;
    for (let step = 0; step <= 24; step += 1) {
      const offsets = step === 0 ? [0] : [step * 16, -step * 16];
      for (const offset of offsets) {
        const y = clamp(label.y + offset, minY, maxY);
        if (occupied.some((range) => y + half > range.top && y - half < range.bottom)) continue;
        candidate = y;
        break;
      }
      if (candidate != null) break;
    }
    if (candidate == null) continue;
    occupied.push({ top: candidate - half, bottom: candidate + half });
    placed.push({ ...label, y: candidate });
  }
  return placed;
}

/** Lower chart band reserved for main-pane volume studies. */
export function studyBandRect(layout: ChartLayout): PaneRect {
  const height = Math.max(8, Math.min(layout.volumeHeight, layout.main.height));
  return {
    top: layout.main.bottom - height,
    bottom: layout.main.bottom,
    height,
  };
}

/**
 * Paint main-pane volume-band studies before the price series, exactly like
 * the original inbuilt volume overlay. Band scales are local: no volume value
 * enters the price scale or its autoscale.
 */
export function drawStudyBands(ctx: CanvasRenderingContext2D, state: StudyPaintState): void {
  if (state.chartType === "point-figure") return;
  const band = studyBandRect(state.layout);
  for (const evaluation of state.studyEvaluations) {
    if (evaluation.error) continue;
    const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
    if (!config.visible || !config.band) continue;
    ctx.save();
    ctx.beginPath();
    ctx.rect(
      state.layout.plotLeft ?? 0,
      state.layout.main.top,
      state.layout.plotRight - (state.layout.plotLeft ?? 0),
      Math.max(0, Math.min(state.layout.main.bottom, state.layout.plotBottom) - state.layout.main.top),
    );
    ctx.clip();
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    drawStudyRenderItems(ctx, buildStudyBandItems(state, evaluation, band));
    ctx.restore();
  }
}

export function drawStudyEvaluations(ctx: CanvasRenderingContext2D, state: StudyPaintState): void {
  if (!state.studyEvaluations.length) return;
  for (const evaluation of state.studyEvaluations) {
    if (evaluation.error) continue;
    const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
    if (!config.visible || config.band) continue;
    const pane = paneFor(state.layout, evaluation);
    if (!pane || pane.visible === false) continue;
    drawStudy(ctx, state, evaluation, pane, studyScaleFor(evaluation, pane, state));
  }
}

export function studyPaneDescriptors(evaluations: readonly StudyEvaluation[]): { id: string; title: string }[] {
  return evaluations
    .filter((evaluation) => {
      if (evaluation.error) return false;
      const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
      return config.visible && config.pane === "separate";
    })
    .map((evaluation) => ({ id: evaluation.instance.id, title: evaluation.definition.shortName }));
}

export function clampStudyPaneHeight(value: number): number {
  return clamp(value, 36, 160);
}
