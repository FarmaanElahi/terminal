# Phase plan: from reference spike to production cutover

This is the delivery plan for replacing the observed charting bundle with Atlas. It is ordered so that the riskiest contracts (data, coordinates, rendering, commands) are proven before breadth work begins. Durations are planning ranges for a team of roughly **3–4 senior engineers, one product designer, and one QA/automation engineer**, with part-time platform/security/legal support. Parallelism is noted; do not parallelize work that depends on an unfrozen contract.

**Total:** 24–32 weeks after P0, depending on the drawing/study long tail and whether replay/alerts are in the first launch. The critical path is P1 → P2 → P3 → P4.

---

## 0. How to read a phase

Every phase has:

- **Outcome:** the user-visible or contract-level result.
- **Workstreams:** concrete work items with stable IDs.
- **Deliverables:** code, documents, fixtures, instrumentation.
- **Exit gate:** binary criteria; no “mostly done.”
- **Primary tests:** the minimum test evidence for the gate (full matrix in `04-testing.md`).
- **What changes:** how this phase touches the existing application.
- **Risks/unknowns:** what to de-risk before moving on.

A phase can end with known non-blocking polish, but it cannot end with an unfrozen public contract or an untested critical path.

---

# P0 — Evidence, contract, spike, and guardrails

**Duration:** 2–4 weeks.
**Status in this folder:** substantially complete as a reference prototype and plan, pending team review and host-app contract validation.
**Goal:** make the undecidable parts explicit, prove the visual interaction quality, and establish a clean-room/test-first workflow.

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

### P0-03: Reference spike

- Build a runnable chart with the intended look, interactions, and tests (this folder).
- Validate Canvas 2D layering, DPR, pan/zoom anchoring, crosshair, drawings, undo/redo, study toggles, themes, responsive shell.
- Measure first paint and interaction frame times on a mid-range laptop.
- Use it for stakeholder review and as a visual north star for P1/P2.

**Deliverable:** `packages/charts/dist/atlas-chart.html` + screenshots + 35 tests.
**Test:** `pnpm --filter @terminal/charts check`; manual review of dark/light, drawing, popover, weekly.

### P0-04: Test harness and CI skeleton

- Pin Node/browser versions; install Vitest, fast-check, Playwright, pixelmatch, axe-core.
- Provide seeded fixtures and a screenshot helper with fixed timezone/DPR/fonts.
- Add CI jobs: lint/typecheck, unit, browser, visual (allowlist), bundle-size budget.
- Establish flake policy: retries only for environment, not for timing bugs; quarantine with an owner and expiry.

**Deliverable:** CI green on the spike; artifacts for screenshots/traces.
**Test:** a deliberately broken test fails the pipeline; a flaky test is quarantined, not ignored.

### P0-05: Host integration contract

- Inventory how the current app instantiates the chart, feeds data, persists state, handles events, and styles the container.
- Define the adapter surface and a compatibility matrix.
- Decide the rollout unit (route, entitlement, user cohort) and fallback.
- Capture baseline analytics for chart interactions and errors.

**Deliverable:** adapter RFC + integration test plan.
**Test:** contract tests against mocked host calls; no direct dependency on the old bundle in new code.

### P0-06: Clean-room and legal guardrails

- Provenance log for every artifact: source, date, observer, classification.
- Rules: no copying source/assets/fonts/icons/trade dress; no decompiling beyond permitted observation; all implementation from specs.
- Review the candidate scripting runtime (e.g. PineTS) license separately; do not bundle it during P0.
- Name/design review for Atlas/Meridian.

**Deliverable:** signed clean-room policy and provenance log.
**Test:** audit sample of code/specs for provenance; asset scan for forbidden files.

## P0 exit gate

- [ ] Scope and parity matrix approved; launch vs. later items explicit.
- [ ] Specs exist for all launch items; unknown list has validation owners.
- [ ] Spike demonstrates the interaction and aesthetic bar; no console errors.
- [ ] 35+ unit tests and browser verification pass in CI.
- [ ] Host adapter contract and rollout/fallback plan approved.
- [ ] Clean-room policy signed; no proprietary code/assets in the repo.
- [ ] Performance baseline recorded (first paint, pan/zoom, memory).

## What changes in the existing app at P0

Nothing in production. The host app gets an integration spike behind a local flag or a separate route; the old chart remains the default.

---

# P1 — Core model, scales, layout, data adapters, render skeleton

**Duration:** 4–5 weeks.
**Goal:** a headless, deterministic engine that can load data, lay out a chart, and render a correct candlestick chart with axes from the host adapter. This is the foundation every later phase depends on.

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

### P1-02: Data model and normalization

