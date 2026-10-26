import { describe, expect, it } from "vitest";

import { IndicatorEvaluationCoordinator } from "../../src/core/indicator-evaluation-coordinator.js";
import type { StudyEvaluation } from "../../src/core/study-types.js";

function evaluation(id: string): StudyEvaluation {
  return {
    instance: { id, type: id, inputs: {} },
    definition: {
      id,
      name: id,
      shortName: id,
      category: "custom",
      inputs: [],
      plots: [],
      pane: "separate",
      scale: "price",
      warmup: 0,
    },
    error: null,
    warning: null,
    durationMs: 0,
  };
}

describe("IndicatorEvaluationCoordinator", () => {
  it("merges native and script evaluations and retains active scripts", () => {
    const coordinator = new IndicatorEvaluationCoordinator();
    coordinator.setScript("script-1", evaluation("script-1"));
    coordinator.setScript("script-2", evaluation("script-2"));
    expect(coordinator.merge([evaluation("native-1")]).map((item) => item.instance.id)).toEqual([
      "native-1",
      "script-1",
      "script-2",
    ]);
    coordinator.retainScripts(new Set(["script-2"]));
    expect(coordinator.scriptValues().map((item) => item.instance.id)).toEqual(["script-2"]);
    coordinator.removeScript("script-2");
    expect(coordinator.scriptValues()).toEqual([]);
  });
});
