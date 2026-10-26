/**
 * Changed-file -> Tier-A smoke scenario selector (T12.0).
 *
 * The full Tier-A map is intentionally not implemented yet. Unknown or
 * unclassified changes fall back to all smoke scenarios rather than silently
 * skipping visual coverage. Keep SMOKE_SCENARIO_IDS in sync with
 * tests/visual/registry.ts until T12.1 replaces this with the full registry.
 */

import { pathToFileURL } from "node:url";

export const SMOKE_SCENARIO_IDS = Object.freeze([
  "initial-dark",
  "initial-light",
  "chart-type-switch",
  "study-overlay",
  "drawing",
]);

const ALL = [...SMOKE_SCENARIO_IDS];

const RULES = [
  {
    // Any chart-wide renderer/controller change can affect every golden.
    test: /^src\/(chart\.ts|render\/)/,
    scenarios: ALL,
    reason: "chart/render surface",
  },
  {
    // Shared runtime utilities are consumed by renderer, study, and drawing
    // paths; all smoke goldens must run.
    test: /^src\/core\/(utils|types)(?:\.|\/|$)/,
    scenarios: ALL,
    reason: "shared runtime utility",
  },
  {
    // Core chart-type/data modules can affect every chart surface.
    test: /^src\/core\/(chart-types(?:[-.]|$)|data(?:\.|\/|$))/,
    scenarios: ["initial-dark", "initial-light", "chart-type-switch"],
    reason: "data/chart-type surface",
  },
  {
    test: /^src\/core\/study[-/]/,
    scenarios: ["study-overlay"],
    reason: "study surface",
  },
  {
    test: /^src\/core\/(drawings|gestures)(\.|$)/,
    scenarios: ["drawing"],
    reason: "drawing/gesture surface",
  },
  {
    // Shell changes affect legend/theme/chrome inside the clipped chart host.
    test: /^(ui|styles|main\.js|index\.html|scripting\.js|build\.mjs|verify\.mjs|check-size\.mjs)(?:\/|\.|$)/,
    scenarios: ALL,
    reason: "demo shell",
  },
  {
    test: /^(tests\/visual\/(baselines\/|registry\.ts|harness\.ts|manifest\.ts|smoke\.spec\.ts)|tests\/unit\/visual-selector\.test\.ts|playwright\.config\.ts|package\.json$|pnpm-lock\.yaml$)/,
    scenarios: ALL,
    reason: "visual harness/baseline",
  },
];

/** Normalize repo-relative or package-relative paths to package-relative. */
export function normalizeChangedFiles(changedFiles = []) {
  return changedFiles
    .map((file) => String(file).trim().replaceAll("\\", "/"))
    .map((file) => file.replace(/^\.\//, ""))
    .map((file) => {
      if (file.startsWith("packages/charts/")) return file.slice("packages/charts/".length);
      if (file.startsWith("packages/charts-demo/")) return file.slice("packages/charts-demo/".length);
      return file;
    })
    .filter(Boolean);
}

function isDocumentation(file) {
  return file.startsWith("docs/") || file.endsWith(".md");
}

function isNonVisualTest(file) {
  return /^tests\/(unit|integration)\//.test(file);
}

function ordered(ids) {
  const list = [...ids];
  return ALL.filter((id) => list.includes(id));
}

/**
 * @param {readonly string[]} [changedFiles]
 * @returns {{ scenarios: string[], reason: string, fallback: boolean }}
 */
export function selectScenarios(changedFiles = []) {
  const files = normalizeChangedFiles(changedFiles);
  if (files.length === 0) {
    return { scenarios: ALL, reason: "no changed files; default-to-all", fallback: true };
  }

  const meaningful = [];
  for (const file of files) {
    if (isDocumentation(file) || isNonVisualTest(file)) continue;
    meaningful.push(file);
  }
  if (meaningful.length === 0) {
    return { scenarios: [], reason: "documentation/unit-test only; no visual scenarios", fallback: false };
  }

  const selected = new Set();
  const reasons = new Set();
  for (const file of meaningful) {
    const rule = RULES.find((candidate) => candidate.test.test(file));
    if (!rule) {
      return { scenarios: ALL, reason: `unclassified change (${file}); default-to-all`, fallback: true };
    }
    for (const id of rule.scenarios) selected.add(id);
    reasons.add(rule.reason);
  }
  return {
    scenarios: ordered(selected),
    reason: [...reasons].sort().join(", "),
    fallback: false,
  };
}

function parseArgs(argv) {
  if (argv.includes("--all")) return [];
  const changedIndex = argv.indexOf("--changed");
  if (changedIndex >= 0) return argv.slice(changedIndex + 1).filter((arg) => !arg.startsWith("--"));
  const env = process.env.CHANGED_FILES;
  return env ? env.split(/[\s,]+/).filter(Boolean) : [];
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const changed = parseArgs(process.argv.slice(2));
  const result = selectScenarios(changed);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}
