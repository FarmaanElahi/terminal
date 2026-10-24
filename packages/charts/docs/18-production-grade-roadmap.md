# 18. Production-grade roadmap for all completed phases

**Status:** execution plan and compacted context checkpoint  
**Baseline:** `61e506b` plus the current uncommitted working tree  
**Scope:** make every completed/implemented phase production-grade before adding new breadth. That means **P0 through P5**, with **P6** as the hardening/cutover gate. P3 is no longer the stopping point.  
**Reference:** `docs/03-phases.md`, `docs/17-core-architecture-parity.md`, `docs/16-gesture-rendering-parity.md`, `docs/reviews/*`.

---

## 0. Compacted context

### Repository

- Package: `packages/charts`
- Core: `src/core` (DOM-free)
- Renderers: `src/render`
- Controller/facade: `src/chart.ts`
- Public exports: `src/browser.ts`
- Demo shell: `demo/ui`
- Alerts: `packages/alerts-core`, `packages/alerts-server`
- Branch: `charts`
- HEAD: `61e506b`
- Working tree: large uncommitted phase slice; no final phase commit

### Verified state

- `308` chart tests pass
- `24` alerts-core tests pass
- `5` alerts-server tests pass
- Typecheck passes
- Browser matrix passes
- Bundle: `561.0 KiB / 576 KiB`
- Independent reviews completed:
  - `docs/reviews/phase-4c-indicator-outputs.md`
  - `docs/reviews/plot-drawing-architecture.md`
  - `docs/17-core-architecture-parity.md`

### Current production verdict

The chart is a strong vertical slice, not a production platform. The bones are
right; ownership boundaries are wrong.

Biggest risks:

1. `AtlasChart` is a ~4k-line controller owning every subsystem; no
   render-source/pane-view registry.
2. Drawing ownership metadata (`zOrder`, `groupId`, `owner`, `paneId`) is
   stored but ignored by paint/hit/selection.
3. Studies ignore `PreparedSeries.studySource`; sequence/HA studies are wrong.
4. Scale state is split between projected pane ranges and raw manual ranges;
   percent means transform in one place and formatting in another.
5. UI and visual parity live in the demo shell; screenshot hashes are not
   pixel goldens.

### Completed-phase inventory

| Phase | Already present | Production gap |
| --- | --- | --- |
| P0 | Evidence, reference shell, test harness, parity docs | Signed scope, host contract, legal/visual/a11y sign-off |
| P1 | Data store, resampling, scales, layout, 4-layer renderer, lifecycle | Feed subscription/range/backfill, race/error contracts, host adapter |
| P2 | 20 chart types, axes, volume band, themes, screenshot matrix | Chart semantics, pixel goldens, DPR, perf |
| P3 | Gestures, 14 drawings, undo/redo, persistence, keyboard | Drawing source model, z/group/pane, transactions, per-tool goldens |
| P4 | 41 studies, panes, compare, sessions, replay foundation, alerts | Study source/display correctness, worker, panes, calendar, compare scale |
| P5 | Alerts, templates, plugin gate, telemetry, localization, responsive shell | Host integration, plugin sandbox, replay alerts, CSV/vendor import |
| P6 | Hardening slice | Soak, cross-browser goldens, canary, legal/sign-off |

**Scope decision:** no new P6 feature breadth, no Wave 2–4 drawings, no
scripting, no Rust/Wasm work until the current P0–P5 surfaces are
production-grade.

---

## 1. Definition of production-grade

A phase is production-grade only when all of these are true:

- **Contract:** public API is frozen, documented, versioned, and used by the
  demo/host without importing internals.
- **Behavior:** happy path, edge cases, cancellation, reload, corruption, and
  failure paths work.
- **Architecture:** one owner per state; no duplicate scale/geometry/frame
  logic; no dead metadata.
- **Tests:** unit + integration + browser tests, including negative paths.
- **Visual:** reviewed goldens at DPR 1, 2, and 3; not screenshot hashes.
- **Accessibility:** keyboard path, focus, ARIA, no traps, semantic mirror for
  canvas text.
- **Performance:** documented budgets for pan, zoom, crosshair, resize,
  studies, drawings, and large data.
- **Persistence:** versioned document, migration, corruption fallback, round
  trip.
