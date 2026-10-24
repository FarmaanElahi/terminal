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
  timeScale: { xForIndex(index: number): number; barSpacing: number };
  series: PreparedSeries;
  visible: VisibleRange;
  studyEvaluations: readonly StudyEvaluation[];
  chartType: ChartType;
  /** Runtime scales keyed by internal pane scale id. */
  paneScales?: ReadonlyMap<string, PriceScale>;
}

function schemaFor(evaluation: StudyEvaluation, plotId: string): StudyPlotSchema | null {
  return evaluation.definition.plots.find((plot) => plot.id === plotId) ?? null;
}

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

function fillBetween(
  ctx: CanvasRenderingContext2D,
  state: StudyPaintState,
  evaluation: StudyEvaluation,
  from: StudyPlotSchema,
  to: StudyPlotSchema,
  yFor: (value: number) => number,
  fill: StudyFillSchema,
): void {
  const color = resolveStudyColor(state.theme, fill.color);
  const above = fill.aboveColor ? resolveStudyColor(state.theme, fill.aboveColor) : null;
  const below = fill.belowColor ? resolveStudyColor(state.theme, fill.belowColor) : null;

  if (above && below) {
    // Classified fills are painted per bar interval. Splitting at the exact
    // crossing is unnecessary at candle resolution and keeps the path stable.
    for (let index = state.visible.from + 1; index <= state.visible.to; index += 1) {
      const previousFrom = valueAt(evaluation, from.id, index - 1, state.series);
      const previousTo = valueAt(evaluation, to.id, index - 1, state.series);
      const currentFrom = valueAt(evaluation, from.id, index, state.series);
      const currentTo = valueAt(evaluation, to.id, index, state.series);
      if (previousFrom == null || previousTo == null || currentFrom == null || currentTo == null) continue;
      const x0 = state.timeScale.xForIndex(index - 1);
      const x1 = state.timeScale.xForIndex(index);
      ctx.beginPath();
      ctx.moveTo(x0, yFor(previousFrom));
      ctx.lineTo(x1, yFor(currentFrom));
      ctx.lineTo(x1, yFor(currentTo));
      ctx.lineTo(x0, yFor(previousTo));
      ctx.closePath();
      ctx.fillStyle = (previousFrom + currentFrom) / 2 >= (previousTo + currentTo) / 2 ? above : below;
      ctx.fill();
    }
    return;
  }

  let started = false;
  for (let index = state.visible.from; index <= state.visible.to; index += 1) {
    const value = valueAt(evaluation, from.id, index, state.series);
    if (value == null) {
      started = false;
      continue;
    }
    const x = state.timeScale.xForIndex(index);
    if (!started) {
      ctx.moveTo(x, yFor(value));
      started = true;
    } else {
      ctx.lineTo(x, yFor(value));
    }
  }
  for (let index = state.visible.to; index >= state.visible.from; index -= 1) {
    const value = valueAt(evaluation, to.id, index, state.series);
    if (value == null) continue;
    ctx.lineTo(state.timeScale.xForIndex(index), yFor(value));
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function drawProfile(
  ctx: CanvasRenderingContext2D,
  state: StudyPaintState,
  evaluation: StudyEvaluation,
  pane: PaneRect,
  scale: PriceScale,
): void {
  const profile = evaluation.result.profile;
  if (!profile || !profile.bins.length) return;
  const max = Math.max(1, ...profile.bins.map((bin) => bin.volume));
  const width = Math.max(40, state.layout.plotRight * 0.22);
  const left = state.layout.plotRight - width - 8;
  const low = profile.valueAreaLow;
  const high = profile.valueAreaHigh;
  const inValueArea = (price: number): boolean =>
    low != null && high != null && price >= Math.min(low, high) && price <= Math.max(low, high);
  ctx.save();
  for (const bin of profile.bins) {
    const y = scale.toY(bin.price);
    const barWidth = (bin.volume / max) * width;
    const active = inValueArea(bin.price);
    ctx.globalAlpha = active ? 1 : 0.5;
    ctx.fillStyle = active ? state.theme.accentSoft : state.theme.seriesSoft;
    ctx.fillRect(state.layout.plotRight - barWidth, y - 1.5, barWidth, 3);
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = state.theme.accent;
  ctx.setLineDash([3, 3]);
  for (const value of [low, high]) {
    if (value == null) continue;
    const y = scale.toY(value);
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(state.layout.plotRight, y);
    ctx.stroke();
  }
  if (profile.pointOfControl != null) {
    const y = scale.toY(profile.pointOfControl);
    ctx.strokeStyle = state.theme.accentText;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(state.layout.plotRight, y);
    ctx.stroke();
  }
  ctx.restore();
}

function drawStaticBands(
  ctx: CanvasRenderingContext2D,
  state: StudyPaintState,
  evaluation: StudyEvaluation,
  scale: PriceScale,
): void {
  for (const band of evaluation.result.bands ?? []) {
    const upper = scale.toY(band.upper);
    const lower = scale.toY(band.lower);
    const top = Math.min(upper, lower);
    const bottom = Math.max(upper, lower);
    ctx.save();
    if (band.fillColor !== undefined) {
      ctx.globalAlpha = clamp(band.opacity ?? 0.12, 0, 1);
      ctx.fillStyle = resolveStudyColor(state.theme, band.fillColor);
      ctx.fillRect(state.layout.plotLeft ?? 0, top, state.layout.plotRight - (state.layout.plotLeft ?? 0), bottom - top);
      ctx.globalAlpha = 1;
    }
    if (band.lineColor !== undefined) {
      ctx.strokeStyle = resolveStudyColor(state.theme, band.lineColor);
      ctx.lineWidth = band.width ?? 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(state.layout.plotLeft ?? 0, Math.round(upper) + 0.5);
      ctx.lineTo(state.layout.plotRight, Math.round(upper) + 0.5);
      ctx.moveTo(state.layout.plotLeft ?? 0, Math.round(lower) + 0.5);
      ctx.lineTo(state.layout.plotRight, Math.round(lower) + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (band.label) {
      ctx.fillStyle = resolveStudyColor(state.theme, band.lineColor ?? band.fillColor ?? "muted");
      ctx.font = `600 10px ${FONT_STACK}`;
      ctx.textAlign = "right";
      ctx.textBaseline = "bottom";
      ctx.fillText(band.label, state.layout.plotRight - 8, top - 3);
    }
    ctx.restore();
  }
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

function drawMarkerOutputs(
  ctx: CanvasRenderingContext2D,
  state: StudyPaintState,
  evaluation: StudyEvaluation,
  plot: StudyPlotSchema,
  pane: PaneRect,
  yFor: (value: number) => number,
): void {
  const style = styleFor(evaluation, plot.id);
  if (!style || style.visible === false) return;
  const result = evaluation.result.plots[plot.id];
  if (!result) return;
  const shape = style.markerShape ?? plot.markerShape ?? "circle";
  const size = Math.max(4, style.size ?? plot.size ?? 6);
  const location = style.markerLocation ?? plot.markerLocation ?? "above_bar";
  for (let displayIndex = state.visible.from; displayIndex <= state.visible.to; displayIndex += 1) {
    const index = sampleIndex(state.series, displayIndex, style.offset ?? 0);
    const value = finiteSample(result.values, index);
    if (value == null) continue;
    const bar = state.series.bars[displayIndex];
    const y = markerLocation(location, value, bar, yFor, pane);
    if (y == null) continue;
    const x = state.timeScale.xForIndex(displayIndex);
    const color = sample(result.colors, index) ?? resolveStudyColor(state.theme, style.color);
    const text = sample(result.texts, index) ?? plot.label ?? null;
    const textColor = style.textColor ? resolveStudyColor(state.theme, style.textColor) : "#0b1014";
    const backgroundColor = style.backgroundColor
      ? resolveStudyColor(state.theme, style.backgroundColor)
      : null;
    drawMarkerShape(ctx, shape, x, y, size, color, text, textColor, backgroundColor);
  }
}

function drawCharsOutputs(
  ctx: CanvasRenderingContext2D,
  state: StudyPaintState,
  evaluation: StudyEvaluation,
  plot: StudyPlotSchema,
  pane: PaneRect,
  yFor: (value: number) => number,
): void {
  const style = styleFor(evaluation, plot.id);
  if (!style || style.visible === false) return;
  const result = evaluation.result.plots[plot.id];
  if (!result) return;
  const size = Math.max(8, style.size ?? plot.size ?? 11);
  const location = style.markerLocation ?? plot.markerLocation ?? "above_bar";
  ctx.save();
  ctx.font = `600 ${size}px ${FONT_STACK}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let displayIndex = state.visible.from; displayIndex <= state.visible.to; displayIndex += 1) {
    const index = sampleIndex(state.series, displayIndex, style.offset ?? 0);
    const text = sample(result.texts, index);
    if (!text) continue;
    const value = finiteSample(result.values, index);
    const bar = state.series.bars[displayIndex];
    const y = markerLocation(location, value, bar, yFor, pane);
    if (y == null) continue;
    const x = state.timeScale.xForIndex(displayIndex);
    if (style.backgroundColor) {
      const width = ctx.measureText(text).width + 4;
      ctx.fillStyle = resolveStudyColor(state.theme, style.backgroundColor);
      ctx.fillRect(x - width / 2, y - size / 2 - 1, width, size + 2);
    }
    ctx.fillStyle = style.textColor
      ? resolveStudyColor(state.theme, style.textColor)
      : sample(result.colors, index) ?? resolveStudyColor(state.theme, style.color);
    ctx.fillText(text, x, y);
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

function drawSyntheticOhlc(
  ctx: CanvasRenderingContext2D,
  state: StudyPaintState,
  evaluation: StudyEvaluation,
  plot: StudyPlotSchema,
  yFor: (value: number) => number,
): void {
  const style = styleFor(evaluation, plot.id);
  if (!style || style.visible === false) return;
  const result = evaluation.result.plots[plot.id];
  if (!result) return;
  const tick = Math.max(2, Math.min(5, state.timeScale.barSpacing * 0.34));
  const opacity = clamp(style.opacity ?? 1, 0, 1);
  const hpr = horizontalPixelRatio(ctx);
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.lineWidth = Math.max(1, style.width ?? 1);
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
    const color = outputBarColor(result, index, fallback);
    if (style.type === "ohlc") {
      const wickColor = outputBarColor(result, index, fallback, "wick");
      const bodyColor = outputBarColor(result, index, fallback, "body");
      ctx.fillStyle = wickColor;
      ctx.fillRect(wickLeft, Math.round(yFor(high)), wickWidth, Math.max(0, Math.round(yFor(low) - yFor(high))));
      ctx.strokeStyle = bodyColor;
      ctx.beginPath();
      ctx.moveTo(center - tick, yFor(open));
      ctx.lineTo(center, yFor(open));
      ctx.moveTo(center, yFor(close));
      ctx.lineTo(center + tick, yFor(close));
      ctx.stroke();
      continue;
    }
    const bodyColor = outputBarColor(result, index, fallback, "body");
    const wickColor = outputBarColor(result, index, fallback, "wick");
    const borderColor = outputBarColor(result, index, fallback, "border");
    const top = Math.round(Math.min(yFor(open), yFor(close)));
    const bottom = Math.round(Math.max(yFor(open), yFor(close)));
    const body = Math.max(1, bottom - top);
    ctx.fillStyle = wickColor;
    ctx.fillRect(wickLeft, Math.round(yFor(high)), wickWidth, Math.max(0, Math.round(yFor(low) - yFor(high))));
    ctx.fillStyle = bodyColor;
    ctx.fillRect(left, top, Math.max(1, bodyWidth), body);
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = Math.max(0.5, style.width ?? 1);
    ctx.strokeRect(left + 0.5, top + 0.5, Math.max(1, bodyWidth - 1), Math.max(1, body - 1));
  }
  ctx.restore();
}

/**
 * Tint the background behind each `bgcolor` bar. Main-pane backgrounds are
 * painted before the source series; separate-pane backgrounds before studies.
 */
export function drawStudyBackgrounds(ctx: CanvasRenderingContext2D, state: StudyPaintState): void {
  for (const evaluation of state.studyEvaluations) {
    if (evaluation.error) continue;
    const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
    if (!config.visible || config.band) continue;
    const pane = paneFor(state.layout, evaluation);
    if (!pane || pane.visible === false) continue;
    const width = Math.max(1, Math.round(barSlotWidth(state.timeScale.barSpacing)));
    ctx.save();
    ctx.beginPath();
    ctx.rect(
      state.layout.plotLeft ?? 0,
      pane.top,
      state.layout.plotRight - (state.layout.plotLeft ?? 0),
      Math.max(0, Math.min(pane.bottom, state.layout.plotBottom) - pane.top),
    );
    ctx.clip();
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
        const x = state.timeScale.xForIndex(displayIndex) - width / 2;
        ctx.globalAlpha = clamp(style.opacity ?? 1, 0, 1);
        ctx.fillStyle = resolveStudyColor(state.theme, color);
        ctx.fillRect(x, pane.top, width, Math.max(0, Math.min(pane.bottom, state.layout.plotBottom) - pane.top));
      }
    }
    ctx.restore();
  }
}

/** Main-pane synthetic candle/OHLC outputs are painted beneath the source series. */
export function drawStudySyntheticSeries(ctx: CanvasRenderingContext2D, state: StudyPaintState): void {
  const mainPane = state.layout.panes?.find((pane) => pane.main && pane.visible) ?? null;
  if (!mainPane) return;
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
      drawSyntheticOhlc(ctx, state, evaluation, plot, (value) => state.priceScale.toY(value));
    }
  }
  ctx.restore();
}

function drawDrawingLine(
  ctx: CanvasRenderingContext2D,
  state: StudyPaintState,
  drawing: Extract<StudyDrawing, { kind: "line" }>,
  yFor: (value: number) => number,
): void {
  let x1 = state.timeScale.xForIndex(drawing.index1);
  let x2 = state.timeScale.xForIndex(drawing.index2);
  let y1 = yFor(drawing.value1);
  let y2 = yFor(drawing.value2);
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
  ctx.save();
  ctx.strokeStyle = resolveStudyColor(state.theme, drawing.color ?? "drawing");
  ctx.lineWidth = drawing.width ?? 1.5;
  ctx.setLineDash(drawing.dash ? [...drawing.dash] : []);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

function drawDrawingBox(
  ctx: CanvasRenderingContext2D,
  state: StudyPaintState,
  drawing: Extract<StudyDrawing, { kind: "box" }>,
  yFor: (value: number) => number,
): void {
  const left = state.timeScale.xForIndex(drawing.left);
  const right = drawing.right === -1 ? state.layout.plotRight : state.timeScale.xForIndex(drawing.right);
  const top = yFor(drawing.top);
  const bottom = yFor(drawing.bottom);
  ctx.save();
  const x = Math.min(left, right);
  const y = Math.min(top, bottom);
  const width = Math.abs(right - left);
  const height = Math.abs(bottom - top);
  if (drawing.fillColor) {
    ctx.fillStyle = resolveStudyColor(state.theme, drawing.fillColor);
    ctx.fillRect(x, y, width, height);
  }
  if (drawing.borderColor) {
    ctx.strokeStyle = resolveStudyColor(state.theme, drawing.borderColor);
    ctx.lineWidth = drawing.borderWidth ?? 1;
    ctx.setLineDash(drawing.borderStyle === "dashed" ? [6, 4] : drawing.borderStyle === "dotted" ? [2, 3] : []);
    ctx.strokeRect(x, y, width, height);
  }
  ctx.restore();
}

function drawLabelDrawing(
  ctx: CanvasRenderingContext2D,
  state: StudyPaintState,
  drawing: Extract<StudyDrawing, { kind: "label" }>,
  yFor: (value: number) => number,
): void {
  const anchorX = state.timeScale.xForIndex(drawing.index);
  const anchorY = yFor(drawing.value);
  const size = Math.max(9, drawing.size ?? 11);
  const lines = drawing.text.split("\n");
  const lineHeight = size * (drawing.lineHeightFactor ?? 1.2);
  const style = drawing.style ?? "label_up";
  const offsetX = drawing.offsetX ?? 0;
  const offsetY = drawing.offsetY ?? 0;
  ctx.save();
  ctx.font = `${drawing.bold ? "700" : String(drawing.fontWeight ?? 500)} ${size}px ${FONT_STACK}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = drawing.textAlign ?? "center";

  if (style === "none") {
    ctx.fillStyle = resolveStudyColor(state.theme, drawing.textColor ?? drawing.color ?? "text");
    let y = anchorY + offsetY;
    for (const line of lines) {
      ctx.fillText(line, anchorX + offsetX, y);
      y += lineHeight;
    }
    ctx.restore();
    return;
  }

  const width = Math.max(...lines.map((line) => ctx.measureText(line).width)) + 12;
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
  if (drawing.backgroundColor || drawing.color) {
    ctx.fillStyle = resolveStudyColor(state.theme, drawing.backgroundColor ?? state.theme.chip);
    ctx.beginPath();
    ctx.rect(x, y, width, height);
    ctx.fill();
    ctx.strokeStyle = resolveStudyColor(state.theme, drawing.color ?? "drawing");
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.fillStyle = resolveStudyColor(state.theme, drawing.textColor ?? "chipText");
  let cursorY = y + height / 2 - ((lines.length - 1) * lineHeight) / 2;
  ctx.textAlign = "center";
  for (const line of lines) {
    ctx.fillText(line, x + width / 2, cursorY);
    cursorY += lineHeight;
  }
  ctx.restore();
}

function drawTableDrawing(
  ctx: CanvasRenderingContext2D,
  state: StudyPaintState,
  pane: PaneRect,
  drawing: StudyTableDrawing,
): void {
  const columns = Math.max(1, Math.trunc(drawing.columns));
  const rows = Math.max(1, Math.trunc(drawing.rows));
  const textSize = Math.max(9, drawing.textSize ?? 11);
  const cellHeight = Math.max(16, textSize + 8);
  ctx.save();
  ctx.font = `${textSize}px ${FONT_STACK}`;
  const cellWidth = Math.max(
    54,
    Math.min(
      160,
      Math.max(...drawing.cells.map((cell) => ctx.measureText(cell.text).width + 14), 54),
    ),
  );
  const width = columns * cellWidth;
  const height = rows * cellHeight;
  const margin = 12;
  const left =
    drawing.position.endsWith("_left") ? (state.layout.plotLeft ?? 0) + margin :
      drawing.position.endsWith("_right") ? state.layout.plotRight - width - margin :
        (state.layout.plotLeft ?? 0) + (state.layout.plotRight - (state.layout.plotLeft ?? 0) - width) / 2;
  const top = drawing.position.startsWith("bottom") ? pane.bottom - height - margin : pane.top + margin;
  ctx.fillStyle = resolveStudyColor(state.theme, drawing.backgroundColor ?? state.theme.chip);
  ctx.globalAlpha = 0.95;
  ctx.fillRect(left, top, width, height);
  ctx.globalAlpha = 1;
  const border = resolveStudyColor(state.theme, drawing.borderColor ?? "separator");
  ctx.strokeStyle = border;
  ctx.lineWidth = drawing.borderWidth ?? 1;
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const cell = drawing.cells.find((item) => item.column === column && item.row === row);
      const x = left + column * cellWidth;
      const y = top + row * cellHeight;
      if (cell?.backgroundColor) {
        ctx.fillStyle = resolveStudyColor(state.theme, cell.backgroundColor);
        ctx.fillRect(x, y, cellWidth, cellHeight);
      }
      const bottomBorder = cell?.bottomBorderColor
        ? resolveStudyColor(state.theme, cell.bottomBorderColor)
        : border;
      const leftBorder = cell?.leftBorderColor
        ? resolveStudyColor(state.theme, cell.leftBorderColor)
        : border;
      ctx.strokeStyle = bottomBorder;
      ctx.lineWidth = cell?.bottomBorderWidth ?? drawing.borderWidth ?? 1;
      ctx.beginPath();
      ctx.moveTo(x, y + cellHeight - 0.5);
      ctx.lineTo(x + cellWidth, y + cellHeight - 0.5);
      ctx.stroke();
      ctx.strokeStyle = leftBorder;
      ctx.lineWidth = cell?.leftBorderWidth ?? drawing.borderWidth ?? 1;
      ctx.beginPath();
      ctx.moveTo(x + 0.5, y);
      ctx.lineTo(x + 0.5, y + cellHeight);
      ctx.stroke();
      if (cell?.text) {
        ctx.fillStyle = resolveStudyColor(state.theme, cell.textColor ?? drawing.textColor ?? "chipText");
        ctx.textAlign = cell.textAlign ?? "left";
        ctx.textBaseline = "middle";
        ctx.fillText(
          cell.text,
          cell.textAlign === "right" ? x + cellWidth - 6 : cell.textAlign === "center" ? x + cellWidth / 2 : x + 6,
          y + cellHeight / 2,
        );
      }
    }
  }
  ctx.strokeStyle = border;
  ctx.lineWidth = drawing.borderWidth ?? 1;
  ctx.strokeRect(left + 0.5, top + 0.5, width, height);
  if (drawing.frameColor) {
    ctx.strokeStyle = resolveStudyColor(state.theme, drawing.frameColor);
    ctx.lineWidth = drawing.frameWidth ?? 1;
    ctx.strokeRect(left + 0.5, top + 0.5, width, height);
  }
  ctx.restore();
}

function drawStudyDrawings(
  ctx: CanvasRenderingContext2D,
  state: StudyPaintState,
  evaluation: StudyEvaluation,
  pane: PaneRect,
  yFor: (value: number) => number,
): void {
  const ordered = [...(evaluation.result.drawings ?? [])].sort(
    (a, b) => (a.zOrder ?? 0) - (b.zOrder ?? 0),
  );
  for (const drawing of ordered) {
    if (drawing.kind === "line") drawDrawingLine(ctx, state, drawing, yFor);
    else if (drawing.kind === "box") drawDrawingBox(ctx, state, drawing, yFor);
    else if (drawing.kind === "label") drawLabelDrawing(ctx, state, drawing, yFor);
    else if (drawing.kind === "table") drawTableDrawing(ctx, state, pane, drawing);
  }
}

function drawLegacyMarkers(
  ctx: CanvasRenderingContext2D,
  state: StudyPaintState,
  markers: readonly StudyMarker[] | undefined,
  pane: PaneRect,
  yFor: (value: number) => number,
): void {
  if (!markers?.length) return;
  for (const marker of markers) {
    if (marker.index < state.visible.from || marker.index > state.visible.to) continue;
    const x = state.timeScale.xForIndex(marker.index);
    const y = marker.price == null ? markerLocation(marker.location, null, state.series.bars[marker.index], yFor, pane) : yFor(marker.price);
    if (y == null) continue;
    drawMarkerShape(
      ctx,
      marker.shape ?? "circle",
      x,
      y,
      marker.size ?? 6,
      resolveStudyColor(state.theme, marker.color ?? "accent"),
      marker.label,
    );
  }
}

const PATH_PLOT_TYPES = new Set<EffectiveStudyPlotStyle["type"]>([
  "line",
  "line-breaks",
  "stepline",
  "step-breaks",
  "area",
  "area-breaks",
]);

function drawColoredPlotPath(
  ctx: CanvasRenderingContext2D,
  state: StudyPaintState,
  evaluation: StudyEvaluation,
  plot: StudyPlotSchema,
  style: EffectiveStudyPlotStyle,
  values: readonly (number | null)[],
  type: EffectiveStudyPlotStyle["type"],
  yFor: (value: number) => number,
  fallbackColor: string,
): void {
  if (!PATH_PLOT_TYPES.has(type)) return;
  const result = evaluation.result.plots[plot.id];
  const breaks = studyPlotHasBreaks(type);
  const step = studyPlotIsStep(type);
  const width = style.width ?? 1.5;
  const fallbackDash = style.dash === "dashed" ? [6, 4] : style.dash === "dotted" ? [2, 3] : [];
  let previous: { x: number; y: number } | null = null;
  ctx.save();
  ctx.lineWidth = width;
  for (let offset = 0; offset < values.length; offset += 1) {
    const value = values[offset];
    if (value == null || !Number.isFinite(value)) {
      if (breaks) previous = null;
      continue;
    }
    const displayIndex = state.visible.from + offset;
    const x = state.timeScale.xForIndex(displayIndex);
    const y = yFor(value);
    if (previous) {
      const index = sampleIndex(state.series, displayIndex, style.offset ?? 0);
      ctx.strokeStyle = sample(result?.colors, index) ?? fallbackColor;
      ctx.setLineDash(sample(result?.dashes, index) ?? fallbackDash);
      ctx.beginPath();
      ctx.moveTo(previous.x, previous.y);
      if (step) ctx.lineTo(x, previous.y);
      ctx.lineTo(x, y);
      ctx.stroke();
    }
    previous = { x, y };
  }
  ctx.restore();
}

function drawStudy(
  ctx: CanvasRenderingContext2D,
  state: StudyPaintState,
  evaluation: StudyEvaluation,
  pane: PaneRect,
  scale: PriceScale,
): void {
  const { theme } = state;
  const yFor = (value: number): number => scale.toY(value);
  const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
  const base = scale.toY(0);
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

  drawStaticBands(ctx, state, evaluation, scale);

  // Fills first, so strokes stay legible. A fill follows its leading plot's
  // visibility, color, and opacity overrides.
  for (const fill of evaluation.definition.fills ?? []) {
    const from = evaluation.definition.plots.find((plot) => plot.id === fill.from);
    const to = evaluation.definition.plots.find((plot) => plot.id === fill.to);
    if (!from || !to) continue;
    const fromStyle = config.plots[from.id];
    const toStyle = config.plots[to.id];
    if (fromStyle?.visible === false || toStyle?.visible === false) continue;
    ctx.save();
    ctx.globalAlpha = fromStyle?.fillOpacity ?? fill.opacity ?? 1;
    ctx.beginPath();
    fillBetween(ctx, state, evaluation, from, to, yFor, {
      ...fill,
      color: fromStyle?.fillColor ?? fill.color,
    });
    ctx.restore();
  }

  if (evaluation.result.profile) drawProfile(ctx, state, evaluation, pane, scale);

  const isMainPane = pane.top === state.layout.main.top && pane.bottom === state.layout.main.bottom;
  for (const plot of evaluation.definition.plots) {
    const style = config.plots[plot.id];
    if (!style || style.visible === false) continue;
    const type = style.type ?? normalizeStudyPlotType(plot.type);
    if (type === "bgcolor" || type === "barcolor") continue;
    if (type === "marker") {
      drawMarkerOutputs(ctx, state, evaluation, plot, pane, yFor);
      continue;
    }
    if (type === "chars") {
      drawCharsOutputs(ctx, state, evaluation, plot, pane, yFor);
      continue;
    }
    if (type === "ohlc" || type === "candle") {
      if (!isMainPane) drawSyntheticOhlc(ctx, state, evaluation, plot, yFor);
      continue;
    }

    const color = resolveStudyColor(theme, style?.color ?? plot.color);
    const values = plotValues(state, evaluation, plot.id, style?.offset ?? 0);
    if (type === "columns" || type === "histogram") {
      const widthScale = (style?.width ?? 1) / Math.max(0.5, plot.width ?? 1);
      const width = plot.slotWidth
        ? gappedBarSlotWidth(state.timeScale.barSpacing, plot.slotGap ?? 0)
        : barSlotWidth(state.timeScale.barSpacing, widthScale);
      const colorByDirection =
        plot.colorByDirection === true &&
        evaluation.instance.inputs.colorByDirection !== false &&
        evaluation.instance.plots?.[plot.id]?.color === undefined;
      const result = evaluation.result.plots[plot.id];
      for (let offset = 0; offset < values.length; offset += 1) {
        const value = values[offset];
        if (value == null) continue;
        const displayIndex = state.visible.from + offset;
        const bar = state.series.bars[displayIndex];
        const index = sampleIndex(state.series, displayIndex, style?.offset ?? 0);
        const x = state.timeScale.xForIndex(displayIndex);
        const y = yFor(value);
        const directional = value >= 0
          ? resolveStudyColor(theme, style?.colorUp ?? style?.color ?? plot.color)
          : resolveStudyColor(theme, style?.colorDown ?? style?.color ?? plot.color);
        ctx.fillStyle = sample(result?.colors, index)
          ?? (colorByDirection && bar ? (bar.c >= bar.o ? theme.upSoft : theme.downSoft) : directional || color);
        ctx.globalAlpha = clamp(style?.opacity ?? 1, 0, 1) * (type === "histogram" ? 0.7 : 0.85);
        ctx.fillRect(x - width / 2, Math.min(y, base), width, Math.abs(base - y));
      }
      ctx.globalAlpha = 1;
      continue;
    }

    const xFor = (offset: number): number => state.timeScale.xForIndex(state.visible.from + offset);
    if (type === "area" || type === "area-breaks") {
      const segments = studyAreaSegments(values, type);
      const baselineY = plot.baseline != null ? yFor(plot.baseline) : pane.bottom;
      ctx.fillStyle = resolveStudyColor(theme, style?.fillColor ?? "seriesSoft");
      ctx.globalAlpha = clamp(style?.fillOpacity ?? 0.7, 0, 1);
      for (const segment of segments) {
        const first = segment[0];
        const last = segment[segment.length - 1];
        if (!first || !last) continue;
        ctx.beginPath();
        ctx.moveTo(xFor(first.index), baselineY);
        for (const point of segment) ctx.lineTo(xFor(point.index), yFor(point.value));
        ctx.lineTo(xFor(last.index), baselineY);
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    drawColoredPlotPath(ctx, state, evaluation, plot, style, values, type, yFor, color);
    drawGlyphs(ctx, studyPlotGlyphs(values, type, xFor, yFor), color, style?.width ?? 1.5);
  }

  drawLegacyMarkers(ctx, state, evaluation.result.markers, pane, yFor);
  drawStudyDrawings(ctx, state, evaluation, pane, yFor);

  if (evaluation.result.levels) {
    for (const level of evaluation.result.levels) {
      const y = scale.toY(level.value);
      if (y < pane.top || y > pane.bottom) continue;
      ctx.save();
      const levelColor = resolveStudyColor(theme, level.color ?? "muted");
      ctx.strokeStyle = levelColor;
      ctx.lineWidth = level.width ?? 1;
      ctx.setLineDash(level.dashed === false ? [] : [4, 4]);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(state.layout.plotRight, y);
      ctx.stroke();
      ctx.setLineDash([]);
      if (level.label) {
        ctx.fillStyle = levelColor;
        ctx.font = `600 10px ${FONT_STACK}`;
        ctx.textAlign = "right";
        ctx.textBaseline = "bottom";
        ctx.fillText(level.label, state.layout.plotRight - 8, y - 3);
      }
      ctx.restore();
    }
  }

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

function drawBandStudy(
  ctx: CanvasRenderingContext2D,
  state: StudyPaintState,
  evaluation: StudyEvaluation,
  band: PaneRect,
): void {
  const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
  const plots = evaluation.definition.plots.filter((plot) => config.plots[plot.id]?.visible !== false);
  if (!plots.length) return;

  let max = 1;
  for (let index = state.visible.from; index <= state.visible.to; index += 1) {
    const sourceIndex = state.series.studyIndexAt(index);
    for (const plot of plots) {
      const value = evaluation.result.plots[plot.id]?.values?.[sourceIndex];
      if (value != null && Number.isFinite(value)) max = Math.max(max, value);
    }
  }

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
  let drew = false;

  for (const plot of plots) {
    const style = config.plots[plot.id];
    const type = style?.type ?? normalizeStudyPlotType(plot.type);
    const baseColor = resolveStudyColor(state.theme, style?.color ?? plot.color);
    const colorByDirection =
      plot.colorByDirection === true &&
      evaluation.instance.inputs.colorByDirection !== false &&
      evaluation.instance.plots?.[plot.id]?.color === undefined;
    const opacity = clamp(style?.opacity ?? 1, 0, 1);
    const values = plotValues(state, evaluation, plot.id);
    const yFor = (value: number): number => band.bottom - (Math.max(0, value) / max) * (band.height - 2);
    const xFor = (offset: number): number => state.timeScale.xForIndex(state.visible.from + offset);
    if (type === "columns" || type === "histogram") {
      const widthScale = (style?.width ?? 1) / Math.max(0.5, plot.width ?? 1);
      const width = plot.slotWidth
        ? gappedBarSlotWidth(state.timeScale.barSpacing, plot.slotGap ?? 0)
        : barSlotWidth(state.timeScale.barSpacing, widthScale);
      ctx.globalAlpha = opacity;
      for (let offset = 0; offset < values.length; offset += 1) {
        const value = values[offset];
        if (value == null) continue;
        const displayIndex = state.visible.from + offset;
        const bar = state.series.bars[displayIndex];
        const x = state.timeScale.xForIndex(displayIndex);
        const height = (Math.max(0, value) / max) * (band.height - 2);
        ctx.fillStyle = colorByDirection && bar
          ? bar.c >= bar.o ? state.theme.volumeUp ?? state.theme.upSoft : state.theme.volumeDown ?? state.theme.downSoft
          : baseColor;
        ctx.fillRect(x - width / 2, band.bottom - height, width, height);
      }
      drew = true;
      continue;
    }

    if (type === "area" || type === "area-breaks") {
      ctx.globalAlpha = opacity * 0.75;
      ctx.fillStyle = baseColor;
      for (const segment of studyAreaSegments(values, type)) {
        const first = segment[0];
        const last = segment[segment.length - 1];
        if (!first || !last) continue;
        ctx.beginPath();
        ctx.moveTo(xFor(first.index), band.bottom);
        for (const point of segment) ctx.lineTo(xFor(point.index), yFor(point.value));
        ctx.lineTo(xFor(last.index), band.bottom);
        ctx.closePath();
        ctx.fill();
      }
    }

    const segments = studyPlotPath(values, type, xFor, yFor);
    if (segments.length) {
      ctx.globalAlpha = opacity;
      ctx.beginPath();
      for (const segment of segments) tracePath(ctx, segment);
      ctx.strokeStyle = baseColor;
      ctx.lineWidth = style?.width ?? 1.5;
      ctx.setLineDash(style?.dash === "dashed" ? [6, 4] : style?.dash === "dotted" ? [2, 3] : []);
      ctx.stroke();
      ctx.setLineDash([]);
      drew = true;
    }
    const glyphs = studyPlotGlyphs(values, type, xFor, yFor);
    if (glyphs.length) {
      ctx.globalAlpha = opacity;
      drawGlyphs(ctx, glyphs, baseColor, style?.width ?? 1.5);
      drew = true;
    }
  }

  if (drew) {
    ctx.globalAlpha = 1;
    ctx.strokeStyle = state.theme.grid;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(band.top) + 0.5);
    ctx.lineTo(state.layout.plotRight, Math.round(band.top) + 0.5);
    ctx.stroke();
  }
  ctx.restore();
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
    drawBandStudy(ctx, state, evaluation, band);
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
