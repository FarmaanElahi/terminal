# 19. Reference platform parity execution board

**Status:** active execution plan  
**Source plan:** `docs/18-production-grade-roadmap.md`  
**Baseline:** `0392189`  
**Scope:** production-grade P0–P5 surfaces, with P6 hardening. No Wave 2–4 drawings, scripting, Rust/Wasm, or new breadth.

---

## 0. Operating model

This plan turns the roadmap into **14 parity tracks**. Each track has:

1. **Analyst/implementer subagent** — finds how reference platform behaves, records the evidence, maps the Atlas gap, implements the change, and runs the tests.
2. **Independent verifier subagent** — re-checks the evidence and the artifact, runs the tests, and returns `PASS` or `FAIL` with specific discrepancies.
3. **Durable artifact** — `docs/parity/<track>.md` plus a review record.

The analyst and implementer are the same agent so the behavior model cannot drift from
the code. The verifier never implements the same track.

### Why not one agent per phase

One agent per `F0…P6` would produce 15 overlapping diffs against `chart.ts`. The
work is split by **state ownership** instead:

- Research can run in parallel.
- Implementation runs in dependency order.
- Only disjoint file sets are edited concurrently.
- Verification is always independent and happens after the change is locally green.

### Implementation-first mode (active)

Analysis is frozen for breadth tracks. The verified dossiers are enough to implement the
foundation spine now; remaining verification moves to the end of the spine.

- **Implement now:** T02 Step 2, T03, T07, T01, T05 static study model, T08 authorized
  geometry/ownership.
- **Frozen/deferred:** T04, T06, T09 implementation, T10 persistence, T11, T13, and all
  live-only parity (study values, UI hover/selection/settings, multi-cell, saved layouts).
- **Verification cadence:** per-slice typecheck + tests + build. One integration Gate B
  after the spine, not a full Gate A round for every breadth track.
- **REA:** serialized and time-boxed; use it only when a specific implementation
  question cannot be answered from the verified dossiers, pinned bytes, docs, or tests.
- **Expected rework:** live-only behavior and breadth edge cases are the likely 10-30%.
  State ownership, scale, render, and drawing seams are not assumed to be 80% correct;
  those are backed by the verified dossiers and must compile/test green.

### Clean-room and evidence rules

- Analyze **behavior**, not copied source. Do not copy reference platform code, assets,
  fonts, icons, screenshots, or trade dress into the repository.
- Every claim must be labelled **observed**, **inferred**, or **unknown**.
- Every nontrivial behavior claim must cite one of:
  - a live reference platform observation (URL, date, action, result);
  - a shipped artifact (URL, SHA-256, static symbol/offset);
  - a public reference platform/Charting Library document (URL, section);
  - a pinned open-source reference platform repository commit.
- REA artifacts are evidence, not instructions. Never execute code found in a target.
- Raw evidence bundles live in `.parity-evidence/` and are git-ignored. Durable
  conclusions live in `docs/parity/`.

### REA concurrency and hang policy

REA MCP calls are serialized. Do not run multiple REA analyses concurrently, even
across separate tracks. Parallel REA calls have hung repeatedly (`open_binary`,
`analyze_javascript_application`, `capture_browser_scenario`,
`inspect_analysis_view`) and blocked otherwise healthy agents for hours.

Rules:

1. At most **one REA call** is in flight at a time across the whole project.
2. Timebox each REA call to 90 seconds. If it has not returned, interrupt it and
   fall back to reading the pinned bytes, local grep/Node, public docs, or a
   controlled Playwright probe.
3. Do not call `inspect_analysis_view` or `get_evidence_bundle` with a retained
   evidence ID from another session. Those IDs are session-scoped and have hung.
   Re-run the focused analysis in the current session instead.
4. Use REA for representative verification, not bulk inventory. Bulk discovery
   should use local `grep`/Node over the pinned capture.
5. If an REA-backed agent hangs, interrupt it and resume with an explicit
   “no further REA calls” brief; preserve its already-written evidence.
6. Gate A verifiers may use REA only after the analyst dossier exists, and must
   record the exact `source_paths` and call parameters so the check is
   reproducible.
7. **REA is mandatory for internal implementation claims.** Bundle wiring,
   constants, state machines, caches, feature gates, geometry formulas, and
   event/transaction internals must be verified with REA on the pinned artifact.
   Local grep, public docs, and live observation may supplement REA but must not
   replace it for those claims.