- **Docs:** behavior, limits, host contract, and remaining gaps are explicit.
- **Review:** fresh-context independent review with no unresolved blocker/high.
- **Evidence:** `docs/reviews/phase-N.md` records the gate.

---

## 2. Workstreams

| ID | Workstream | Primary outcome | Lane | Begins |
| --- | --- | --- | --- | --- |
| F0 | Program/contracts | Frozen API, scope, goldens, commit plan | Spine | Immediately |
| F1 | Data + prepared series | Correct source/display/time/feed semantics | A | After F0 |
| F2 | Scales + viewport + axes | One scale model; correct axes/manual state | B | After F0 |
| F3 | Render architecture | `RenderSource`/pane views; typed invalidation; DPR | C | After F0 + goldens |
| F4 | Study runtime | Correct source/display, cache, render items, worker seam | C | After F1/F3 |
| F5 | Drawings + commands | Shared geometry, ownership, z/group/pane, transactions | D | After F0; integrate after F3 |
| F6 | UI package/contract | Legend, chrome, toolbar, settings, alerts, workspace | E | After F0 API freeze |
| F7 | Persistence/undo | Deep validation, migration, viewport, transactions | E | After F2/F5 |
| F8 | Quality/evidence | Goldens, a11y, perf, stress, cross-browser, docs | F | From baseline |
| P1+ | Phase completion | P1–P5 gaps closed in parallel by area | A–F | After foundation contracts |
| P6 | Hardening/cutover | Soak, canary, legal, support matrix, rollback | F | Last |

### Lane ownership

- **A — Data + chart types:** feed, store, resampling, prepared series, chart
  semantics/options.
- **B — Scale + panes:** price/time scales, autoscale, manual state, axes,
  pane layout, scale controls.
- **C — Render + studies:** source registry, invalidation, DPR, study runtime,
  study render items, compare.
- **D — Interaction + drawings:** gestures, controller, command model, drawing
  geometry, selection, handles, z/group/pane.
- **E — UI + persistence:** package/contract, legend, chrome, tool UI,
  settings, alerts UI, workspace, documents.
- **F — Quality:** visual goldens, a11y, perf, stress, docs, phase review.

### Hard sequencing rules

1. F0 freezes API/scope and captures baseline goldens before refactors.
2. F1 source/display mapping lands before sequence/HA study correctness.
3. F2 one-scale model lands before A/L, axis drag, crosshair, and scale
   persistence are declared complete.
4. F3 `RenderSource`/pane-view registry lands before drawing/study source
   integration and z-order.
5. F5 `DrawingGeometry` lands before Wave 2 tools, multi-select, or groups.
6. F4 study cache/render items land before worker/scripting.
7. F6 UI extraction starts only after the public API freeze.
8. F8 goldens are updated only with reviewed intentional changes.
9. P6 hardening starts only after P1–P5 gates close.

---

## 3. Foundation workstreams (must land before phase breadth)

### F0 — Program and contracts

| Task | Acceptance |
| --- | --- |
| Freeze public API surface | `browser.ts` reviewed; internals marked non-public |
| Choose UI ownership | `@terminal/chart-ui` package or explicit host contract |
| Baseline goldens | Deterministic fixtures + DPR 1/2/3 screenshots committed |
| Commit plan | Reviewable commits; no feature+refactor mixing |
| Performance budgets | Pan/zoom/crosshair/resize/studies/drawings/large data |
| Phase traceability | Every P0–P5 row has owner, test, evidence, gap |
| P6 quarantine | No new breadth while gates open |

**Exit:** API/scope frozen, baseline evidence exists.

### F1 — Data and prepared series

| Task | Acceptance |
| --- | --- |
| Honor `studySource` | Renko/Kagi/P&F/line-break/HA studies use display bars |
| Re-evaluate on type/option change | Switching type immediately updates studies/legend |
| Prepared revision key | Data/type/options/source included |
| Feed contract | `subscribe`, `range`, `backfill`, metadata, request tokens |
| Streaming lifecycle | Last-bar finalize, out-of-order, stale/reconnect |
| Mapping tests | Source/display/time for hover, legend, studies, drawings |

**Exit:** correct sequence/HA studies; feed failure paths tested.

### F2 — Scales, viewport, axes

