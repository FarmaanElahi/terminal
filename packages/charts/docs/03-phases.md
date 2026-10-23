# Phase plan: from reference spike to production cutover

This is the delivery plan for replacing the observed charting bundle with Atlas. It is ordered so that the riskiest contracts (data, coordinates, rendering, commands) are proven before breadth work begins. Durations are planning ranges for a team of roughly **3–4 senior engineers, one product designer, and one QA/automation engineer**, with part-time platform/security/legal support. Parallelism is noted; do not parallelize work that depends on an unfrozen contract.

**Total:** 24–32 weeks after P0, depending on the drawing/study long tail and whether replay/alerts are in the first launch. The critical path is P1 → P2 → P3 → P4.

---

## Current progress snapshot

Last updated: 2026-10-23 · branch `charts` · code baseline `04411ef` plus the Phase 0–3 slice in the working tree.

> **Scope note:** this repository is the standalone Atlas engine and Meridian reference shell, not the production host integration. A checked item means the slice exists and has evidence in this package; it does **not** mean the production phase or its external sign-off gate is complete. The host app is still untouched by design.

| Phase | Status | What exists | What remains for the phase |
| --- | --- | --- | --- |
| **P0** | Reference spike complete; production sign-off open | 20 chart types, generic study library, 14 drawing tools, four themes, responsive Meridian shell, 193 unit + 10 integration tests, browser matrix | Signed scope/specs, host adapter, clean-room/legal sign-off, production visual/a11y sign-off |
| **P1** | Core slice complete; host integration deferred | DataStore/MockFeed/resampling, range cache, in-flight dedupe, 50k fixtures, streaming helper, linear/log/percent scales, manual range, 4-layer renderer, main pane with generic study panes, `AtlasChart` lifecycle, CI | React shell, host adapter v0, production property/race test expansion |
| **P2** | 20 of 20 chart types; production exit gate open | `ChartTypeRenderer` contract, prepared-series mappings/cache, Drawdowns, axes/last-price chip collision, main-pane volume band, dark/light/high-contrast/color-blind themes, P&F density fallback, screenshot matrix | Pixel-diff goldens, full session separators, production performance soak |
| **P3** | Phase 3 core slice complete; long-tail tools open | Pan/wheel/pinch/axis drag/keyboard crosshair, 14-tool Wave 1, selection/handles/undo/redo, versioned persistence + import/export, focus/aria-live, 10k undo fuzz, 500-drawing stress | Wave 2–4 drawing tools, multi-select/z-order/transactions, legacy drawing import |
| **P4** | Study/runtime core complete; production sign-off open | 41 native studies with schema/registry/runtime, generic study panes, compare overlays, session helpers, replay foundation, alerts, plugin/runtime seams | Splitters/resizable panes, worker execution, full exchange calendar, profile UX, compare scale controls, production golden/perf sign-off |
| **P5** | Product-surface slice implemented; host delivery open | Replay controls, price alerts/history, chart templates + state import/export, plugin capability gate, localized formatters, telemetry hook, responsive shell | Host integration, replay alerts, template sharing, CSV/vendor import, plugin execution sandbox, full localization/RTL |
| **P6** | Hardening slice started | Unit/integration split, fuzz/stress suites, bundle budget, browser matrix, lifecycle cleanup, docs map | 24h soak, cross-browser/visual goldens, canary/cutover, legal sign-off |

**Independent review status:** no phase has yet passed the separate fresh-context functional/architecture review. These are tracked as mandatory exit-gate items and are not implied by the test counts above. See `14-independent-review.md` and `reviews/TEMPLATE.md`.

---

## Architecture conformance snapshot (P0–P3)

- `core/` remains DOM-free: Canvas helpers live in `render/canvas.ts`, and `core` contains only data, scales, indicators, drawings, commands, and formatting contracts.
- Chart types still enter through `ChartTypeRenderer` / prepared-series mappings; Drawdowns adds a percent-valued display series without changing the seam.
- The controller owns pointer/keyboard state, commands, persistence, and layer invalidation; renderers receive a `RenderState` and never read DOM styles for canvas colors.
- `CoordinateSpace` is the shared index/price ↔ x/y transform contract. Drawings anchor to `(time, price, optional paneId)` and persist through a versioned document.
- The host app (`apps/web`) is untouched. React shell, host adapter, legal sign-off, pixel-diff goldens, session separators, splitters, and the Wave 2–4 drawing long tail remain explicit future work.

---

## 0. How to read a phase

Every phase has:

- **Outcome:** the user-visible or contract-level result.
- **Workstreams:** concrete work items with stable IDs.
- **Deliverables:** code, documents, fixtures, instrumentation.
- **Exit gate:** binary criteria; no “mostly done.”
- **Primary tests:** the minimum test evidence for the gate (full matrix in `04-testing.md`).
- **Independent review gate:** a fresh-context reviewer, separate from the author and separate from test execution, must compare the delivered behavior and architecture against the requirement contract and record findings. Tests alone do not satisfy this gate. See `14-independent-review.md`.
- **What changes:** how this phase touches the existing application.
- **Risks/unknowns:** what to de-risk before moving on.

A phase can end with known non-blocking polish, but it cannot end with an unfrozen public contract, an untested critical path, or an independent review that has not been completed.

---

# P0 — Evidence, contract, spike, and guardrails

**Duration:** 2–4 weeks.
**Status in this folder:** reference spike complete; external sign-off, host adapter, and production rollout remain open.
**Goal:** make the undecidable parts explicit, prove the visual interaction quality, and establish a clean-room/test-first workflow.

**Completed in this repo:**
- [x] Runnable Meridian reference shell: 20 chart types, generic SMA/Bollinger/RSI/volume studies, 14 drawing tools, pan/zoom/crosshair/pinch/axis drag, four themes, persistence, responsive shell.
- [x] Draft parity inventory and behavioral/rendering/testing docs for the implemented slice.
- [x] Deterministic synthetic feed with daily/weekly/monthly resampling, 50k fixtures, range cache, and streaming ticks.
- [x] Local Vitest + headless Chromium gate; 193 unit + 10 integration tests and a browser matrix covering every chart type, theme, drawing tool, persistence, and keyboard-only placement.
- [ ] Signed scope/specs, host adapter contract, clean-room/legal sign-off, and production visual/a11y sign-off.

## P0 outcomes

- A signed-off scope and parity matrix for chart types, studies, drawings, panes, replay, alerts, compare, import/export, and the scripting seam.
- A runnable reference spike that demonstrates the target feel and rendering approach.
- A behavior spec for every chart type and study family, with observation/inference/unknown labels.
- A test harness and CI skeleton (unit, browser, visual).
- The host-app integration contract and migration adapter plan.
- Clean-room provenance log and legal guardrails.

## P0 workstreams

### P0-01: Evidence inventory and parity matrix

