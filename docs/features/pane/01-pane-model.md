# Pane model

**Status:** Canonical  
**Owner:** Chart platform  
**Last updated:** 2026-10-26

## 1. Purpose

This document defines what a pane is and what it owns. It is the foundation for
scale slots, layout, interaction, and persistence.

## 2. Vocabulary

| Term | Definition |
| --- | --- |
| **Pane** | A vertical chart region that owns sources and price scales. |
| **Main pane** | The pane containing the main series. It always exists. |
| **Study pane** | A non-main pane created for one or more sources. |
| **Source** | A value producer: main series, study, Compare, Volume, or another feature source. |
| **Main source** | The source whose scale is the pane's default scale, used for the primary price axis and reference behavior. |
| **Visible scale** | A `PriceScale` in the pane's left or right visible scale collection. It has an axis column. |
| **Overlay scale** | A `PriceScale` with no axis column, associated with a source. It is not in the left/right visible collections. |
| **Axis column** | The horizontal strip owned by one visible scale on one side of a pane. |
| **Scale slot** | A visible-axis position available to a pane on a side. |
| **Height hint** | The persisted desired pane height, normalized against the chart cell. |
| **Collapsed** | The pane retains state but renders only its header. |
| **Maximized** | The pane temporarily occupies the chart's vertical plot area. |
| **Active pane** | The pane receiving pane-scoped commands, if the chart supports an active-pane concept. |

## 3. Ownership graph

```text
Chart
  └─ Pane[]
       ├─ sources[]
       ├─ mainSource
       ├─ leftScales[]
       ├─ rightScales[]
       ├─ overlayScales: Map<sourceId, PriceScale | null>
       └─ layout state
```

A pane owns its scales. A source points to one scale or to No Scale. A scale has
no pane id in its public model; the pane's collection establishes ownership.

Hidden overlay scales are associated with their source and are not placed in
the visible collections. This is what allows a volume overlay to exist without
an axis column or a visible slot.

## 4. Pane kinds

All panes use the same model. Variation is configuration:

| Kind | Main | Description |
| --- | --- | --- |
| Main pane | yes | Contains the main series and the reserved main scale. |
| Study pane | no | Created for a non-price study, Compare, or a moved source. |
| Volume pane | no | A study pane whose primary source is a volume-domain source. |
| Compare pane | no | A study pane whose primary source is a Compare source. |

No separate pane subclass is required.

## 5. State categories

### 5.1 Persisted state

- pane id, order, main flag;
- height hint;
- collapsed flag;
- source bindings (`paneId`, `scaleId` or No Scale);
- main source id;
- left/right visible scale snapshots;
- overlay scale snapshots by source id;
- scale ratio, if the chart maintains one.

### 5.2 Runtime state

- pixel top, height, width;
- axis column rects and widths;
- measured label widths;
- active/hovered scale;
- temporarily maximized pane;
- source z-order and hit-test caches;
- scroll offset for an overflowing pane stack.

### 5.3 Derived state

- visible scale slots per side;
- pane plot rect;
- axis container width;
- source clipping bounds;
- empty/non-empty status;
- whether a pane needs removal after source changes.

## 6. Pane lifecycle at a glance

```text
create main pane
  → create main scale
  → attach main series
  → establish main source

add source
  → resolve pane
  → resolve scale
  → attach source
  → recalculate scale
  → rebuild axis columns

move source
  → detach from old scale
  → resolve destination pane/scale
  → attach
  → cleanup old scale/pane

remove source
  → detach
  → delete empty non-main scale
  → delete empty non-main pane

resize pane
  → update height
  → update every scale height
  → rebuild layout

collapse/maximize
  → transient layout state
  → no source or scale ownership change
```

## 7. Invariants

1. Every chart has exactly one main pane.
2. The main pane contains the main series.
3. The main series is attached to the reserved main scale.
4. A source belongs to exactly one pane.
5. A source has exactly one scale binding or No Scale.
6. A scale belongs to exactly one pane.
7. A visible scale appears in exactly one left/right collection.
8. An overlay scale is not in a left/right collection.
9. A pane has at most eight visible scales.
10. A non-main pane is removed when it has no sources.
11. A non-main scale is removed when it has no sources.
12. Pane height changes update every scale in the pane.
13. Collapsing or maximizing a pane does not change source or scale ownership.
14. A source cannot contribute to a scale in another pane.
15. Runtime geometry is never persisted as authoritative state.

## 8. Relation to the scale model

- `PriceScale` owns source membership, mode, format, range, and projection.
- Pane owns scale collections and source placement.
- Pane does not compute autoscale.
- Pane does not mutate a scale's raw range.
- Pane passes pane geometry to scales via their bounds.
- Axis layout is a pane presentation concern; ticks and labels come from the
  scale.

## 9. Relation to indicators

- An indicator instance has one pane binding and one scale binding.
- The pane resolves a suitable scale according to the pane's scale-selection
  strategy.
- The pane does not evaluate indicator outputs.
- Indicator-specific placement rules live in the indicator feature documents.

## 10. Acceptance cases

- Create a chart; exactly one main pane exists with a main scale.
- Add a source to the main pane; it has a binding to the main scale.
- Add a hidden overlay source; it has a scale but no visible collection entry.
- Move a source to another pane; the old pane/scale are cleaned if empty.
- Collapse and maximize a pane; ownership and bindings remain unchanged.
- Remove the last source from a non-main pane; the pane is removed.
- Verify no source is attached to a scale in a different pane.
- Verify the pane has no more than eight visible scales.
