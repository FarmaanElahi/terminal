# Panes and scales

This document describes the frozen pane/scale contract implemented in `packages/charts`. The model is DOM-free (`src/core/pane-layout.ts`); the renderer, chart controller and reference shell consume it.

## Pane model

- Panes are ordered top-to-bottom and are addressed internally by stable ids (`main`, `pane-N`). No pane name or id is rendered in the chart or menus.
- The main price pane is always present and cannot be deleted. It can be reordered, collapsed, maximized and resized like other panes.
- A non-main pane exists only while it contains a visible study. Moving or hiding the last study removes the pane automatically; showing it again recreates a pane.
- `PaneState` stores `id`, pixel height hint, `collapsed`, `studyIds` and an arbitrary `scales[]`. `PaneLayoutState` stores the ordered panes and is persisted per chart cell.
- Height normalization shrinks panes toward the minimum before reporting overflow. If the minimum stack still exceeds the cell, `ChartLayout.scrollExtent` is positive and the pane stack scrolls vertically inside the cell. The shell exposes a scrollbar overlay.
- Maximize is a transient chart field (`maximizedPaneId`), not part of the persisted layout. Double-click a pane/header maximizes or restores it; Escape restores the stack. Other panes are hidden while maximized.
- Pane headers appear on hover/focus and expose up, down, collapse/expand, maximize/restore and delete. The main pane hides delete. There is no pane drag interaction.
- Splitters are DOM hit areas over pane boundaries. Pointer drag, arrow keys and double-click equalization update `paneLayout` heights.

## Scale model

- Each pane owns `PaneScale[]` with an internal id, `side` (`left`/`right`) and `mode` (`price`, `percent`, `bounded`, `volume`). Manual `min`/`max` and vertical zoom are persisted on the scale.
- The main price series uses the main pane's right price scale. A study may be pinned to an existing compatible scale, share it with other studies, create a new left/right scale, or use No scale.
- Compatibility is exact: price/percent/bounded/volume scales do not silently absorb a study of another mode. Incompatible unpinned assignments create a compatible pane scale. Explicit `pinStudyScale` rejects an incompatible target.
- No scale (`StudyInstance.scaleId = null`) paints no labels and normalizes each study's visible values to the pane rect. It participates in no pane scale.
- Pane scales are updated per frame from the visible plots of their assigned studies. A manual range/zoom is not overwritten by autoscale until the scale is reset.
- Axis interaction: wheel over a left/right axis zooms that scale; dragging an axis changes its manual range; double-clicking an axis resets only that scale. Wheel/drag elsewhere retains the existing time/price behavior.
- The renderer reserves one left and one right gutter per chart cell when any visible pane declares a scale on that side. Every pane shares those gutter widths; scale labels are painted at each pane's vertical bounds.
- Volume remains a main-pane band with private `0..max` normalization and no axis by default. Moving the volume study into a pane creates a volume pane scale; moving it back restores the band and clears the main band height.

## Study placement and menus

- Study instances carry `paneId` and `scaleId` (`null` = No scale). Legacy `pane`/`scale` fields remain for migration and study-setting compatibility.
- `reconcilePaneLayout()` assigns missing placements, repairs incompatible scales, prunes empty non-main panes and preserves pane order/heights/collapse.
- The study settings form exposes relative “Move to” options: keep current, new pane above/below, existing pane above/below. The study context menu exposes the same actions plus “Pin to scale” (current right, existing left/right scales, new left/right, No scale).
- Moving the last study out of a pane removes that pane immediately. Deleting a pane removes all its studies immediately.

## Double-click precedence

1. Drawing hit → drawing settings.
2. Study plot/price-label hit → study settings.
3. Scale axis hit → reset that scale.
4. Elsewhere in a pane or its header → maximize/restore that pane.

## Persistence and migration

- `ChartDocumentV1.paneLayout` and `WorkspaceCellState.paneLayout` persist pane order, height hints, collapse, study ids and scale side/mode/manual range. Maximize is deliberately omitted.
- Documents without `paneLayout` parse to `null`; `reconcilePaneLayout()` migrates legacy study `pane`/`scale` placement on load.
- Pane layout is per cell and is not synchronized across workspace cells. Symbol/timeframe changes leave the pane stack intact.
- Drawings remain anchored to the main price pane's time/price coordinate space. They move with the main pane when it is reordered, are hidden while another pane is maximized and are hidden when the main pane is collapsed. Drawings are not reassigned to study panes.

## Known limitations

- Gutter widths are shared per cell rather than independently sized per pane. Multiple same-side scales in one pane can produce crowded labels.
- Drawings are supported only on the main price pane; moving drawings to study panes is intentionally deferred.
- Canvas settings remain global to the chart; there are no per-pane backgrounds or grid overrides.
- Pane layout is not synchronized between workspace cells.
- The scrollbar is the primary shell scroll affordance; wheel-over-header scrolling is not separately bound.

## Evidence

- `tests/unit/pane-layout.test.ts` — creation, relative moves, auto-remove, reorder/delete, normalization/scroll, scale compatibility/No scale, persistence round-trip.
- `tests/unit/pane-layout-render.test.ts` — multi-pane layout, left/right gutters, collapsed/maximized stacks, overflow scrolling.
- `tests/unit/pane-persistence.test.ts` — chart-document and workspace per-cell persistence/migration.
- `scripts/verify.mjs` — pane headers, splitters, maximize/Escape, symbol/timeframe stability, scale wheel/drag/double-click, pin left/No scale, relative moves, context menu, volume band↔pane, unlimited panes/scroll, 2×2 pane persistence and responsive overflow.