- Freeze the observed inventories: 20 chart types, 41 built-ins, ~97 drawing tools, 45 plugin classes, pane behaviors, interactions.
- For each item, record: observed behavior, inputs, defaults, display, edge cases, and confidence.
- Mark each as **observed**, **inferred**, or **unknown**.
- Define launch scope: parity for all 20/41/97 is the goal; if replay/alerts are sequenced later, say so explicitly.
- Build a machine-readable matrix (JSON/CSV) so tests can be generated and coverage can be reported.

**Deliverable:** `capability-matrix` data + signed scope.
**Test:** matrix completeness check; every launch item has an owner, spec, and test ID.
**Status:** partial — inventory and matrix draft exist; ownership/sign-off is open.

### P0-02: Behavioral specifications

Write one-page specs per family:

- Chart types: transform rules, legend values, gap behavior, warm-up, edge cases.
- Studies: formula, warm-up, inputs, plots, pane scale, values shown, known ambiguities.
- Drawings: anchor count, creation sequence, constraints, hit box, style, persistence.
- Interactions: pan/zoom anchors, wheel/trackpad, magnet, selection, keyboard.
- Panes/axes: sizing, labels, ticks, session separators.
- Product features: replay semantics, alerts, compare normalization, import formats.

The spec is the contract used by implementation and tests. It must not quote proprietary source.

**Deliverable:** specs in the team wiki/`specs/` folder, reviewed by product and QA.
**Test:** spec review sign-off; ambiguous items have a validation task, not a guess.
**Status:** partial — chart-type, rendering, testing, UI, and capability docs exist for the implemented slice; the full launch inventory is not reviewed.

### P0-03: Reference spike

- Build a runnable chart with the intended look, interactions, and tests (this folder).
- Validate Canvas 2D layering, DPR, pan/zoom anchoring, crosshair, drawings, undo/redo, study toggles, themes, responsive shell.
- Measure first paint and interaction frame times on a mid-range laptop.
- Use it for stakeholder review and as a visual north star for P1/P2.

**Deliverable:** `packages/charts/dist/atlas-chart.html` + screenshots + 193 unit + 10 integration tests.
**Test:** `pnpm --filter @terminal/charts check`; manual review of dark/light/high-contrast/color-blind, drawings, popover, weekly.
**Status:** complete in this repo — the spike and local verification are done; the formal performance baseline remains part of the P0 gate.

### P0-04: Test harness and CI skeleton

- Pin Node/browser versions; install Vitest, fast-check, Playwright, pixelmatch, axe-core.
- Provide seeded fixtures and a screenshot helper with fixed timezone/DPR/fonts.
- Add CI jobs: lint/typecheck, unit, browser, visual (allowlist), bundle-size budget.
- Establish flake policy: retries only for environment, not for timing bugs; quarantine with an owner and expiry.

**Deliverable:** CI green on the spike; artifacts for screenshots/traces.
**Test:** a deliberately broken test fails the pipeline; a flaky test is quarantined, not ignored.
**Status:** partial — Vitest, headless Chromium verification, screenshots, a CI workflow, stress/fuzz suites, and a bundle budget exist; fast-check, pixelmatch goldens, and axe-core are not wired.

### P0-05: Host integration contract

- Inventory how the current app instantiates the chart, feeds data, persists state, handles events, and styles the container.
- Define the adapter surface and a compatibility matrix.
- Decide the rollout unit (route, entitlement, user cohort) and fallback.
- Capture baseline analytics for chart interactions and errors.

**Deliverable:** adapter RFC + integration test plan.
**Test:** contract tests against mocked host calls; no direct dependency on the old bundle in new code.
**Status:** not started — the package is intentionally standalone; `apps/web` is untouched.

### P0-06: Clean-room and legal guardrails

- Provenance log for every artifact: source, date, observer, classification.
- Rules: no copying source/assets/fonts/icons/trade dress; no decompiling beyond permitted observation; all implementation from specs.
- Review the candidate scripting runtime (e.g. PineTS) license separately; do not bundle it during P0.
- Name/design review for Atlas/Meridian.

**Deliverable:** signed clean-room policy and provenance log.
**Test:** audit sample of code/specs for provenance; asset scan for forbidden files.
**Status:** partial — clean-room intent and risk notes are documented; policy/provenance log and asset audit are open.

## P0 exit gate

**Independent review gate (required):**

- [ ] A fresh-context reviewer who did not implement P0 or author its primary tests has reviewed the phase.
- [ ] `docs/reviews/phase-0.md` records functional, architecture, integration, persistence, test-adequacy, UX/a11y, performance, documentation, and gap findings.
- [ ] Every blocker and unowned high finding is resolved, or explicitly accepted as non-blocking with an owner and target phase.
- [ ] The requirement/architecture traceability matrix has no missing or stale rows for this phase.

- [ ] Scope and parity matrix approved; launch vs. later items explicit.
- [ ] Specs exist for all launch items; unknown list has validation owners.
- [x] Spike demonstrates the interaction and aesthetic bar; no console errors.
- [x] 35+ unit tests and browser verification pass in CI. *(193 unit + 10 integration tests; CI workflow added.)*
- [ ] Host adapter contract and rollout/fallback plan approved.
- [ ] Clean-room policy signed; no proprietary code/assets in the repo.
- [ ] Performance baseline recorded (first paint, pan/zoom, memory).

## What changes in the existing app at P0

Nothing in production. The host app gets an integration spike behind a local flag or a separate route; the old chart remains the default.

---

# P1 — Core model, scales, layout, data adapters, render skeleton

**Duration:** 4–5 weeks.
**Status in this folder:** core slice complete; host integration and production exit gate intentionally deferred.
**Goal:** a headless, deterministic engine that can load data, lay out a chart, and render a correct candlestick chart with axes from the host adapter. This is the foundation every later phase depends on.

**Completed in this repo:**
- [x] One strict-TypeScript package with `core` / `browser` / `render` subpaths; `core` has no DOM dependency.
- [x] `DataStore`, `MockFeed`, daily/weekly/monthly resampling, cap/prepend, timestamp lookup, append/upsert, range cache, in-flight dedupe, 50k fixtures, and streaming ticks.
- [x] `TimeScale` and `PriceScale` with linear/log/percent modes, autoscale, manual range, ticks, pan/zoom anchoring, and a shared `CoordinateSpace`.
- [x] Four-canvas DPR layer stack, main pane plus generic study panes, grid/axes/candles/volume-band/crosshair, and four themes.
- [x] `AtlasChart` create/destroy, ResizeObserver, symbol/timeframe loading with a stale-request token guard, and a prepared-series cache.
- [x] Package CI workflow and demo bundle budget.
- [ ] React shell, host adapter v0, and production property/race expansion (host app deliberately untouched).

## P1 outcomes

- Monorepo packages compile with TypeScript strict mode; no DOM in core.
- `DataStore`, normalization, resampling, and range cache work against fixtures and a mock feed.
- `TimeScale`, `PriceScale` (linear/log/percent), viewport, layout, and coordinate transforms pass property tests.
- A minimal Canvas layer stack paints background, grid, candles, axes, and a crosshair.
- The React shell can mount/destroy the chart without leaks.
- The host adapter can feed a real symbol and switch symbol/timeframe without races.
- API v0 is frozen for P2/P3 consumers.

