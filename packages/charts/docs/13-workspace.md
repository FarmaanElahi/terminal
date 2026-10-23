# Multi-chart workspace

The reference shell can host more than one independent `AtlasChart`. The
workspace state lives in `src/core/workspace.ts` and has no DOM dependency; the
shell controller in `demo/ui/workspace.js` mounts, unmounts, persists and
synchronizes chart instances around it. Charts sit flush in one grid with
zero gap/padding, thin splitter lines, a subtle active-cell outline and no
per-chart title bar, numeric labels or "Active" text. The layout picker is preview-only; accessible
names and tooltips carry the preset name and count.

## Layouts

| Preset | Cells | Columns | Notes |
| --- | --- | --- | --- |
| `1x1` | 1 | 1 | Default; preserves the single-chart shell. |
| `1x2` | 2 | 2 | Side-by-side. |
| `1x3` | 3 | 3 | Three columns. |
| `2x2` | 4 | 2 | Quad. |
| `2x3` | 6 | 3 | Six cells. |
| `1x4` | 4 | 4 | Four columns. |
| `2x4` | 8 | 4 | Eight cells. |
| `3x3` | 5–9 | 3 | Flexible rows with a cell-count selector. |

Switching layouts reuses the first `n` cell objects, destroys only the cells
that no longer fit, and creates only the missing tail. Newly created cells
seed the removable main-pane volume study and adopt the active cell's symbol,
interval, chart type and (when enabled) viewport/time window so an enabled sync
flag stays truthful after a layout change. A cell owns its own
`AtlasChart`, symbol, interval, chart type, studies, drawings, viewport,
settings, chart-type options and scale mode. The active cell is the only chart
whose chrome drives the top toolbar, tool rail, indicators, settings and
keyboard shortcuts.

## Splitter tracks

Each axis stores normalized weights (summing to 1) in `WorkspaceState.tracks`.
`normalizeTrackSizes`, `reconcileTrackSizes`, `moveTrackBoundary`,
`equalizeTrackBoundary` and `setWorkspaceTrackSizes` are pure and covered by
unit tests. The shell overlays 9px hit areas on the 1px divider lines:

