import type { Bar } from "../../../core/types.js";
import type { SeriesSpec } from "../../../core/indicator/model/series.js";
import { seriesShownOn } from "../../../core/indicator/model/series.js";
import type { NativeIndicatorScene } from "./projection.js";

export interface AxisValueLabel {
  id: string;
  value: number;
  color: string;
  title?: string;
}

/** Latest close, if the chart has a bar. */
export function lastBarValue(bars: readonly Bar[]): number | null {
  const bar = bars[bars.length - 1];
  return bar && Number.isFinite(bar.c) ? bar.c : null;
}

/**
 * Latest finite value for a series. Markers have no value label; a series can
 * opt out with `showLastValue: false` or off the price-scale surface.
 */
export function seriesLastValue(series: SeriesSpec): number | null {
  if (series.showLastValue === false) return null;
  if (!seriesShownOn(series, "pane")) return null;
  if ("points" in series) {
    for (let index = series.points.length - 1; index >= 0; index -= 1) {
      const value = series.points[index]?.value;
      if (value != null && Number.isFinite(value)) return value;
    }
    return null;
  }
  if ("bars" in series) {
    for (let index = series.bars.length - 1; index >= 0; index -= 1) {
      const bar = series.bars[index];
      if (bar && Number.isFinite(bar.close)) return bar.close;
    }
  }
  return null;
}

/** Color for a series' value chip: the plot's own color, not a global palette. */
export function seriesLastColor(
  series: SeriesSpec,
  up: string,
  down: string,
): string {
  if ("points" in series) {
    for (let index = series.points.length - 1; index >= 0; index -= 1) {
      const point = series.points[index];
      if (point?.value == null || !Number.isFinite(point.value)) continue;
      return point.color ?? series.style.color;
    }
    return series.style.color;
  }
  if ("bars" in series) {
    for (let index = series.bars.length - 1; index >= 0; index -= 1) {
      const bar = series.bars[index];
      if (!bar) continue;
      return bar.close >= bar.open
        ? series.style?.up ?? up
        : series.style?.down ?? down;
    }
  }
  return down;
}

/** Axis chips for the latest value of every eligible series in one pane. */
export function indicatorValueLabels(
  indicators: readonly NativeIndicatorScene[],
  paneId: string,
  up: string,
  down: string,
): AxisValueLabel[] {
  const labels: AxisValueLabel[] = [];
  for (const indicator of indicators) {
    if (indicator.paneId !== paneId) continue;
    for (const series of indicator.output.series ?? []) {
      const value = seriesLastValue(series);
      if (value === null) continue;
      labels.push({
        id: `${indicator.id}:${series.id}`,
        value,
        color: seriesLastColor(series, up, down),
        ...(series.title ? { title: series.title } : {}),
      });
    }
  }
  return labels;
}
