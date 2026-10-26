export type ScenarioSelection = {
  scenarios: string[];
  reason: string;
  fallback: boolean;
};

export declare const SMOKE_SCENARIO_IDS: readonly string[];

export declare function normalizeChangedFiles(changedFiles?: readonly string[]): string[];

export declare function selectScenarios(changedFiles?: readonly string[]): ScenarioSelection;
