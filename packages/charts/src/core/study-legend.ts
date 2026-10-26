/** Pure legend rows for generic studies. Shared by the engine payload and the shell. */

import { resolveStudyColor } from "./study-definitions.js";
import type { NormalizedStudyPlotType, StudyEvaluation } from "./study-types.js";
import { effectiveStudyConfig, formatStudyValue } from "./study-types.js";
import type { ChartTheme } from "./types.js";
import type { StudyOutput, ValueSeriesOutput, CandleSeriesOutput, MarkerOutput } from "./study-model/types.js";

export interface StudyLegendPlot {
  id: string;
  title: string;
  type: NormalizedStudyPlotType;
  value: string;
  color: string;
  visible: boolean;
}

export interface StudyLegendRow {
  id: string;
  type: string;
  /** Distinct label for duplicate instances of the same study type. */
  label: string;
  color: string;
  /** Primary visible value (first plot, or profile POC). */
  value: string;
  visible: boolean;
  /** Authoritative pane ownership for per-pane legend placement. */
  paneId: string | null;
  /** True when this row is the private main-pane volume band. */
  band: boolean;
  pane: "main" | "separate";
  scale: string;
  /** Compact input summary for titles/legend, e.g. "20, close". */
  inputsLabel?: string;
  precision: number | null;
  labelsOnPriceScale: boolean;
  valuesInStatusLine: boolean;
  inputsInStatusLine: boolean;
  plots: StudyLegendPlot[];
  error?: string;
  warning?: string;
}

/**
 * Build generic legend rows for a source/display index. Hidden studies stay in
 * the list so the shell can show their state; duplicate types are distinguished
 * by their first numeric input, then by an ordinal when those also match.
 */
