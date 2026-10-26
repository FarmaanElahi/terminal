# Scale model

**Status:** Canonical  
**Owner:** Chart platform  
**Last updated:** 2026-10-26

## 1. Purpose

This document defines the vocabulary and ownership model for scales. It is the
foundation for the `PriceScale` contract and the feature sources that consume
it.

The model is intentionally small:

```text
Chart
  └─ Pane[]
       ├─ PriceScale[]
       │    └─ ScaleSource[]
       └─ sources (main series, studies, feature sources)
```

A pane owns scales. A scale owns its sources. A source points back to one scale.

## 2. Vocabulary

| Term | Definition |
| --- | --- |
| **Scale** | A `PriceScale`: the authority for source membership, projection, formatting, range, visibility, and axis ticks. |
| **PriceScale** | The concrete scale class. The name is historical; it scales any supported value domain, including volume and ratios. |
| **Pane** | A vertical region of the chart that owns scales and contains sources. |
| **Source** | A value producer attached to a scale: main series, study, or feature source. |
| **Binding** | A source's placement: `{ paneId, scaleId }`, where `scaleId: null` means No Scale. |
| **Main source** | The source a scale uses for percent/indexed base selection and label formatting. |
| **Axis** | The visual representation of a scale: gutter, ticks, labels, chips, and hit area. |
| **Axis view** | A render-time projection of a scale's ticks and axis rect. |
| **Hidden overlay** | A scale with `axisVisible: false` and an overlay normalization policy. It has a real source list and a real pixel mapping. |
| **No Scale** | A binding with `scaleId: null`. The source has no axis and no scale contribution. |
| **Main scale** | The reserved scale in the main pane. The main series is always bound to it. |
| **Raw value** | A source value in its native unit: price, volume, ratio, etc. |
| **Projected value** | A raw value after the scale's mode transform. |
| **Main pane** | The pane containing the main series. It always exists. |
| **Visible scale** | A scale with `axisVisible: true`. It participates in the pane's visible-scale limit. |
| **Scale slot** | The pane-owned position/resource for a visible scale. Hidden overlays do not consume a visible scale slot. |

## 3. Ownership graph

```text
Pane
 ├─ scales: PriceScale[]
 │    ├─ sources: ScaleSource[]
 │    ├─ mainSourceId
 │    ├─ mode / format / domain
 │    ├─ axisVisible / overlay
 │    └─ range / projection
 └─ sources
      ├─ mainSeries
      ├─ study instances
      └─ feature sources
```

### 3.1 Pane ownership

A pane owns its scales. A scale cannot belong to two panes. A scale's side
(`left`/`right`) is a property of the scale, not of the pane.

The main pane always contains a reserved main scale. The main scale:

- cannot be deleted;
- cannot be moved to another pane;
- is the binding target for the main series;
- may be shared by price sources when explicitly placed there.

### 3.2 Scale ownership of sources

A scale owns its source membership at runtime. Attaching and detaching are
operations on the scale. The scale maintains:

- the ordered source list;
- the main source;
- the eligible autoscale set;
- the visible source set.

The source keeps a stable `scaleId` so the binding can be persisted and
reconstructed. Runtime membership and persisted bindings must agree; all
mutations go through attach/detach so they cannot drift.

### 3.3 Source binding

Every source has exactly one of:

```ts
type ScaleBinding =
  | { kind: "scale"; paneId: string; scaleId: string }
  | { kind: "none"; paneId: string };
```

`kind: "none"` is No Scale.

The main series is always:

```ts
{ kind: "scale", paneId: "main", scaleId: "scale-main-price" }
```

A source never contributes to a scale in another pane.

## 4. The four orthogonal concepts

Do not collapse these into one enum.

| Concept | Owned by | Values | Meaning |
| --- | --- | --- | --- |
| Placement | Source | `as-series`, `new-left`, `new-right`, `existing`, `no-scale`, `hidden-overlay`, `new-pane` | Where the source is attached |
| Mode | Scale | `normal`, `log`, `percent`, `indexed100` | How values are projected |
| Format | Scale | `price`, `percent`, `volume`, `number` | How values are printed |
| Domain | Source + scale | `price`, `ratio`, `volume`, `bounded`, `flag` | What the values mean |

Examples:

- “Same scale” is placement. It means the source uses the main series scale.
- “Same %” is placement plus a mode/format lease on that scale.
- “New price scale” is a new scale with mode `normal` and format `price`.
- A hidden overlay is a scale with `axisVisible: false` and an overlay
  normalization policy.