| Task | Acceptance |
| --- | --- |
| One raw manual range | Persist raw; project on demand |
| Transform vs format | `linear/log/percentChange/indexed100` vs `price/percent/volume` |
| Reset policy | Symbol/timeframe/type explicit; lock behavior |
| Drawdown scale | Raw-price studies/compare do not flatten percent axis |
| Tick bounds | Left/right gutters correct; no missing labels |
| Zoom/axis drag | Centered zoom; intended drag semantics |
| Per-scale A/L | Every scale, not only primary |
| Log invalid values | Warn/disable; no silent clamp |
| Tests | Round-trip, drag, A/L, reload, DPR |

**Exit:** one scale model; axis/A/L/reload agree.

### F3 — Render architecture and DPR

| Task | Acceptance |
| --- | --- |
| `RenderSource` | `id, kind, paneId, scaleId, zOrder, revision, paint, hitTest, invalidate` |
| Pane-view registry | One paint/hit comparator; adding source does not edit `drawData` |
| Typed invalidation | viewport/panes/axes/series/studies/drawings/overlay/cursor |
| Render-item cache | Keyed by data/viewport/scale/style revision |
| Device-space primitives | Exact hpr/vpr; vertical edges, hollow borders, text |
| DPR goldens | DPR 1/2/3; integer bounds; no CSS/bitmap stretch |
| Shared geometry | Paint/hit consume same items for studies and drawings |
| Z-order policy | Series/studies/drawings/alerts/crosshair explicit |

**Exit:** source model works; crosshair does not repaint data; DPR passes.

### F4 — Study runtime

| Task | Acceptance |
| --- | --- |
| Correct study source | Display/source per `PreparedSeries.studySource` |
| Per-study revision cache | Data/type/options/visible policy |
| Shared study render items | Paint/hit use same geometry |
| Hidden/structural outputs | Excluded from scales; visibility respected |
| Study pane/scale correctness | Percent/format split; no stale range |
| Unit metadata | MACD/CMF/BASE correct units |
| Worker seam | Compile/validate/execute/dispose, cancellation, transfer |
| Incremental tail | Per-study tail update; no full recompute |
| Alerts boundary | Scalar plots only; both operands stale-checked |

**Exit:** sequence/HA studies correct; worker and cache proven; P4 study
surface production-grade.

### F5 — Drawings and commands

| Task | Acceptance |
| --- | --- |
| `DrawingGeometry` | One object for paint/hit/handles/stats |
| `DrawingSource` | owner/pane/z/group/revision/hitTest |
| Z-order | Bring/send/forward/back; paint+hit+reload agree |
| Multi-select/group | Group transform, selection set, object tree data |
| Handles | Anchors + edges/midpoints; constraints; rotation |
| Arc | Three-point circular arc |
| Channel | Inner/median lines, extend, ratio levels, fill hit |
| Text/callout | Inline editor, wrap, bubble/tail |
| Transactions | One undo per gesture/group; coalesced styles |
| Drawing alerts | Price alert line/drawing alert contract |
| Pane drawings | Pane-local projection/clip |
| Wave 1 goldens | Selected/locked/preview/DPR snapshots |

**Exit:** 14 Wave-1 tools production-grade; 97-tool expansion path exists.

### F6 — UI package/contract

| Task | Acceptance |
| --- | --- |
| Decision | Package vs host contract documented |
| Legend/status | Parity for package consumers |
| Pane chrome | Headers, A/L, indicator rows, no names |
| Tool rail/toolbar | Native shell or package; persisted position |
| Drawing settings | Capability-filtered tabs, transactions |
| Indicator settings | Inputs/Style/Visibility tabs |
| Alerts UI | Price/plot alerts, hover chip, history |
| Workspace shell | Multi-cell, sync, persistence |
| Demo thin | Demo imports public package only |

**Exit:** host can embed charts with parity UI without importing internals.

### F7 — Persistence and undo

| Task | Acceptance |
| --- | --- |
| Deep validation | All document fields; reject malformed drawings |
| Migration | v0/v1/v2 + future schema |
| Viewport/replay | Persist/restore |
| One storage authority | No demo-only state |
| Corruption recovery | Backup/fallback; no blank chart |
| Transactional undo | Study/pane/scale/chart changes undoable or explicitly excluded |