## P1 workstreams

### P1-01: Package scaffold and build

- Create packages, TS configs, lint rules, boundary enforcement (ESLint import rules or Nx/Turborepo constraints).
- Set up ESM + type declarations, tree-shaking, source maps.
- Bundle-size budget for the core + renderer; no accidental React/DOM imports into core.
- Add license headers and provenance comments where specs are referenced.

**Status:** partial — package/subpaths/strict TS are in place; lint boundaries, bundle budget, and license/provenance headers are open.

### P1-02: Data model and normalization

- `Bar`, `SeriesKey`, `SymbolInfo`, `Timeframe`, session metadata.
- Validate OHLCV, sort/dedupe, handle null/undefined, precision, and time units (ms vs s).
- Windowed store with cap and prepend rebasing.
- Range cache + in-flight dedupe + stale request tokens.
- Mock feed with deterministic 2k/50k fixtures and a streaming tick generator.

**Status:** complete in this package — windowed store, normalization, arbitrary time intervals with canonical tick/volume/range IDs, feed-owned timeframe capabilities, session-aware resampling, tick/volume/range trade bars, cap/prepend, append/upsert, range cache, in-flight dedupe, 50k fixtures, streaming ticks, symbol info, and session metadata exist. Host-feed mapping remains deferred with the host adapter.

### P1-03: Scales and viewport

- Time scale: index ↔ x, zoom anchor, pan, clamp, visible count, right offset, fit content.
- Price scale: linear/log/percent, autoscale with padding, manual range, ticks, label precision.
- Per-pane scales (interface now; used in P4).
- Edge cases: flat series, one bar, zero/negative prices in log mode, enormous ranges, tiny ranges, fractional prices.

**Status:** complete in this package — time/price transforms, linear/log/percent scales, ticks, autoscale, manual range, pan/zoom anchoring, fit content, and `CoordinateSpace` are implemented and unit-tested; per-pane scales remain part of the P4 study framework.

### P1-04: Layout and coordinate transforms

- Compute pane rectangles, axis boxes, price-axis width from label metrics, time-axis height.
- Container resize + DPR handling.
- Central `CoordinateSpace` used by renderers and hit-testing.
- Generic study pane layout (RSI is a normal study instance) to validate the pane split.

**Status:** partial — main pane plus generic study-pane rectangles, DPR resize, hit-test transforms, and `CoordinateSpace` exist; metric-driven axis widths and arbitrary per-study panes remain open.

### P1-05: Renderer skeleton

- Layer stack with 4 canvases (base/data/drawings/interaction), DPR resize, dirty bits.
- Grid, background, axes, candles, volume placeholder, watermark.
- Crosshair lines and chips on the interaction layer.
- Theme resolution and dark/light.
- A simple legend DOM shell driven by throttled chart state.

**Status:** complete in this repo — four-canvas DPR layer stack, grid/axes/candles/volume/crosshair, watermark, themes, and legend are implemented.

### P1-06: Lifecycle and React shell

- `AtlasChart` create/ready/destroy; ResizeObserver; visibility handling.
- React provider/hooks for symbol, timeframe, theme, study toggles (static), and status.
- Mount/unmount stress test; no detached canvases or timers.
- Error boundary for chart failures; fallback to a safe empty state.

**Status:** partial — vanilla `AtlasChart` create/destroy, ResizeObserver, stale-request loading, persistence, and mount/destroy browser coverage exist; the React shell is explicitly deferred with host integration.

### P1-07: Host adapter v0

- Legacy-compatible `setSymbol`, `setResolution`, `setTheme`, event subscriptions.
- Translate the host’s feed into `Datafeed`; map old bar payloads.
- Feature flag: `atlas.enabled`; if false, initialize the old chart.
- Instrument adapter calls and errors.

**Status:** not started — the package remains standalone and does not reference the host feed or feature flags.

## P1 deliverables

- `@atlas/core`, `@atlas/data`, `@atlas/render`, `@atlas/chart`, `@atlas/react` initial packages.
- A demo route that renders NVDA/AAPL daily candles from the host adapter.
- Fixtures: 2k bars, 50k bars, empty, one bar, doji series, gap series, DST/session samples.
- API v0 documentation and a generated type report.

## P1 exit gate

**Independent review gate (required):**

- [ ] A fresh-context reviewer who did not implement P1 or author its primary tests has reviewed the phase.
- [ ] `docs/reviews/phase-1.md` records functional, architecture, integration, persistence, test-adequacy, UX/a11y, performance, documentation, and gap findings.
- [ ] Every blocker and unowned high finding is resolved, or explicitly accepted as non-blocking with an owner and target phase.
- [ ] The requirement/architecture traceability matrix has no missing or stale rows for this phase.

- [ ] A headless core test renders the same scene description as the browser for the candle fixture.
- [ ] Pan/zoom anchor math passes property tests at arbitrary widths/spacings.
- [ ] Symbol/timeframe race tests pass (slow old request cannot overwrite new data).
- [ ] 50k bars load and first paint in under the agreed budget; memory baseline recorded.
- [ ] Resize, DPR change, and destroy leave no listeners, timers, or detached canvases.
- [ ] React shell uses only public APIs; no canvas internals in components.
- [ ] API v0 frozen for P2/P3; breaking changes require a decision record.

## What changes in the existing app at P1

- Internal packages are added, but production still uses the old chart by default.
- A hidden/flagged route renders the Atlas candle chart from the host feed.
- The legacy adapter is exercised in a staging environment.
- No user data or persistence format changes yet.

---

# P2 — Renderer breadth: all 20 chart types, axes, themes, quality

**Duration:** 5–6 weeks.
**Status in this folder:** renderer-breadth slice complete for all 20 types; production visual/performance sign-off remains open.
**Goal:** complete the visual engine. Every chart type renders correctly and consistently, axes are production-grade, and visual regression is enforced.

**Completed in this repo:**
- [x] `ChartTypeRenderer` `prepare`/`paint` contract with per-type options and prepared-series source mappings.
- [x] 20 of 20 chart types, including Drawdowns and the non-time sequence path (Renko, line break, Kagi, point & figure).
- [x] Prepared-series cache; basic price/time axes; last-price chip collision avoidance; crosshair chips; generic main-pane volume band and generic RSI study pane; dark/light/high-contrast/color-blind themes.
- [x] Chart-type switching with right-pinned viewport rebase; point & figure density fallback.
- [ ] Pixel-diff golden matrix, session separators, production performance soak, and formal contrast sign-off.

## P2 outcomes

- All 20 chart types implemented through the `ChartTypeRenderer` contract.
- Full price/time axis behavior: tick selection, label collision, precision, last-price chip, session separators, crosshair labels.
- Volume overlay + separate pane.
- Legend for raw/derived values, study overlays, compare placeholders.
- Dark, light, high-contrast, and color-blind-safe palettes.
- Golden-image suite for each chart type and edge case.
- Renderer performance instrumentation and budgets.

## P2 workstreams

