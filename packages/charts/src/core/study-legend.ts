/** Pure legend rows for generic studies. Shared by the engine payload and the shell. */

import { resolveStudyColor } from "./study-definitions.js";
import type { NormalizedStudyPlotType, StudyEvaluation } from "./study-types.js";
import { effectiveStudyConfig, formatStudyValue } from "./study-types.js";
import type { ChartTheme } from "./types.js";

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
): StudyLegendRow[] {
  const counts = new Map<string, number>();
  for (const evaluation of evaluations) {
    counts.set(evaluation.instance.type, (counts.get(evaluation.instance.type) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  const usedLabels = new Map<string, Set<string>>();
  return evaluations.map((evaluation) => {
    const config = effectiveStudyConfig(evaluation.instance, evaluation.definition);
    const ordinal = (seen.get(evaluation.instance.type) ?? 0) + 1;
    seen.set(evaluation.instance.type, ordinal);
    const duplicate = (counts.get(evaluation.instance.type) ?? 0) > 1;
    const numericInput = evaluation.definition.inputs.find((input) => input.type === "number");
    const numericValue = numericInput
      ? evaluation.instance.inputs[numericInput.id] ?? numericInput.default
      : null;
    const baseLabel = duplicate
      ? numericValue != null
        ? `${evaluation.definition.shortName} ${numericValue}`
        : `${evaluation.definition.shortName} ${ordinal}`
      : evaluation.definition.shortName;
    const used = usedLabels.get(evaluation.instance.type) ?? new Set<string>();
    usedLabels.set(evaluation.instance.type, used);
    const label = used.has(baseLabel) ? `${baseLabel} (${ordinal})` : baseLabel;
    used.add(label);
    const profile = evaluation.result.profile;
    const valueScale = profile ? "price" : config.scale;
    const plots: StudyLegendPlot[] = evaluation.definition.plots.map((plot) => {
      const style = config.plots[plot.id];
      const raw = evaluation.result.plots[plot.id]?.values?.[index]
        ?? evaluation.result.plots[plot.id]?.close?.[index]
        ?? null;
      return {
        id: plot.id,
        title: plot.title,
        type: style?.type ?? "line",
        value: formatStudyValue(
          raw,
          plot.format === "volume" ? "volume" : plot.format === "percent" ? "percent" : valueScale,
          plot.precision ?? config.precision,
        ),
        color: resolveStudyColor(theme, style?.color ?? plot.color),
        visible: style?.visible !== false,
      };
    });
    const primary = plots.find((plot) => plot.visible) ?? plots[0];
    const profileValue = profile?.pointOfControl != null ? `POC ${profile.pointOfControl.toFixed(2)}` : null;
    const color = primary?.color
      ?? (profile ? theme.accent : theme.muted);
    const inputsLabel = config.inputsInStatusLine
      ? evaluation.definition.inputs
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
      color,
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
  });
}
