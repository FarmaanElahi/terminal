import type { CandleSeriesOutput, MarkerOutput, StudyOutput, ValueSeriesOutput } from "../types.js";
import { resolveStudyFormatting, type StudyFormatting } from "./format.js";
import { resolveStudyPlacement, type StudyHostPlacement } from "./placement.js";
import type { StudyTimeline } from "./timeline.js";

export type StudyDataWindowFamily = "value" | "candle" | "marker";

export interface StudyDataWindowCell {
  key: "value" | "open" | "high" | "low" | "close" | "marker";
  label: string;
  value: string;
  rawValue: number | null;
}

export interface StudyDataWindowRow {
  elementId: string;
  family: StudyDataWindowFamily;
  title: string;
  paneId: string;
  scaleId: string | null;
  /** Compact value: the value, candle close, or marker text/value. */
  value: string;
  rawValue: number | null;
  cells: StudyDataWindowCell[];
}

export interface StudyDataWindow {
  barTime: number;
  rows: StudyDataWindowRow[];
}

export interface StudyDataWindowOptions {
  placement: StudyHostPlacement;
  timeline: StudyTimeline;
  barTime: number;
  formatting?: StudyFormatting;
}

export function buildStudyDataWindow(
  output: StudyOutput,
  options: StudyDataWindowOptions,
): StudyDataWindow {
  const placement = resolveStudyPlacement(output, options.placement);
  const barIndex = options.timeline.indexAt(options.barTime);
  const barTime = barIndex === null ? null : options.timeline.timeAt(barIndex);
  if (barTime === null) {
    return { barTime: options.barTime, rows: [] };
  }

  const rows: StudyDataWindowRow[] = [];
  for (const series of output.series) {
    const resolved = placement.elements.get(series.id);
    if (resolved === undefined || !dataWindowVisible(series)) {
      continue;
    }
    if (series.family === "value") {
      rows.push(valueRow(output, series, barTime, resolved, options.formatting));
    } else {
      rows.push(candleRow(output, series, barTime, resolved, options.formatting));
    }
  }

  for (const marker of output.markers) {
    const resolved = placement.elements.get(marker.id);
    if (resolved === undefined || !dataWindowVisible(marker)) {
      continue;
    }
    rows.push(markerRow(output, marker, barTime, resolved, options.formatting));
  }

  return { barTime, rows };
}

function valueRow(
  output: StudyOutput,
  series: ValueSeriesOutput,
  barTime: number,
  resolved: { paneId: string; scaleId: string | null },
  formatting: StudyFormatting | undefined,
): StudyDataWindowRow {
  const point = series.points.find((entry) => entry.time === barTime);
  const rawValue = point?.value !== undefined && point.value !== null && Number.isFinite(point.value)
    ? point.value
    : null;
  const resolvedFormatting = resolveStudyFormatting(
    formatting,
    series.id,
    series.format ?? output.meta.format,
    series.precision ?? output.meta.precision,
  );
  const value = resolvedFormatting.formatValue(
    rawValue,
    resolvedFormatting.format,
    resolvedFormatting.precision,
  );
  return {
    elementId: series.id,
    family: "value",
    title: series.title,
    paneId: resolved.paneId,
    scaleId: resolved.scaleId,
    value,
    rawValue,
    cells: [{
      key: "value",
      label: series.title,
      value,
      rawValue,
    }],
  };
}

function candleRow(
  output: StudyOutput,
  series: CandleSeriesOutput,
  barTime: number,
  resolved: { paneId: string; scaleId: string | null },
  formatting: StudyFormatting | undefined,
): StudyDataWindowRow {
  const point = series.points.find((entry) => entry.time === barTime);
  const resolvedFormatting = resolveStudyFormatting(
    formatting,
    series.id,
    series.format ?? output.meta.format,
    series.precision ?? output.meta.precision,
  );
  const cell = (
    key: "open" | "high" | "low" | "close",
    label: string,
    rawValue: number | undefined,
  ): StudyDataWindowCell => ({
    key,
    label,
    value: resolvedFormatting.formatValue(
      rawValue ?? null,
      resolvedFormatting.format,
      resolvedFormatting.precision,
    ),
    rawValue: rawValue !== undefined && Number.isFinite(rawValue) ? rawValue : null,
  });
  const close = point?.close !== undefined && Number.isFinite(point.close) ? point.close : null;
  const value = resolvedFormatting.formatValue(
    close,
    resolvedFormatting.format,
    resolvedFormatting.precision,
  );

  return {
    elementId: series.id,
    family: "candle",
    title: series.title,
    paneId: resolved.paneId,
    scaleId: resolved.scaleId,
    value,
    rawValue: close,
    cells: [
      cell("open", "Open", point?.open),
      cell("high", "High", point?.high),
      cell("low", "Low", point?.low),
      cell("close", "Close", point?.close),
    ],
  };
}

function markerRow(
  output: StudyOutput,
  marker: MarkerOutput,
  barTime: number,
  resolved: { paneId: string; scaleId: string | null },
  formatting: StudyFormatting | undefined,
): StudyDataWindowRow {
  const point = marker.points.find((entry) => entry.time === barTime);
  const rawValue = point?.price !== undefined && Number.isFinite(point.price) ? point.price : null;
  const resolvedFormatting = resolveStudyFormatting(
    formatting,
    marker.id,
    marker.format ?? output.meta.format,
    marker.precision ?? output.meta.precision,
  );
  const text = point?.text !== undefined && point.text.length > 0 ? point.text : null;
  const value = text ?? resolvedFormatting.formatValue(
    rawValue,
    resolvedFormatting.format,
    resolvedFormatting.precision,
  );
  return {
    elementId: marker.id,
    family: "marker",
    title: marker.title,
    paneId: resolved.paneId,
    scaleId: resolved.scaleId,
    value,
    rawValue,
    cells: [{
      key: "marker",
      label: marker.title,
      value,
      rawValue,
    }],
  };
}

function dataWindowVisible(element: { display?: { dataWindow?: boolean } }): boolean {
  return element.display?.dataWindow !== false;
}
