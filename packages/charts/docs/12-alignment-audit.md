# Alignment audit: phase plan vs architecture vs code

Date: 2026-10-23
Scope: `packages/charts` at branch `charts` (HEAD after the P0–P5 slice).
Method: phase checklist + architecture contracts + code inspection + unit/integration/browser evidence. The independent read-only review was reconciled with this audit.

## Verdict

- **Calculation, data, chart-type, scale, rendering, study-runtime, replay, and document foundations are aligned.**
- **The product configuration layer is substantially improved:** drawing movement/style, chart-type-specific chart settings, and per-indicator settings are implemented. Gesture edge cases, multi-select/z-order, regions, and session/trading/event painters remain open.
- **P0/P1/P6 production gates remain open** by design (host integration, legal, visual regression, soak, canary).

The engine is credible as an engine. It is not yet comparable to a mature charting application’s editing and settings UX.

## 1. Phase coverage

| Phase | Completed in standalone slice | Partial / missing | Verdict |
| --- | --- | --- | --- |
| **P0** | Spike, 20 types, 14 tools, 4 themes, browser matrix, 50k fixture, CI, bundle budget | Signed scope, host contract, clean-room/legal policy, formal performance baseline, pixel/a11y sign-off | **Partial (production gate open)** |
| **P1** | Core/data/scales/layout/renderer/lifecycle, 50k data, cache, coordinate space, CI | Multi-package split, lint boundaries, license headers, React shell, host adapter, headless-scene parity, property/race expansion, metric axis widths | **Partial (host deferred)** |
| **P2** | 20/20 types, Drawdowns, prepared cache, panes, four themes, chip collision | Pixel-diff goldens, session separators, chart-type legend/hit contract, switch animation, production perf soak | **Partial** |
| **P3** | 14 Wave-1 tools, selection, handles, body movement, selection toolbar/settings, coalesced undo/redo, persistence, keyboard, stress | Multi-select/copy-paste and Waves 2–4 remain; preset/style libraries and richer text layout are future work | **Partial (product UX now present)** |
| **P4** | 41 studies, registry/runtime/graph, generic study panes, profiles, compare, sessions helpers, replay, alerts | Per-instance settings ignored; splitters/collapse; holiday calendars; session-aware resampling; incremental tail; bundled worker | **Partial** |
| **P5** | Replay UI, alerts/history, templates, JSON/CSV import/export, plugin gate, locale, telemetry, responsive shell | Host delivery, watchlists/deep links, vendor adapters, plugin sandbox, RTL/full a11y, autosave/cross-device | **Partial** |
| **P6** | Unit/integration split, fuzz/stress, 500-drawing check, screenshot hashes, CI | 100k/4× throttle/1-hour soak, memory/worker queues, cross-browser, axe, canary/cutover, legal sign-off | **Partial** |

## 2. Architecture contract matrix

