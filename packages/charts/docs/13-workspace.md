# Multi-chart workspace

The reference shell can host more than one independent `AtlasChart`. The
workspace state lives in `src/core/workspace.ts` and has no DOM dependency; the
shell controller in `demo/ui/workspace.js` mounts, unmounts, persists and
synchronizes chart instances around it.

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

Every cell owns an inline legend and a bottom-center hover toolbar. The legend
is chart chrome rather than a floating card: it has no panel background, border
or shadow, and sits at the top-left of the chart canvas below the cell bar. It
shows symbol · timeframe, chart type/description/market, OHLC, volume, dollar
volume, change, change percent and last-day change, followed by generic study
rows with color swatches, optional inputs and current values. Status-line
settings still control visibility, title, description, market, values, change,
last-day change, indicator titles/inputs/values and indicator backgrounds.
Collapsing hides value and indicator rows while keeping symbol/timeframe
visible; the state is stored per cell in the workspace document.

The toolbar is hidden until the pointer enters a bottom-center proximity zone
or keyboard focus/Tab reaches the chart. It is scoped to its own cell and
offers zoom out, zoom in, fit content, pan left, pan right and scroll to latest.
Buttons call the public `AtlasChart` methods (`zoomOut`, `zoomIn`, `fitContent`,
`panByPixels`, `resetView`) and never reach into chart internals.

## Persistence

The shell stores one versioned workspace document under
`meridian:workspace:v1`:

- layout id, ordered cell states and active cell id;
- all seven sync flags;
- symbol, timeframe, chart type, theme, scale mode, chart-type options,
  study instances, settings, the last viewport and legend-collapse state per
  cell. Newly created cells seed a visible generic volume study in the main-pane
  band. Legacy saved volume studies using the old separate-pane default are
  migrated to the band on restore.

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
- 3- and 4-column presets collapse to 2 columns below `1180px`; all presets
  become a single vertically scrollable column below `720px`.
- Cell widths/rows use `minmax(0, 1fr)`, so canvases never force horizontal
  page overflow at 1440, 768, 390 or 320 CSS pixels.
- The active cell is outlined and mirrored in the panel's active-card and cell
  list. The chart cells themselves do not print an “Active” badge; the inline
  legend stays independent in every cell.

## Verification

- `tests/unit/workspace.test.ts`: layout counts/transitions, active fallback,
  flexible counts, safe parsing, sync direction, flag gating, drawings scope,
  time-vs-viewport precedence and nested loop suppression.
- `tests/integration/workspace-persistence.test.ts`: storage round trip of
  layout, cell state, active cell, flags and per-cell chart documents.
- `scripts/verify.mjs`: 2×2 creation, active-cell switching, per-cell inline
  legends/toolbars, toolbar proximity/focus and viewport actions, legend
  collapse persistence, symbol, interval, chart-type, crosshair, time and
  pan/zoom sync, same-scope drawing copy, reload persistence, layout
  transitions, reset and 320/390/768/1440 overflow checks.

Known limits: cells are laid out by presets rather than draggable splitters;
the shell theme remains app-wide; drawings copy the whole bucket rather than
per-annotation merges; there is no cross-tab or cross-window synchronization;
only the Chromium verification target is exercised. Per-cell legend/toolbar
chrome belongs to the reference workspace shell, not the bare `AtlasChart`
export. Legend collapse is stored in the workspace document rather than the
per-chart drawing document. Toolbar reveal uses pointer proximity and
keyboard focus/Tab; a touch long-press affordance is not implemented.