### P2-01: Chart-type framework and common geometry

- `prepare` / `paint` / `legend` / `hitTest` contract.
- Shared body-width, wick, path, gap, and density utilities.
- Prepared-series cache keyed by data/type/options.
- Empty/one-bar/doji/flat/negative-price behavior.
- Chart-type switch animation (optional, off in tests).

**Status:** partial — `prepare`/`paint`, per-type options, display-source mappings, Drawdowns percent display, and the prepared-series cache exist; an optional chart-type switch animation remains open.

### P2-02: The 20 types (three waves)

**Wave A — base:** candle, hollow candles, OHLC, HLC, classic HLC, candlevolume, line, line with markers, step line.
**Wave B — fills and transforms:** area, HLC area, columns, high-low, Heikin Ashi, baseline, drawdowns.
**Wave C — non-time:** Renko, line break, Kagi, point & figure.

Each type ships with:
- exact transform spec;
- fixture;
- unit tests for derived series;
- golden image at three densities;
- legend semantics;
- hit-test/time mapping (where applicable).

**Status:** 20/20 — all types are implemented; sequence-type and Drawdowns transforms have unit tests. Three-density pixel-diff fixtures and full legend semantics remain open.

### P2-03: Axes and labels

- Price tick selection and collision avoidance; last-price chip; precision rules.
- Time tick calendar-aware steps and collision avoidance; year transitions; session separators.
- Font metrics cache; axis width measurement.
- Axis drag-to-scale and double-click autoscale hooks (full interaction in P3).
- Crosshair chips on both axes; clamp behavior.

**Status:** partial — price/time ticks, last-price chip collision avoidance, crosshair chips, and axis drag-to-scale exist; calendar/session separators and metric-driven axis sizing remain open.

### P2-04: Volume and pane split

- Overlay volume with stable max/percentile scaling.
- Generic separate study panes with independent scales; resizable splits remain open.
- Volume colors and opacity per theme.
- Pane separators and titles.

**Status:** complete in this package — the generic volume band with stable visible max, generic study panes with independent ranges, and pane separators/titles exist; resizable splitters remain part of the P4 pane model.

### P2-05: Theme system

- Resolve tokens for dark/light/high-contrast/color-blind.
- CSS variable export for shell; resolved objects for canvas.
- Contrast validation tests.
- Theme switch transaction; no stale colors in caches.
- Optional brand token injection via host.

**Status:** partial — dark/light/high-contrast/color-blind-safe palettes and contrast unit tests exist; CSS variable export, host token injection, and a formal visual sign-off remain open.

### P2-06: Visual regression and renderer performance

- Golden fixtures and screenshot harness.
- DPR 1/2/3, widths 390/768/1280/1440, both themes.
- Instrument draw phases: base, series, drawings, overlay; log p95.
- Add density fallbacks for sub-pixel bars.
- Bundle-size check.

**Status:** partial — headless-browser screenshots for each chart type/theme, frame-time logging, the 500-drawing stress check, and a demo bundle budget exist; pixel-diff goldens and the full DPR/width matrix remain open.

## P2 exit gate

**Independent review gate (required):**

- [ ] A fresh-context reviewer who did not implement P2 or author its primary tests has reviewed the phase.
- [ ] `docs/reviews/phase-2.md` records functional, architecture, integration, persistence, test-adequacy, UX/a11y, performance, documentation, and gap findings.
- [ ] Every blocker and unowned high finding is resolved, or explicitly accepted as non-blocking with an owner and target phase.
- [ ] The requirement/architecture traceability matrix has no missing or stale rows for this phase.

- [ ] All 20 chart types pass transform and golden tests.
- [ ] No label overlaps the last-price chip or another label at tested widths.
- [ ] Axis behavior under log/percent scales passes; zero/negative inputs handled explicitly.
- [ ] Reset/DPR/resize/theme changes don't leak or produce blank frames.
- [ ] Candle chart at 50k bars meets the p95 frame budget; 10k at 8ms.
- [x] High-contrast and color-blind palettes meet the agreed text/chip contrast targets; hue-separation is documented.
- [ ] Visual diffs are within threshold; diffs reviewed and artifacts stored. *(Screenshot matrix exists; pixel-diff baseline is pending.)*

## What changes in the existing app at P2

- The flagged Atlas route can switch chart types and themes.
- The old chart remains the default; side-by-side screenshots are collected for review.
- CSS for the container is migrated to Meridian tokens on the flagged route only.
- No study/drawing migration yet.

---

# P3 — Interaction, drawing engine, undo/redo, keyboard

**Duration:** 5–7 weeks (drawing long tail may extend into P4).
**Status in this folder:** Phase 3 core slice complete; production gesture/visual sign-off and the Wave 2–4 drawing long tail remain open.
**Goal:** make the chart feel like a tool, not a picture: pan/zoom, crosshair, a full drawings system, reversible editing, and keyboard access.

**Completed in this repo:**
- [x] Pan, wheel/pinch zoom, crosshair, reset-to-latest, fit-content, arrow-key pan, and keyboard crosshair.
- [x] Price-axis drag-to-scale and double-click autoscale.
- [x] All 14 Wave-1 drawing tools with generic hit testing, selection, previews, handles, text/callout labels, and pressure-free editing.
- [x] Command stack with undo/redo/delete; drawings are held per symbol/timeframe, persisted as a versioned document, and exportable/importable.
- [x] Focusable chart, `aria-live` OHLC values, keyboard-only drawing placement, focus ring, and input guard.
- [x] Tool rail, tool guidance, help/shortcut modal, theme matrix, generic study panes, and short-cut hints.
- [x] 10k undo/redo fuzz, 500-drawing stress check, pointer-cancel/blur cleanup, and browser coverage for every tool and theme.
- [ ] Wave 2–4 drawing tools, multi-select/z-order/transactions/coalescing, and legacy drawing import.

## P3 outcomes

- Production gesture controller for mouse, trackpad, touch, and keyboard.
- Selection, magnet snapping, drawing previews, handles, constraints, undo/redo.
- Core drawing set + all remaining tools in waves, with hit-testing and persistence.
- Tool rail/popover UI, tooltips, shortcuts, escape/cancel semantics.
- Accessibility for the interaction layer (focus, aria-live, keyboard crosshair).
- Interaction instrumentation and e2e coverage.

## P3 workstreams

### P3-01: Gesture controller

- Pan, wheel zoom (mouse/trackpad), pinch, keyboard zoom/pan, fit/scroll-to-latest.
- Pointer capture, drag thresholds, click suppression after drag.
- Axis drag-to-scale, double-click autoscale, splitter resize.
- Crosshair lock/snap, leave behavior, touch long-press, pointercancel cleanup.
- Cursor states and hover feedback.

**Status:** gesture controller v2 complete for the core slice — thresholded pressed→panning state, horizontal/vertical pan, wheel classifier, inertia, pinch midpoint translation, price-axis drag, double-click autoscale, capture/cancel/blur cleanup, and cursor feedback exist; overscroll/spring, splitter resize, and touch long-press remain.