| Contract | Status | Evidence / gap |
| --- | --- | --- |
| Core is DOM-free | **Aligned** | `src/core/*`; Canvas helper in `src/render/canvas.ts`; DOM scan clean. |
| Package boundaries | **Partial** | One package with `core`/`browser`/`render` subpaths. Target multi-package split is not done. |
| Chart-type renderer seam | **Aligned** | `ChartTypeRenderer`, `prepare→paint`, prepared-series mappings. |
| Controller/renderer ownership | **Aligned** | `chart.ts` owns input/commands; renderers receive `RenderState`. |
| Public facade | **Partial** | Most study/drawing/replay/alert/document methods exist. Missing generic `on/once`, `ready`, `setDatafeed`, `loadOlder`; events are synchronous callbacks, not async microtasks. |
| Lifecycle/stale requests | **Partial** | Token guard and cleanup exist; race/property tests are limited. |
| Time model/sessions | **Partial** | Index viewport and resampling exist; sessions are helpers only; no session-aware resampling/separators/holidays. |
| Price model | **Partial** | Linear/log/percent/manual, ticks, autoscale. Axis width is fixed, not metric-driven. |
| Layout/panes | **Partial** | Main pane plus generic study panes and volume band exist; no `PaneLayout` model, splitters, collapse, keyboard resize. |
| Interaction/gestures | **Partial** | Pan/zoom/pinch/axis drag exist. No velocity/inertia, wheel classifier, vertical price pan, gesture threshold, pinch midpoint translation, overscroll, long-press. |
| Coordinate transforms | **Partial** | `CoordinateSpace` exists, but chart/gesture code still calls scales directly; not the single path everywhere. |
| Datafeed contract | **Partial** | `ChartFeed.snapshot/load` plus append/update. No subscribe/loadOlder/datafeed swap/reconnect policy. |
| Studies | **Partial** | Schema/registry/runtime/graph/41 calculators aligned. Instance `visible/pane/scale/styles` ignored; incremental tail missing. |
| Drawings | **Partial** | Anchors/commands/14 tools/persistence. No body translate, style model/UI, edit text, lock/hide enforcement, multi-select, z-order. |
| Commands/persistence | **Partial** | Undo/redo and versioned v1 docs. No transactions/coalesce/labels; document v2 needed for settings/styles. |
| Replay | **Partial** | Cursor/hide-future/step/speed/alerts. No replay alerts/session boundaries. |
| Alerts | **Partial** | Price levels/crosses/history/onAlert. No condition editor beyond price, delivery sink, snooze, replay. |
| Worker | **Partial** | Protocol + in-process fallback. No bundled worker scheduler/cancellation. |
| Theme/styling | **Partial** | Four resolved palettes + contrast tests. No settings overrides, CSS variable export, host token injection, candle-specific colors. |
| Accessibility | **Partial** | Focus, keyboard crosshair/placement, live OHLC, reduced motion. No semantic table/screen-reader walkthrough/axe. |
| Host integration | **Missing by design** | `apps/web` untouched; adapter/React/feature flags not implemented. |

## 3. Detailed findings

### 3.1 Drawings

| ID | Finding | Evidence | Severity |
| --- | --- | --- | --- |
| D1 | Drawings cannot be moved as a whole object; only individual anchor handles move. | `chart.ts:1074` starts a handle drag only; no body-hit drag; `_finishHandleDrag` commits anchor changes only. | **High** |
| D2 | No drawing style model or settings UI. Only flat `color` and `width`; no dash, fill, opacity, text size/color, arrow/extend options. | `types.ts:81-91`; `renderer.ts:989,1003`; no style popover/context menu in `demo/ui/ui.js`. | **High** |
| D3 | Hidden drawings can still be selected; locked drawings can still be selected/deleted. | `renderer.ts:984` skips hidden paint, but `_selectAt` (`chart.ts:1489`) does not skip `hidden`/`locked`; `deleteSelected` does not check `locked`. | **High** |
| D4 | Text/callout labels cannot be edited after creation; labels have no font size/color/wrap controls. | `_commitDrawing` only prompts at creation (`chart.ts:1512`); no edit path. | **Medium** |
| D5 | No copy/paste, multi-select, z-order, or context menu (edit/style/delete/lock/hide). | Only `selectedId` single selection; no zIndex field. | **Medium** |
| D6 | Some geometry/tool behavior is incomplete: arc uses a single quadratic control point; callout hit box is approximate; arrowheads are fixed size. | `renderer.ts` drawing helpers; `drawings.ts` hit tests. | **Medium** |
| D7 | Document v1 has no style/schema version for future drawing fields. | `document.ts:74-89` parseStudy only; drawing styles would need a migration. | **High (before styles)** |
| D8 | Legacy drawing import/dry-run is absent. | `docs/03-phases.md:407`. | **Medium** |
| D9 | Browser coverage proves a drawing commits, but does not assert per-tool geometry, hit boxes, handle placement, or final pixels. “Some tools work” is therefore not fully verified. | `scripts/verify.mjs` checks `drawings.includes(tool)` only. | **High** |

### 3.2 Chart settings

