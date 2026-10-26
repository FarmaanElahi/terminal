import type { CandleSeriesOutput, MarkerOutput, StudyOutput, ValueSeriesOutput } from "../types.js";
import { resolveStudyFormatting, type StudyFormatting } from "./format.js";
import { resolveStudyPlacement, type StudyHostPlacement } from "./placement.js";
import type { StudyTimeline } from "./timeline.js";

export interface StudyLegendEntry {
  elementId: string;
  family: "value" | "candle" | "marker";
  title: string;
  color: string;
  value: string;
  rawValue: number | null;
  visible: boolean;
  paneId: string;
  scaleId: string | null;
  format?: string;
  precision?: number;
}

export interface StudyLegendBlock {
  instanceId: string;
  title: string;
  shortTitle: string;
  visible: boolean;
  entries: StudyLegendEntry[];
}

export interface StudyLegendOptions {
  placement: StudyHostPlacement;
  timeline: StudyTimeline;
  formatting?: StudyFormatting;
}

export function buildStudyLegend(
  output: StudyOutput,
  options: StudyLegendOptions,
): StudyLegendBlock {
  const placement = resolveStudyPlacement(output, options.placement);
  const lastBarTime = options.timeline.chartLastBarTime;
  const entries: StudyLegendEntry[] = [];

  for (const series of output.series) {
    const entry = series.family === "value"
      ? valueLegendEntry(output, series, lastBarTime, placement.elements.get(series.id), options)
      : candleLegendEntry(output, series, lastBarTime, placement.elements.get(series.id), options);
    if (entry !== null) {
      entries.push(entry);
    }
  }

  for (const marker of output.markers) {
    const resolved = placement.elements.get(marker.id);
    if (resolved === undefined || !legendVisible(marker)) {
      continue;
    }
    const point = lastPointAtOrBefore(marker.points, lastBarTime);
    const rawPrice = point?.price !== undefined && Number.isFinite(point.price) ? point.price : null;
    const fallbackText = point?.text !== undefined && point.text.length > 0 ? point.text : "•";
    const resolvedFormatting = resolveStudyFormatting(
      options.formatting,
      marker.id,
      marker.format ?? output.meta.format,
      marker.precision ?? output.meta.precision,
    );
    entries.push({
      elementId: marker.id,
      family: "marker",
      title: marker.legendLabel ?? marker.title,
      color: point?.color ?? marker.style.color,
      value: rawPrice === null
        ? fallbackText
        : resolvedFormatting.formatValue(
          rawPrice,
          resolvedFormatting.format,
          resolvedFormatting.precision,
        ),
      rawValue: rawPrice,
      visible: true,
      paneId: resolved.paneId,
      scaleId: resolved.scaleId,
      ...(resolvedFormatting.format !== undefined ? { format: resolvedFormatting.format } : {}),
      ...(resolvedFormatting.precision !== undefined ? { precision: resolvedFormatting.precision } : {}),
    });
  }

  return {
    instanceId: output.instanceId,
    title: output.meta.title,
    shortTitle: output.meta.shortTitle ?? output.meta.title,
    visible: output.meta.legend !== false,
    entries,
  };
}

function valueLegendEntry(
  output: StudyOutput,
  series: ValueSeriesOutput,
  lastBarTime: number | null,
  placement: { paneId: string; scaleId: string | null } | undefined,
  options: StudyLegendOptions,
): StudyLegendEntry | null {
  if (placement === undefined || !legendVisible(series)) {
    return null;
  }
  const point = lastPointAtOrBefore(series.points, lastBarTime);
  const rawValue = point?.value !== undefined && point.value !== null && Number.isFinite(point.value)
    ? point.value
    : null;
  const resolvedFormatting = resolveStudyFormatting(
    options.formatting,
    series.id,
    series.format ?? output.meta.format,
    series.precision ?? output.meta.precision,
  );
  return {
    elementId: series.id,
    family: "value",
    title: series.legendLabel ?? series.title,
    color: point?.color ?? series.style.color,
    value: resolvedFormatting.formatValue(
      rawValue,
      resolvedFormatting.format,
      resolvedFormatting.precision,
    ),
    rawValue,
    visible: true,
    paneId: placement.paneId,
    scaleId: placement.scaleId,
    ...(resolvedFormatting.format !== undefined ? { format: resolvedFormatting.format } : {}),
    ...(resolvedFormatting.precision !== undefined ? { precision: resolvedFormatting.precision } : {}),
  };
}

function candleLegendEntry(
  output: StudyOutput,
  series: CandleSeriesOutput,
  lastBarTime: number | null,
  placement: { paneId: string; scaleId: string | null } | undefined,
  options: StudyLegendOptions,
): StudyLegendEntry | null {
  if (placement === undefined || !legendVisible(series)) {
    return null;
  }
  const point = lastPointAtOrBefore(series.points, lastBarTime);
  const rawValue = point !== null && Number.isFinite(point.close) ? point.close : null;
  const resolvedFormatting = resolveStudyFormatting(
    options.formatting,
    series.id,
    series.format ?? output.meta.format,
    series.precision ?? output.meta.precision,
  );
  const directionColor = point === null ? series.style.up : point.close >= point.open ? series.style.up : series.style.down;
  return {
    elementId: series.id,
    family: "candle",
    title: series.legendLabel ?? series.title,
    color: point?.color ?? directionColor,
    value: resolvedFormatting.formatValue(
      rawValue,
      resolvedFormatting.format,
      resolvedFormatting.precision,
    ),
    rawValue,
    visible: true,
    paneId: placement.paneId,
    scaleId: placement.scaleId,
    ...(resolvedFormatting.format !== undefined ? { format: resolvedFormatting.format } : {}),
    ...(resolvedFormatting.precision !== undefined ? { precision: resolvedFormatting.precision } : {}),
  };
}

function legendVisible(element: { legend?: boolean; display?: { legend?: boolean } }): boolean {
  if (element.legend !== undefined) {
    return element.legend;
  }
  return element.display?.legend !== false;
}

function lastPointAtOrBefore<T extends { time: number }>(
  points: readonly T[],
  lastBarTime: number | null,
): T | null {
  if (lastBarTime === null) {
    return null;
  }
  let match: T | null = null;
  for (const point of points) {
    if (point.time > lastBarTime) {
      break;
    }
    match = point;
  }
  return match;
}