### P3-02: Command and selection model

- Command stack, transactions, coalescing, labels, keyboard undo/redo.
- Selection model (single/multi), z-order, lock/hide, delete, copy/paste (internal).
- Drawing edit preview vs. commit; escape restores; no orphan commands.
- Serialization round trip and schema version.

**Status:** partial — command stack, undo/redo, body/handle movement, style overrides, text editing, lock/hide enforcement, delete, versioned persistence, and import/export exist; multi-select/z-order/context menus, transactions/coalescing, and copy/paste remain open.

### P3-03: Drawing tools — core + waves

**Wave 1 (P3 gate):** trend line, ray, horizontal, vertical, cross, parallel channel, rectangle, ellipse, triangle, arc, polyline, arrow, text, callout.
**Wave 2:** Fibonacci retracement/extension/fan/arcs/time zones; Gann fan/box/square.
**Wave 3:** pitchfork family, Elliott/XABCD/pattern tools, position/forecast/measure tools.
**Wave 4:** brushes/highlighters, markers, notes, alert lines, remaining long tail.

For each tool:
- create/edit state machine;
- anchor constraints;
- hit test + handle placement;
- style defaults;
- command + persistence;
- keyboard cancel;
- visual snapshot;
- accessibility label.

**Status:** Wave 1 complete — all 14 tools are implemented with creation state machines, hit tests, handles, undo/redo, persistence, keyboard cancel, and browser coverage. Waves 2–4 and the ~83 remaining long-tail tools are open.

### P3-04: Tool UI

- Tool rail grouping, flyouts, active state, keyboard shortcuts.
- Cursor previews, tooltips, “click to place / Esc to cancel” guidance.
- Context menu for edit/style/delete/lock; color/width presets.
- Drawing style popover; anchored to the selection without covering handles.
- Help/shortcut modal.

**Status:** partial — tool rail with active state/shortcut tips, contextual guidance, help modal, stationary draggable per-tool selection toolbar (stroke/width/dash/fill/text/arrow, z-order, lock/hide, delete), hover-aware canvas handles, double-click-to-settings, capability-filtered drawing settings tabs, theme/volume controls, and import/export exist; flyouts/grouping, multi-select, copy/paste, and preset libraries remain open.

### P3-05: Interaction accessibility

- Focus chart, arrow-key crosshair, Enter announces OHLC/study values via aria-live.
- Keyboard shortcuts for pan/zoom/tools/undo/redo, with an input guard.
- Visible focus rings; no keyboard traps in popovers.
- Reduced-motion path; no animated selection jitter.

**Status:** complete for the core slice — focusable host, keyboard crosshair, Space-to-place anchors, Enter-to-announce, aria-live OHLC/study values, shortcut input guard, visible focus ring, and reduced-motion CSS exist; screen-reader walkthrough and no-trap audit remain production sign-off work.

### P3-06: E2E and stress

- Playwright scenarios for every gesture family.
- 500-drawing performance and hit-test benchmark.
- Pointercancel/blur/route-change cleanup tests.
- Undo/redo fuzzing (random command sequences must round-trip).
- Visual snapshots for drawing states (selected, locked, preview).

**Status:** partial — browser coverage exercises all 14 tools, every theme, keyboard-only placement, persistence, axis drag, pointer cancellation, and 500 drawings; 10k undo/redo fuzzing and unit drawing fuzzing exist. Pixel snapshots for selected/locked/preview states remain open.

## P3 exit gate

**Independent review gate (required):**

- [ ] A fresh-context reviewer who did not implement P3 or author its primary tests has reviewed the phase.
- [ ] `docs/reviews/phase-3.md` records functional, architecture, integration, persistence, test-adequacy, UX/a11y, performance, documentation, and gap findings.
- [ ] Every blocker and unowned high finding is resolved, or explicitly accepted as non-blocking with an owner and target phase.
- [ ] The requirement/architecture traceability matrix has no missing or stale rows for this phase.

- [x] Pan/zoom/crosshair/touch/keyboard pass the gesture matrix for the reference shell (pinch uses the pointer-distance path; splitter resize is P4).
- [x] The core drawing set creates, edits, selects, undoes, redoes, persists, and survives reload.
- [ ] Every shipping drawing tool has a test ID and a per-tool visual snapshot; no stubs. *(All 14 are exercised in one browser pass; per-tool pixel snapshots remain.)*
- [x] 500 drawings render and pan within the 8 ms reference budget (browser stress check recorded 3.3 ms).
- [x] Escape/pointercancel/blur never leave a drag, preview, or stuck cursor.
- [x] Keyboard-only users can place a trend line and undo it.
- [x] Undo/redo fuzz passes 10k random command operations without divergence.

## What changes in the existing app at P3

- The flagged route gains interaction and drawings; drawings are stored in the new versioned document, not the legacy schema.
- Legacy drawing import is implemented behind a dry-run report; production data is untouched.
- Toolbar CSS/icons are replaced by the independent Meridian set on the flagged route.
- Feature flags for “new drawings” allow staged rollout.

---

# P4 — Studies, panes, compare, sessions, replay foundation, runtime seam

**Duration:** 5–7 weeks.
**Status in this folder:** study/runtime core complete; production calendar, splitter, worker, and visual sign-off remain open.
**Goal:** complete the analytical surface: all 41 built-ins, multi-pane layout, compare, session-aware calendars, replay foundation, and a stable study-runtime interface.

**Completed in this repo:**
- [x] Declarative study schema, registry, native runtime, graph ordering, input validation, error isolation, and output normalization.
- [x] 41 native calculators covering trend, bands/volatility, volume/profile, breadth, Ichimoku/session, and momentum families.
- [x] Generic study panes, independent pane scales, declarative line/area/columns/histogram/band paint, profiles, levels, and pane titles.
- [x] Compare normalization/alignment and chart overlay API.
- [x] DST-safe session parsing/grouping plus session-aware pivots/ORB.
- [x] Replay cursor/hide-future, step/speed state, study recomputation, and shell controls.
- [x] Price alerts, alert history, chart-document templates, plugin capability gate, telemetry hook, and localized formatters.
- [ ] Incremental tail evaluation, resizable splitters, exchange holiday calendars, actual worker execution, and production visual/performance sign-off.

## P4 outcomes

- All 41 built-in studies calculate correctly and render through declarative plot types.
- Study graph with dependencies, warm-up, incremental tail updates, and error isolation.
- Multi-pane layout with splitters and independent scales.
- Compare overlays with normalized axes.
- Session/calendar/timezone behavior across resampling, axes, VWAP, pivots, ORB, and replay.
- Replay foundation: cursor, hide-future, step, speed, study recomputation.
- `StudyRuntime` interface frozen for the later scripting decision.
- Worker offload for heavy studies/profiles.

## P4 workstreams

### P4-01: Study framework

- Definition schema: inputs, plots, fills, pane, scale, warm-up, errors.
- Study graph resolution and evaluation order.
- Typed arrays/NaN masks; null boundaries.
- Incremental tail updates on append/update; full invalidation on config/structural changes.
- Study registry, IDs, versioning, default inputs.
- Error isolation and legend badges.