| ID | Finding | Evidence | Severity |
| --- | --- | --- | --- |
| S1 | There is no `ChartSettings` model, getter/setter/reset, or settings event. Only preset themes exist. | `types.ts:201` `ChartTheme`; `chart.ts:1839` `setTheme`; no settings type/API. | **High** |
| S2 | Candle up/down/wick/border colors cannot be configured independently. | `renderer.ts` candle painters use `theme.up/down`; no override path. | **High** |
| S3 | Background, pane, grid, axis, crosshair, last-price, volume colors are fixed by theme. | `THEMES` four presets; no settings resolver. | **High** |
| S4 | No region/background highlighting model (time or price regions) and no region editor. | No type/painter/UI. | **Medium** |
| S5 | Chart-type options exist in API but not in shell settings UI. | `chartTypeOptions` / `setChartTypeOptions`; no controls. | **Medium** |
| S6 | Theme CSS variables/host token injection are absent. | `THEMES` canvas-only; no export function. | **Medium** |
| S7 | Settings are not persisted in the chart document; only drawings/theme/studies are partially saved. | `document.ts`, shell template path. | **High** |

### 3.3 Panning / scrolling / gestures

| ID | Finding | Evidence | Severity |
| --- | --- | --- | --- |
| G1 | No formal gesture state machine or movement threshold. Panning starts on pointer-down; 1–2 px moves shift the viewport. | `chart.ts:1087` sets `panning` immediately; `chart.ts:1132` threshold only for click suppression. | **High** |
| G2 | Wheel handling ignores `deltaX`, `deltaMode`, Shift/Ctrl/Meta; always zooms on `deltaY`. | `chart.ts:1225-1234`. | **High** |
| G3 | Horizontal drag only; vertical plot drag does nothing. No vertical price pan. | `chart.ts:1126-1135` only `dx`; `_axisDrag` is separate. | **High** |
| G4 | No inertia/coasting or animated swipe settling. | No velocity/decay/animation state in `chart.ts`. | **High** |
| G5 | Pinch ignores midpoint translation; one-finger handoff jumps/ends the gesture. | `chart.ts:1048` stores distance/anchorX; `_updatePinch` only zooms. | **High** |
| G6 | No overscroll/rubber-band or follow-live/detached state; hard clamp at data edges. | `TimeScale.clampToData`; called every pan. | **Medium** |
| G7 | `getBoundingClientRect` per pointer move and per wheel; legend updates synchronously per move. | `chart.ts:995`, `1146-1149`. | **Medium** |
| G8 | No splitter resize or touch long-press. | Layout fixed; no splitter target. | **Medium** |

### 3.4 Indicators / studies settings

| ID | Finding | Evidence | Severity |
| --- | --- | --- | --- |
| I1 | `StudyInstance.visible` and `pane` exist but are ignored by renderer/layout. `scale` and per-plot overrides do not exist. | `study-types.ts:117-124`; `study-renderer.ts:306,317`; `chart.ts:1750-1757`. | **High** |
| I2 | Plot colors/widths are definition-level; fills ignore `opacity`/`fillColor`; dash support absent. | `study-types.ts:39-49`; `study-renderer.ts:202-208,213,253`. | **High** |
| I3 | No indicator settings UI: no gear/dialog, no input controls, no style/visibility/pane controls. | `ui.js:221` only add select; `385-414` active list remove only. | **High** |
| I4 | Generic studies are not autosaved/restored on reload; only explicit template save persists them. | `chart.ts` storage loads drawings only; `document.ts` not wired to autosave. | **High** |
| I5 | Legacy SMA/BB/RSI/volume toggles used hard-coded periods/colors and duplicated the generic study definitions. | Removed: `StudiesFlags`, `computeStudies`, legacy study arrays, `setStudy`, `setVolumePane`, built-in RSI pane, and hard-coded overlays. | **Fixed** |
| I6 | Generic studies did not appear in the chart legend; study errors were silently skipped. | Historical gap; the shell now renders generic legend rows and the legacy compact rows are removed. | **Fixed** |
| I7 | Per-study scale override/axis labels, incremental tail evaluation, worker execution, numerical fixtures per study are missing. | Docs/phase gaps; `study-engine` full evaluation. | **Medium–High** |

## 4. Broader pending items

