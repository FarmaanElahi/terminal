/** Declarative study painters. Renderer-agnostic; receives screen/value scales. */

import { clamp } from "../core/utils.js";
import { resolveStudyColor } from "../core/study-definitions.js";
import { barSlotWidth, fullBarSlotWidth } from "./bar-width.js";
import { PriceScale } from "../core/scale.js";
import type { PreparedSeries } from "../core/chart-types.js";
import type { StudyEvaluation, StudyPlotSchema } from "../core/study-types.js";
import { effectiveStudyConfig } from "../core/study-types.js";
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

function paneFor(layout: ChartLayout, evaluation: StudyEvaluation): StudyPaneRect | null {
  return layout.studyPanes.find((pane) => pane.id === evaluation.instance.id) ?? null;
}

function pathFor(
  ctx: CanvasRenderingContext2D,
  state: StudyPaintState,
  evaluation: StudyEvaluation,
  plot: StudyPlotSchema,
  yFor: (value: number) => number,
): void {
  let started = false;
  const useStep = plot.type === "steps";
  let previousY: number | null = null;
  for (let index = state.visible.from; index <= state.visible.to; index += 1) {
    const value = valueAt(evaluation, plot.id, index, state.series);
    if (value == null) {
      started = false;
      previousY = null;
      continue;
    }
    const x = state.timeScale.xForIndex(index);
    const y = yFor(value);
    if (!started) {
      ctx.moveTo(x, y);
      started = true;
    } else if (useStep && previousY != null) {
      ctx.lineTo(x, previousY);
      ctx.lineTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
    previousY = y;
  }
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
  ctx.rect(0, pane.top, state.layout.plotRight, pane.height);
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
    const color = resolveStudyColor(theme, style?.color ?? plot.color);
    if (plot.type === "columns" || plot.type === "histogram") {
      const widthScale = (style?.width ?? 1) / Math.max(0.5, plot.width ?? 1);
      const width = plot.slotWidth
        ? fullBarSlotWidth(state.timeScale.barSpacing)
        : barSlotWidth(state.timeScale.barSpacing, widthScale);
      const colorByDirection =
        plot.colorByDirection === true &&
        evaluation.instance.inputs.colorByDirection !== false &&
        evaluation.instance.plots?.[plot.id]?.color === undefined;
      for (let index = state.visible.from; index <= state.visible.to; index += 1) {
        const value = valueAt(evaluation, plot.id, index, state.series);
        if (value == null) continue;
        const bar = state.series.bars[index];
        const x = state.timeScale.xForIndex(index);
        const y = yFor(value);
        ctx.fillStyle = colorByDirection && bar
          ? bar.c >= bar.o ? theme.upSoft : theme.downSoft
          : color;
        ctx.globalAlpha = clamp(style?.opacity ?? 1, 0, 1) * (plot.type === "histogram" ? 0.7 : 0.85);
        ctx.fillRect(x - width / 2, Math.min(y, base), width, Math.abs(base - y));
      }
      ctx.globalAlpha = 1;
      continue;
    }
    if (plot.type === "area") {
      ctx.beginPath();
      let started = false;
      for (let index = state.visible.from; index <= state.visible.to; index += 1) {
        const value = valueAt(evaluation, plot.id, index, state.series);
        if (value == null) continue;
        const x = state.timeScale.xForIndex(index);
        if (!started) {
          ctx.moveTo(x, pane.bottom);
          ctx.lineTo(x, yFor(value));
          started = true;
        } else {
          ctx.lineTo(x, yFor(value));
        }
      }
      if (started) {
        ctx.lineTo(state.timeScale.xForIndex(state.visible.to), pane.bottom);
        ctx.closePath();
        ctx.fillStyle = resolveStudyColor(theme, "seriesSoft");
        ctx.fill();
      }
    }
    ctx.beginPath();
    pathFor(ctx, state, evaluation, plot, yFor);
    ctx.strokeStyle = color;
    ctx.lineWidth = style?.width ?? 1.5;
    ctx.setLineDash(style?.dash === "dashed" ? [6, 4] : style?.dash === "dotted" ? [2, 3] : []);
    ctx.stroke();
    ctx.setLineDash([]);
    if (plot.type === "markers") {
      // Markers are handled as points, not a continuous path.
      for (let index = state.visible.from; index <= state.visible.to; index += 1) {
        const value = valueAt(evaluation, plot.id, index, state.series);
        if (value == null) continue;
        const x = state.timeScale.xForIndex(index);
        const y = yFor(value);
        ctx.beginPath();
        ctx.arc(x, y, 2.5, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
      }
    }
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

  if (pane !== state.layout.main) {
    ctx.save();
    ctx.font = "10px sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    for (const tick of scale.ticks(3)) {
      if (tick.y < pane.top + 4 || tick.y > pane.bottom - 4) continue;
      ctx.fillStyle = theme.muted;
      ctx.fillText(tick.label, state.layout.plotRight + 8, tick.y);
    }
    ctx.restore();
  }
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
  ctx.rect(0, state.layout.main.top, state.layout.plotRight, state.layout.main.height);
  ctx.clip();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  let drew = false;

  for (const plot of plots) {
    const style = config.plots[plot.id];
    const baseColor = resolveStudyColor(state.theme, style?.color ?? plot.color);
    const colorByDirection =
      plot.colorByDirection === true &&
      evaluation.instance.inputs.colorByDirection !== false &&
      evaluation.instance.plots?.[plot.id]?.color === undefined;
    const opacity = clamp(style?.opacity ?? 1, 0, 1);
    if (plot.type === "columns" || plot.type === "histogram") {
      const widthScale = (style?.width ?? 1) / Math.max(0.5, plot.width ?? 1);
      const width = plot.slotWidth
        ? fullBarSlotWidth(state.timeScale.barSpacing)
        : barSlotWidth(state.timeScale.barSpacing, widthScale);
      ctx.globalAlpha = opacity;
      for (let index = state.visible.from; index <= state.visible.to; index += 1) {
        const value = valueAt(evaluation, plot.id, index, state.series);
        if (value == null) continue;
        const bar = state.series.bars[index];
        const x = state.timeScale.xForIndex(index);
        const height = (Math.max(0, value) / max) * (band.height - 2);
        ctx.fillStyle = colorByDirection && bar
          ? bar.c >= bar.o ? state.theme.volumeUp ?? state.theme.upSoft : state.theme.volumeDown ?? state.theme.downSoft
          : baseColor;
        ctx.fillRect(x - width / 2, band.bottom - height, width, height);
      }
      drew = true;
      continue;
    }

    ctx.globalAlpha = opacity;
    ctx.beginPath();
    let started = false;
    for (let index = state.visible.from; index <= state.visible.to; index += 1) {
      const value = valueAt(evaluation, plot.id, index, state.series);
      if (value == null) {
        started = false;
        continue;
      }
      const x = state.timeScale.xForIndex(index);
      const y = band.bottom - (Math.max(0, value) / max) * (band.height - 2);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.strokeStyle = baseColor;
    ctx.lineWidth = style?.width ?? 1.5;
    ctx.setLineDash(style?.dash === "dashed" ? [6, 4] : style?.dash === "dotted" ? [2, 3] : []);
    ctx.stroke();
    ctx.setLineDash([]);
    drew = true;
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
    if (config.pane === "separate" && pane) {
      const scale = createStudyScale(evaluation, pane, state.visible, state.series);
      drawStudy(ctx, state, evaluation, pane, scale);
    } else {
      drawStudy(ctx, state, evaluation, state.layout.main, state.priceScale);
    }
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
