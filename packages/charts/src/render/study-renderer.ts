/** Declarative study painters. Renderer-agnostic; receives screen/value scales. */

import { clamp } from "../core/utils.js";
import { resolveStudyColor } from "../core/study-definitions.js";
import { barSlotWidth, gappedBarSlotWidth } from "./bar-width.js";
import { studyAreaSegments, studyPlotGlyphs, studyPlotPath } from "./study-plot-path.js";
import { PriceScale } from "../core/scale.js";
import type { PreparedSeries } from "../core/chart-types.js";
import type { StudyEvaluation, StudyPlotSchema } from "../core/study-types.js";
import { effectiveStudyConfig, formatStudyValue, normalizeStudyPlotType } from "../core/study-types.js";
import type {
  ChartLayout,
  ChartTheme,
  ChartType,
  PaneRect,
  StudyPaneRect,
  VisibleRange,
} from "../core/types.js";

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

function valueAt(evaluation: StudyEvaluation, plotId: string, displayIndex: number, series: PreparedSeries): number | null {
  const plot = evaluation.result.plots[plotId];
  if (!plot) return null;
  const sourceIndex = series.studyIndexAt(displayIndex);
  const value = plot.values[sourceIndex];
  return value != null && Number.isFinite(value) ? value : null;
}

function collectValues(evaluation: StudyEvaluation): number[] {
  const values: number[] = [];
  for (const plot of Object.values(evaluation.result.plots)) {
    for (const value of plot.values) if (value != null && Number.isFinite(value)) values.push(value);
  }
  return values;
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

  const values: number[] = [];
  for (let index = visible.from; index <= visible.to; index += 1) {
    const sourceIndex = series.studyIndexAt(index);
    for (const plot of evaluation.definition.plots) {
      if (config.plots[plot.id]?.visible === false) continue;
      const value = evaluation.result.plots[plot.id]?.values[sourceIndex];
      if (value != null && Number.isFinite(value)) values.push(value);
    }
  }

  if (config.scale === "bounded") {
    scale.setPriceRange(0, 100, 0.04);
    return scale;
  }
  if (config.scale === "volume") {
    const max = Math.max(1, ...values);
    scale.setPriceRange(0, max, 0.04);
    scale.labelMode = "volume";
    return scale;
  }
  if (config.scale === "percent") {
    scale.labelMode = "percent";
  }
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
  const paneId = evaluation.instance.paneId;
  if (paneId) {
    const pane = layout.panes?.find((item) => item.id === paneId);
    if (pane) return pane;
  }
  return layout.studyPanes.find((pane) => pane.id === evaluation.instance.id) ?? null;
}

export function normalizedStudyScale(
  evaluation: StudyEvaluation,
  pane: PaneRect,
  visible: VisibleRange,
  series: PreparedSeries,
): PriceScale {
  const scale = new PriceScale();
  scale.setBounds(pane.top, pane.height);
  const values: number[] = [];
  for (let index = visible.from; index <= visible.to; index += 1) {
    const sourceIndex = series.studyIndexAt(index);
    for (const plot of evaluation.result.plots ? Object.values(evaluation.result.plots) : []) {
      const value = plot.values[sourceIndex];
      if (value != null && Number.isFinite(value)) values.push(value);
    }
  }
  if (evaluation.result.profile?.bins.length) {
    for (const bin of evaluation.result.profile.bins) values.push(bin.price);
  }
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
  color: string,
): void {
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
  ctx.save();
  ctx.fillStyle = state.theme.seriesSoft;
  for (const bin of profile.bins) {
    const y = scale.toY(bin.price);
    const barWidth = (bin.volume / max) * width;
    ctx.fillRect(state.layout.plotRight - barWidth, y - 1.5, barWidth, 3);
  }
  if (profile.pointOfControl != null) {
    const y = scale.toY(profile.pointOfControl);
    ctx.strokeStyle = state.theme.accent;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(state.layout.plotRight - width - 8, y);
    ctx.lineTo(state.layout.plotRight, y);
    ctx.stroke();
  }
  ctx.restore();
}