- Host adapter/React wrapper/feature flags/route lifecycle; production legal/clean-room sign-off.
- Document schema v2 for chart settings, drawing styles, study styles, viewport intent/pane layout; fix compare restore from document.
- Pane model/splitters/collapse/keyboard resize; session calendars/holidays/session resampling/separators.
- Drawing Waves 2–4 (~83), legacy drawing import, multi-select/z-order/transactions/coalescing/copy-paste.
- Incremental studies, bundled worker scheduler, profile performance budgets, per-study numerical/gap fixtures.
- Alert condition editor/delivery/snooze/replay alerts; template sharing/autosave/cross-device.
- Vendor adapters/dry-run reports; plugin execution sandbox; watchlists/deep links.
- Pixel-diff/cross-browser/axe/24-hour soak/100k/4× throttle/canary/cutover.
- Metric-driven axis widths, session separators, chart-type switch animation, full legend/hit-test contract.

## 5. Implementation order

The schema must freeze before drawing styles, chart settings, and study settings write to it.

1. **P3.1 Gesture controller v2** — state machine, threshold, wheel classifier, vertical price pan, pinch midpoint, inertia, edge behavior, pointer-capture/blur cleanup, frame-coalesced hover. This is independent and fixes the highest-friction behavior.
2. **P3.2 Drawing v2** — body translation, style model/UI, lock/hide enforcement, text editing, document v2 migration. Do not start Waves 2–4 before this.
3. **P3.3 Chart settings + appearance panel** — `ChartSettings`, resolver, candle/grid/axis/background/crosshair/volume/last-price overrides, chart-type options, regions later, document v2 persistence.
4. **P4.1 Study instance settings contract** — effective visible/pane/scale/plot style resolution; renderer applies overrides, fills, opacity, dash, width.
5. **P4.2 Study settings UI + persistence** — schema-generated dialog, apply/cancel/reset, reload, legacy toggle migration, legend/error rows.
6. **P5.1 Autosave/templates/settings portability** — debounced storage, document migrations, template round trip.
7. **Later:** splitters/sessions/worker/incremental studies; Waves 2–4; host integration; P6 release gates.

## 6. Acceptance/test evidence needed

### Gesture
- 2 px drag does not change viewport; 6 px drag pans; click still selects.
- Horizontal drag/fling changes `firstBar` with deterministic decay; reduced motion does not coast.
- Trackpad `deltaX` pans; Ctrl/Meta wheel zooms around pointer; vertical drag changes manual price range.
- Pinch midpoint translation + one-finger handoff with no jump; cancel/blur/capture-loss cleanup.

### Drawings
- Every tool: create, body-drag, anchor-drag, style, lock, hide, delete, undo/redo, reload.
- Hidden/locked drawings cannot be selected/moved/deleted.
- v1→v2 migration preserves color/width/text and adds style defaults.
- Style popover keyboard/Escape behavior; no handle occlusion.

### Chart settings
- Every color/visibility/geometry control updates canvas immediately and survives reload/export.
- Preset reset semantics; theme resolver precedence; contrast warnings.
- Candle up/down/wick/border and background/grid/axis panels.
- Chart-type options and volume/crosshair/last-price settings.

### Indicators
- Instance override precedence (instance → definition → theme).
- Per-plot color/width/dash/fill/opacity; hidden study not painted; pane/scale switch relayouts.
- Settings dialog apply/cancel/reset/validation/reload.
- Legacy toggle numerical parity and no duplicate legend rows.

### Architecture/quality
- No DOM imports in `core`.
- Document version/migration fixtures.
- Unit tests for resolvers/geometry, integration tests for document/pipeline, browser tests for UI/gesture/settings.
- Do not add pixel-diff goldens until appearance tokens/settings freeze.

## 7. Remediation status (current implementation pass)

