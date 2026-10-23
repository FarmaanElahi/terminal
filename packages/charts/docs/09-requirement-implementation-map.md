# Requirement → implementation → test map

This map is the handoff surface for future work. It records the requirement, where it is implemented, and the evidence that currently exists. It deliberately separates standalone implementation from production integration.

## Core chart engine

| Requirement | Implementation | Evidence |
| --- | --- | --- |
| DOM-free data/model core | `src/core/*`; Canvas helpers in `src/render/canvas.ts` | `tests/unit/data.test.ts`, `tests/unit/scale.test.ts`, typecheck |
| Windowed store, normalization, resampling | `src/core/data.ts` | `tests/unit/data.test.ts` |
| Range cache and in-flight dedupe | `src/core/data.ts` | `tests/unit/data.test.ts` |
| 50k fixture and streaming tick | `src/core/data.ts`, `scripts/verify.mjs` | `tests/unit/data.test.ts`, stress fixture |
| Linear/log/percent/manual scales | `src/core/scale.ts` | `tests/unit/scale.test.ts`, axis-drag browser check |
| Shared coordinate contract | `src/core/scale.ts` (`CoordinateSpace`) | `tests/unit/scale.test.ts` |
| 20 chart types + prepared-series mappings | `src/core/chart-types.ts`, `src/render/price-series.ts` | `tests/unit/chart-types.test.ts`, all-type browser matrix |
| Prepared-series cache | `src/chart.ts` | browser matrix, type-switch checks |
| Layered renderer, axes, crosshair, generic study panes, volume band | `src/render/renderer.ts`, `study-renderer.ts` | `tests/unit/render.test.ts`, browser matrix |
| DOM-free ordered pane/scale contract | `src/core/pane-layout.ts` | `tests/unit/pane-layout.test.ts`, `tests/unit/pane-persistence.test.ts` |
| Multi-pane layout and left/right pane scales | `src/render/renderer.ts` (`computePaneLayout`), `src/chart.ts` | `tests/unit/pane-layout-render.test.ts`, browser pane/scale coverage |
| Pane chrome, splitters, stack scroll | `demo/ui/pane-chrome.js`, `demo/styles/workspace.css`, chart pane APIs | browser header/splitter/maximize/unlimited-pane checks |
| Pane backgrounds and scale clipping | `render/renderer.ts` (shared `theme.bg`, opaque per-pane axis segments, clipped labels/grid/last-price chips) | `tests/unit/render-pane-clip.test.ts`, browser pane-background/gutter pixels |
| Per-pane A/L scale controls | `chart.ts` (`getPaneScaleControls`, `togglePaneAutoScale`, `togglePaneLogScale`), `demo/ui/pane-chrome.js`, `workspace.css` | browser per-pane auto/manual/log isolation and bounded-pane L suppression; pane persistence log round-trip |
| Projected past/future timeline | `core/timeline.ts`, `chart.ts` (`getTimeAt`, `getIndexForTime`), renderer time ticks/crosshair | `tests/unit/timeline.test.ts`, browser future/past crosshair, projected date axis, and reloaded future drawing |
| Move-to adjacency validity | `demo/ui/context-menu.js`, `chart.moveStudyToAdjacentPane` | browser top/middle/bottom edge and post-move menu checks |
| Pane-owned indicator rows | `core/study-legend.ts` (`paneId`/`band`), `demo/ui/pane-chrome.js`, chart legend payload | browser row ownership/move/hide/delete, 2×2 cell-isolation checks |
| Exact-instance indicator menu | `demo/ui/context-menu.js`, `chart.duplicateStudy` | browser chart-vs-indicator menu, row right-click/ellipsis, target checks |
| Themes and contrast | `src/render/renderer.ts` | `tests/unit/render.test.ts`, theme screenshots |
| Last-price/axis collision handling | `src/render/renderer.ts` | browser screenshots, visual inspection |

## Interaction and drawings

| Requirement | Implementation | Evidence |
| --- | --- | --- |
| Pan/zoom/fit/latest/axis drag | `src/chart.ts`, `src/core/scale.ts` | browser gesture checks |
| Pinch and keyboard crosshair | `src/chart.ts` | implementation + browser keyboard check |
| 14 Wave-1 drawing tools | `src/core/drawings.ts`, `src/render/renderer.ts` | `tests/unit/drawings.test.ts`, all-tool browser pass |
| Drawing body move, style, lock/hide, text edit | `src/chart.ts`, `src/core/drawings.ts`, `demo/ui/drawing-settings.js` | browser toolbar/dialog/coordinate/lock/hide/undo checks |
| Chart settings dialog | `src/core/chart-settings.ts`, `src/chart.ts`, `demo/ui/chart-settings-dialog.js`, `demo/styles/chart-settings.css` | `tests/unit/settings.test.ts`, browser chart-settings check |
| Per-study settings | `src/core/study-types.ts`, `src/render/study-renderer.ts`, shell settings dialog | study config unit test, browser study settings check |
| Gesture v2 | `src/core/gestures.ts`, `src/chart.ts` | `tests/unit/gestures.test.ts`, browser threshold/wheel/vertical-pan checks |
| Hit-testing, handles, previews, text/callout | `src/core/drawings.ts`, `src/chart.ts` | drawing unit tests, browser screenshots |
| Undo/redo and fuzz | `src/core/drawings.ts`, `src/chart.ts` | 10k-operation fuzz test |
| Versioned persistence and import/export | `src/core/drawings.ts`, `src/chart.ts`, shell buttons | drawing round-trip unit test, reload browser check |
| Focus, live values, keyboard-only placement | `src/chart.ts`, `demo/ui/ui.js` | browser keyboard check |
| Pointer-cancel/blur cleanup | `src/chart.ts` | implementation plus lifecycle coverage |