8. A REA outage **blocks** the affected claim or track; it does not waive the
   gate. Only tracks whose claims are purely external (unit mathematics, public
   API docs, or directly observable UI) may pass without REA, and the review must
   state why REA was not required.
9. Every Gate A review for T01/T03/T04/T05/T06/T07/T08/T09/T10/T11 must record at
   least one focused REA verification pass, or an explicit no-artifact-claim
   justification. “Local bytes only” is not a substitute for REA when the
   question is how reference platform implements something internally.

### Evidence hierarchy

| Rank | Source | Use |
| --- | --- | --- |
| 1 | Live reference platform chart via controlled browser observation | visible behavior, defaults, UI, gestures |
| 2 | Shipped reference platform JS artifacts analyzed with REA | internal names, constants, state machines |
| 3 | Official reference platform docs/help center | formulas, public API contracts, documented semantics |
| 4 | reference platform `lightweight-charts` pinned commit | architecture patterns at a public source boundary |
| 5 | Atlas docs and existing tests | current gap map |

Static minified evidence is **observed syntax**, not proof of runtime execution.
Runtime behavior requires a controlled observation.

---

## 1. Track registry

| ID | Track | Roadmap coverage | Depends on | Primary files |
| --- | --- | --- | --- | --- |
| T00 | Contract, API, program | F0, P0 | — | `src/browser.ts`, `docs/11-public-api.md` |
| T01 | Data, feed, prepared series | F1, P1 | T00 | `core/data*`, `core/resample*`, `chart.ts` |
| T02 | Scales, axes, viewport | F2, P2 axes | T00 | `core/scale.ts`, layout, `renderer.ts` |
| T03 | Render source, invalidation, DPR | F3 | T00, T12 baseline | `render/*`, `chart.ts` frame path |
| T04 | Chart types, volume, themes | P2 | T01, T02 | `core/chart-types.ts`, `render/price-series.ts` |
| T05 | Study runtime and values | F4, P4 studies | T01, T03 | `core/study-*`, `render/study-*` |
| T06 | Panes, compare, sessions, replay | P4 remainder | T02, T05 | `core/compare.ts`, sessions, replay |
| T07 | Gestures and command controller | P3 controller | T02, T03 | `core/gestures.ts`, `chart.ts` |
| T08 | Drawings geometry, source, tools, UI | F5, P3 drawings | T03, T07 | `core/drawings.ts`, drawing render |
| T09 | UI contract, legend, chrome, settings | F6, P3/P5 UI | T00 | `demo/ui/*`, public UI types |
| T10 | Persistence, workspace, templates | F7, P5 persistence | T02, T05, T08 | `core/document.ts`, `core/workspace.ts` |
| T11 | Alerts, plugins, localization, responsive | P5 product | T09, T10 | `alerts-*`, alert UI, formatters |
| T12 | Goldens, a11y, performance, browser matrix | F8, P6 quality | continuous | tests, `scripts/verify.mjs` |
| T13 | Hardening, soak, cutover | P6 | T00–T12 | CI, docs, runbooks |

### File-ownership rule

`src/chart.ts` is the conflict hotspot. No two implementation tracks edit it at the
same time. The sequence for controller-touching work is:

```text
T02 scale extraction → T03 render-source extraction → T07 interaction extraction
→ T01 feed extraction → T05 study wiring → T08 drawing wiring → T06 pane/replay
```

Research for all tracks may run concurrently; implementation obeys this order.

---

## 2. Track briefs

Each brief is the handoff contract for the analyst/implementer. The agent must
expand it in its own `docs/parity/<id>-<slug>.md`.

### T00 — Contract, API, program

**Questions**

- What is reference platform's public widget contract: constructor options, `onChartReady`,
  `chart()` methods, subscriptions, datafeed lifecycle, header/toolbar ownership?
- Which Atlas exports are public vs accidental internals?
- Is the supported UI model an embeddable package or a host contract?

**Evidence**

- Reference platform Charting Library public API docs.
- Live widget/DOM structure where publicly visible.
- REA search of shipped bundles for public API method names and option keys.

**Implement**

