import type {
  BarSpace,
  OutputRevision,
  StudyOutput,
  StudyOutputDraft,
} from "./types.js";
import type { StudyValidationResult } from "./validation.js";

export class StudyOutputCloneError extends Error {
  constructor() {
    super("Draft output is not structured-cloneable");
    this.name = "StudyOutputCloneError";
  }
}

export interface StudyOutputStamp {
  instanceId: string;
  revision: OutputRevision;
  barSpace: Pick<BarSpace, "startIndex" | "endIndex" | "chartBarCount">;
}

/**
 * Stamp host-owned identity onto a deep copy of an engine draft.
 *
 * The draft is never mutated. Values, element ids, and families are preserved;
 * only instanceId, revision, and the bar-space indices change.
 */
export function stampOutput(
  draft: StudyOutputDraft,
  stamp: StudyOutputStamp,
): StudyOutput {
  let output: StudyOutput;
  let revision: OutputRevision;
  let instanceId: string;
  let startIndex: number;
  let endIndex: number;
  let chartBarCount: number;
  try {
    output = structuredClone(draft) as StudyOutput;
    revision = structuredClone(stamp.revision);
    instanceId = stamp.instanceId;
    startIndex = stamp.barSpace.startIndex;
    endIndex = stamp.barSpace.endIndex;
    chartBarCount = stamp.barSpace.chartBarCount;
  } catch {
    throw new StudyOutputCloneError();
  }

  output.instanceId = instanceId;
  output.revision = revision;
  output.barSpace.startIndex = startIndex;
  output.barSpace.endIndex = endIndex;
  output.barSpace.chartBarCount = chartBarCount;

  return output;
}

/**
 * Clone-safe host variant. Use this at the session boundary; `stampOutput`
 * remains the trusted-draft form and throws StudyOutputCloneError.
 */
export function stampOutputSafe(
  draft: StudyOutputDraft,
  stamp: StudyOutputStamp,
): StudyValidationResult<StudyOutput> {
  try {
    return { ok: true, value: stampOutput(draft, stamp), diagnostics: [] };
  } catch {
    return {
      ok: false,
      value: null,
      diagnostics: [
        {
          scope: "study",
          severity: "error",
          code: "non-serializable",
          message: "Draft output is not structured-cloneable",
          path: "output",
        },
      ],
    };
  }
}
