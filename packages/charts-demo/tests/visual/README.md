# T12 visual smoke harness (T12.0)

This directory is the foundation for the T12 golden matrix. It currently ships
**five provisional Chromium smoke scenarios**, not the full Tier-A/B matrix.

## Commands

```bash
pnpm --filter @terminal/charts-demo exec playwright install chromium
pnpm --filter @terminal/charts-demo test:visual:smoke
pnpm --filter @terminal/charts-demo test:visual:wiring
pnpm --filter @terminal/charts-demo test:visual:update
pnpm --filter @terminal/charts-demo test:visual:select
```

`test:visual:smoke` rebuilds `dist/atlas-chart.html`, waits for
`chart.whenReady()`, checks the required test font, captures the chart host, and
fails on any pixel diff, missing font, console error, or page error. It uses only
Chromium. In CI (`CI=1`), `updateSnapshots` is `"none"`, so a missing baseline
fails instead of being written.

`test:visual:update` is local-only. It rewrites the provisional baselines; a
baseline change must be reviewed and land with the `visual-change` label.

`test:visual:wiring` runs the non-golden wiring tests in
`select-wiring.spec.ts`, `symbol-search.spec.ts`, `timeframe-palette.spec.ts`,
and `study-settings.spec.ts`. They assert that `#chart-type-select` still
changes `getState().chartType` to `"line"`, symbol search auto-opens for
letters, the interval palette opens for digits and validates against the feed,
and the rest of the shell wiring stays out of pixel baselines. The `chart-type-switch` golden itself uses the public
`chart.setChartType("line")` API; it does not use `selectOption`.

`test:visual:select` prints the scenarios affected by changed files. Set
`CHANGED_FILES` (space/comma-separated) or pass `-- --changed <paths>`:

```bash
CHANGED_FILES="src/core/study-types.ts" pnpm --filter @terminal/charts-demo test:visual:select
pnpm --filter @terminal/charts-demo test:visual:select -- --changed src/chart.ts
```

## Scenario registry

| ID | Setup |
| --- | --- |
| `initial-dark` | Default 2,000-bar NVDA 1D chart, dark theme, no interaction |
| `initial-light` | Same chart with light canvas + app theme |
| `chart-type-switch` | Switch candle → line through the public `chart.setChartType("line")` API |
| `study-overlay` | Add a 20-period SMA through `chart.addStudy()` |
| `drawing` | Add and select a trendline through `chart.addDrawing()`/`selectDrawing()` |

Every scenario pins:

- fixture `bars-2000-nvda` (demo `MockFeed`, 2,000 bars)
- viewport 1440×960, DPR 1
- `en-US`, `UTC`, fixed clock `2026-10-24T14:30:00.000Z`
- `prefers-reduced-motion: reduce`
- chart host clip (`#chart-host`), pointer parked outside the plot
- two animation frames after setup, after `chart.whenReady()`
- Chromium software rasterization with `--disable-gpu` and an sRGB color profile
  (`--force-color-profile=srgb`)
- zero console/page errors

Scenario IDs are stable strings and are also the baseline file names.

## Baselines

Baselines live at:

```text
tests/visual/baselines/chromium/<scenario-id>.png
```

They are **provisional** and must be regenerated after T03 exact DPR and T09
theme tokens land. They are Atlas screenshots only; no reference platform asset may be
committed.

Storage policy: Tier A baselines stay in git while the set is ≤20 MB; move to
Git LFS when the total exceeds 20 MB or any single file exceeds 1 MB. CI never
writes baselines.

## Test-font policy

**Required T12.0 test font: `Avenir Next`.** Before any pixel comparison the
harness asserts `document.fonts.check('12px "Avenir Next"')` is true and that
the resolved body stack contains the family. If either is false, the smoke test
fails; it does not fall back to Arial/Liberation metrics.

The current provisional goldens were captured on macOS with Avenir Next. Linux
CI is expected to fail this guard until T12.1 bundles the OFL test font (Inter)
and re-baselines; that failure is intentional, not a reason to weaken the guard.
The manifest records a `fontHash` derived from the resolved stack and
`document.fonts.check()` results for the expected families.

## Manifest v2

Each smoke run writes a git-ignored artifact:

```text
tests/visual/artifacts/manifest.json
```

It records, per scenario: `id`, baseline `file`, baseline `bytes`,
`baselineSha256`, independent `screenshotSha256` from the captured host,
`screenshotAttempts` (the exact screenshot comparison retry count), `masks`
(empty for T12.0), `engine`, `engineVersion`, `os`, `fontHash`, `viewport`,
`dpr`, `theme`, `fixture`, and `buildSha`. The build SHA is the SHA-256 of
`dist/atlas-chart.html`. The suite asserts all five scenario ids are present
before writing the manifest, and rejects suspiciously small (blank/single-color)
baselines and captures.

## Selector behavior

The selector implements the T12.0 interface; the full Tier-A map arrives in
T12.1. Known mappings:

| Changed surface | Scenarios |
| --- | --- |
| `src/chart.ts`, `src/render/**` | all |
| `src/core/utils*`, `src/core/types*` (shared runtime) | all |
| `src/core/chart-types*`, `src/core/data*` | initial dark/light + chart-type switch |
| `src/core/study-*` | study overlay |
| `src/core/drawings*`, `src/core/gestures*` | drawing |
| `ui/**`, `styles/**` | all |
| visual harness/baselines (`manifest.ts` included), Playwright config, package/lockfile | all |
| docs / unit / integration tests only | none |
| unclassified | **all** (explicit fallback) |

The fallback is deliberate: an unknown change must not silently skip visual
coverage. The mapping is unit-tested in
`tests/unit/visual-selector.test.ts`.