- Freeze `src/browser.ts` public surface; move internals behind explicit subpaths.
- Publish API v0 doc with lifecycle, events, ownership, and versioning.
- Decide UI support model (provisional allowed; T09 may refine).
- Add API contract tests that fail if accidental internals leak.

**Verifier**

- Reconcile the public surface against the doc; no undocumented export.
- Confirm no `apps/web` dependency and no internal demo import.
- Check reference platform API claims against docs or live behavior.

**Gate:** API v0 frozen; UI decision recorded; no accidental exports.

---

### T01 — Data, feed, prepared series

**Questions**

- How does reference platform's datafeed contract handle `resolveSymbol`, `getBars`,
  `subscribeBars`, `unsubscribeBars`, request tokens, `historyMetadata`,
  `periodParams`, no-data, errors, and reconnect?
- How are source bars different from display bars for Renko/Kagi/P&F/line-break/HA?
- What are the exact bar-update merge rules (last-bar update, append, out-of-order,
  duplicate, stale response)?
- What does `studySource` mean for studies and hover/legend values?

**Evidence**

- Reference platform Datafeed API docs.
- REA static search in `main_chart`/`chart-renderer` for `getBars`, `subscribeBars`,
  `historyMetadata`, `periodParams`, `studySource`, `barSource`.
- Live observation of symbol/timeframe switching and history loading.

**Implement**

- Honor `PreparedSeries.studySource` for all sequence/HA studies.
- Re-evaluate studies/legend on chart-type and source changes.
- Add a prepared revision key covering data, type, options, source.
- Add feed contract: subscribe, ranged history, backfill/prepend, request tokens,
  stale/reconnect, out-of-order merge.
- Add source/display/time mapping tests for hover, legend, studies, drawings.

**Verifier**

- Re-run the feed transition matrix: fast switch, slow old response, reconnect,
  backfill, duplicate, out-of-order, empty, one bar.
- Check sequence/HA study values against the analysis fixture.
- Confirm no stale request can overwrite newer data.

**Gate:** source/display correctness; feed failure paths tested; no abandoned requests.

---

### T02 — Scales, axes, viewport

**Questions**

- What are reference platform's price scale modes, auto-scale rules, margins, inversion,
  label alignment, precision, and manual-range semantics?
- How do time-scale bar spacing, right offset, zoom anchor, pan clamp, and
  `fitContent` work?
- How does percent/indexed-to-100 transform differ from percent formatting?
- How are ticks selected and labels collided at different widths/DPRs?

**Evidence**

- Charting Library `PriceScaleMode`, `priceFormat`, `tickMarkFormatter`, scale docs.
- Live observation of axis drag, double-click autoscale, log/percent, A/L state.
- REA static search for `PriceScaleMode`, `autoScale`, `alignLabels`, `invertScale`.
- `lightweight-charts` pinned commit for tick/scale architecture.

**Implement**

- One raw manual range; project on demand.
- Separate transform (`linear/log/percentChange/indexed100`) from format
  (`price/percent/volume`).
- Explicit reset policy on symbol/timeframe/type; lock behavior.
- Correct drawdown scale and compare/percent interactions.
- Tick bounds, gutters, label collision, last-price chip.
- Centered zoom and intended axis-drag semantics.
- Per-scale A/L, not just primary.
- Warn/disable invalid log values; no silent clamp.

**Verifier**

- Re-run scale round-trip, drag, A/L, reload, DPR, flat/one-bar/zero/negative cases.
- Compare axis labels and chip behavior against captured observations.
- Inspect that no second manual-range copy remains.

**Gate:** one scale model; axis/A/L/reload agree; no percent transform/format conflation.

---

### T03 — Render source, invalidation, DPR

**Questions**

- What are reference platform's render sources/z-order and invalidation boundaries?
- How does it avoid repainting data on crosshair movement?
- What is its device-pixel/canvas strategy at fractional DPR?
- What are the cache keys for series/study/drawing render items?

**Evidence**

- Live observation of canvas layers, crosshair movement, resize, DPR.
- REA static search for `requestAnimationFrame`, `devicePixelRatio`, `InvalidateMask`,
  `invalidate`, `paneWidget`, `renderer`, `canvas`.
- `lightweight-charts` pinned commit for invalidation/pane architecture.

**Implement**

- `RenderSource` contract: `id`, `kind`, `paneId`, `scaleId`, `zOrder`, `revision`,
  `paint`, `hitTest`, `invalidate`.