- `Bar`, `SeriesKey`, `SymbolInfo`, `Timeframe`, session metadata.
- Validate OHLCV, sort/dedupe, handle null/undefined, precision, and time units (ms vs s).
- Windowed store with cap and prepend rebasing.
- Range cache + in-flight dedupe + stale request tokens.
- Mock feed with deterministic 2k/50k fixtures and a streaming tick generator.

### P1-03: Scales and viewport

- Time scale: index ↔ x, zoom anchor, pan, clamp, visible count, right offset, fit content.
- Price scale: linear/log/percent, autoscale with padding, manual range, ticks, label precision.
- Per-pane scales (interface now; used in P4).
- Edge cases: flat series, one bar, zero/negative prices in log mode, enormous ranges, tiny ranges, fractional prices.

### P1-04: Layout and coordinate transforms

- Compute pane rectangles, axis boxes, price-axis width from label metrics, time-axis height.
- Container resize + DPR handling.
- Central `CoordinateSpace` used by renderers and hit-testing.
- Baseline mini-layout for RSI pane (even before real studies) to validate the pane split.

### P1-05: Renderer skeleton

- Layer stack with 4 canvases (base/data/drawings/interaction), DPR resize, dirty bits.
- Grid, background, axes, candles, volume placeholder, watermark.
- Crosshair lines and chips on the interaction layer.
- Theme resolution and dark/light.
- A simple legend DOM shell driven by throttled chart state.

### P1-06: Lifecycle and React shell

- `AtlasChart` create/ready/destroy; ResizeObserver; visibility handling.
- React provider/hooks for symbol, timeframe, theme, study toggles (static), and status.
- Mount/unmount stress test; no detached canvases or timers.
- Error boundary for chart failures; fallback to a safe empty state.

### P1-07: Host adapter v0

- Legacy-compatible `setSymbol`, `setResolution`, `setTheme`, event subscriptions.
- Translate the host’s feed into `Datafeed`; map old bar payloads.
- Feature flag: `atlas.enabled`; if false, initialize the old chart.
- Instrument adapter calls and errors.

## P1 deliverables

- `@atlas/core`, `@atlas/data`, `@atlas/render`, `@atlas/chart`, `@atlas/react` initial packages.
- A demo route that renders NVDA/AAPL daily candles from the host adapter.
- Fixtures: 2k bars, 50k bars, empty, one bar, doji series, gap series, DST/session samples.
- API v0 documentation and a generated type report.

## P1 exit gate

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
**Goal:** complete the visual engine. Every chart type renders correctly and consistently, axes are production-grade, and visual regression is enforced.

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

### P2-03: Axes and labels

- Price tick selection and collision avoidance; last-price chip; precision rules.
- Time tick calendar-aware steps and collision avoidance; year transitions; session separators.
- Font metrics cache; axis width measurement.
- Axis drag-to-scale and double-click autoscale hooks (full interaction in P3).
- Crosshair chips on both axes; clamp behavior.

### P2-04: Volume and pane split

- Overlay volume with stable max/percentile scaling.
- Separate volume pane with independent scale and resizable split.
- Volume colors and opacity per theme.
- Pane separators and titles.

### P2-05: Theme system

- Resolve tokens for dark/light/high-contrast/color-blind.
- CSS variable export for shell; resolved objects for canvas.
- Contrast validation tests.
- Theme switch transaction; no stale colors in caches.
- Optional brand token injection via host.

### P2-06: Visual regression and renderer performance

- Golden fixtures and screenshot harness.
- DPR 1/2/3, widths 390/768/1280/1440, both themes.
- Instrument draw phases: base, series, drawings, overlay; log p95.
- Add density fallbacks for sub-pixel bars.
- Bundle-size check.

## P2 exit gate

- [ ] All 20 chart types pass transform and golden tests.
- [ ] No label overlaps the last-price chip or another label at tested widths.
- [ ] Axis behavior under log/percent scales passes; zero/negative inputs handled explicitly.
- [ ] Reset/DPR/resize/theme changes don't leak or produce blank frames.
- [ ] Candle chart at 50k bars meets the p95 frame budget; 10k at 8ms.
- [ ] Visual diffs are within threshold; diffs reviewed and artifacts stored.
- [ ] High-contrast and color-blind palettes meet contrast targets.

## What changes in the existing app at P2

- The flagged Atlas route can switch chart types and themes.
- The old chart remains the default; side-by-side screenshots are collected for review.
- CSS for the container is migrated to Meridian tokens on the flagged route only.
- No study/drawing migration yet.

---

# P3 — Interaction, drawing engine, undo/redo, keyboard

**Duration:** 5–7 weeks (drawing long tail may extend into P4).
**Goal:** make the chart feel like a tool, not a picture: pan/zoom, crosshair, a full drawings system, reversible editing, and keyboard access.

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

### P3-02: Command and selection model

