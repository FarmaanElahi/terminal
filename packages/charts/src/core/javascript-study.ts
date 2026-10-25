/** Compile host-authored JavaScript study bodies into native study definitions. */

import type {
  StudyContext,
  StudyDefinition,
  StudyInputs,
  StudyResult,
} from "./study-types.js";

export interface JavaScriptStudySpec extends Omit<StudyDefinition, "calculate"> {
  /** Function body. Receives `context` and `inputs` and returns a StudyResult. */
  source: string;
}

export function compileJavaScriptStudy(spec: JavaScriptStudySpec): StudyDefinition {
  const compiled = new Function("context", "inputs", `"use strict";\n${spec.source}`) as (
    context: StudyContext,
    inputs: StudyInputs,
  ) => StudyResult;
  const definition: StudyDefinition = {
    ...spec,
    source: spec.source,
    calculate: (context, inputs) => {
      const result = compiled(context, inputs);
      if (!result || typeof result !== "object" || !result.plots || typeof result.plots !== "object") {
        throw new Error(`Study "${spec.id}" did not return a StudyResult with plots.`);
      }
      return result;
    },
  };
  return definition;
}