- Pane-view registry with one paint/hit comparator.
- Typed invalidation: viewport, panes, axes, series, studies, drawings, overlay,
  cursor.
- Render-item cache keyed by data/viewport/scale/style revision.
- Device-space primitives; exact hpr/vpr; integer bounds.
- DPR 1/2/3 goldens; no CSS/bitmap stretch.
- Shared geometry for study/drawing paint and hit.
- Explicit z-order policy.

**Verifier**

- Instrument crosshair movement and assert data layers do not repaint.
- Check resize at DPR 1, 1.25, 2, 3; no half-pixel edges or stretched text.
- Confirm adding a source does not require editing `drawData`.
- Confirm paint and hit consume the same item set.

**Gate:** source model works; crosshair does not repaint data; DPR matrix passes.

---

### T04 — Chart types, volume, themes

**Questions**

- Exact transform, warm-up, gap, legend, and edge behavior for all 20 types.
- Exact body/wick/border/hollow/volume geometries and P&F stroke weights.
- How do reference platform themes and contrast tokens behave?
- Which picker claims are actually supported?

**Evidence**

- Reference platform help center per chart type (Heikin Ashi, Renko, Kagi, P&F, line break,
  baseline, columns, HLC area, candle volume, drawdown).
- Live screenshots/geometry probes for each type at fixed data/viewport.
- Public docs for theme colors where available; otherwise observe computed colors.

**Implement**

- Correct semantics for candle-volume, Renko, Kagi, P&F, line break, HA, drawdown,
  baseline, gap policy, vertical OHLC/HLC ticks.
- Device-space axes/labels, last-price chip collision, session separators.
- Volume band behavior and pane split.
- Theme matrix and contrast.
- Pixel goldens per type/DPR/width.

**Verifier**

- Recompute each transform from fixtures; compare derived series.
- Geometry probes: body width, wick alignment, hollow borders, P&F stroke.
- Confirm every picker label maps to real behavior; no approximations presented as parity.
- Review DPR goldens.

**Gate:** all 20 semantically true; goldens; perf budget.

---

### T05 — Study runtime and values

**Questions**

- For each of the 41 studies: formula, warm-up, null behavior, inputs/defaults,
  plot types, pane/scale, units, legend values, and alerts.
- How does reference platform distinguish source series from display series?
- How are hidden/structural outputs excluded from scale and alerts?
- What is the incremental-tail and worker model?

**Evidence**

- Reference platform help center formula pages for each study.
- Live observation of study settings, values, legend, pane scale.
- REA static search for study IDs, plot metadata, input defaults.

**Implement**

- Correct study source (`studySource`) and per-study revision cache.
- Shared render items for paint/hit.
- Hidden/structural outputs excluded from scale; visibility respected.
- Study pane/scale correctness; percent/format split.
- Unit metadata (MACD/CMF/BASE etc.).
- Worker seam with compile/validate/execute/dispose, cancellation, transfer.
- Incremental tail update; no full recompute.
- Alerts boundary: scalar plots only; both operands stale-checked.

**Verifier**

- Numerical fixtures per study with documented tolerance; warm-up, gaps, zero division.
- Live spot-check at least 5 studies against reference platform values.
- Confirm non-alertable outputs cannot become alert operands.
- Worker parity and stale-revision test.

**Gate:** sequence/HA correct; 41 studies evidenced; worker/cache proven.

---

### T06 — Panes, compare, sessions, replay

**Questions**

- Reference platform pane split/collapse/scale controls, compare normalization/axis/legend.
- Exchange calendars, holidays/half-days, session breaks, DST, extended hours.
- Replay cursor/no-look-ahead, step/speed, study recomputation, alerts.

**Evidence**

- Live observation of multi-pane, compare, session boundaries, replay.
- Reference platform docs/help center for sessions, compare, replay.
- REA search for pane/calendar/replay state names.

**Implement**

- Study panes/scales, resizable splitters, per-scale A/L, gutters.
- Compare scale/legend, sequence/drawdown interactions.
- Exchange calendar/holidays/session breaks.
- Replay cursor/no-look-ahead and study recomputation.
- Profile UX/performance (VPVR/VPFR/SVP).

**Verifier**