- Command stack, transactions, coalescing, labels, keyboard undo/redo.
- Selection model (single/multi), z-order, lock/hide, delete, copy/paste (internal).
- Drawing edit preview vs. commit; escape restores; no orphan commands.
- Serialization round trip and schema version.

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

### P3-04: Tool UI

- Tool rail grouping, flyouts, active state, keyboard shortcuts.
- Cursor previews, tooltips, “click to place / Esc to cancel” guidance.
- Context menu for edit/style/delete/lock; color/width presets.
- Drawing style popover; anchored to the selection without covering handles.
- Help/shortcut modal.

### P3-05: Interaction accessibility

- Focus chart, arrow-key crosshair, Enter announces OHLC/study values via aria-live.
- Keyboard shortcuts for pan/zoom/tools/undo/redo, with an input guard.
- Visible focus rings; no keyboard traps in popovers.
- Reduced-motion path; no animated selection jitter.

### P3-06: E2E and stress

- Playwright scenarios for every gesture family.
- 500-drawing performance and hit-test benchmark.
- Pointercancel/blur/route-change cleanup tests.
- Undo/redo fuzzing (random command sequences must round-trip).
- Visual snapshots for drawing states (selected, locked, preview).

## P3 exit gate

- [ ] Pan/zoom/crosshair/touch/keyboard pass the gesture matrix.
- [ ] The core drawing set creates, edits, selects, undoes, redoes, persists, and survives reload.
- [ ] Every shipping drawing tool has a test ID and a visual snapshot; no stubs.
- [ ] 500 drawings pan at < 8ms/frame on the reference laptop.
- [ ] Escape/pointercancel/blur never leave a drag, preview, or stuck cursor.
- [ ] Keyboard-only users can place a trend line and undo it.
- [ ] Undo/redo fuzz passes 10k random command operations without divergence.

## What changes in the existing app at P3

- The flagged route gains interaction and drawings; drawings are stored in the new versioned document, not the legacy schema.
- Legacy drawing import is implemented behind a dry-run report; production data is untouched.
- Toolbar CSS/icons are replaced by the independent Meridian set on the flagged route.
- Feature flags for “new drawings” allow staged rollout.

---

# P4 — Studies, panes, compare, sessions, replay foundation, runtime seam

**Duration:** 5–7 weeks.
**Goal:** complete the analytical surface: all 41 built-ins, multi-pane layout, compare, session-aware calendars, replay foundation, and a stable study-runtime interface.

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

### P4-02: The 41 built-ins in families

1. **Trend/averages:** SMA, EMA, WMA, VWMA, DEMA, TEMA, HMA, ALMA, GMMA.
2. **Bands/volatility:** BB, BBW, KC, SuperTrend, SAR.
3. **Price/volume:** VWAP, AVWAP, Volume, VPVR, VPFR, SVP.
4. **Breadth/price:** HighLow52, Levels, OBV, CMF, CHO.
5. **Ichimoku/pivots/session:** ICHI, Pivots, ORB, BASES.
6. **Momentum:** RSI, MACD, Stochastic, StochRSI, CCI, ATR, DMI, TSI, ROC, CRSI, WPR.

Each family ships: formula spec, fixtures (including warm-up/NaN/gaps), golden values, painter tests, legend rows, and config UI schema.

### P4-03: Multi-pane and profiles

- Pane model, arbitrary study panes, splitters, collapse/expand.
- Independent axes and scales; pane titles/legends.
- Volume profile renderers (VPVR/VPFR/SVP) with row binning, value area, POC, caching.
- Performance budgets for profiles on 50k bars.

### P4-04: Compare

- Multi-symbol series, normalization (percent/price/difference), scale assignment.
- Legend and axis labels identify base/normalization.
- Alignment by time; missing bars; session differences.
- Compare on both linear and log/percent scales.

### P4-05: Sessions, timezones, calendars

- Exchange calendar abstraction, holidays/half-days, DST-safe conversions.
- Session-aware resampling and axis separators.
- Session resets for VWAP/AVWAP, pivots, ORB.
- Extended-hours mode and data labeling.

### P4-06: Replay foundation

- Replay store/cursor and hide-future rendering.
- Bar/timer stepping, speed control, pause/resume.
- Study recomputation up to the cursor; no look-ahead.
- Charts/alerts/drawings respect replay time.
- Replay UI controls and status.

### P4-07: Study runtime seam

- `StudyRuntime` interface: inputs, series, plots, drawings, alerts, errors, cancellation, sandbox metadata.
- Native built-ins implement an internal adapter.
- Evaluate external runtimes behind a feature flag later; do not bundle one now.
- Document semantic compatibility requirements and the decision gate (see `07-study-runtime.md`).

### P4-08: Worker offload

