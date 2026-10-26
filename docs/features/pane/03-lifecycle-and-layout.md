# Pane lifecycle and layout

**Status:** Canonical  
**Owner:** Chart platform  
**Last updated:** 2026-10-26

## 1. Purpose

This document defines pane creation, movement, deletion, height normalization,
splitting, collapse/maximize, and the relationship between pane layout and the
shared chart layout.

## 2. Pane creation

### 2.1 Main pane

The chart creates exactly one main pane at initialization.

- id: `main`
- main: true
- height hint: initial chart default
- scales: one reserved main scale
- sources: main series

The main pane cannot be deleted.

### 2.2 Source pane

A non-main pane is created when:

- a non-price source needs its own pane;
- a source is moved to a new pane;
- a feature source requests a new pane.

It is created with:

- a stable id;
- a height hint derived from the source's preferred split;
- empty scale collections;
- no sources until insertion completes.

If insertion fails, the empty pane is removed.

### 2.3 Relative pane

A pane may be created above or below a reference pane.

- The new pane is inserted at the requested position.
- Its height hint is derived from the reference pane's height.
- The source is moved into it as part of the same transaction.
- The operation is atomic: failure leaves the original layout unchanged.

## 3. Move

Moving a source between panes is detach + insert.

```text
move(source, destinationPane, preferredScale):
  old = source.binding
  detach from old scale
  resolve destination scale
  attach to destination scale
  recalculate old and new scales
  cleanup old scale/pane
```

If the destination is a new pane and insertion fails, remove the new pane.

If the old pane is no longer needed, remove it after the move commits.

## 4. Delete

### 4.1 Delete source

- Remove source from pane.
- Detach from scale.
- Remove empty non-main scale.
- Remove empty non-main pane.
- Clear main source if needed and promote the next eligible source.

### 4.2 Delete pane

- Remove every source.
- Remove every scale.
- Remove pane from order.
- The main pane cannot be deleted.

Deleting a pane is atomic with its sources; a source is never left bound to a
deleted pane.

### 4.3 Delete scale

A scale may be removed only if:

- it is not the main scale;
- it has no sources;
- no pending insertion refers to it.

## 5. Height model

Each pane has a height hint. Hints are normalized against the available chart
height.

```text
available = plotBottom - plotTop
visible panes = all panes except collapsed panes
minimum height = PANE_MIN_HEIGHT
```

Normalization rules:

1. Collapsed panes receive header-only height.
2. Each visible pane receives at least the minimum height.
3. If the sum is less than available, distribute the extra proportionally to
   height hints.
4. If the sum is greater than available, shrink panes toward the minimum before
   reporting overflow.
5. If the minimum stack still exceeds available, return a positive scroll
   extent. The pane stack scrolls; heights are not made smaller than the
   minimum.

Height hints are persisted. Pixel heights after normalization are runtime state.

## 6. Splitter

A splitter sits on the boundary between adjacent panes.

Dragging a splitter:

- adjusts the height hints of the two adjacent panes;
- preserves their sum;
- clamps both panes to the minimum height;
- does not modify any scale range or mode;
- marks pane layout invalidated;
- updates all scale heights after the layout settles.

Double-click equalizes the two adjacent panes.

Keyboard resizing uses the same command path as pointer resizing.

## 7. Collapse

Collapsing a pane:

- keeps source and scale ownership;
- hides pane content and axis columns;
- shows the pane header only;
- does not recalculate source values;
- does not clear manual ranges;
- does not detach sources;
- updates the visible pane stack height distribution.

Expanding restores the previous height hint.

## 8. Maximize

Maximizing a pane:

- makes it occupy the available vertical plot area;
- hides the other panes' content and axes;
- keeps all sources/scales owned by hidden panes;
- is transient and not persisted as authoritative layout;
- restores the previous pane stack on exit.

The main pane may be maximized. A non-main pane may be maximized while the main
pane remains in the stack but hidden.

## 9. Pane order

Panes are ordered top to bottom.

- The main pane may be moved within the order but remains the main pane.
- The order is persisted.
- Moving a pane does not change source or scale ownership.
- Reordering a pane invalidates layout and axis slot ordering.

## 10. Chart layout

The chart layout consumes pane state and produces:

- the pane stack;
- plot top/bottom/left/right;
- time-axis height;
- left/right axis container widths;
- pane separators;
- scroll extent;
- the visible pane set.

The shared time scale spans the chart. Each pane has its own vertical price
coordinate; panes do not share price scales unless a source is explicitly
attached to the same scale within that pane.

## 11. Rendering

- Pane bodies share the chart background unless a theme explicitly provides a
  pane background.
- Separators are pane-boundary chrome, not source content.
- Axis columns are clipped to their pane's vertical band.
- Source content is clipped to the pane's plot rectangle.
- Hidden panes do not draw.
- Collapsed panes draw only their header.
- Maximized panes draw only their content and axes.
- Pane headers are hover/focus chrome; they are not part of the scale or source
  model.

## 12. Invariants

1. The main pane always exists.
2. A non-main pane with no sources is removed.
3. A pane insertion is atomic with its source binding.
4. A source move is atomic with source ownership.
5. A splitter preserves the sum of the two adjacent height hints.
6. Panes never fall below the minimum height unless collapsed.
7. Height normalization returns a scroll extent rather than shrinking below the
   minimum.
8. Collapse does not change source/scale ownership.
9. Maximize does not change source/scale ownership.
10. Pane order is stable and persisted.
11. Pane geometry is derived and not persisted.
12. Hidden panes retain state.

## 13. Acceptance cases

- Create a chart and verify one main pane.
- Create a non-main pane and move a source into it.
- Delete the last source and verify the pane is removed.
- Move a source out of a pane and verify the old pane is removed.
- Delete a non-main pane and verify all sources are detached.
- Resize a splitter and verify both pane heights change by equal and opposite
  amounts.
- Collapse/expand a pane and verify ownership is unchanged.
- Maximize/restore and verify hidden panes retain state.
- Reorder panes and verify order persists.
- Force an overflowing stack and verify scroll extent.
- Verify the main pane cannot be deleted.