**Exit:** round-trip and failure tests pass.

### F8 — Quality/evidence

| Task | Acceptance |
| --- | --- |
| Visual goldens | Every chart type, DPR, theme, pane, drawing state |
| Browser matrix | Chrome, Safari, Android WebView/iOS WKWebView |
| Accessibility | Keyboard/focus/ARIA/semantic canvas mirror |
| Performance | 50k bars, 50 studies, 500 drawings; budgets |
| Reliability | Resize, visibility, pointercancel, reload, storage failure |
| Bundle budget | Per-feature size report |
| Test IDs | Every shipping tool/type has stable evidence |

**Exit:** CI catches pixel/perf/a11y regressions.

---

## 4. Phase completion packages

These are the remaining phase-specific gaps. They run in parallel by lane after
the relevant foundation contract is frozen.

### P1 — Data, scales, layout, lifecycle, host adapter

- Ranged/subscribed feed, request tokens, backfill/prepend/append,
  reconnect/stale, out-of-order merge.
- Range cache and request manager wired into `AtlasChart`.
- Symbol metadata and host adapter v0.
- Lifecycle/resize/visibility cleanup, React/host shell.
- Property/race tests for feed and viewport.
- **Exit:** feed failure/reconnect/backfill tests; no abandoned requests; host
  adapter documented.

### P2 — 20 chart types, axes, volume, themes

- Correct semantics for candle-volume, Renko, Kagi, P&F, line break, Heikin
  Ashi, drawdown, baseline, gap policy.
- Device-space axes/labels, last-price chip collision, session separators.
- Volume band behavior, pane split.
- Theme matrix and contrast.
- Pixel goldens per type/DPR.
- **Exit:** every picker claim true; visual goldens; perf budget.

### P3 — Gestures, drawings, commands, tool UI, accessibility

- Controller split; gesture matrix; touch/pinch/axis/splitter.
- Drawing geometry/source model, z/group/pane, transactions, inline text.
- 14 Wave-1 tools hardened; Wave 2–4 explicitly deferred.
- Tool rail/toolbar/settings; keyboard-only workflow; a11y audit.
- 500 drawing stress, 10k undo fuzz, pointercancel/blur cleanup.
- **Exit:** `docs/reviews/phase-3.md` no blockers/unowned highs.

### P4 — Studies, panes, compare, sessions, replay, runtime

- All 41 studies production-grade; study source/display correctness.
- Study panes/scales, resizable splitters, per-scale A/L, gutters.
- Compare scale/legend, sequence/drawdown interactions.
- Exchange calendar/holidays/session breaks.
- Replay cursor/no look-ahead and study recomputation.
- Worker runtime, incremental tail, dependency graph.
- Profile UX, VPVR/VPFR/SVP performance.
- **Exit:** study values/panes/compare/replay/worker evidence; P4 review.

### P5 — Alerts, templates, plugins, localization, responsive shell

- Price/plot alerts, hover chip, history, re-arm, stale handling.
- Replay alerts and alert-at-cursor.
- Templates/workspace sharing, viewport/replay persistence.
- Plugin capability gate + execution sandbox.
- CSV/vendor import, localized formatters, RTL.
- Responsive/mobile shell behavior.
- **Exit:** product-surface flows and host integration; P5 review.

### P6 — Hardening and cutover

- 24h soak, 50k/100-study/100-drawing budgets.
- Cross-browser/visual regression, a11y, reduced motion.
- Canary/cutover, feature flags, rollback.
- Legal/clean-room sign-off, support matrix, runbooks.
- **Exit:** P6 review and release sign-off.

---

## 5. Dependency graph

```text
F0 contracts + baseline goldens
 ├── F1 data/prepared series ── P1 feed ── P2 chart types
 ├── F2 scales/panes ────────── P2 axes ── P4 panes/compare
 ├── F3 render sources ──────── F4 study items ── P4 studies
 │        └── F5 drawing geometry/source ── P3 drawings
 ├── F6 UI package/contract ─── P3/P4/P5 UI
 ├── F7 persistence ─────────── P3/P5 documents
 └── F8 quality gate ────────── P6 hardening
```

**Critical path:** `F0 → F3 → F5 → F6 → P3/P4/P5 → F8 → P6 review`.

