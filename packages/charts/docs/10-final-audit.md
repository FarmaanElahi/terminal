# Final architecture and test audit

Date: 2026-10-23
Scope: standalone chart engine and reference shell in `packages/charts`.

## Verdict

**Aligned for the implemented engine contracts, with substantial product-configuration gaps.** The core is DOM-free, the chart-type/renderer seam is intact, study calculations are pure, drawings and documents are versioned, and the reference shell consumes only public package APIs. However, the controller-level drawing/settings/gesture/indicator configuration audit is covered in `12-alignment-audit.md`; this document is not a claim of product-complete settings UX.

The host application was not modified.

## Checks performed

| Check | Result |
| --- | --- |
| `pnpm --filter @terminal/charts typecheck` | Pass |
| `pnpm --filter @terminal/charts test:unit` | 203 tests pass |
| `pnpm --filter @terminal/charts test:integration` | 10 tests pass |
| `pnpm --filter @terminal/charts demo:check` | Build, browser matrix, and size budget pass |
| `demo:size` | 432.7 KiB against a 448 KiB budget |
| Browser console/page errors | None |
| `git diff --check` | Clean |
| `core/` DOM scan | No runtime DOM usage; Canvas helpers live in `render/canvas.ts` |
| Non-null assertion scan | None in `src/` or `tests/` |
| Host-app diff | No changes outside `packages/charts` and the chart CI workflow |

## Contract conformance

| Contract | Implementation | Status |
| --- | --- | --- |
| DOM-free core | `src/core/*`, Canvas helper moved to `src/render/canvas.ts` | Aligned |
| Chart-type extension seam | `ChartTypeRenderer` + prepared-series mappings | Aligned |
| Controller/renderer ownership | `src/chart.ts` owns state/input/commands; renderers receive `RenderState` | Aligned |
| Shared coordinate contract | `CoordinateSpace` used by hit-testing and drawing geometry | Aligned |
| Data/store/cache boundaries | `DataStore`, `MockFeed`, `BarRangeCache`, `FeedRequestManager` | Aligned |
| Drawing anchors and persistence | `(time, price, optional paneId)` + versioned document | Aligned |
| Command undo/redo | `CommandStack`; drawing drags commit once on pointer-up | Aligned |
| Study purity and isolation | `StudyDefinition.calculate` pure; engine catches per-study errors | Aligned |
| Runtime seam | `StudyRuntime` + native adapter + worker protocol/fallback | Aligned for native; external runtime deferred |
| Declarative study output | plots/fills/levels/profile consumed by `study-renderer` | Aligned |
| Theme ownership | resolved theme snapshot for Canvas; CSS tokens for shell | Aligned |
| Accessibility | focusable host, keyboard crosshair/placement, live OHLC values, reduced motion | Aligned for current shell |
| Test separation | `tests/unit`, `tests/integration`, `scripts/verify.mjs` | Aligned |

## Evidence highlights

- 20/20 chart types, including Drawdowns.
- 41/41 native study definitions with registry, runtime, graph ordering, defaults, and error isolation.
- 14/14 Wave-1 drawing tools with hit tests, previews, larger hover-aware handles, body movement, a draggable toolbar with a persisted position independent of drawing selection, capability-filtered settings tabs, double-click-to-settings, coalesced undo, persistence, and import/export.
- Four themes, generic main-pane volume band, arbitrary study panes, compare overlays.
- Replay starts behind the latest bar, steps, exits, and recomputes studies from the truncated source.
- Alerts fire on a pushed tick, record history, and stop after trigger.
- Generic study pane add/remove verified in the browser.
- Generic plots expose explicit renderers (line/breaks/step/histogram/columns/area/cross/circles), indicator-level labels/status/precision, and double-click-to-settings for plots and price labels.
- The legacy indicator pipeline is removed: no `StudiesFlags`, `computeStudies`, legacy study arrays, `setStudy`, `setVolumePane`, built-in RSI pane, or hard-coded SMA/BB/RSI overlays remain.
- Chart document round trip verified in the browser.
- Per-cell inline status lines and bottom hover toolbars verified across 1×4, 2×3 and 2×2 layouts, including clean metadata headers, title mode, toggle controls, typography, collapse persistence and single-cell toolbar actions.
- 500 drawings render at ~1.9 ms in the reference browser run.
- Responsive widths 768/390/320 have no horizontal overflow. The browser run also writes a visual manifest with SHA-256 hashes.

## Remaining production gaps

These are recorded rather than hidden:

1. Host adapter, host React wrapper, feature flags, and production route lifecycle.
2. Resizable pane splitters, full exchange holiday calendars, session separators.
3. Incremental study tail evaluation and a bundled worker scheduler with revision/cancellation.
4. Multi-select/copy-paste, drawing preset libraries, Waves 2–4 of the drawing inventory, and legacy drawing import reports.
5. CSV/vendor adapters, template sharing, alert delivery sinks, plugin sandbox execution.
6. Pixel-diff goldens, cross-browser visual runs, axe automation, 24-hour soak, canary/cutover.
7. Clean-room/legal sign-off, production telemetry/privacy review, and the external scripting-runtime decision.

## Audit conclusion

The core contracts are sound. The configuration layer now covers drawing movement, selection/style controls and tabbed settings, chart-type-specific chart settings, and per-study settings. Remaining product risks are gesture edge cases, multi-select/z-order, regions, session/trading/event painters, and the deliberately deferred host/runtime integration and long-tail drawing/session work. See `12-alignment-audit.md` for the detailed gap matrix and implementation order.
