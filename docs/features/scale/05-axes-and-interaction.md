# Axes and interaction

**Status:** Canonical  
**Owner:** Chart platform  
**Last updated:** 2026-10-26

## 1. Purpose

This document defines how a `PriceScale` is presented as an axis and how users
interact with a scale.

The scale owns ticks and labels. The pane owns axis geometry. The renderer paints
the result. Hit-testing resolves back to a `scaleId`.

## 2. Axis view

The renderer must not paint directly from pane scale state. It consumes an axis
view:

```ts
interface ScaleAxisView {
  scaleId: string;
  side: "left" | "right";
  rect: {
    x: number;
    width: number;
    top: number;
    bottom: number;
  };
  ticks: PriceScaleTick[];
  visible: boolean;
  /** Color key used by legend/axis chips for this scale. */
  colorKey?: string;
}

interface PaneAxisLayout {
  left: ScaleAxisView[];
  right: ScaleAxisView[];
  leftWidth: number;
  rightWidth: number;
}
```

Rules:

- A visible scale has exactly one axis view.
- A hidden overlay has no axis view.
- No Scale has no axis view.
- Axis views are recomputed when pane geometry, scale mode, range, or source
  visibility changes.
- Axis views are not persisted.

## 3. Pane axis layout

### 3.1 Sides

A scale has a side, `left` or `right`. The side determines which group of axis
columns it belongs to. A pane may have scales on both sides.

### 3.2 Axis columns

Each visible scale gets its own axis column on its side. Columns are laid out
side by side, not overlaid in one shared gutter.

```text
right side:  [ plot ][ main scale ][ scale B ][ scale C ]
```

Rules:

- Every visible scale has one axis column with its own width.
- Column width is derived from its own label measurements plus padding.
- The container width is the sum of its column widths.
- A pane may align its total side width to the chart-wide slot width.
- The main scale column is prioritised and ordered first.
- Hidden overlay scales have no column.
- An axis column is a hit-test target for exactly one scale.

The live reference confirms separate columns: two right-hand scales produced
axis widgets at offsets `0` and `64`, widths `64` and `68`, in a `132`-wide
right axis container.

### 3.3 Multiple scales on one side

A side may contain multiple visible scales, up to the pane's visible-scale
limit.

- Each scale owns its own axis column.
- Tick labels are generated per scale; collision is resolved within that column.
- Labels from different scales do not share the same overlay layer.
- A scale's labels are colored by its `colorKey` when it is not the main scale.
- The visible scale order is stable; the main scale is first.
- Extra scales beyond the chart-wide slot count are not given full columns.
  They remain reachable through the scale selector/stub UI.
- A scale's ticks remain available for chips and hit-testing even when its
  column is not displayed at the current chart width.

The model does not assume one scale per side. A single scale per side is the
minimum case, not the design.

### 3.4 Axis controls

A visible scale can expose:

- auto-scale on/off;
- lock;
- invert;
- mode selection;
- range reset.

Controls belong to the scale, not the pane. A pane-level shortcut may target the
pane's primary scale for compatibility, but the scale remains the authority.

### 3.5 Label alignment inside a column

A scale has an `alignLabels` behavior, enabled by default.

When enabled, the axis renderer:

- collects the scale's visible label views;
- anchors on the main source label when one exists, otherwise the pane midpoint;
- splits labels above and below the anchor;
- sorts the upper group downward and the lower group upward;
- assigns fixed coordinates and pushes overlapping labels apart using their
  measured total heights;
- pins the first and last labels inside the top and bottom edges.

Labels are repositioned, not silently deleted. A label that is marked invisible
by the source is not drawn. When `alignLabels` is disabled, the renderer does
not force this spacing. When multiple selected or hovered sources compete, the
renderer may reduce the set to the group's top and bottom labels.

### 3.6 Stub slots and narrow widths

The chart-wide slot count is derived from the maximum visible scale count on a
side across panes. A pane with fewer scales than that slot count fills the
remaining columns with stubs.

- A stub is not a scale and has no price range.
- A stub preserves the chart-wide column width so panes remain aligned.
- Stub width follows the slot width established by the panes that own scales.
- The default chart hides stub labels; a configuration may show axis-name or
  gear controls in the stub.
- Reducing the chart width does not remove the axis slots or compress the scale
  columns. The plot area shrinks instead.
- At a 500 px viewport, the observed two-slot right side remained 132 px wide
  (`64 + 68`); only the plot area changed.

The exact stub menu presentation is UI chrome, not part of the scale or pane
ownership model.

## 4. Hit-testing