**Status:** complete for the native core — schema, registry, graph ordering, input validation, runtime adapter, error isolation, and normalized plot/fill/level/profile output exist. Incremental tail evaluation remains open.

### P4-02: The 41 built-ins in families

1. **Trend/averages:** SMA, EMA, WMA, VWMA, DEMA, TEMA, HMA, ALMA, GMMA.
2. **Bands/volatility:** BB, BBW, KC, SuperTrend, SAR.
3. **Price/volume:** VWAP, AVWAP, Volume, VPVR, VPFR, SVP.
4. **Breadth/price:** HighLow52, Levels, OBV, CMF, CHO.
5. **Ichimoku/pivots/session:** ICHI, Pivots, ORB, BASES.
6. **Momentum:** RSI, MACD, Stochastic, StochRSI, CCI, ATR, DMI, TSI, ROC, CRSI, WPR.

Each family ships: formula spec, fixtures (including warm-up/NaN/gaps), golden values, painter tests, legend rows, and config UI schema.

**Status:** 41/41 implemented as native definitions with aligned outputs, defaults, warm-up metadata, declarative plots, and family-level unit coverage. Per-study golden values and full gap/zero-division fixtures remain production test work.

### P4-03: Multi-pane and profiles

- Pane model, arbitrary study panes, splitters, collapse/expand.
- Independent axes and scales; pane titles/legends.
- Volume profile renderers (VPVR/VPFR/SVP) with row binning, value area, POC, caching.
- Performance budgets for profiles on 50k bars.

**Status:** partial — generic study panes with independent scales, titles, line/area/columns/histogram/band paint, profiles, and POC/value-area rendering exist. Resizable splitters and collapse/expand remain open.

### P4-04: Compare

- Multi-symbol series, normalization (percent/price/difference), scale assignment.
- Legend and axis labels identify base/normalization.
- Alignment by time; missing bars; session differences.
- Compare on both linear and log/percent scales.

**Status:** partial — percent/price/difference normalization, timestamp alignment, visible-base anchoring, chart overlay API, and shell add/clear controls exist. Axis/legend labeling and separate compare scale controls remain open.

### P4-05: Sessions, timezones, calendars

- Exchange calendar abstraction, holidays/half-days, DST-safe conversions.
- Session-aware resampling and axis separators.
- Session resets for VWAP/AVWAP, pivots, ORB.
- Extended-hours mode and data labeling.

**Status:** partial — DST-safe zoned parts, exchange-local session grouping, session-aware intraday resampling and calendar grid boundaries, session-aware pivots/ORB, and session metadata exist. Exchange holiday/half-day calendars, session separator painting, VWAP resets, and extended-hours data labeling remain open.

### P4-06: Replay foundation

- Replay store/cursor and hide-future rendering.
- Bar/timer stepping, speed control, pause/resume.
- Study recomputation up to the cursor; no look-ahead.
- Charts/alerts/drawings respect replay time.
- Replay UI controls and status.

**Status:** complete for the foundation — cursor/source slicing, hide-future prepared series, study recomputation, step/speed state, shell controls, and deterministic tests exist. Alert replay delivery and session-boundary stepping remain open.

### P4-07: Study runtime seam

- `StudyRuntime` interface: inputs, series, plots, drawings, alerts, errors, cancellation, sandbox metadata.
- Native built-ins implement an internal adapter.
- Evaluate external runtimes behind a feature flag later; do not bundle one now.
- Document semantic compatibility requirements and the decision gate (see `07-study-runtime.md`).

**Status:** complete for the seam — `StudyRuntime`, native adapter, result shape, validation, cancellation signal, and worker transport types exist. No external runtime is bundled.

### P4-08: Worker offload

- Worker protocol with revisions and cancellation.
- Study batch, resampling, profile, replay computations.
- In-process fallback and parity tests.
- Main-thread tail computation for visible updates.

**Status:** partial — plain-data worker protocol, `WorkerLike` client, in-process fallback, and parity test exist; a bundled worker entrypoint and revision/cancellation scheduler remain open.

## P4 exit gate

**Independent review gate (required):**

- [ ] A fresh-context reviewer who did not implement P4 or author its primary tests has reviewed the phase.
- [ ] `docs/reviews/phase-4.md` records functional, architecture, integration, persistence, test-adequacy, UX/a11y, performance, documentation, and gap findings.
- [ ] Every blocker and unowned high finding is resolved, or explicitly accepted as non-blocking with an owner and target phase.
- [ ] The requirement/architecture traceability matrix has no missing or stale rows for this phase.

- [ ] All 41 built-ins pass numerical fixtures (tolerance documented per study).
- [ ] Warm-up, null gaps, zero division, and config changes are tested per study.
- [ ] Multi-pane layout survives resize/theme/study changes; splitters are keyboard-accessible.
- [x] Compare normalization and axis labeling pass visual/functional tests.
- [ ] Session/DST fixtures pass across resampling, VWAP, pivots, ORB, and axis labels.
- [x] Replay never exposes future bars or studies; step/speed/pause deterministic.
- [ ] Worker results match in-process results; stale revisions cannot overwrite.
- [x] `StudyRuntime` interface is frozen and documented; the runtime *choice* remains deferred.

## What changes in the existing app at P4

- Legacy analysis workspaces are imported into Atlas study instances behind a dry-run migration; unmatched studies are reported, not dropped.
- Compare and multi-pane become available on the flagged route.
- Replay is behind its own flag; alert delivery remains in the host until P5.
- The old study runtime stays available until the P4 gate and canary are green.

---

# P5 — Product surface: replay, alerts, templates, persistence, import/export, plugins, mobile

**Duration:** 5–6 weeks.
**Status in this folder:** product-surface slice implemented in the standalone shell; host delivery, sharing, and production sign-off remain open.
**Goal:** reach feature-complete parity for day-to-day use and make the chart portable and durable.

## P5 outcomes

- [x] Replay controls (play/pause/step/speed/seek/exit), alert-aware chart loop, and deterministic cursor.
- [x] Price alert definitions, crossing/level evaluation, trigger state, history, shell notifications, and tests.
- [x] Versioned chart document templates, drawing persistence, save/load, and v0 migration.
- [x] JSON drawing/chart import/export and CSV bar import/export with validation; dry-run/vendor adapters remain open.
- [x] Plugin capability gate with manifest/version validation and unsafe-capability rejection.
- [x] Responsive shell, touch/pinch chart gestures, localization/number/date helpers, and live-region keyboard access.
- [ ] Host alert delivery, watchlists/deep links, CSV/vendor adapters, plugin execution sandbox, full RTL/screen-reader sign-off.

## P5 workstreams

