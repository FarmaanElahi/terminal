/** Chart-side bridge between native study instances and host alert definitions. */

import {
  alertMatchesChart,
  computeStudyInputsHash,
  type AlertStudyInputs,
  type AlertStudyPlotOperand,
  type StudyPlotResolution,
  type StudyPlotResolver,
} from "@terminal/alerts-core";
import { SYMBOL_INFO, symbolSession } from "./data.js";
import { parseTimeframe } from "./timeframe.js";
import { studyRegistry } from "./study-definitions.js";
import { normalizeStudyPlotType, studyPlotIsAlertable } from "./study-types.js";
import { calculateNativeStudyOutput } from "../study-native/adapter.js";
import type { StudyEvaluation, StudyInstance, StudySchema } from "./study-types.js";
import type { Bar, VisibleRange } from "./types.js";

/** Inputs that affect study math. Presentation inputs (color) are excluded. */
export function studyInputsForAlert(
  definition: StudySchema,
  instance: StudyInstance,
): AlertStudyInputs {
  const inputs: AlertStudyInputs = {};
  for (const schema of definition.inputs) {
    if (schema.type === "color") continue;
    const value = instance.inputs[schema.id] ?? schema.default;
    if (value !== undefined) inputs[schema.id] = value;
  }
  return inputs;
}

export function studyInputsHash(definition: StudySchema, instance: StudyInstance): string {
  return computeStudyInputsHash(definition.id, studyInputsForAlert(definition, instance));
}

export function createStudyPlotOperand(
  evaluation: StudyEvaluation,
  plotId: string,
  studyName: string,
): AlertStudyPlotOperand {
  const inputs = studyInputsForAlert(evaluation.definition, evaluation.instance);
  return {
    kind: "studyPlot",
    studyType: evaluation.instance.type,
    studyName,
    studyId: evaluation.instance.id,
    plotId,
    inputs,
    inputsHash: computeStudyInputsHash(evaluation.instance.type, inputs),
  };
}

/** Stable anchor identity for anchored studies; empty for ordinary studies. */
export function studyAlertAnchorId(
  definition: StudySchema,
  instance: StudyInstance,
): string | null {
  if (definition.viewportDependency !== "anchor") return null;
  const anchorTime = instance.inputs.anchorTime;
  if (typeof anchorTime === "number" && Number.isFinite(anchorTime) && anchorTime > 0) {
    return `time:${anchorTime}`;
  }
  const anchor = instance.inputs.anchor;
  if (anchor === "visible-start") return null;
  return typeof anchor === "string" ? `mode:${anchor}` : "mode:first-bar";
}

/** True when an instance output may become a plot-alert operand. */
export function studyInstancePlotIsAlertable(
  evaluation: StudyEvaluation,
  plotId: string,
): boolean {
  if (evaluation.error) return false;
  if (evaluation.definition.alertable === false) return false;
  const anchorTime = evaluation.instance.inputs.anchorTime;
  if (
    evaluation.definition.viewportDependency === "anchor"
    && evaluation.instance.inputs.anchor === "visible-start"
    && !(typeof anchorTime === "number" && Number.isFinite(anchorTime) && anchorTime > 0)
  ) {
    return false;
  }
  if (evaluation.instance.visible === false) return false;
  const plot = evaluation.output?.series.find((series) => series.key === plotId)
    ?? evaluation.output?.series.find((series) => series.id === plotId);
  if (!plot) return false;
  const schema = evaluation.definition.plots.find((item) => item.id === plotId);
  if (!schema) return false;
  const override = evaluation.instance.plots?.[plotId];
  if (override?.visible === false) return false;
  return studyPlotIsAlertable(
    schema,
    undefined,
    override?.type ? normalizeStudyPlotType(override.type) : undefined,
  );
}

export function alertIsInChartScope(
  definition: import("@terminal/alerts-core").AlertDefinition,
  symbol: string,
  timeframe: string,
): boolean {
  return alertMatchesChart(definition, symbol, timeframe);
}

/**
 * Native evaluator used by the host's local alert runtime. It intentionally
 * operates on the runtime's bars rather than a chart's store/replay.
 */
export function createStudyPlotResolver(): StudyPlotResolver {
  return {
    resolve(request): StudyPlotResolution {
      const definition = studyRegistry.get(request.studyType);
      if (!definition) {
        return {
          error: {
            code: "invalid-inputs",
            message: `Unknown study type "${request.studyType}".`,
          },
        };
      }
      if (definition.alertable === false) {
        return {
          error: {
            code: "invalid-inputs",
            message: `${definition.shortName} has no alertable plot outputs.`,
          },
        };
      }
      const timeframe = parseTimeframe(request.timeframe);
      if (!timeframe) {
        return {
          error: {
            code: "invalid-inputs",
            message: `Unsupported alert timeframe "${request.timeframe}".`,
          },
        };
      }
      const symbolInfo = SYMBOL_INFO[request.symbol] ?? SYMBOL_INFO.NVDA;
      if (!symbolInfo) {
        return {
          error: { code: "unavailable", message: "No symbol metadata is available." },
        };
      }
      const bars: Bar[] = request.bars.map((bar) => ({
        t: bar.t,
        o: bar.o,
        h: bar.h,
        l: bar.l,
        c: bar.c,
        v: bar.v ?? 0,
      }));
      const visible: VisibleRange = { from: 0, to: Math.max(0, bars.length - 1) };
      try {
        const result = calculateNativeStudyOutput(
          definition,
          { id: request.studyType, type: request.studyType, inputs: { ...request.inputs } },
          {
            bars,
            symbol: symbolInfo,
            timeframe,
            session: symbolSession(request.symbol),
            visible,
          },
        );
        const plot = result.output.series.find(
          (series) => series.key === request.plotId || series.id === request.plotId,
        );
        const schema = definition.plots.find((item) => item.id === request.plotId);
        if (!plot || !schema) {
          return {
            error: {
              code: "invalid-inputs",
              message: `${definition.shortName} has no plot named "${request.plotId}".`,
            },
          };
        }
        if (plot.family !== "value") {
          return {
            error: {
              code: "invalid-inputs",
              message: `${definition.shortName}.${request.plotId} is not a numeric plot output.`,
            },
          };
        }
        return {
          values: plot.points.map((point) => point.value),
          inputsHash: computeStudyInputsHash(request.studyType, request.inputs),
        };
      } catch (error) {
        return {
          error: {
            code: "unavailable",
            message: error instanceof Error ? error.message : String(error),
          },
        };
      }
    },
  };
}
