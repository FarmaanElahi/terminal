/** Merges native and engine-backed evaluations without teaching the chart engines. */

import type { StudyEvaluation } from "./study-types.js";

export class IndicatorEvaluationCoordinator {
  private readonly scripts = new Map<string, StudyEvaluation>();

  setScript(instanceId: string, evaluation: StudyEvaluation): void {
    this.scripts.set(instanceId, evaluation);
  }

  removeScript(instanceId: string): void {
    this.scripts.delete(instanceId);
  }

  clearScripts(): void {
    this.scripts.clear();
  }

  script(instanceId: string): StudyEvaluation | undefined {
    return this.scripts.get(instanceId);
  }

  scriptValues(): StudyEvaluation[] {
    return [...this.scripts.values()];
  }

  /** Native evaluations first, then engine evaluations in registry order. */
  merge(native: readonly StudyEvaluation[]): StudyEvaluation[] {
    return [...native, ...this.scripts.values()];
  }

  /** Retain only script evaluations whose instances are still active. */
  retainScripts(activeIds: ReadonlySet<string>): void {
    for (const id of this.scripts.keys()) {
      if (!activeIds.has(id)) this.scripts.delete(id);
    }
  }
}