- pointer drag adjusts the two adjacent tracks, clamped to at least 220px wide
  or 240px tall (the chart's minimum host size), while charts resize live;
- Arrow keys adjust by 2% (Shift: 5%), Home resets the focused axis, End resets
  both axes, and double-click equalizes the divider pair;
- splitters use `role="separator"`, expose `aria-valuetext`, and keep
  `pointer-events: none` on the layer so only the 9px line intercepts input;
- splitter tracks persist with the workspace and reconcile across layout
  changes by preserving leading ratios and filling new tracks with the average
  existing weight;
- when responsive CSS collapses the logical grid (3/4-column presets to 2
  columns, or any preset to one column below 720px), splitter nodes are removed
  and replay no pointer events.

## Synchronization

All flags are off by default. The source is always the active cell; passive
cells never originate a fan-out, so a change applied to a target cannot loop
back. `WorkspaceSyncRouter` adds a synchronous re-entrancy guard around the
apply phase. Async target loads are also safe because their callbacks are
ignored unless their cell is the active one.

| Flag | Behavior |
| --- | --- |
| Symbol | Loads the same symbol on linked cells. |
| Interval | Mirrors `1D`, `1W` and `1M`. |
| Chart type | Uses the active painter on linked cells. |
| Crosshair | Maps the hovered bar timestamp and vertical ratio onto linked series. |
| Time | Maps the visible `fromTime`/`toTime` window; target spacing is derived from its plot width. |
| Pan and zoom | Copies `firstBar`, `barSpacing` and `rightOffset` exactly. Takes precedence when Time is also on. |
| Drawings | Copies the changed `symbol / timeframe` bucket only. A chart showing a different symbol or interval is skipped and keeps its own annotations. |

The crosshair, viewport and drawing events are emitted by `AtlasChart`
(`onCrosshair`, `onViewport`, `onDrawings`). Applying a synchronized viewport
or crosshair uses the silent path (`setViewport(patch, true)`,
`setCrosshairAt`, `importDrawings`) so target rendering does not emit a new
origin event.

## Per-cell chart chrome

Every cell owns an inline status line and a bottom-center hover toolbar. The
status line is chart chrome rather than a floating card: it has no panel
background, border or shadow, and sits at the top-left of the chart canvas. It
shows a monogram badge, symbol · timeframe · compact exchange from feed
metadata, OHLC, change, change percent and volume on the identity line,
followed by generic study rows with color swatches, optional inputs and current
values. Status-line settings control visibility, title, title text mode
(symbol/description), market/exchange, values, change, volume,
indicator titles/inputs/values and indicator backgrounds. Collapsing hides
value and indicator rows while keeping the identity header visible; the state
is stored per cell in the workspace document.

The toolbar is hidden until the pointer enters a bottom-center proximity zone
or keyboard focus/Tab reaches the chart. It is scoped to its own cell and
offers zoom out, zoom in, fit content, pan left, pan right and scroll to latest.
Buttons call the public `AtlasChart` methods (`zoomOut`, `zoomIn`, `fitContent`,
`panByPixels`, `resetView`) and never reach into chart internals.

## Persistence

The shell stores one versioned workspace document under
`meridian:workspace:v1`:

- layout id, ordered cell states, active cell id and normalized splitter
  tracks;
- all seven sync flags;
- symbol, timeframe, chart type, theme, scale mode, chart-type options,
  study instances, settings, the last viewport, the ordered pane/scale layout
  and status-line collapse state per cell. Newly created cells seed a visible
  generic volume study in the main-pane band. Legacy saved volume studies using
  the old separate-pane default are migrated to the band on restore. Pane
  order/height/collapse, pane scales and pane-owned indicator rows are per cell
  and are intentionally not synchronized across cells. Chart and indicator
  context menus target the active cell's exact chart/instance.

Each cell's chart document (including drawings and settings) remains owned by
`AtlasChart` under `meridian:drawings:v1` for the first cell and
`meridian:drawings:v1:cell-N` for additional cells. This keeps drawing buckets
and undo/redo state independent while the workspace document restores the
grid-level state.

Restore is validated defensively: malformed JSON, unknown versions, missing
cells, duplicate ids, invalid enums and out-of-range viewports fall back to
defaults instead of throwing. Viewport restoration retries until the chart has
a layout and loaded bars, then reapplies once after the first resize.
`Reset workspace and chart storage` removes the workspace document and all
per-cell Atlas drawing/state keys before recreating the 1×1 default.

## Responsive behavior

- The Workspace panel is docked on wide screens and becomes a fixed drawer at
  `1180px` and below.
- 3- and 4-column presets collapse to 2 columns at `1280px` and below; all
  presets become a single vertically scrollable column at `720px` and below.
- Cell widths/rows use normalized `fr` tracks with `minmax(0, 1fr)` fallback,
  so canvases never force horizontal page overflow at 1440, 768, 390 or 320
  CSS pixels. In single-column mode all splitters are hidden.
- The active cell is indicated by a subtle accent outline; the panel cell list
  keeps a small active dot. The panel summary uses the symbol and interval as
  its heading; no per-chart title bar, numeric cell labels or "Active" badge
  are shown. The chart host fills the entire cell, and each cell owns its
  inline status line and hover toolbar.

## Verification

- `tests/unit/workspace.test.ts`: layout counts/transitions, active fallback,
  flexible counts, safe parsing, sync direction, flag gating, drawings scope,
  time-vs-viewport precedence, nested loop suppression, track normalization,
  clamping, boundary movement/reset, layout reconciliation and persistence.
- `tests/integration/workspace-persistence.test.ts`: storage round trip of
  layout, cell state, active cell, flags and per-cell chart documents.
- `scripts/verify.mjs`: 2×2 creation, zero gap/padding, no cell bar or
  numeric/"Active" labels, chart host filling each cell, preview-only layout
  picker, right-click cell 2/4 context routing and chart-settings targeting,
  vertical/horizontal splitter drags, live canvas non-blank sampling,
  resize-coalescing/count checks, viewport preservation, double-click/Home/End
  resets, splitter reload persistence, per-cell inline status lines/toolbars,
  toolbar proximity/focus and viewport actions, status-line collapse persistence,
  per-cell pane/scale persistence and pane-owned indicator rows, exact
  chart-vs-indicator context-menu routing, active-cell switching, symbol/interval/chart-type/crosshair/time/pan-zoom
  sync, same-scope drawing copy, layout transitions, reset,
  per-cell pane/scale persistence and 320/390/768/1440 overflow checks.

Resize pipeline: `ResizeObserver` callbacks are coalesced to one rAF,
integer CSS size + DPR keys dedupe no-ops, `LayerStack.resize` avoids redundant
backing-store assignments, and an actual resize paints synchronously in the
same cycle so cleared canvases are never presented. The workspace relies on
these observers rather than issuing duplicate manual `chart.resize()` calls
during splitter drags.

Known limits: splitter sizes are normalized fractions, so switching to a
preset with a different axis count preserves leading ratios but not per-preset
size memory. Pane layout and pane scales are per cell and are not included in
workspace sync. The shell theme remains app-wide; drawings copy the whole
bucket rather than per-annotation merges; there is no cross-tab or cross-window
synchronization; and only the Chromium verification target is exercised.
Per-cell status-line/toolbar chrome belongs to the reference workspace shell, not
the bare `AtlasChart` export. Legend collapse is stored in the workspace
document rather than the per-chart drawing document. Toolbar reveal uses
pointer proximity and keyboard focus/Tab; a touch long-press affordance is not
implemented.