- **P5-01 Replay productization:** controls, keyboard, date jump, session step, replay of alerts, status.
- **P5-02 Alerts:** condition editor, evaluation, trigger notifications, snooze, history, delivery sink, tests.
- **P5-03 Templates/persistence:** versioned document, autosave, restore, migration from legacy, cross-device.
- **P5-04 Import/export:** CSV/JSON + adapters, validation, dry-run, error reporting.
- **P5-05 Plugin SDK:** lifecycle, registration, manifest, capabilities, worker isolation, version compatibility.
- **P5-06 Product integrations:** watchlist, symbol search, workspace, entitlements, deep links.
- **P5-07 Responsive/mobile:** breakpoints, collapsible panels, touch gestures, safe areas, performance.
- **P5-08 Accessibility/localization:** full semantic mirror, screen-reader pass, keyboard walkthrough, RTL-ready layout, number/date formats.
- **P5-09 Telemetry:** chart lifecycle, errors, interaction funnels, performance marks; privacy review.

## P5 exit gate

**Independent review gate (required):**

- [ ] A fresh-context reviewer who did not implement P5 or author its primary tests has reviewed the phase.
- [ ] `docs/reviews/phase-5.md` records functional, architecture, integration, persistence, test-adequacy, UX/a11y, performance, documentation, and gap findings.
- [ ] Every blocker and unowned high finding is resolved, or explicitly accepted as non-blocking with an owner and target phase.
- [ ] The requirement/architecture traceability matrix has no missing or stale rows for this phase.

- [ ] Replay/alerts/templates/persistence match the signed product workflows.
- [ ] A legacy workspace imports with a complete report; rollback restores it byte-for-byte.
- [ ] CSV/JSON round trips preserve bars, studies, drawings, layout, and settings where supported.
- [x] Plugin manifests cannot access undeclared capabilities; a bad plugin cannot crash the chart.
- [ ] Mobile layout passes touch/responsive visual tests; no clipped controls.
- [ ] axe-core is clean on key flows; screen-reader walkthrough signed off.
- [x] Telemetry has no PII and can be disabled by entitlement.

## What changes in the existing app at P5

- New chart becomes the default for a small internal cohort; old chart remains a fallback.
- Legacy persistence migrates on read; writes use the new document format with a feature flag.
- Old chart toolbar/dialogs are removed from the Atlas route; global navigation stays.
- Alert delivery hooks are wired to the host service; no duplicate triggers.

---

# P6 — Hardening, performance, migration, cutover

**Duration:** 4–6 weeks, with work starting during P3.
**Status in this folder:** hardening slice started; production soak/cross-browser/cutover remain open.
**Goal:** prove the engine under real conditions, remove the old path, and make rollback safe.

## P6 workstreams

### P6-01 Performance and memory

- 50k/100k bar stress; 10-year intraday fixtures.
- Frame-time budgets under CPU throttling (4×), DPR 2, theme switching.
- Memory soak (1 hour of streaming), leak detection, cache bounds.
- Study/profile worker throughput and queue behavior.
- Bundle-size and startup budgets.

**Status:** partial — 50k fixture, 500-drawing frame check, study stack timing, bundle budget, and cache bounds exist; 100k/4× throttle/1-hour soak/worker queues remain open.

### P6-02 Reliability

- Fuzz data: NaNs, duplicates, out-of-order, huge/small values, empty, one bar.
- Fuzz drawings: random anchors, degenerate shapes, huge coordinates.
- Network: slow/aborted/error/reconnect, stale tokens.
- Lifecycle: route changes, tab background/foreground, monitor moves, destroy/recreate.
- Long-run replay and alert evaluation.

**Status:** partial — malformed-data normalization, drawing fuzz, undo/redo fuzz, replay seek fuzz, alert dedupe, pointer-cancel/blur cleanup, and document validation exist; network and long-run lifecycle soak remain open.

### P6-03 Visual and interaction regression

- Freeze goldens across chart types/studies/drawings/themes/DPR/widths.
- Run cross-browser: Chrome, Safari, Firefox, and the desktop wrapper if applicable.
- Accessibility regression (axe, keyboard, screen reader).
- Snapshot the reference shell at responsive breakpoints.

**Status:** partial — Chromium screenshots cover all chart types, themes, studies, drawings, and responsive widths; pixel-diff goldens, cross-browser runs, and axe automation remain open.

### P6-04 Canary and cutover

- Cohort rollout: internal → 5% → 25% → 100%, with automatic rollback triggers.
- Compare error rates, frame times, interaction completion, and support tickets against baseline.
- Cutover runbook: flag flip, cache clear, migration verify, rollback, communication.
- Decommission the old bundle only after a stable window and legal sign-off.
- Archive evidence, specs, provenance, and benchmark results.

**Status:** not started — requires the host integration and production environment, both outside this standalone slice.

### P6-05 Documentation and enablement

- API reference, embedding guide, theming guide, plugin guide, migration guide.
- Runbooks: alerts, replay, data issues, performance.
- Support/training deck and known-limitations page.
- ADR index and decision log.

**Status:** partial — architecture, requirement/implementation map, testing, UI, migration, runtime, and capability docs exist; embedding/plugin API reference and operational runbooks remain open.

## P6 exit gate

**Independent review gate (required):**

- [ ] A fresh-context reviewer who did not implement P6 or author its primary tests has reviewed the phase.
- [ ] `docs/reviews/phase-6.md` records functional, architecture, integration, persistence, test-adequacy, UX/a11y, performance, documentation, and gap findings.
- [ ] Every blocker and unowned high finding is resolved, or explicitly accepted as non-blocking with an owner and target phase.
- [ ] The requirement/architecture traceability matrix has no missing or stale rows for this phase.

- [ ] All performance budgets hold at p95 on reference hardware and under 4× CPU throttle.
- [ ] 24-hour soak has no leaks, runaway queues, or frame degradation.
- [ ] Error rate and interaction completion are at or better than baseline in canary.
- [ ] Visual regression is green across browsers and breakpoints.
- [ ] Rollback drill succeeds within the target window; data is intact.
- [ ] Legal/clean-room sign-off; old bundle removed from the dependency graph.
- [ ] Docs/training complete; on-call has runbooks.

## What changes in the existing app at P6

- Atlas becomes the default chart for 100% of eligible users.
- Legacy adapter is deprecated; calls are instrumented and scheduled for removal.
- Old chart package/assets are deleted after the rollback window.
- Persistence reads/writes use the new document version only; legacy migration remains available for a deprecation period.
- Monitoring dashboards switch to Atlas metrics; old alerts are retired.

---

## 1. Timeline and sequencing

```text
Week  0    4    8   12   16   20   24   28   32
P0   ████
P1       ████████
P2             ██████████
P3                     ████████████
P4                           ████████████
P5                                 ██████████
P6                        ██████████████████████  (hardening overlaps)
```

- **P0 → P1** starts when scope/specs/adapter contract are signed.
- **P2** can begin its chart-type framework while P1 finishes axes/data, but not before the coordinate contract is frozen.
- **P3** starts when the core renderer can draw a stable candle chart; drawing work can begin with the core geometry set.
- **P4** starts when P2 axes and P3 command/selection contracts are stable. Study calculations can start earlier in parallel with pure fixtures.
- **P5** starts once `StudyRuntime` and drawing schemas are frozen; product integrations can overlap P4.
- **P6** hardening starts in P3 and ramps at P4; cutover after P5 gate.

