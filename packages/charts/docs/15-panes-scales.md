# Panes and scales

> **Historical:** this document describes the previous pane/scale contract. The
> canonical scale contract is now
> [`docs/features/scale/`](../../../docs/features/scale/README.md).

This document describes the frozen pane/scale contract implemented in `packages/charts`. The model is DOM-free (`src/core/pane-layout.ts`); the renderer, chart controller and reference shell consume it.

## Pane model

- Panes are ordered top-to-bottom and are addressed internally by stable ids (`main`, `pane-N`). No pane name or id is rendered in the chart or menus.
- The main price pane is always present and cannot be deleted. It can be reordered, collapsed, maximized and resized like other panes.
- A non-main pane exists only while it contains a study. Moving or deleting the last study removes the pane automatically. Hiding an indicator keeps it attached to its pane and leaves a dimmed pane-owned row so it can be shown again.
- Pane bodies are transparent and share the single chart canvas background. There is no pane-background setting or `theme.pane` token. Separators and scale gutters are the only pane-scoped surfaces.
- `PaneState` stores `id`, pixel height hint, `collapsed`, `studyIds` and an arbitrary `scales[]`. `PaneLayoutState` stores the ordered panes and is persisted per chart cell.
- Height normalization shrinks panes toward the minimum before reporting overflow. If the minimum stack still exceeds the cell, `ChartLayout.scrollExtent` is positive and the pane stack scrolls vertically inside the cell. The shell exposes a scrollbar overlay.
- Maximize is a transient chart field (`maximizedPaneId`), not part of the persisted layout. Double-click a pane/header maximizes or restores it; Escape restores the stack. Other panes are hidden while maximized.
- Pane headers appear only for the pane whose header/control zone is hovered or focused. Controls on other panes stay hidden. The main price pane exposes up/down/maximize but hides collapse/expand and delete; non-main panes expose collapse/expand and delete when they contain indicators. There is no pane drag interaction.
- Splitters are DOM hit areas over pane boundaries. Pointer drag, arrow keys and double-click equalization update `paneLayout` heights.

## Scale model

- Each pane owns `PaneScale[]` with an internal id, `side` (`left`/`right`), `mode` (`price`, `percent`, `bounded`, `volume`), and a `log` projection flag. Manual `min`/`max` and vertical zoom are persisted on the scale.
- The main price series uses the main pane's right price scale. A study may be pinned to an existing compatible scale, share it with other studies, create a new left/right scale, or use No scale.
- Every visible pane exposes `A` and `L` at its bottom-right. `A` toggles autoscale for the pane's primary right scale: turning it off captures the current visible range as the manual range, and turning it on clears that range. Dragging or wheeling that axis switches `A` off automatically. `L` toggles logarithmic projection for the same scale and clears a manual range so it cannot be reinterpreted under a different transform.
- The main pane's `L` updates the chart-level linear/log scale mode; it does not alter another pane's `log` flag. A study pane's `L` is local to that pane. Bounded and volume panes hide `L` because a log projection is invalid there.
- Compatibility is exact: price/percent/bounded/volume scales do not silently absorb a study of another mode. Incompatible unpinned assignments create a compatible pane scale. Explicit `pinStudyScale` rejects an incompatible target.
- No scale (`StudyInstance.scaleId = null`, plus `noScale` for an explicit choice) paints no indicator labels and normalizes each study's visible values to the pane rect. It participates in no pane scale. The explicit flag distinguishes this from the volume band's private `scaleId: null`.
- Pane scales are updated per frame from the visible plots of their assigned studies. A manual range/zoom is not overwritten by autoscale until the scale is reset.
- Axis interaction: wheel over a left/right axis zooms that scale; dragging an axis changes its manual range; double-clicking an axis resets only that scale. Wheel/drag elsewhere retains the existing time/price behavior.
- The renderer reserves one left and one right gutter per chart cell when any visible pane declares a scale on that side. Every pane shares those gutter widths. Each pane paints an opaque axis-background segment in the gutter and clips its tick labels and horizontal grid lines to that segment. Main last-price/indicator chips and crosshair price chips are clipped to the main-pane gutter segment, so labels cannot bleed into adjacent panes.
- Axis hit-testing still resolves the pane under the pointer and the left/right scale in that pane. Wheel, drag and double-click only affect that scale.
- Volume remains a main-pane band with private `0..max` normalization and no axis by default. Moving the volume study into a pane creates a volume pane scale; moving it back restores the band and clears the main band height.