| Gap | Status | What changed |
| --- | --- | --- |
| D1 body movement | **Fixed** | Selected drawings translate from body drag; one command per completed drag. |
| D2 style configuration | **Fixed** | Flat style extended with dash/fill/opacity/text/background/arrow/extend/endpoint/stats; a draggable per-tool toolbar with a user-owned persisted position (independent of drawing location/selection) and a capability-filtered settings dialog expose live previews that coalesce into one command. Per-tool preset libraries remain future work. |
| D3 hidden/locked selection | **Fixed** | Hidden drawings are excluded from hit-testing; locked drawings can be selected but not edited, moved, reordered, or deleted. Selected anchors have larger handles and a distinct canvas hover state. |
| D4 text/callout edit | **Fixed** | Double-clicking any drawing opens the expanded settings dialog; text/callout opens the Text tab for content, size, weight, alignment, color, and background. |
| D5 multi-select/context menu | **Open** | Still single-selection and no copy/paste; z-order is now exposed through bring-forward/send-backward in the toolbar. |
| D6 per-tool geometry quality | **Open** | Arc/callout approximations and per-tool visual assertions remain. |
| S1 settings model/API | **Fixed** | `ChartSettings`, `getSettings`, `setSettings`, `resetSettings`, settings event. |
| S2 candle colors | **Fixed** | Candle body/wick overrides resolve into the canvas theme. |
| S3 backgrounds/grid/axis/crosshair/last price | **Fixed** | Chart settings modal and resolver cover these tokens; volume style is indicator-owned. |
| S4 regions | **Open** | No time/price region overlay or editor. |
| S5 chart-type options UI | **Fixed** | Symbol pane swaps controls by painter family, exposes chart-type inputs/presets, and persists `ChartTypeOptions` in `ChartSettings`. |
| S6 CSS/theme export | **Open** | No CSS variable export/host token injection. |
| S7 settings persistence | **Fixed** | Included in chart documents and debounced localStorage state; templates include settings. |
| G1 gesture threshold | **Fixed** | 3 px pressed→panning threshold; click selection preserved. |
| G2 wheel classifier | **Fixed** | Horizontal/shift pan; Ctrl/Meta zoom; wheel mode setting. |
| G3 vertical price pan | **Fixed** | Vertical drag moves the manual price range. |
| G4 inertia | **Fixed** | Velocity sampling and frame-rate-independent decay; reduced-motion disables. |
| G5 pinch midpoint | **Fixed** | Midpoint translation plus one-finger handoff. |
| G6 overscroll/follow-live | **Open** | Hard clamp remains; no rubber-band/spring. |
| G7 event/rect performance | **Fixed** | Cached host rect; hover legend updates in the render frame. |
| G8 splitters/long press | **Open** | No pane splitters or touch long-press. |
| I1 instance visibility/pane/scale/plots | **Fixed** | Effective study config resolves `auto`, isolates incompatible scale requests, and drives layout, autoscale, renderer, and settings. |
| I2 plot color/width/dash/visibility/fill | **Fixed** | Per-plot renderer type (line/breaks/step/histogram/columns/area/cross/circles), color/width/dash/visibility, and fill color/opacity where applicable. |
| I3 study settings UI | **Fixed** | Schema-generated Inputs, Style, Output/status, Visibility, Pane, and Scale sections; indicator-level labels/values/inputs/precision; apply/cancel/reset; double-click-to-settings from plots and price labels. |
| I4 study persistence | **Fixed** | Debounced state autosave, document/template round trip, and reload hydration; defaults only seed on a fresh chart. |
| I5 legacy toggle duplication | **Fixed (engine + shell)** | The legacy indicator pipeline is deleted, not just hidden. The shell seeds only the generic volume band by default; SMA/BB/RSI and all other studies are added from the study library. |
| I6 generic legend/errors | **Fixed** | Generic rows carry per-plot values, duplicate-instance labels, hidden/visible state, errors, and warnings. |
| I7 incremental/worker | **Open** | Full evaluation and worker protocol only. |
| I8 scale isolation/policy | **Fixed** | Separate panes use fresh isolated scales; volume uses a main-pane band with private 0..max normalization and never joins main autoscale; bounded/percent `main` requests warn and normalize to an isolated pane. Chart settings no longer own volume tokens. |

## 8. Explicitly not in the first settings pass

- Waves 2–4 drawing long tail or legacy import.
- Multi-select/z-order/copy-paste/marquee.
- Arbitrary resizable panes/splitters; session calendars; profile workers.
- Host adapter/React/feature flags/remote persistence.
- Plugin sandbox execution, alert delivery, replay alerts, template sharing.
- Full CSS-variable theme editor; host token injection waits for host integration.
- Countdown, session-break separators, trading objects, and corporate-event
  markers. Their settings are persisted but their controls are disabled because
  no painter or data source exists.
- Full cross-browser/axe/soak matrix; add focused keyboard/screenshot checks now and run the broad matrix after tokens freeze.