## Studies and analytics

| Requirement | Implementation | Evidence |
| --- | --- | --- |
| Declarative study schema | `src/core/study-types.ts` | `tests/unit/studies.test.ts` |
| Registry/default inputs | `src/core/study-definitions.ts` | 41-study registry test |
| Native runtime and error isolation | `src/core/study-engine.ts`, `src/core/study-definitions.ts` | `tests/unit/studies.test.ts` |
| Topological graph ordering | `src/core/study-engine.ts` | `tests/unit/studies.test.ts` |
| 41 built-ins | `src/core/study-math.ts`, `src/core/study-definitions.ts` | all-study evaluation test |
| Generic study rendering, profiles, levels | `src/render/study-renderer.ts` | browser MACD pane screenshot, browser matrix |
| Compare normalization and overlay | `src/core/compare.ts`, `src/chart.ts`, `src/render/renderer.ts` | `tests/unit/compare.test.ts`, browser compare check |
| Session/DST helpers | `src/core/session.ts`, section 3 studies | `tests/unit/runtime.test.ts` |
| Replay foundation | `src/core/replay.ts`, `src/chart.ts`, shell controls | `tests/unit/runtime.test.ts`, browser replay check |
| Alerts | `@terminal/alerts-core`, `@terminal/alerts-server`, `src/core/study-alert.ts`, `src/core/alert-line.ts`, chart provider cache, shell alert panel | alerts-core/server tests, browser price/plot/stale/shared-provider checks, once-line removal, centered price/trash chip, trash deletion |
| Plugin capability gate | `src/core/plugins.ts` | `tests/unit/platform.test.ts` |
| Locale formatting | `src/core/locale.ts` | `tests/unit/platform.test.ts` |
| Telemetry hook | `src/core/telemetry.ts`, `src/chart.ts` | `tests/unit/platform.test.ts` |

## Multi-chart workspace

| Requirement | Implementation | Evidence |
| --- | --- | --- |
| 1–9 cells with fixed and flexible presets | `src/core/workspace.ts` (`WORKSPACE_LAYOUTS`), shell Workspace panel | `tests/unit/workspace.test.ts`, browser 2×2/2×4/3×3 checks |
| Independent chart per cell | `demo/ui/workspace.js` mounts one `AtlasChart` per cell | browser independent symbol/timeframe/type check |
| Active-cell routing | controller active id; shell toolbar/settings/drawing/study actions read the active chart | browser active-cell and topbar symbol check |
| Directional loop-safe sync | `planWorkspaceSync`, `WorkspaceSyncRouter`, active-origin event wrappers | unit sync/loop tests, browser symbol/interval/type/crosshair/time/viewport checks |
| Scoped drawings sync | same `symbol / timeframe` bucket only | unit drawings-scope test, browser mixed-timeframe check |
| Workspace persistence/restore/reset | versioned `meridian:workspace:v1` document plus per-cell Atlas storage; per-cell `paneLayout` | unit/integration persistence tests, browser reload/reset and 2×2 pane persistence checks |
| Per-cell pane/scale isolation | pane layout stored on each `WorkspaceCellState`, never in sync flags | browser 2×2 pane persistence/isolation check |
| Responsive grid and panel | `demo/styles/workspace.css`, flush grid, 2-column/1-column collapse and drawer | browser 1440/768/390/320 overflow checks |
| Flicker-free chart resize | `ResizeObserver` rAF coalescing, resize-key dedupe, `LayerStack.resize` no-op dedupe, synchronous repaint | browser per-frame canvas sampling, resize count/no-op and viewport-preservation checks |
| Resizable splitter tracks | `WorkspaceTracks` helpers in `src/core/workspace.ts`, splitter overlay in `demo/ui/workspace.js` | unit normalization/clamp/reset/persistence, browser drag/keyboard/double-click/reload checks |
| Active cell chrome | subtle outline, no per-chart title bar, panel summary/list without numeric or Active labels | browser host-fill, bar-absence and active-cell checks |

## Documents and templates

| Requirement | Implementation | Evidence |
| --- | --- | --- |
| Versioned chart document | `src/core/document.ts` | `tests/unit/runtime.test.ts`, integration pipeline |
| CSV bar import/export | `src/core/csv.ts` | `tests/unit/csv.test.ts` |
| Drawing v0 migration | `src/core/document.ts` | document migration test |
| State save/load and validation | `src/chart.ts`, shell toolrail | browser shell wiring, unit validation |
| Schema/version rejection | `src/core/document.ts` | malformed document tests |

## Test separation

| Layer | Location | Command |
| --- | --- | --- |
| Unit | `tests/unit/` | `pnpm --filter @terminal/charts test:unit` |
| Integration / pipeline / stress | `tests/integration/` | `pnpm --filter @terminal/charts test:integration` |
| Browser acceptance | `scripts/verify.mjs` | `pnpm --filter @terminal/charts demo:check` |
| All local gates | typecheck + both suites + browser + size | `pnpm --filter @terminal/charts check` |

## Deliberately deferred production work

- Host adapter, host React wrapper, feature flags, and production route lifecycle.
- Real exchange holiday calendars and session-aware resampling/axis separators.
- Resizable pane splitters and arbitrary pane ordering.
- Bundled study worker with revision/cancellation scheduling.
- CSV/vendor import, template sharing, alert delivery sinks, and plugin execution sandbox.
- Pixel-diff goldens, cross-browser visual runs, axe automation, 24-hour soak, and canary/cutover.
- Clean-room/legal sign-off and production telemetry privacy review.