F1/F2/P1/P2/P4 can run in parallel with F3 if their interfaces are stable.

---

## 6. Parallel execution lanes

| Lane | Sprint 1 | Sprint 2 | Sprint 3 | Sprint 4 |
| --- | --- | --- | --- | --- |
| A | F1 source/display + feed | P1 feed/cache | P2 chart types | P2 goldens |
| B | F2 manual/format | F2 axes/A-L | P4 panes/scales | P4 compare/sessions |
| C | F3 RenderSource | F3 invalidation/DPR | F4 study items/cache | P4 worker/replay |
| D | F5 drawing geometry | F5 source/z/group | P3 tool UI/handles | P3 transactions/alerts |
| E | F6 UI decision | F6 legend/chrome | P5 alerts/templates | F7 persistence |
| F | baseline goldens | a11y/perf harness | full browser matrix | P6 hardening |

**Do not parallelize:**

- P2 chart semantics before F1.
- P4 study completion before F4.
- Wave 2 drawings before F5.
- UI extraction before F0/F6.
- P6 before phase gates.
- Scripting/Rust before F4/P4.

---

## 7. Suggested sequence

### Sprint 0 — Freeze and measure (3–5 days)

F0 scope/API/UI decision; baseline goldens; budgets; quarantine new breadth;
split current working tree into reviewable commits.

### Sprint 1 — Foundation correctness (1–2 weeks)

F1 source/display; F2 manual/format; F3 RenderSource design; F5 drawing
geometry start; F6 UI decision; F8 baseline.

### Sprint 2 — Seams (2 weeks)

F3 registry/invalidation/DPR; F5 drawing source/z/group; F1 feed; F2 axes;
F6 legend/chrome; F8 type/drawing goldens.

### Sprint 3 — Phase completion (2–3 weeks)

P1 feed/host; P2 chart types; P3 drawing hardening/tool UI; P4 study cache/panes;
P5 alerts/templates; F7 persistence.

### Sprint 4 — Hardening (2–3 weeks)

P4 worker/replay/compare/sessions; P5 plugins/localization/responsive; F8
a11y/perf/stress; P6 soak/goldens.

### Sprint 5 — Independent review and cutover (1–2 weeks)

Phase reviews, fix blockers/highs, re-review, release checklist.

---

## 8. Exit gates

| Gate | Required |
| --- | --- |
| Foundation | F0–F7 contracts/tests/goldens; no dead metadata |
| P1 | Feed/reconnect/backfill/host adapter; no abandoned requests |
| P2 | All 20 chart types semantically true; pixel goldens |
| P3 | 14 drawings production-grade; controller split; UI/a11y; review |
| P4 | 41 studies/panes/compare/replay/worker; review |
| P5 | Alerts/templates/plugins/localization/responsive; review |
| P6 | Soak/canary/legal/cross-browser; final review |

No phase can claim “20/20 chart types,” “41 studies,” or “97 drawings” until its
gate evidence exists.

---

## 9. Non-goals until gates pass

- New Wave 2–4 drawing tools.
- New chart styles beyond correcting the 20.
- Scripting/Pine/TS runtime.
- Rust/Wasm rewrite.
- Custom text engine for web-only.
- Native mobile shell.
- New P6 breadth.

These are gated behind the foundation, not abandoned.

---

## 10. Risks and decisions

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Big-bang controller rewrite | Regressions | Strangler split behind `AtlasChart` facade |
| Renderer refactor without goldens | Visual regressions | F0 baseline |
| UI extraction too early | API churn | F0 API freeze |
| Drawing geometry duplicated | Future drift | F5 before tools |
| Study/P4 scope creep | Gate never closes | F4/P4 only; no scripting |
| DPR fractional cases | Visual mismatch | F3 device primitives + F8 goldens |
| Visual tests brittle | False failures | deterministic fixtures |
| Feed contract too late | Host rework | P1 early |

### Decisions needed before F0 closes

1. Is the release target P3, P4, or P5? (Plan covers P0–P5; P6 is hardening.)
2. UI package (`@terminal/chart-ui`) or explicit host contract?
3. Wave 2–4 drawings in this release or deferred?
4. Official browser/webview support matrix?
5. Release-blocking perf budgets?
