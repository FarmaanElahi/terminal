# Scale slots and axes

**Status:** Canonical  
**Owner:** Chart platform  
**Last updated:** 2026-10-26

## 1. Purpose

This document defines how a pane owns visible scales, chooses a scale for a
source, handles hidden overlays, and lays out axes.

## 2. Scale collections

Each pane has three scale collections:

```ts
interface PaneScales {
  left: PriceScale[];
  right: PriceScale[];
  overlay: Map<string, PriceScale | null>; // keyed by source id
}
```

- `left` and `right` contain visible scales.
- `overlay` contains hidden/overlay scales associated with sources.
- A hidden overlay is not in `left` or `right`.
- A source's `scaleId` points to one of these scales or is `null` for No Scale.
- The main source's scale is the pane's default scale.

## 3. Visible-scale limit

A pane may contain at most **eight visible scales**:

```text
left.length + right.length <= 8
```

The main scale counts. Overlay scales do not.

The limit is a creation limit, not a rendering limit. A pane cannot add a ninth
visible scale.

## 4. Choosing a side

When a new visible scale is required and the caller did not request a side:

```text
left.length < right.length ? left : right
```

The side with fewer visible scales wins. This keeps axis columns balanced and
prevents one side from growing without need.

An explicit `new-left` or `new-right` request overrides the balance rule.

## 5. Scale selection for a source

The pane resolves a scale in this order:

1. **Explicit target scale** — use it if it belongs to the pane and accepts the
   source domain.
2. **Overlay request** — if the source requests an overlay, use an overlay
   scale.
3. **Grouping key** — reuse a non-overlay scale used by an existing source with
   the same grouping key.
4. **Same source scale** — if a source is supplied and the new source is a price
   study, reuse that source's scale.
5. **Price-study fallback** — use the first suitable price-study scale in the
   pane.
6. **New visible scale** — create one on the less-populated side if the limit
   has not been reached.
7. **Overlay fallback** — create an overlay scale if no visible slot is
   available.

This policy is why “same scale”, “new scale”, and “no scale” must remain
separate placement concepts.

## 6. Source insertion

```text
insert(source, pane, preferredScale?):
  1. validate source domain and pane ownership
  2. resolve target scale
  3. add source to pane source collections
  4. if pane has no main source and source is price-bearing, set main source
  5. attach source to target scale
  6. recalculate scale
  7. rebuild axis layout
```

The pane must not attach the same source twice. Re-insertion is a move:

```text
remove(source)
insert(source, destinationPane, destinationScale?)
```

## 7. Source removal

```text
remove(source, pane):
  1. remove from pane source collections
  2. if source is main source, clear main source
  3. detach from scale
  4. recalculate affected scale
  5. delete scale if no sources and not main scale
  6. delete pane if non-main and no sources
```

Promotion of a new main source is deterministic: the next price-bearing source
in stable source order becomes main. If no price-bearing source remains, the
pane has no main source and cannot be the main pane.

## 8. Axis columns

Each visible scale owns one axis column.

```text
pane right side: [ plot ][ main scale ][ scale B ][ scale C ]
```

Rules:

- A column has its own x offset and width.
- Width is measured from that scale's labels plus padding.
- The side width is the sum of its columns.
- Columns are ordered deterministically; the main scale is first.
- Hidden overlays have no column.
- No Scale has no column.
- A pane may pad with stubs so all panes have the same column slot count.

### 8.1 Slot count

The chart derives the number of axis slots per side from the maximum visible
scale count on that side across panes:

```text
slotsLeft  = max(pane.left.length  for every pane)
slotsRight = max(pane.right.length for every pane)
```

Each pane renders its own visible scales and fills any unused slots with stubs.
The main scale is prioritised in ordering.

This keeps axis columns aligned across panes without forcing every pane to have
the same number of scales.

### 8.2 Label placement

- Label collision is resolved inside a scale column.
- Labels from different scales do not share a column.
- The main scale column is ordered first.
- A column may omit labels that cannot fit; its ticks and hit area remain.
- Column widths may update when fonts, precision, currency, or mode change.

## 9. Axis interaction

- Hit-testing resolves a pane and a scale column, then a `scaleId`.
- Dragging a column changes that scale's manual range and disables auto-scale.
- Wheel over a column zooms that scale vertically.
- Double-click resets that scale.
- Auto/lock/invert controls belong to the scale.
- A scale column cannot be shared by two scales.
- Empty gutter space beyond columns targets no scale unless a primary axis
  fallback is defined by the pane layout.

## 10. Invalidation

Rebuild axis layout when:

- a scale is added or removed;
- a scale changes side;
- a scale's visibility changes;
- a scale's mode or format changes;
- label widths change;
- pane height/width changes;
- the visible pane stack changes;
- the chart-wide slot count changes.

Scale projection invalidation and pane axis layout invalidation are separate
revisions. A range change repaints ticks; a column width change relayouts the
plot.

## 11. Invariants

1. Visible scales are only in `left` or `right`.
2. Overlay scales are only in the overlay map.
3. A source has one scale binding.
4. A pane has at most eight visible scales.
5. A new visible scale uses the less-populated side unless explicitly placed.
6. The main scale is the pane's default scale.
7. The main scale is first in visible scale order.
8. Each visible scale has exactly one axis column.
9. Hidden overlays have no axis column.
10. No Scale has no axis column.
11. Axis columns do not overlap.
12. Label collision is resolved within a column, not across columns.
13. A scale cannot be in two panes.
14. Removing the last source removes the scale and possibly the pane.

## 12. Acceptance cases

- Add a price study to the main pane; it reuses the main scale.
- Add a non-price study; it creates a new pane and visible scale.
- Add a price study with no suitable scale; a new scale is created on the
  less-populated side.
- Fill eight visible scales; the next default source uses an overlay.
- Add two right visible scales; two axis columns appear at separate offsets.
- Add a hidden volume overlay; it has no axis column and no visible slot.
- Remove one of two sources from a shared scale; the scale remains.
- Remove the last source from a scale; the scale and empty pane are removed.
- Move a source to another pane; old axis columns and scales update.
- Collapse a pane; columns disappear but scale state remains.
- Resize a pane; columns update height and labels.