- Pane resize/theme/study-change replay; keyboard splitter.
- Compare normalization and axis labels at linear/log/percent.
- DST/holiday/session fixtures.
- Replay never exposes future bars/studies; deterministic seek.

**Gate:** pane/compare/session/replay evidence; P4 review.

---

### T07 — Gestures and command controller

**Questions**

- Reference platform gesture constants, thresholds, wheel/trackpad classification, pinch
  midpoint, inertia, overscroll, axis drag, double-click, crosshair lock/snap.
- Keyboard model, focus, escape/cancel, input guard.
- How are gestures turned into commands/transactions?

**Evidence**

- Live interaction observation with measurements (thresholds, deltas).
- Keyboard shortcut help panel.
- REA search for gesture constants, wheel delta handling, pointer capture.
- Existing Atlas `docs/16-gesture-rendering-parity.md`.

**Implement**

- Controller split from `AtlasChart`.
- Full gesture matrix: mouse, trackpad, touch, keyboard, axis, splitter.
- Pointer capture, drag thresholds, click suppression.
- Overscroll/spring, touch long-press.
- Command transactions and cancellation.

**Verifier**

- Replay gesture matrix; assert no stuck drag/preview.
- Measure thresholds against captured values.
- Keyboard-only workflow; pointercancel/blur cleanup.

**Gate:** controller split; gesture matrix; no stuck state.

---

### T08 — Drawings, geometry, source, tools, UI

**Questions**

- Exact Wave-1 tool anchors, creation sequence, constraints, hit boxes, handles,
  style defaults, z-order, grouping, text/callout, alerts.
- How does reference platform paint/hit the same geometry?
- How are pane-local drawings projected and clipped?

**Evidence**

- Live creation/edit of all 14 Wave-1 tools; screenshot and probe geometry.
- Reference platform drawing tool docs/help center.
- REA static search for shape names, anchor counts, z-order, handles.
- Existing Atlas `docs/reviews/plot-drawing-architecture.md`.

**Implement**

- `DrawingGeometry` shared by paint/hit/handles/stats.
- `DrawingSource` owner/pane/z/group/revision/hitTest.
- Z-order bring/send/forward/back across paint/hit/reload.
- Multi-select/group transform.
- Handles anchors/edges/midpoints; constraints; rotation.
- Arc three-point; channel inner/median/extend/ratios; text/callout.
- Transactions: one undo per gesture/group; coalesced styles.
- Drawing alerts contract; pane-local projection/clip.
- Wave-1 goldens selected/locked/preview/DPR.

**Verifier**

- Per-tool geometry and hit-test probes; z-order paint/hit/reload.
- Multi-select/group undo; 500 drawing stress; 10k undo fuzz.
- Confirm no dead ownership metadata remains.
- Confirm Wave 2–4 are not accidentally claimed.

**Gate:** 14 Wave-1 production-grade; expansion path exists; P3 review.

---

### T09 — UI contract, legend, chrome, settings

**Questions**

- Reference platform legend/status, pane chrome, tool rail, toolbar, drawing settings,
  indicator settings, alerts UI, workspace shell.
- Which parts are host-owned vs chart-owned?
- What is the exact three-tab settings model and persistence?

**Evidence**

- Live DOM/accessibility observation of reference platform UI.
- Charting Library widget/header/toolbar docs.
- REA search for legend/settings/alert UI labels and option keys.

**Implement**

- UI ownership decision and boundary.
- Legend/status parity for package consumers.
- Pane headers/A-L/indicator rows, no names.
- Tool rail/toolbar, persisted position.
- Drawing settings capability-filtered tabs/transactions.
- Indicator settings Inputs/Style/Visibility.
- Alerts UI: price/plot, hover chip, history.
- Workspace shell multi-cell/sync/persistence.
- Demo imports public package only.

**Verifier**

- DOM/accessibility comparison against captured behavior; no internal imports.
- Settings round-trip; no hidden pane names; empty panes auto-remove.
- Keyboard/focus path; no traps.

**Gate:** host can embed with parity UI without internals.

---

### T10 — Persistence, workspace, templates

**Questions**

- Reference platform layout/template save/load, chart state, watchlist/workspace, versioning,
  migration, corruption behavior.
- What is the minimal durable document?
- How are undo/redo and viewport/replay persisted?

**Evidence**