function plotValues(
  state: StudyPaintState,
  evaluation: StudyEvaluation,
  plotId: string,
): (number | null)[] {
  const values: (number | null)[] = [];
  for (let index = state.visible.from; index <= state.visible.to; index += 1) {
    values.push(valueAt(evaluation, plotId, index, state.series));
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
    fillBetween(ctx, state, evaluation, from, to, yFor, resolveStudyColor(theme, fromStyle?.fillColor ?? fill.color));
    ctx.restore();
  }

  if (evaluation.result.profile) drawProfile(ctx, state, evaluation, pane, scale);

  for (const plot of evaluation.definition.plots) {
    const style = config.plots[plot.id];
    if (style?.visible === false) continue;
    const type = style?.type ?? normalizeStudyPlotType(plot.type);
    const color = resolveStudyColor(theme, style?.color ?? plot.color);
    const values = plotValues(state, evaluation, plot.id);
    if (type === "columns" || type === "histogram") {
      const widthScale = (style?.width ?? 1) / Math.max(0.5, plot.width ?? 1);
      const width = plot.slotWidth
        ? gappedBarSlotWidth(state.timeScale.barSpacing, plot.slotGap ?? 0)
        : barSlotWidth(state.timeScale.barSpacing, widthScale);
      const colorByDirection =
        plot.colorByDirection === true &&
        evaluation.instance.inputs.colorByDirection !== false &&
        evaluation.instance.plots?.[plot.id]?.color === undefined;
      for (let offset = 0; offset < values.length; offset += 1) {
        const value = values[offset];
        if (value == null) continue;
        const displayIndex = state.visible.from + offset;
        const bar = state.series.bars[displayIndex];
        const x = state.timeScale.xForIndex(displayIndex);
        const y = yFor(value);
        ctx.fillStyle = colorByDirection && bar
          ? bar.c >= bar.o ? theme.upSoft : theme.downSoft
          : color;
        ctx.globalAlpha = clamp(style?.opacity ?? 1, 0, 1) * (type === "histogram" ? 0.7 : 0.85);
        ctx.fillRect(x - width / 2, Math.min(y, base), width, Math.abs(base - y));
      }
      ctx.globalAlpha = 1;
      continue;
    }

    const xFor = (offset: number): number => state.timeScale.xForIndex(state.visible.from + offset);
    if (type === "area" || type === "area-breaks") {
      const segments = studyAreaSegments(values, type);
      ctx.fillStyle = resolveStudyColor(theme, style?.fillColor ?? "seriesSoft");
      ctx.globalAlpha = clamp(style?.fillOpacity ?? 0.7, 0, 1);
      for (const segment of segments) {
        const first = segment[0];
        const last = segment[segment.length - 1];
        if (!first || !last) continue;
        ctx.beginPath();
        ctx.moveTo(xFor(first.index), pane.bottom);
        for (const point of segment) ctx.lineTo(xFor(point.index), yFor(point.value));
        ctx.lineTo(xFor(last.index), pane.bottom);
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    const segments = studyPlotPath(values, type, xFor, yFor);
    if (segments.length) {
      ctx.beginPath();
      for (const segment of segments) tracePath(ctx, segment);
      ctx.strokeStyle = color;
      ctx.lineWidth = style?.width ?? 1.5;
      ctx.setLineDash(style?.dash === "dashed" ? [6, 4] : style?.dash === "dotted" ? [2, 3] : []);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    drawGlyphs(ctx, studyPlotGlyphs(values, type, xFor, yFor), color, style?.width ?? 1.5);
  }

  if (evaluation.result.levels) {
    for (const level of evaluation.result.levels) {
      const y = scale.toY(level.value);
      if (y < pane.top || y > pane.bottom) continue;
      ctx.save();
      ctx.strokeStyle = resolveStudyColor(theme, level.color ?? "muted");
      ctx.setLineDash(level.dashed === false ? [] : [4, 4]);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(state.layout.plotRight, y);
      ctx.stroke();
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
      if (style?.visible === false) continue;
      let value: number | null = null;
      for (let index = visible.to; index >= visible.from; index -= 1) {
        const sourceIndex = series.studyIndexAt(index);
        const candidate = evaluation.result.plots[plot.id]?.values[sourceIndex];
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
        text: formatStudyValue(value, config.scale, config.precision),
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
      const value = evaluation.result.plots[plot.id]?.values[sourceIndex];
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
  const mainPane = state.layout.panes?.find((pane) => pane.main && pane.visible) ?? null;
  for (const evaluation of state.studyEvaluations) {
    if (evaluation.error) continue;
    const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
    if (!config.visible || config.band) continue;
    const pane = paneFor(state.layout, evaluation);
    if (!pane || pane.visible === false) continue;
    let scale: PriceScale;
    if (evaluation.instance.scaleId === null) {
      scale = normalizedStudyScale(evaluation, pane, state.visible, state.series);
    } else if (evaluation.instance.scaleId) {
      scale = state.paneScales?.get(evaluation.instance.scaleId) ?? createStudyScale(evaluation, pane, state.visible, state.series);
    } else if (pane === mainPane) {
      scale = state.priceScale;
    } else {
      scale = createStudyScale(evaluation, pane, state.visible, state.series);
    }
    drawStudy(ctx, state, evaluation, pane, scale);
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