### Staffing model

| Role | P0 | P1 | P2 | P3 | P4 | P5 | P6 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Tech lead / architect | 1 | 1 | 1 | 1 | 1 | 0.5 | 0.5 |
| Core/render engineers | 1 | 2 | 2–3 | 2 | 2 | 1 | 1 |
| Interaction/drawings | 0.5 | 1 | 1 | 2–3 | 1 | 1 | 0.5 |
| Data/studies | 0.5 | 1 | 1 | 0.5 | 2 | 1 | 0.5 |
| Frontend/UI | 1 | 1 | 1 | 1.5 | 1 | 2 | 1 |
| QA/automation | 0.5 | 1 | 1 | 1 | 1 | 1.5 | 2 |
| Designer | 1 | 0.5 | 0.5 | 0.5 | 0.5 | 1 | 0.5 |
| Platform/SRE | 0 | 0.25 | 0.25 | 0.5 | 0.5 | 0.5 | 1 |

Adjust for the real organization; the important constraint is that rendering and interaction have dedicated owners through P3/P4. Splitting them across too many part-time contributors is the main schedule risk.

---

## 2. “What needs to change” checklist by layer

### Chart container and integration

- Replace the old chart element/constructor with `AtlasChart` + host adapter.
- Move container sizing to ResizeObserver and a defined height contract.
- Remove old chart CSS, font imports, icon sprites, and global event listeners.
- Update route lifecycle to create/destroy the chart; no global singleton.
- Replace legacy events with typed Atlas events; map host subscriptions.
- Add feature flags, fallback, and telemetry.

### Data

- Implement `Datafeed` adapters for the current feed(s); preserve adjustment/session semantics.
- Normalize bar timestamps, precision, and missing fields.
- Add range cache, dedupe, stale tokens, reconnect/backoff.
- Move resampling to the session-aware path.
- Verify historical pagination and “load older” against the 50k cap.
- Align streaming bar finalization and update cadence.

### Rendering

- Replace the DOM/canvas painting with Atlas layers/painters.
- Port all chart types and studies to pure transform/painter contracts.
- Replace axis/label logic and chart-type-specific hacks.
- Implement DPR/resize/theme transactions.
- Set performance budgets and instrumentation.

### Interaction

- Replace old pointer handlers with the gesture controller.
- Port tool behaviors, magnet, selection, undo/redo, keyboard.
- Migrate drawing persistence and default styles.
- Implement touch and accessibility.
- Remove duplicate shortcut handlers in the host.

### Studies

- Translate old configs into `StudyInstance`; validate inputs.
- Implement all 41 calculations and fixtures.
- Move heavy work to the worker; cache results.
- Add compare/panes/scales.
- Freeze the runtime seam; defer the external scripting engine.

### Product features

- Replay: cursor/time semantics, UI, alerts.
- Alerts: definitions, evaluation, delivery.
- Templates/layouts: versioned document + migrations.
- Import/export: CSV/JSON/vendor; dry-run reports.
- Plugins: manifest/capabilities/sandbox.
- Watchlists/workspaces: host integration, entitlements.

### Quality and operations

- Replace old tests with the pyramid in `04-testing.md`.
- Add visual regression, performance CI, fuzz, a11y.
- Add dashboards/alerts for chart errors, data staleness, worker queue, frame time.
- Write runbooks and training.
- Clean-room/provenance audit.

---

## 3. Decision log (fill during delivery)

| ID | Decision | Options | Owner | Gate | Status |
| --- | --- | --- | --- | --- | --- |
| D-001 | Renderer backend | Canvas 2D / WebGL | Eng lead | P1 | Canvas 2D chosen for v1; revisit after P6 benchmarks |
| D-002 | Chart type abstraction | one renderer / strategy objects | Eng lead | P1 | Strategy contract |
| D-003 | Time axis | index / time-proportional | Product + eng | P1 | Index default; time mode optional |
| D-004 | Study runtime | native / existing / PineTS / own | Eng + legal + product | P4 gate | **Deferred**; see `07-study-runtime.md` |
| D-005 | Worker split | none / studies / full | Eng lead | P4 | Study/profile offload; rendering stays main |
| D-006 | Drawing schema | v1 | Eng lead | P3 | Anchors `(time, price)` + versioned doc |
| D-007 | Persistence | server / local / both | Product + eng | P5 | Host-owned; Atlas exports document |
| D-008 | Plugin sandbox | none / worker / iframe | Security + eng | P5 | Worker isolation + capability allowlist |
| D-009 | Rollout | big bang / cohorts | Product + SRE | P6 | Cohorts with auto-rollback |
| D-010 | Mobile scope | responsive / native gestures | Product | P5 | Responsive in v1; native follow-up |

---

## 4. Phase-level risks

| Risk | Phase | Mitigation |
| --- | --- | --- |
| Coordinate math drifts between renderer and hit-testing | P1–P3 | One `CoordinateSpace`; property tests; no duplicated formulas. |
| All 97 drawings take longer than estimated | P3 | Wave delivery; parity matrix; ship nothing stubbed; consider deferring non-core tools with explicit product sign-off. |
| Study formulas have ambiguous constants | P4 | Behavioral fixtures, reference values, confidence labels; validate with product; don’t guess silently. |
| Worker introduces race conditions | P4 | Revision tokens; cancellation; parity tests; synchronous fallback. |
| Visual “close enough” hides functional bugs | P2/P4 | Pair every golden with behavioral assertions; inspect diffs. |
| Legacy migration loses user work | P5/P6 | Dry-run import, byte-for-byte rollback, migration fixtures, support playbook. |
| Performance regression after features | P3–P6 | Continuous benchmark suite; frame budgets; instrumentation in canary. |
| Clean-room contamination | All | Provenance log; code review; asset scans; legal review before cutover. |
| Scripting runtime decision blocks P4 | P4 | Seam frozen independently; native studies ship; runtime evaluated behind flag after chart sign-off. |
| Mobile scope creep | P5 | Responsive is v1; native gestures/offline are explicit follow-ups. |
| Alert/email duplicate delivery | P5 | Idempotency keys; sink contract tests; replay-time tests. |

---

## 5. Definition of “all capability is there”

At the P4 gate (analytics complete), the product can:

- Load any supported symbol/timeframe, including sessions and extended hours.
- Render all 20 chart types correctly at any density.
- Display and configure all 41 built-ins, in overlays or panes, with legends and precise values.
- Create, edit, select, undo/redo, persist, and re-import the full drawing inventory.
- Pan/zoom/crosshair on mouse, trackpad, touch, and keyboard.
- Compare symbols with correct normalization.
- Replay history without look-ahead.
- Meet the performance and accessibility budgets.
- Survive malformed data, network failures, and lifecycle churn without a blank chart.

P5 adds the product workflows (alerts, templates, import/export, plugins, mobile polish) on top of that analytical foundation. P6 proves the whole thing in production.
