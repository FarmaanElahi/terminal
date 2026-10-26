import type { StudyOutputDraft, StudyDiagnostic, StudyRun, StudyWarning, AlertEvent, DataRequestRecord, EngineRunInfo, RunCause, StrategyState, StrategyTrade, StudyLimits } from "./types.js";
import { stampOutputSafe } from "./stamp.js";
import { validateOutput } from "./validate-output.js";

export interface AssembleStudyRunOptions {
  instanceId: string;
  runId: string;
  sequence: number;
  cause: RunCause;
  mode: "static" | "live";
  dataRevision: string;
  /** Host primary timeline, oldest first. */
  barTimes?: readonly number[];
  definitionVersion?: string;
  sourceHash?: string;
  limits?: StudyLimits;
  startedAt: number;
  durationMs?: number;
  alerts?: readonly AlertEvent[];
  warnings?: readonly StudyWarning[];
  diagnostics?: readonly StudyDiagnostic[];
  strategy?: StrategyState;
  roundedTrades?: readonly StrategyTrade[];
  dataTrace?: readonly DataRequestRecord[];
  engine?: EngineRunInfo;
}

export interface AssembleStudyRunResult {
  run: StudyRun | null;
  diagnostics: StudyDiagnostic[];
}

/**
 * Stamp a complete engine draft with host identity and validate it. This is the
 * only path from an engine emission to a consumable `StudyRun`.
 */
export function assembleStudyRun(
  draft: StudyOutputDraft,
  options: AssembleStudyRunOptions,
): AssembleStudyRunResult {
  const timeline = options.barTimes;
  if (timeline === undefined || timeline.length === 0) {
    return {
      run: null,
      diagnostics: [{
        scope: "study",
        severity: "error",
        code: "invalid-bar-space",
        message: "Cannot assemble a study run without the host primary timeline",
      }],
    };
  }

  const startIndex = timeline.indexOf(draft.barSpace.startTime);
  const endIndex = timeline.indexOf(draft.barSpace.endTime);
  if (startIndex < 0 || endIndex < startIndex) {
    return {
      run: null,
      diagnostics: [{
        scope: "study",
        severity: "error",
        code: "invalid-bar-space",
        message: "Draft barSpace startTime/endTime are not on the host primary timeline",
      }],
    };
  }

  const stamped = stampOutputSafe(draft, {
    instanceId: options.instanceId,
    revision: {
      runId: options.runId,
      sequence: options.sequence,
      dataRevision: options.dataRevision,
    },
    barSpace: {
      startIndex,
      endIndex,
      chartBarCount: timeline.length,
    },
  });
  if (!stamped.ok || stamped.value === null) {
    return {
      run: null,
      diagnostics: stamped.diagnostics.map(toStudyDiagnostic),
    };
  }

  const validated = validateOutput(stamped.value, {
    ...(options.limits ? { limits: options.limits } : {}),
    barTimes: timeline,
  });
  if (!validated.ok || validated.value === null) {
    return {
      run: null,
      diagnostics: validated.diagnostics.map(toStudyDiagnostic),
    };
  }

  return {
    run: {
      runId: options.runId,
      instanceId: options.instanceId,
      sequence: options.sequence,
      cause: options.cause,
      mode: options.mode,
      dataRevision: options.dataRevision,
      ...(options.definitionVersion !== undefined
        ? { definitionVersion: options.definitionVersion }
        : {}),
      ...(options.sourceHash !== undefined ? { sourceHash: options.sourceHash } : {}),
      output: validated.value,
      alerts: [...(options.alerts ?? [])],
      warnings: [...(options.warnings ?? [])],
      diagnostics: [...(options.diagnostics ?? [])],
      ...(options.strategy !== undefined ? { strategy: options.strategy } : {}),
      ...(options.roundedTrades !== undefined ? { roundedTrades: options.roundedTrades } : {}),
      ...(options.dataTrace !== undefined ? { dataTrace: options.dataTrace } : {}),
      ...(options.engine !== undefined ? { engine: options.engine } : {}),
      startedAt: options.startedAt,
      ...(options.durationMs !== undefined ? { durationMs: options.durationMs } : {}),
    },
    diagnostics: [],
  };
}

function toStudyDiagnostic(diagnostic: {
  scope: StudyDiagnostic["scope"];
  severity: StudyDiagnostic["severity"];
  code: string;
  message: string;
  path: string;
  elementId?: string;
}): StudyDiagnostic {
  return {
    scope: diagnostic.scope,
    severity: diagnostic.severity,
    code: diagnostic.code,
    message: `${diagnostic.message} (${diagnostic.path})`,
    ...(diagnostic.elementId !== undefined ? { elementId: diagnostic.elementId } : {}),
  };
}