## 5. State categories

Every piece of scale state belongs to exactly one category.

### 5.1 Persisted state

Persisted state is required to reconstruct the chart:

- scale id and side;
- mode, format, domain;
- axis visibility and overlay configuration;
- auto-scale, lock-scale, series-only, invert;
- margins;
- raw manual range, if any;
- main source id;
- source bindings (`scaleId` on sources).

### 5.2 Runtime state

Runtime state is recomputed and must not be persisted as an authoritative value:

- top and height in pixels;
- projected min/max;
- percent/indexed base for the current visible range;
- revision counters;
- tick lists;
- axis views;
- source eligibility caches.

### 5.3 Derived state

Derived state can be computed from persisted state and current inputs:

- visible-scale count per pane;
- axis width from label measurements;
- pane geometry from heights and splits;
- scale cleanup candidates;
- axis hit-test results.

## 6. Scale variants

There is one `PriceScale` class. Variants are configuration:

| Variant | Domain | Mode | Format | Axis | Overlay |
| --- | --- | --- | --- | --- | --- |
| Main price | `price` | `normal` | `price` | visible | none |
| Main percent | `price` | `percent` | `percent` | visible | none |
| Main indexed | `price` | `indexed100` | `number` | visible | none |
| New indicator scale | source-dependent | source-dependent | source-dependent | visible | none |
| Bounded oscillator | `bounded` | `normal` | `number` | visible | none |
| Hidden overlay | source-dependent | source-dependent | source-dependent | hidden | visible-max |
| Visible value scale | source-dependent | source-dependent | source-dependent | visible | none |

A hidden overlay is not a different class. It is a `PriceScale` with a hidden
axis and an overlay normalization policy. Feature documents define which domain
and format a specific source uses.

## 7. Invariants

These rules define the model. They are also test names.

1. A scale belongs to exactly one pane.
2. A source belongs to exactly one pane and exactly one binding.
3. The main series is always bound to the main scale.
4. The main scale cannot be deleted or re-parented.
5. A scale’s sources are all in the scale’s pane.
6. A source never contributes to a scale in another pane.
7. A pane has at most eight visible scales; hidden overlays do not count.
8. A visible scale has one axis view; a hidden overlay has none.
9. A percent or indexed-to-100 scale derives its base from its main source’s
   first visible finite value for the current frame.
10. A manual range is stored in raw units.
11. Projected min/max are derived and never persisted.
12. A scale with no sources and no main-scale reservation is deleted.
13. A non-main pane with no sources is deleted.
14. A shared scale remains while any source is attached.
15. No Scale has no axis, no autoscale contribution, and no projection.
16. A hidden overlay never contributes to the main price autoscale.
17. A scale’s mode is one value, not a set of simultaneous flags.
18. A forced mode is owned by a lease owner and restores the prior mode when the
    last owner releases it.

## 8. Lifecycle at a glance

```text
create pane
  → create main scale
  → attach main series

add indicator
  → resolve placement
  → find/create destination scale
  → attach source
  → recalculate scale
  → update pane/axis layout

move indicator
  → detach from old scale
  → resolve new placement
  → attach to new scale
  → recalculate old and new scales
  → delete empty old scale/pane

remove indicator
  → detach source
  → recalculate scale
  → delete empty non-main scale
  → delete empty non-main pane

change mode
  → validate against domain and range
  → preserve raw manual range when valid
  → recalculate base/range

resize pane
  → update scale top/height
  → repaint ticks; no raw range change
```

## 9. What this model deliberately avoids

- A separate `ScaleState` that duplicates `PriceScale`.
- Treating `percent` as a scale placement.
- Treating a domain-specific overlay as a separate scale class.
- Storing projected ranges in persisted documents.
- Letting the chart controller compute min/max and write them into the scale.
- One-axis-per-side assumptions in the renderer.
- Implicit source ownership in arrays outside the scale.

## 10. Acceptance cases

- A main scale exists at chart creation and cannot be removed.
- Attaching a price source to the main scale makes it a contributor to the main
  autoscale.
- Detaching the last source from a non-main scale removes the scale.
- Detaching the last source from a non-main pane removes the pane.
- A hidden overlay has a source, a range, and a pixel mapping but no axis view.
- No Scale has none of those.
- A source cannot be attached to a scale in a different pane.
- A scale cannot exceed the visible-scale limit.
- A percent scale with no valid base remains in percent mode but uses a
  documented fallback for the frame.