- Worker protocol with revisions and cancellation.
- Study batch, resampling, profile, replay computations.
- In-process fallback and parity tests.
- Main-thread tail computation for visible updates.

## P4 exit gate

- [ ] All 41 built-ins pass numerical fixtures (tolerance documented per study).
- [ ] Warm-up, null gaps, zero division, and config changes are tested per study.
- [ ] Multi-pane layout survives resize/theme/study changes; splitters are keyboard-accessible.
- [ ] Compare normalization and axis labeling pass visual/functional tests.
- [ ] Session/DST fixtures pass across resampling, VWAP, pivots, ORB, and axis labels.
- [ ] Replay never exposes future bars or studies; step/speed/pause deterministic.
- [ ] Worker results match in-process results; stale revisions cannot overwrite.
- [ ] `StudyRuntime` interface is frozen and documented; the runtime *choice* remains deferred.

## What changes in the existing app at P4

- Legacy analysis workspaces are imported into Atlas study instances behind a dry-run migration; unmatched studies are reported, not dropped.
- Compare and multi-pane become available on the flagged route.
- Replay is behind its own flag; alert delivery remains in the host until P5.
- The old study runtime stays available until the P4 gate and canary are green.

---

# P5 — Product surface: replay, alerts, templates, persistence, import/export, plugins, mobile

**Duration:** 5–6 weeks.
**Goal:** reach feature-complete parity for day-to-day use and make the chart portable and durable.

## P5 outcomes

- Full replay UX (controls, speed, jump, session boundaries).
- Alerts: definitions, evaluation, trigger states, delivery handoff, history.
- Templates/layouts and persistence with migrations.
- Import/export: CSV, JSON, vendor adapters; error reports.
- Plugin SDK for the observed plugin classes, with registration/sandbox rules.
- Watchlists/workspaces integration; deep links and state restoration.
- Responsive/mobile layout and touch refinements.
- Localization/timezone/formatting coverage.
- Accessibility pass with assistive technology.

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

- [ ] Replay/alerts/templates/persistence match the signed product workflows.
- [ ] A legacy workspace imports with a complete report; rollback restores it byte-for-byte.
- [ ] CSV/JSON round trips preserve bars, studies, drawings, layout, and settings where supported.
- [ ] Plugin manifests cannot access undeclared capabilities; a bad plugin cannot crash the chart.
- [ ] Mobile layout passes touch/responsive visual tests; no clipped controls.
- [ ] axe-core is clean on key flows; screen-reader walkthrough signed off.
- [ ] Telemetry has no PII and can be disabled by entitlement.

## What changes in the existing app at P5

- New chart becomes the default for a small internal cohort; old chart remains a fallback.
- Legacy persistence migrates on read; writes use the new document format with a feature flag.
- Old chart toolbar/dialogs are removed from the Atlas route; global navigation stays.
- Alert delivery hooks are wired to the host service; no duplicate triggers.

---

# P6 — Hardening, performance, migration, cutover

**Duration:** 4–6 weeks, with work starting during P3.
**Goal:** prove the engine under real conditions, remove the old path, and make rollback safe.

## P6 workstreams

### P6-01 Performance and memory

- 50k/100k bar stress; 10-year intraday fixtures.
- Frame-time budgets under CPU throttling (4×), DPR 2, theme switching.
- Memory soak (1 hour of streaming), leak detection, cache bounds.
- Study/profile worker throughput and queue behavior.
- Bundle-size and startup budgets.

### P6-02 Reliability

- Fuzz data: NaNs, duplicates, out-of-order, huge/small values, empty, one bar.
- Fuzz drawings: random anchors, degenerate shapes, huge coordinates.
- Network: slow/aborted/error/reconnect, stale tokens.
- Lifecycle: route changes, tab background/foreground, monitor moves, destroy/recreate.
- Long-run replay and alert evaluation.

### P6-03 Visual and interaction regression

- Freeze goldens across chart types/studies/drawings/themes/DPR/widths.
- Run cross-browser: Chrome, Safari, Firefox, and the desktop wrapper if applicable.
- Accessibility regression (axe, keyboard, screen reader).
- Snapshot the Meridian UI at responsive breakpoints.

### P6-04 Canary and cutover

- Cohort rollout: internal → 5% → 25% → 100%, with automatic rollback triggers.
- Compare error rates, frame times, interaction completion, and support tickets against baseline.
- Cutover runbook: flag flip, cache clear, migration verify, rollback, communication.
- Decommission the old bundle only after a stable window and legal sign-off.
- Archive evidence, specs, provenance, and benchmark results.

### P6-05 Documentation and enablement

- API reference, embedding guide, theming guide, plugin guide, migration guide.
- Runbooks: alerts, replay, data issues, performance.
- Support/training deck and known-limitations page.
- ADR index and decision log.

## P6 exit gate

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