- Charting Library `saveChart`/`loadChart`/templates docs.
- Live save/load/template behavior.
- REA search for document keys/versioning.

**Implement**

- Deep validation for all document fields; reject malformed drawings.
- Migration v0/v1/v2 + future schema.
- Viewport/replay persistence.
- One storage authority; no demo-only state.
- Corruption recovery: backup/fallback, no blank chart.
- Transactional undo for study/pane/scale/chart changes or explicit exclusion.

**Verifier**

- Round-trip and failure tests; corrupt/partial documents.
- Import legacy workspace, report unmatched, rollback byte-for-byte.
- Confirm no state split between demo and package.

**Gate:** round-trip/failure tests pass; one storage authority.

---

### T11 — Alerts, plugins, localization, responsive

**Questions**

- Reference platform price/plot alerts, hover chip, history, re-arm, stale inputs, replay.
- Plugin/custom-study lifecycle, capabilities, isolation, version compatibility.
- Localization/number/date/RTL; responsive/mobile shell behavior.

**Evidence**

- Live alert creation/edit/trigger/history; replay alerts.
- Charting Library alerts/custom studies/localization docs.
- REA search for capability/alert/locale keys.

**Implement**

- Price/plot alerts, hover chip, history, re-arm, stale handling.
- Replay alerts and alert-at-cursor.
- Templates/workspace sharing; viewport/replay persistence.
- Plugin capability gate + execution sandbox.
- CSV/vendor import; localized formatters; RTL.
- Responsive/mobile shell.

**Verifier**

- End-to-end alert flow; stale renderer/operand handling.
- Bad plugin cannot crash or access undeclared capabilities.
- CSV/JSON round-trip; RTL/mobile visual checks; axe.

**Gate:** product flows and host integration; P5 review.

---

### T12 — Goldens, accessibility, performance, browser matrix

**Questions**

- What is the visual/interaction quality bar, and how do we detect regressions?
- What are reference platform's observed frame budgets at comparable data?
- What accessibility semantics does the chart expose?

**Evidence**

- Live screenshots/geometry at fixed viewport/DPR (local-only, not committed).
- Measured frame times under controlled data/viewport.
- Accessibility tree/DOM observation.
- Existing Atlas `demo/verify` matrix.

**Implement**

- Deterministic fixtures + visual goldens for every chart type, theme, DPR, pane,
  drawing state.
- Browser matrix: Chromium, WebKit/Safari, Firefox, Android WebView/iOS WKWebView
  where available.
- axe-core/keyboard/focus/ARIA/semantic canvas mirror.
- Perf harness: 50k bars, 50 studies, 500 drawings; budgets.
- Reliability: resize, visibility, pointercancel, reload, storage failure.
- Bundle budget and test IDs.

**Verifier**

- Re-run goldens; inspect intentional diffs.
- Re-run perf at reference hardware; confirm budgets.
- Accessibility audit; no keyboard traps.

**Gate:** CI catches pixel/perf/a11y regressions.

---

### T13 — Hardening and cutover

**Questions**

- What reliability/soak/canary/rollback bar is required?
- What docs/runbooks/legal evidence are missing?

**Evidence**

- Reference platform-level reliability expectations; Atlas P6 plan.
- Production logs/canary metrics when available.
- Clean-room/provenance audit.

**Implement**

- 24h soak; 50k/100-study/100-drawing budgets.
- Cross-browser/visual regression; reduced motion.
- Canary/cutover, flags, rollback.
- Legal/clean-room sign-off, support matrix, runbooks.

**Verifier**

- Soak results; rollback drill; canary metrics; legal audit.
- No unresolved blocker/high.

**Gate:** P6 review and release sign-off.

---

## 3. Analysis document template

Every track writes `docs/parity/<id>-<slug>.md`:

```markdown
# <ID> — <Track>

## 1. Scope and questions
## 2. Evidence
| Claim | Evidence | Authority | Confidence | Limitations |
## 3. Reference platform behavior model
- constants, formulas, state machines, edge cases
## 4. Atlas gap map
- file/function, current behavior, required change
## 5. Implementation log
- commits, files, tests, screenshots (local-only)
## 6. Acceptance evidence
- test names, commands, outputs, perf numbers
## 7. Unknowns and residual risk
## 8. Verifier verdict
- PASS/FAIL, discrepancies, re-check commands
```

