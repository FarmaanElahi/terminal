# Phase 4C — indicator output model and standard settings

- **Phase:** P4 study/output model follow-on
- **Commit/build reviewed:** `61e506b` + uncommitted phase changes; demo `dist/atlas-chart.html` 561.0 KiB
- **Reviewer / fresh context:** Independent review subagent (fresh context, no implementation authorship)
- **Independence statement:** The reviewer did not implement this phase or author its primary tests.
- **Date:** 2026-10-24
- **Verdict:** Pass with follow-ups — no blockers or highs unresolved.

## Scope

- Legacy platform-compatible output surface: `line`, `stepline`, `histogram`, `columns`,
  `area`, `ohlc`, `candle`, `marker`, `chars`, `bgcolor`, `barcolor`; static
  `hline`/`band`/`fill`; transient indicator drawings `line`/`label`/`box`/`table`.
- Per-bar color/dash/text, synthetic OHLC, source body/wick/border colors,
  bgcolor flags/colors, rich marker shapes/locations, chars.
- Scalar-vs-OHLC capability gating for renderer switches; compare OHLC overlay.
- Three definition-generated settings tabs: Inputs, Style, Visibility.
- Alerts restricted to numeric scalar plot outputs; both operands reconciled.
- Candle wick/body pixel parity and gesture constants aligned to captured reference platform behavior.

## Evidence

- `pnpm -C packages/charts check` — exit 0; typecheck, 308 unit/integration tests, browser matrix, bundle size.
- `pnpm -C packages/alerts-core test` — 24 tests pass.
- `pnpm -C packages/alerts-server test` — 5 tests pass.
- Browser screenshots include `shot-plot-marker.png`, `shot-plot-circles.png`,
  `shot-compare.png`, `shot-plot-area-breaks.png`, `shot-plot-price-labels.png`.
- New geometry probes: `candle-geometry.test.ts`, `bar-width.test.ts`.
- Reviewer re-ran the browser matrix independently and confirmed glyph-only plots
  no longer draw connector lines.

## Functional review

| Requirement | Expected behavior | Observed evidence | Status |
| --- | --- | --- | --- |
| legacy platform output types | Series, glyph, text, source-color, and synthetic outputs render or are explicitly structural | Renderers and schema in `study-types.ts`, `study-renderer.ts`; browser/unit probes | Pass |
| Sparse markers | Null samples hide markers and marker labels | `drawMarkerOutputs` + hit-test regression test | Pass |
| Glyph-only plots | Circles/cross/step-diamonds never connect with a path | `PATH_PLOT_TYPES` gate; reviewer screenshots | Pass |
| bgcolor | Flags and colors-only results tint only intended bars | `drawStudyBackgrounds`; structural smoke test | Pass |
| barcolor | Whole color portable; body/wick/border win per component | `resolvedStudyBarColors`, source painters for candle/columns/OHLC/HLC/high-low | Pass |
| Synthetic candle/OHLC | Separate series painted beneath source, included in scales | `drawStudySyntheticSeries`; autoscale/pane scale tests | Pass |
| Markers/chars | Shape, location, size, text/background styling | `drawMarkerOutputs`, `drawCharsOutputs`; browser marker round trip | Pass |
| Static hline/band/fill | Levels, bands, fills render and influence scales | `drawStaticBands`, `fillBetween`, scale collectors | Pass |
| Drawings | Read-only, transient, pane-clipped line/label/box/table | `StudyResult.drawings`; no user drawing persistence | Pass |
| Compare | Line/columns/OHLC/candle from aligned OHLCV; renderer persists | `compare.ts`, renderer, workspace/document state | Pass |
| Settings tabs | Exactly Inputs, Style, Visibility, generated from definition | `study-settings.js`; browser coverage | Pass |
| Alerts | Only scalar numeric plots; both operands stale-checked | descriptor/runtime filters + `reconcileStudyBinding` test | Pass |
| Candle parity | Body and wick share one pixel center across pan/zoom phases | `candlePixels`, `paintCandles`, geometry tests | Pass |

## Architecture review

| Contract | Check | Status | Evidence |
| --- | --- | --- | --- |
| Study calculation is renderer-agnostic | Results carry data/colors/text/drawings only | Pass | `study-types.ts`, `study-renderer.ts` |
| Capability-based renderer switches | Scalar/OHLC shape + `switchable` filter | Pass | `allowedStudyPlotTypes` |
| Source coloring ownership | barcolor resolved before price series; synthetic series separate | Pass | `drawData`, `price-series.ts` |
| Structural outputs excluded from scales | bgcolor/barcolor excluded from main/pane/normalized scales | Pass | `studyPlotContributesToScale` |
| Settings ownership | All tabs derived from definition; no per-study shell code | Pass | `study-settings.js` |
| Alert/output boundary | Candle/OHLC/glyph/color/drawing outputs excluded | Pass | descriptor/resolver tests |
| Drawing ownership | Indicator drawings transient, not user drawing state | Pass | `StudyResult.drawings` only |
| Gesture/render atomicity | One rAF, one data repaint, one integer candle center | Pass | `_frame`, `candlePixels`, geometry tests |

## Findings

Initial blockers/highs (remediated and re-reviewed):

| ID | Severity | Finding | Resolution |
| --- | --- | --- | --- |
| R1 | Blocker | Sparse markers drew on every bar | Non-null value required for all marker locations; hit-test regression test |
| R2 | Blocker | Glyph plots drew connector lines | Path painting gated to path types |
| R3 | High | Colors-only bgcolor never painted | Flags/colors modes separated |
| R4 | High | bgcolor/barcolor flags poisoned autoscale | Structural outputs excluded from all scale collectors |
| R5 | High | OHLC scalar switches rendered blank | `values` falls back to `close` |
| R6 | High | barcolor components ignored by OHLC/HLC/high-low | Component colors applied to wick/body geometry |

Remaining follow-ups:

| ID | Severity | Finding | Owner/target |
| --- | --- | --- | --- |
| F1 | Medium | Persisted alerts survive a renderer-only line→marker switch; new descriptor/operand creation correctly rejects it, but the runtime binds the canonical data output and hashes inputs only | Alerts/scripting phase |
| F2 | Low | Compare/workspace rehydration is tested at JSON state level, not chart mount; feedless compare snapshots are dropped | Compare/workspace follow-up |
| F3 | Low | Forward-compatibility schema fields (`priceLine`, `fillToIntersection`, band `fillWhen`, table `crosshairReactive`, etc.) are documented no-ops until scripting | Scripting phase |

## Test adequacy

- Unit: output normalization, capability gating, barcolor precedence, sparse marker hit-test, structural scale gating, candle geometry, compare baselines, workspace compare round-trip.
- Integration: document/workspace persistence, chart data→study→render seams.
- Browser: three settings tabs, scalar renderer filtering, marker style round-trip, compare candle renderer, all existing study/pane/alert flows, glyph screenshots.
- Missing: chart-level compare mount test, alert persisted-renderer switch test, canvas assertion for labels/tables beyond structural smoke tests.

## Final sign-off

- Blockers: none.
- High findings: none unresolved.
- Can the phase exit gate be marked complete? Yes.
- Re-review required after: alert persisted-renderer behavior or compare mount rehydration changes.