## Study placement, indicator rows and menus

- Study instances carry `paneId` and `scaleId` (`null` = No scale); `paneId` is authoritative for rendering and legend placement. Legacy `pane`/`scale` fields remain for migration and study-setting compatibility.
- Indicator rows are DOM overlays inside their authoritative pane, not in the global status line. Multiple rows stack in study order in that pane. Moving an indicator moves its row; moving the last study out removes the old pane.
- The top-left status line remains symbol/timeframe/exchange plus OHLCV identity values. It never renders the global indicator list.
- `reconcilePaneLayout()` assigns missing placements, repairs incompatible scales, prunes empty non-main panes and preserves pane order/heights/collapse.
- Double-clicking an indicator row or plot opens settings for that exact instance.
- Right-clicking an indicator row or clicking its ellipsis opens an indicator-only menu for that exact instance: hide/show, settings, duplicate, relative Move to, Pin to scale, and remove. It never acts on a last-active or unrelated indicator.
- The Move-to submenu is recomputed from the instance's current pane every time it opens. “Existing pane above/below” is present only when a real adjacent pane exists in that direction; top and bottom edges omit the impossible option. New pane above/below remain available. Moved rows and scale assignments follow the indicator.
- Chart right-click opens chart actions only. Indicator actions are intentionally excluded from the chart menu.
- The study settings form retains relative placement/pin controls for programmatic parity.
- Moving the last study out of a pane removes that pane immediately. Deleting a pane removes all its studies immediately; deleting the last indicator row also removes its pane.

## Double-click precedence

1. Drawing hit → drawing settings.
2. Study plot/price-label hit → study settings.
3. Scale axis hit → reset that scale.
4. Elsewhere in a pane or its header → maximize/restore that pane.

## Persistence and migration

- `ChartDocumentV1.paneLayout` and `WorkspaceCellState.paneLayout` persist pane order, height hints, collapse, study ids and scale side/mode/log/manual range. Maximize is deliberately omitted.
- Documents without `paneLayout` parse to `null`; `reconcilePaneLayout()` migrates legacy study `pane`/`scale` placement on load.
- Pane layout is per cell and is not synchronized across workspace cells. Symbol/timeframe changes leave the pane stack intact.
- Drawings remain anchored to the main price pane's time/price coordinate space. They move with the main pane when it is reordered, are hidden while another pane is maximized and are hidden when the main pane is collapsed. Drawings are not reassigned to study panes.

## Known limitations

- Gutter widths are shared per cell rather than independently sized per pane. Multiple same-side scales in one pane can produce crowded labels.
- The pane-level A/L controls target the pane's primary right scale. A second left/right scale in the same pane is still controlled by its own axis interaction, not a separate button pair.
- Drawings are supported only on the main price pane; moving drawings to study panes is intentionally deferred.
- Canvas settings remain global to the chart; there are no per-pane backgrounds or grid overrides.
- Pane layout is not synchronized between workspace cells.
- The scrollbar is the primary shell scroll affordance; wheel-over-header scrolling is not separately bound.

## Evidence

- `tests/unit/pane-layout.test.ts` — creation, relative moves, hidden-study ownership, auto-remove, reorder/delete, normalization/scroll, scale compatibility/No scale, persistence round-trip.
- `tests/unit/pane-layout-render.test.ts` — multi-pane layout, left/right gutters, collapsed/maximized stacks, overflow scrolling.
- `tests/unit/pane-persistence.test.ts` — chart-document and workspace per-cell persistence/migration, including the log flag.
- `tests/unit/render-pane-clip.test.ts` — left/right scale labels are clipped to their pane gutter segment.
- `scripts/verify.mjs` — pixel checks that pane bodies and empty margins match `theme.bg`, scale gutters match opaque `theme.axis`, per-pane A/L autoscale and log isolation, bounded-pane L suppression, all Move-to edge/middle cases and post-move refreshes, pane-owned indicator rows and movement, exact-instance row/ellipsis menus, double-click settings, chart-vs-indicator menu separation, hover-scoped pane controls, hidden-row restore, last-row pane removal, duplicate, scale pinning, volume band↔pane, splitters, maximize/Escape, symbol/timeframe stability, 2×2 cell isolation/persistence and responsive overflow.
