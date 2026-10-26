import { clamp } from "../core/utils.js";
import { resolveStudyColor } from "../core/study-definitions.js";
import {
  effectiveStudyConfig,
  formatStudyValue,
  studyPlotContributesToScale,
} from "../core/study-types.js";
import type { PreparedSeries } from "../core/chart-types.js";
import type { PriceScale } from "../core/scale.js";
import type { StudyEvaluation } from "../core/study-types.js";
import type { ChartLayout, ChartTheme, VisibleRange } from "../core/types.js";

export interface StudyPriceLabel {
  studyId: string;
  plotId: string;
  title: string;
  text: string;
  color: string;
  value: number;
  y: number;
}

export interface StudyLabelReservation {
  top: number;
  bottom: number;
}

/**
 * Price-axis labels requested by indicator-level `labelsOnPriceScale`.
 * Uses the published neutral output so native and script studies share one
 * presentation path.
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
    if (evaluation.error || !evaluation.output) continue;
    const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
    if (!config.visible || !config.labelsOnPriceScale || config.pane !== "main" || config.band) continue;

    const startIndex = series.studyIndexAt(visible.from);
    const endIndex = series.studyIndexAt(visible.to);
    const startTime = series.bars[startIndex]?.t;
    const endTime = series.bars[endIndex]?.t;
    if (startTime === undefined || endTime === undefined) continue;

    for (const outputSeries of evaluation.output.series) {
      if (outputSeries.family !== "value") continue;
      const plot = evaluation.definition.plots.find((item) => item.id === outputSeries.key);
      if (!plot) continue;
      const style = config.plots[plot.id];
      if (style?.visible === false || !studyPlotContributesToScale(plot)) continue;

      let value: number | null = null;
      for (let index = outputSeries.points.length - 1; index >= 0; index -= 1) {
        const point = outputSeries.points[index]!;
        if (point.time < startTime || point.time > endTime) continue;
        if (point.value !== null && Number.isFinite(point.value)) {
          value = point.value;
          break;
        }
      }
      if (value === null) continue;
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
        color: resolveStudyColor(theme, style?.color ?? outputSeries.style.color),
        value,
        y,
      });
    }
  }
  return labels;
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
