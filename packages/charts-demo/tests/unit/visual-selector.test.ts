import { describe, expect, it } from "vitest";
import { normalizeChangedFiles, selectScenarios, SMOKE_SCENARIO_IDS } from "../../visual-select/select-scenarios.mjs";
import { SMOKE_SCENARIOS } from "../visual/registry.js";

const ALL = [...SMOKE_SCENARIO_IDS];

describe("visual scenario selector", () => {
  it("keeps the selector ids in sync with the scenario registry", () => {
    expect(SMOKE_SCENARIO_IDS).toEqual(SMOKE_SCENARIOS.map((scenario) => scenario.id));
  });

  it("defaults to all smoke scenarios when no files are provided", () => {
    const result = selectScenarios([]);
    expect(result.scenarios).toEqual(ALL);
    expect(result.fallback).toBe(true);
    expect(result.reason).toMatch(/default-to-all/);
  });

  it("defaults to all when a change is unclassified", () => {
    const result = selectScenarios(["src/unknown/widget.ts"]);
    expect(result.scenarios).toEqual(ALL);
    expect(result.fallback).toBe(true);
    expect(result.reason).toMatch(/unclassified/);
  });

  it("selects the study scenario for study-runtime changes", () => {
    const result = selectScenarios(["packages/charts/src/core/study-definitions.ts"]);
    expect(result.scenarios).toEqual(["study-overlay"]);
    expect(result.fallback).toBe(false);
  });

  it("selects the drawing scenario for drawing changes", () => {
    const result = selectScenarios(["src/core/drawings.ts", "src/core/gestures.ts"]);
    expect(result.scenarios).toEqual(["drawing"]);
  });

  it("selects all for shared runtime utility changes", () => {
    for (const file of ["src/core/utils.ts", "src/core/types.ts"]) {
      const result = selectScenarios([file]);
      expect(result.scenarios, file).toEqual(ALL);
      expect(result.fallback, file).toBe(false);
      expect(result.reason, file).toMatch(/shared runtime/);
    }
  });

  it("selects data/chart-type surface scenarios", () => {
    const result = selectScenarios(["src/core/chart-types.ts"]);
    expect(result.scenarios).toEqual(["initial-dark", "initial-light", "chart-type-switch"]);
  });

  it("selects data/chart-type scenarios for chart-types-options", () => {
    const result = selectScenarios(["src/core/chart-types-options.ts"]);
    expect(result.scenarios).toEqual(["initial-dark", "initial-light", "chart-type-switch"]);
  });

  it("selects all for chart/render-shell changes", () => {
    const result = selectScenarios(["src/chart.ts"]);
    expect(result.scenarios).toEqual(ALL);
    expect(result.fallback).toBe(false);
  });

  it("selects all for Meridian shell changes", () => {
    const result = selectScenarios(["packages/charts-demo/ui/ui.js"]);
    expect(result.scenarios).toEqual(ALL);
    expect(result.fallback).toBe(false);
    expect(result.reason).toMatch(/demo shell/);
  });

  it("selects all for baseline or harness changes", () => {
    const result = selectScenarios(["tests/visual/baselines/chromium/initial-dark.png"]);
    expect(result.scenarios).toEqual(ALL);
    expect(result.fallback).toBe(false);
  });

  it("returns no scenarios for documentation-only changes", () => {
    const result = selectScenarios(["docs/parity/T12-quality.md"]);
    expect(result.scenarios).toEqual([]);
    expect(result.fallback).toBe(false);
  });

  it("unions multiple surfaces and preserves stable order", () => {
    const result = selectScenarios(["src/core/study-types.ts", "src/core/drawings.ts"]);
    expect(result.scenarios).toEqual(["study-overlay", "drawing"]);
  });

  it("normalizes package-relative, repo-relative, and backslash paths", () => {
    expect(normalizeChangedFiles(["./packages/charts/src/core/drawings.ts", "src\\core\\gestures.ts"]))
      .toEqual(["src/core/drawings.ts", "src/core/gestures.ts"]);
  });
});