Axis hit-testing resolves to a `scaleId`, not merely a side.

```text
pointer
  → pane under pointer
  → side (left/right)
  → nearest visible scale label or active scale slot
  → scaleId
```

Rules:

- If the pointer is inside a scale's label or chip, that scale wins.
- If labels overlap within a scale column, use that column's collision order.
- If the pointer is in an axis column but not on a label, target that column's
  scale.
- If no visible scale exists on that side, no axis hit occurs.
- Hidden overlays are never hit-tested as axes.

The chart must not use “first scale with this side” as the hit-test result.

## 5. Interaction semantics

All axis operations are scoped to the resolved scale.

### 5.1 Drag

Dragging an axis:

- disables auto-scale for that scale;
- captures a new raw manual range;
- persists the raw range;
- does not affect other scales;
- does not change the pane's time scale.

### 5.2 Wheel

Wheel over an axis:

- zooms that scale vertically;
- disables auto-scale;
- leaves the time scale untouched;
- does not change other scales.

### 5.3 Double-click

Double-clicking an axis:

- resets only that scale;
- clears manual range;
- clears lock;
- returns to auto-scale.

### 5.4 Auto button

Toggling auto-scale:

- on: clears manual range and returns to autoscale;
- off: captures the current visible range as a raw manual range.

### 5.5 Lock button

Toggling lock:

- on: freezes the current projected range and base;
- off: resumes the current auto/manual policy at the next recalculation.

Lock does not persist a projected range. It stores the lock flag; the range is
recomputed on load.

### 5.6 Invert

Invert flips the pixel mapping of that scale only. It does not reorder sources or
change the raw range.

### 5.7 Mode selection

Mode changes follow the range policy in
[Autoscale and modes §12](./04-autoscale-and-modes.md#12-mode-changes).

## 6. Last-value chips and labels

A scale may expose a last-value chip for its main source. Chips are part of axis
presentation, not the scale model.

Rules:

- The main price chip and indicator chips must be collision-aware.
- A chip belongs to one scale.
- Hidden overlays may produce a last-value chip without a visible axis.
- A hidden overlay chip must not imply a visible axis or a visible-scale slot.

## 7. Crosshair and hover labels

Crosshair labels may display values from multiple scales. They are not axis
ticks.

- Each label carries a `scaleId`.
- Formatting comes from that scale.
- A crosshair label does not change a scale's range or mode.
- A crosshair label for a hidden overlay is allowed only when the overlay is
  visible in the pane.

## 8. Axis layout and pane geometry

Pane geometry is owned by the pane. Axis layout consumes:

- pane top/bottom/height;
- scale side;
- visible scales;
- label measurements;
- collision state.

On pane resize:

- scale `top`/`height` update;
- projected `min`/`max` remain unchanged for a locked/manual scale;
- auto scales may refine margins on the next frame;
- axis views are rebuilt.

On pane collapse:

- scale axes are not drawn;
- scale state is retained;
- no source is detached.

On pane maximize:

- only the maximized pane's axis views are active;
- other pane scales retain state but are not painted.

## 9. Axis width and label collision

Each scale column's width is derived from its own measured labels:

```text
columnWidth = max(label widths for that scale) + padding
sideWidth    = sum(columnWidth for visible scales on that side)
```

The renderer reserves the total side width before computing plot geometry.
Collision is resolved inside each column; labels from different scales do not
compete for the same overlay. Labels that cannot be placed in a column are
omitted for that frame; the scale remains interactive through its chips and
ticks.

## 10. Invariants

1. A visible scale has one axis view.
2. A hidden overlay has no axis view.
3. No Scale has no axis view.
4. Axis hit-testing resolves by `scaleId`.
5. A drag/wheel/reset affects exactly one scale.
6. Auto-scale changes do not affect another scale.
7. Axis width is the sum of per-scale column widths, not a fixed constant.
8. Multiple same-side scales do not corrupt hit-testing or interaction.
9. Axis views are not persisted.
10. Pane resize does not change a locked/manual scale's raw range.

## 11. Acceptance cases

- Main scale axis renders normal, log, percent, and indexed modes.
- A second right scale renders without taking over the main scale's hit area.
- A left scale and a right scale coexist in one pane.
- Dragging one axis changes only that axis.
- Double-click resets only the hit scale.
- Auto toggle captures/clears the correct raw range.
- Lock freezes the scale across data updates.
- Invert flips one scale's pixel mapping.
- A hidden overlay produces a chip but no axis.
- A pane resize preserves a manual range.
- Multiple scales on one side resolve hit-testing deterministically.