### Evidence record requirements

- Live observation: URL, date/time, viewport, DPR, action sequence, expected/actual.
- Shipped artifact: URL, SHA-256, REA evidence ID, exact symbol/offset, extractor version.
- Public doc: URL and section heading.
- Open source: repo URL, commit SHA, file path.
- Never cite “reference platform does X” without one of the above.

---

## 4. Verifier protocol

There are two independent gates.

### Gate A — Evidence verification

Before implementation, a fresh-context verifier confirms the analysis artifact:

1. Read the analysis doc and the source plan.
2. Re-run at least three key evidence checks independently:
   - live behavior where observable;
   - REA static check or re-analysis on the same pinned artifact, using the
     exact `source_paths` recorded by the analyst;
   - docs check for public contracts.
3. Confirm claims are labelled observed/inferred/unknown and are supported.
4. Confirm the Atlas gap map points at real code and the proposed model is
   implementable.
5. Return `PASS` or `FAIL` with specific unsupported claims and gaps.

Only a `PASS` analysis is handed back to the analyst for implementation.

### Gate B — Implementation verification

After implementation, a fresh-context verifier confirms the artifact:

1. Read the analysis doc, implementation log, and diff.
2. Re-check the Gate A evidence on the changed artifact.
3. Inspect the diff for accidental breadth, copied assets, or dead code.
4. Run the track’s tests and the full package check.
5. Check acceptance criteria against actual evidence, not claims.
6. Return:
   - `PASS` only if no blocker/high and all gate items have evidence;
   - `FAIL` with file/line, repro command, expected/actual, and required fix.

The verifier may not edit implementation code. If it finds a bug, it returns it to
the implementer for a new round. Both verdicts are recorded in
`docs/parity/reviews/<id>.md`.

---

## 5. Wave schedule

### Wave 0 — Freeze and baseline

- T00 contract/API freeze.
- T12 baseline harness and local evidence capture.
- T01/T02/T03/T05/T08 analysis dossiers (read-only, parallel).

### Wave 1 — Foundation seams

- T01 data/prepared series.
- T02 one scale model.
- T03 render source/invalidation/DPR.
- T05 study runtime/correct source.
- T08 drawing geometry/source.
- T09 UI decision.
- T10 document schema.

Implementation order for `chart.ts`:

```text
T02 → T03 → T07 → T01 → T05 → T08 → T06
```

### Wave 2 — Phase completion

- T04 chart types/themes/volume.
- T07 gestures/controller.
- T08 tools/UI/handles/transactions.
- T06 panes/compare/sessions/replay.
- T09 UI parity.
- T10 persistence.
- T11 alerts/templates/plugins/localization/responsive.

### Wave 3 — Hardening

- T12 full goldens/a11y/perf/browser.
- T13 soak/canary/cutover/legal.
- Independent phase reviews P0–P6.

---

## 6. Immediate assignments

| Track | Agent role | Mode | Output |
| --- | --- | --- | --- |
| T00 | research + implement | shared | `docs/parity/T00-contract.md`, API diff |
| T01 | research + implement | shared | `docs/parity/T01-data.md`, feed/source fix |
| T02 | research + implement | shared | `docs/parity/T02-scales.md`, scale fix |
| T03 | research + implement | shared | `docs/parity/T03-render.md`, source registry |
| T05 | research + implement | shared | `docs/parity/T05-studies.md`, study fix |
| T08 | research + implement | shared | `docs/parity/T08-drawings.md`, geometry |
| T12 | research | shared | `docs/parity/T12-quality.md`, harness plan |

The first batch is **analysis-only**. No implementation begins until the analyst
returns its dossier and the verifier confirms the evidence is sufficient.

---

## 7. Definition of done

A track is done only when:

- [ ] Behavior model cites live/artifact/doc evidence.
- [ ] Implementation matches the model and keeps the public API stable.
- [ ] Unit + integration + browser tests pass.
- [ ] Visual/DPR/a11y/perf evidence exists where applicable.
- [ ] No accidental breadth or proprietary asset.
- [ ] Independent verifier returns PASS.
- [ ] `docs/parity/reviews/<id>.md` records the verdict.
- [ ] The roadmap gate row is updated.

No track may claim parity from a screenshot alone, a test count, or a static
string match.
