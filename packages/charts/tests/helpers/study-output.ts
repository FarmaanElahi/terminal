import type { NativeSeriesData, StudyEvaluation } from "../../src/core/study-types.js";
import type { ProfileOutput } from "../../src/core/study-model/types.js";

/** Presentation view of a neutral draft, for formula and parity assertions. */
export function seriesMap(
  evaluation: StudyEvaluation | undefined,
): Record<string, NativeSeriesData> {
  const out: Record<string, NativeSeriesData> = {};
  for (const series of evaluation?.outputDraft?.series ?? []) {
    if (series.family !== "value" || !series.key) continue;
    out[series.key] = {
      values: series.points.map((point) => point.value),
      ...(series.points.some((point) => point.color)
        ? { colors: series.points.map((point) => point.color ?? null) }
        : {}),
      ...(series.points.some((point) => point.dash)
        ? { dashes: series.points.map((point) => point.dash ?? null) }
        : {}),
    };
  }
  return out;
}

export function profileOutput(evaluation: StudyEvaluation | undefined): ProfileOutput | undefined {
  return evaluation?.outputDraft?.profiles[0];
}
