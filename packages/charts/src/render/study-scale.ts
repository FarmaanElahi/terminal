/** Single source of truth for study scale contributions and pane ownership. */

import type { PreparedSeries } from "../core/chart-types.js";
import type { PriceScale } from "../core/scale.js";
import type { StudyEvaluation, StudyScale } from "../core/study-types.js";
import { effectiveStudyConfig, studyPlotContributesToScale } from "../core/study-types.js";
import type { ChartLayout, PaneRect, VisibleRange } from "../core/types.js";

export function studyPaneFor(
  layout: ChartLayout,
  evaluation: StudyEvaluation,
): (PaneRect & { visible?: boolean }) | null {
  const paneId = evaluation.instance.paneId;
  if (paneId) {
    const pane = layout.panes?.find((item) => item.id === paneId);
    if (pane) return pane;
  }
  return layout.studyPanes.find((pane) => pane.id === evaluation.instance.id) ?? null;
}

export interface StudyScaleSampleOptions {
  /** Include profile POC/bin prices for profile-only studies. */
  includeProfile?: boolean;
  /** Include static levels and bands. */
  includeStatic?: boolean;
}

/** Numeric values that belong on a study's price/percent/volume axis. */
export function collectStudyScaleValues(
  evaluation: StudyEvaluation,
  visible: VisibleRange,
  series: PreparedSeries,
  options: StudyScaleSampleOptions = {},
): number[] {
  const values: number[] = [];
  const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
  if (options.includeProfile !== false && evaluation.result.profile?.bins.length) {
    for (const bin of evaluation.result.profile.bins) {
      if (Number.isFinite(bin.price)) values.push(bin.price);
    }
  }
  for (let index = visible.from; index <= visible.to; index += 1) {
    const studyIndex = series.studyIndexAt(index);
    for (const schema of evaluation.definition.plots) {
      if (config.plots[schema.id]?.visible === false || !studyPlotContributesToScale(schema)) continue;
      const plot = evaluation.result.plots[schema.id];
      for (const seriesValues of [plot?.values, plot?.open, plot?.high, plot?.low, plot?.close]) {
        const value = seriesValues?.[studyIndex];
        if (value != null && Number.isFinite(value)) values.push(value);
      }
    }
  }
  if (options.includeStatic !== false) {
    for (const level of evaluation.result.levels ?? []) {
      if (Number.isFinite(level.value)) values.push(level.value);
    }
    for (const band of evaluation.result.bands ?? []) {
      if (Number.isFinite(band.upper)) values.push(band.upper);
      if (Number.isFinite(band.lower)) values.push(band.lower);
    }
  }
  return values;
}

export function applyStudyScaleRange(scale: PriceScale, mode: StudyScale, values: readonly number[]): void {
  if (mode === "bounded") {
    scale.setPriceRange(0, 100, 0.04);
    return;
  }
  if (mode === "volume") {
    scale.setPriceRange(0, Math.max(1, ...values), 0.04);
    scale.labelMode = "volume";
    return;
  }
  if (mode === "percent") scale.labelMode = "percent";
  if (!values.length) {
    scale.setPriceRange(0, 1, 0.04);
    return;
  }
  scale.setPriceRange(Math.min(...values), Math.max(...values), mode === "price" ? 0.08 : 0.06);
}