export function studyLegendRows(
  evaluations: readonly StudyEvaluation[],
  theme: ChartTheme,
  index: number,
  barTimes?: readonly number[],
): StudyLegendRow[] {
  const counts = new Map<string, number>();
  for (const evaluation of evaluations) {
    counts.set(evaluation.instance.type, (counts.get(evaluation.instance.type) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  const usedLabels = new Map<string, Set<string>>();
  return evaluations.flatMap((evaluation) => {
    const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
    const ordinal = (seen.get(evaluation.instance.type) ?? 0) + 1;
    seen.set(evaluation.instance.type, ordinal);
    const duplicate = (counts.get(evaluation.instance.type) ?? 0) > 1;
    const numericInput = evaluation.definition.inputs.find((input) => input.type === "number");
    const numericValue = numericInput
      ? evaluation.instance.inputs[numericInput.id] ?? numericInput.default
      : null;
    const compareSymbol = evaluation.instance.type === "compare"
      ? String(evaluation.instance.inputs.symbol ?? "").trim()
      : "";
    const baseLabel = compareSymbol
      ? compareSymbol
      : duplicate
        ? numericValue != null
          ? `${evaluation.definition.shortName} ${numericValue}`
          : `${evaluation.definition.shortName} ${ordinal}`
        : evaluation.definition.shortName;
    const used = usedLabels.get(evaluation.instance.type) ?? new Set<string>();
    usedLabels.set(evaluation.instance.type, used);
    const label = used.has(baseLabel) ? `${baseLabel} (${ordinal})` : baseLabel;
    used.add(label);
    if (evaluation.output) {
      return [outputLegendRow(evaluation, evaluation.output, config, theme, index, barTimes, label)];
    }
    if (evaluation.error) {
      return [errorLegendRow(evaluation, config, theme, label)];
    }
    return [];
  });
}

function errorLegendRow(
  evaluation: StudyEvaluation,
  config: ReturnType<typeof effectiveStudyConfig>,
  theme: ChartTheme,
  label: string,
): StudyLegendRow {
  const plots: StudyLegendPlot[] = evaluation.definition.plots.map((plot) => ({
    id: plot.id,
    title: plot.title,
    type: (config.plots[plot.id]?.type ?? plot.type) as NormalizedStudyPlotType,
    value: "—",
    color: resolveStudyColor(theme, config.plots[plot.id]?.color ?? plot.color),
    visible: config.plots[plot.id]?.visible !== false,
  }));
  return {
    id: evaluation.instance.id,
    type: evaluation.instance.type,
    label,
    color: theme.muted,
    value: "—",
    visible: config.visible,
    paneId: evaluation.instance.paneId ?? null,
    band: config.band,
    pane: config.pane,
    scale: config.scale,
    precision: config.precision,
    labelsOnPriceScale: config.labelsOnPriceScale,
    valuesInStatusLine: config.valuesInStatusLine,
    inputsInStatusLine: config.inputsInStatusLine,
    plots,
    ...(evaluation.error ? { error: evaluation.error.message } : {}),
    ...(evaluation.warning ? { warning: evaluation.warning.message } : {}),
  };
}

function outputLegendRow(
  evaluation: StudyEvaluation,
  output: StudyOutput,
  config: ReturnType<typeof effectiveStudyConfig>,
  theme: ChartTheme,
  index: number,
  barTimes: readonly number[] | undefined,
  label: string,
): StudyLegendRow {
  const definition = evaluation.definition;
  const time = barTimes?.[index]
    ?? output.barSpace.startTime + Math.max(0, index - output.barSpace.startIndex) * output.barSpace.intervalMs;
  const plots: StudyLegendPlot[] = definition.plots.map((plot) => {
    const style = config.plots[plot.id];
    const element = findOutputElement(output, plot.id);
    const raw = element === null ? null : rawValueAt(output, element, time);
    const color = element === null
      ? resolveStudyColor(theme, style?.color ?? plot.color)
      : resolveStudyColor(theme, elementColor(element, style?.color ?? plot.color));
    return {
      id: plot.id,
      title: plot.title,
      type: (style?.type ?? renderType(element, plot.type)) as NormalizedStudyPlotType,
      value: formatStudyValue(
        raw,
        plot.format === "volume" ? "volume" : plot.format === "percent" ? "percent" : config.scale,
        plot.precision ?? config.precision,
      ),
      color,
      visible: style?.visible !== false && element !== null,
    };
  });
  const primary = plots.find((plot) => plot.visible) ?? plots[0];
  const profile = output.profiles[0];
  const profileValue = profile?.pointOfControl != null ? `POC ${profile.pointOfControl.toFixed(2)}` : null;
  const inputsLabel = config.inputsInStatusLine
    ? definition.inputs
        .map((input) => {
          const value = evaluation.instance.inputs[input.id] ?? input.default;
          if (value == null || value === "") return null;
          if (input.type === "color") return null;
          if (input.type === "boolean") return value ? input.label : null;
          return String(value);
        })
        .filter((value): value is string => value !== null)
        .slice(0, 4)
        .join(", ")
    : "";
  return {
    id: evaluation.instance.id,
    type: evaluation.instance.type,
    label,
    color: primary?.color ?? theme.muted,
    value: primary?.value ?? profileValue ?? "—",
    visible: config.visible,
    paneId: evaluation.instance.paneId ?? null,
    band: config.band,
    pane: config.pane,
    scale: config.scale,
    precision: config.precision,
    labelsOnPriceScale: config.labelsOnPriceScale,
    valuesInStatusLine: config.valuesInStatusLine,
    inputsInStatusLine: config.inputsInStatusLine,
    ...(inputsLabel ? { inputsLabel } : {}),
    plots,
    ...(evaluation.error ? { error: evaluation.error.message } : {}),
    ...(evaluation.warning ? { warning: evaluation.warning.message } : {}),
  };
}

function findOutputElement(
  output: StudyOutput,
  key: string,
): ValueSeriesOutput | CandleSeriesOutput | MarkerOutput | null {
  return output.series.find((series) => series.key === key)
    ?? output.markers.find((marker) => marker.key === key)
    ?? output.series.find((series) => series.title === key)
    ?? output.markers.find((marker) => marker.title === key)
    ?? null;
}

function rawValueAt(
  output: StudyOutput,
  element: ValueSeriesOutput | CandleSeriesOutput | MarkerOutput,
  time: number,
): number | null {
  if (element.family === "candle") {
    const point = lastAtOrBefore(element.points, time);
    return point !== null && Number.isFinite(point.close) ? point.close : null;
  }
  if (element.family === "marker") {
    const point = lastAtOrBefore(element.points, time);
    return point?.price !== undefined && Number.isFinite(point.price) ? point.price : null;
  }
  const point = lastAtOrBefore(element.points, time);
  return point?.value !== undefined && point.value !== null && Number.isFinite(point.value)
    ? point.value
    : null;
}

function elementColor(element: ValueSeriesOutput | CandleSeriesOutput | MarkerOutput, fallback: string): string {
  if (element.family === "marker") return element.style.color;
  if (element.family === "value") return element.style.color;
  return element.style.up ?? fallback;
}

function renderType(
  element: ValueSeriesOutput | CandleSeriesOutput | MarkerOutput | null,
  fallback: string,
): string {
  if (element?.family === "candle") return element.render === "ohlcBar" ? "ohlc" : "candle";
  if (element?.family === "marker") return "marker";
  if (element?.family === "value") return element.render;
  return fallback;
}

function lastAtOrBefore<T extends { time: number }>(points: readonly T[], time: number): T | null {
  let match: T | null = null;
  for (const point of points) {
    if (point.time > time) break;
    match = point;
  }
  return match;
}

