# T02a — Price-scale and indicator-placement redesign

> **Research note:** the canonical scale contract now lives in
> [`docs/features/scale/`](../../../../docs/features/scale/README.md). This file
> remains as design history and evidence.

**Status:** research/design only. No implementation in this pass.
**Date:** 2026-10-26
**Scope:** per-indicator price scales, pane/scale placement, volume's special overlay
scale, Compare placement, scale ownership/cleanup, and the scale model needed
before Compare is implemented.

This note replaces the informal "scale redesign" parking item with a concrete
contract. It is intentionally narrower than full reference platform pixel parity: it
defines the scale/ownership behavior first.

## 1. Evidence

### Documentation baseline

reference platform's public Charting Library documentation establishes the placement
model:

- Price scale modes are **Normal, Logarithmic, Percentage, IndexedTo100**
  (`PriceScaleMode`).
- Percentage: the first visible value is 0%.
- IndexedTo100: the same as percentage, but the first visible value is 100.
- Study placement depends on whether the study is a **price study** or a
  **non-price study**:
  - price studies default to the source's pane and price scale;
  - non-price studies default to a new pane and new price scale.
- `priceScale` options are `new-left`, `new-right`, `no-scale`, and
  `as-series`.
- A pane can contain up to eight price scales; overflow falls back to
  `no-scale`.
- `forceOverlay` affects the pane only for non-price studies and does not change
  the price scale.
- Users can move indicators between existing/new panes above or below.
- Compare's official UI exposes **Same % scale**, **New price scale**, and
  **New pane**. Same % switches the vertical axis to percent and bases both
  lines at 0% on the first visible bar.
- Volume is a built-in special case: its bars are anchored to the bottom of the
  main pane and scaled to a relative fraction of pane height. Reference platform's Pine
  FAQ describes ~30% as the target for volume-style scripts; the live built-in
  Volume measured 25% on 2026-10-26 (see below). Treat 20–30% as a tuning range,
  not a fixed specification. Volume does not contribute volume units to the
  price autoscale.

### Verified against a live reference platform chart

An anonymous public chart (`#reference-documentation) was observed
through REA/CDP on 2026-10-26. The target and screenshots are retained as
`ev_47cd6cc543ebf8fa157362bb45863470cf5508d4f36a811fa1ef8b6ea85de705`
(target), `ev_57dd9b8f3132fd46ec382269bf94923c27ed5f273ea079f36609510995a810b8`
(normal), and `ev_ed9cdd14a980f94e91fcc8afa0607c54c7800f191797049d13233b632aa86203`
(percent). The captured reference platform bundles were separately analyzed with REA
(`ev_fd4d0c854b1189b7a28f1bb9439597666b009556348616d6372d96f358992986`,
summary `ev_6aa8e10819b97747a02abf33ad02ca5efc1c92c310c73d792cd90ee94c87ae55`).

What the live probe verified:

- The price scale mode is a per-scale object with separate
  `autoScale`, `lockScale`, `percentage`, `indexedTo100`, and `log` flags.
  All five modes can be set independently without changing the other scales.
- Percentage mode rendered **0.00% at the first visible bar** and **+19.60% at
  the last visible bar** for the same data. IndexedTo100 rendered **100.00** at
  the first visible bar and **115.80** at the last. Log mode retained the same
  data with a logarithmic transform.
- A price study created with `as-series` attached to the main scale. A
  non-price study (`Relative strength index`) created a new pane and a new right
  scale. Removing the non-price study removed both the pane and its scale.
- A price study created with `new-right` produced a second right scale in the
  same pane; removing that study removed the second scale and left the main
  scale untouched.
- Volume is **not** on the main price scale. It owns a distinct hidden price
  scale (`935sPNo08pc4` in the observed session) with:
  - `internalHeight = 76` for a pane height of `304` — **25%**;
  - `topPixelMargin = 228`, `bottomPixelMargin = 0` — anchored to the pane
    bottom;
  - no entry in the pane's visible right-scale list;
  - only the Volume source in its autoscale set.
  The main scale's autoscale set contained only `_seriesId`; Volume did not
  affect the price range. This is the hidden-overlay-scale behavior the design
  requires.

Limits of this verification:

- Compare's placement UI is paywalled for anonymous users. The dialog showed
  the paywall after symbol selection, so **Same % / New price scale / New pane**
  and Compare cleanup are documented-only in this pass, not runtime-verified.
  Static bundle analysis found the Compare UI and chart-scale code, but static
  presence is not proof of the runtime path.
- The eight-scale limit and the overflow-to-`no-scale` fallback remain
  documentation claims. A runtime exhaustion test was not completed.
- The observed 25% Volume height is one chart/theme state, not a universal
  constant. The design should keep the height configurable.

The same distinction appears in reference model's local implementation:

- `VolumeIndicator` has `paneHint: 'price'`, `overlay: true`, and emits a
  bespoke layer payload;
- its own comment states the columns use their own scale so volume units never
  touch the price autoscale;
- Reference model's `NativeIndicatorDescriptor` supports a pane-axis override and a
  `paneAxis: 'none'`/categorical axis for non-value visuals.

## 2. Required model

A pane is not a scale. A pane owns:

- zero or more sources (main series, studies, Compare, etc.);
- one or more price scales (left/right) plus optional hidden/overlay scales;
- one primary/main-series scale reference.

A scale owns:

- identity;
- pane and side (`left`/`right`/hidden);
- transform mode: `normal | log | percent | indexed100`;
- formatting mode: `price | percent | volume | custom`;
- visibility (visible axis or hidden overlay scale);
- autoscale/manual state, margins, inversion;
- base/reference for percent/indexed100;
- source references and ownership.

A source's placement is separate:

```ts
interface IndicatorScalePlacement {
  pane: "main" | "separate" | "new";
  scale:
    | { kind: "as-series" }
    | { kind: "new"; side: "left" | "right" }
    | { kind: "existing"; scaleId: string }
    | { kind: "no-scale" }
    | { kind: "overlay-hidden" };
  normalization?: "price" | "percent" | "difference";
}
```

`no-scale` means the source is drawn in pane coordinates but has no axis and no
participation in any scale's autoscale. `overlay-hidden` is an owned scale with
normalization/margins but no visible axis; it is how Volume and similar native
layers work.

### 2.1 Runtime architecture — one standard scale

The live probe corrected the design. Reference platform does not have a separate
"scale state" object plus a projection-only `PriceScale`. It has **one scale
object** used for the main scale, newly created left/right scales, and the
hidden Volume scale. That object owns its sources, main source, mode,
visibility, margins, range, and projection.

The main scale and the hidden Volume scale exposed the same surface in the live
probe:

- `dataSources()` and `sourcesForAutoscale()`;
- `mainSource()`;
- mode flags (`autoScale`, `lockScale`, `percentage`, `indexedTo100`, `log`);
- height, margins, price range, and visibility;
- `priceToCoordinate` / `coordinateToPrice` / `formatPrice` / ticks.

Volume's hidden scale was absent from the pane's visible right-scale list, but
it was still a full scale with only the Volume source. Therefore it is a
**variant of the standard scale**, not a different concept.

That means the Atlas redesign should **rewrite `PriceScale` into that standard
scale object** and delete `PaneScaleState`, rather than wrapping a
projection-only `PriceScale` in a parallel `ScaleState`. The projection math is
still reused; the object model is replaced.

#### The four orthogonal concepts

| Concept | Values | Example |
| --- | --- | --- |
| Placement | `as-series`, `new-left`, `new-right`, `existing`, `no-scale`, `hidden-overlay` | “put this indicator on the main scale” |
| Mode | `normal`, `log`, `percent`, `indexed100` | “show this axis as percent” |
| Format | `price`, `percent`, `volume`, `number` | “print labels like 12.4M” |
| Domain | `price`, `ratio`, `volume`, `bounded`, `flag` | “this output is a price” |

“Same scale” is a **placement** (the source points at the main scale).
“Percentage” is a **mode** on the scale. They must never share an enum, which is
the defect in the current `PaneScaleMode = price | percent | bounded | volume`.

#### Ownership

- A pane owns `PriceScale[]`.
- A `PriceScale` owns its `ScaleSource[]` and identifies a `mainSourceId`.
- A source points back to its scale with `scaleId: string | null`.
- `scaleId: null` means No Scale.
- The main series is always attached to the pane's reserved main scale. The
  main scale cannot be deleted or re-parented.
- A hidden overlay is a normal `PriceScale` with its axis hidden and an overlay
  normalization policy. It still has a real `scaleId` and source list.
- A scale is created together with its first source. After a committed
  move/delete, an empty non-main scale is removed. An empty non-main pane is
  removed with it.
- Runtime source membership is authoritative on the scale. Persisted
  `StudyInstance.scaleId` is the source binding used to rebuild membership on
  load. All attach/detach/move operations go through scale methods so the two
  directions cannot drift.

Proposed object shape:

```ts
type PriceScaleMode = "normal" | "log" | "percent" | "indexed100";
type PriceScaleFormat = "price" | "percent" | "volume" | "number";
type ScaleDomain = "price" | "ratio" | "volume" | "bounded" | "flag";

interface ScaleSource {
  id: string;
  domain: ScaleDomain;
  visible: boolean;
  /** Raw values for the current visible range, already filtered by output. */
  range(visible: VisibleRange): { min: number; max: number } | null;
}

class PriceScale {
  id: string;
  side: "left" | "right";
  mode: PriceScaleMode;
  format: PriceScaleFormat;
  domain: ScaleDomain;

  /** Hidden overlay scales are real scales with no axis and no pane slot. */
  axisVisible: boolean;
  overlay?: {
    heightFraction: number;       // observed reference default: 0.25
    normalization: "visible-max" | "fixed";
  };

  sources: ScaleSource[];
  mainSourceId: string | null;

  autoScale: boolean;
  lockScale: boolean;
  scaleSeriesOnly: boolean;
  invert: boolean;
  margins: { top: number; bottom: number };
  /** Raw units, never projected units. */
  manualRange: { min: number; max: number } | null;

  // Runtime projection state
  top: number;
  height: number;
  min: number;   // projected
  max: number;   // projected
  base: number | null;
  revision: number;

  attach(source: ScaleSource): void;
  detach(sourceId: string): void;
  recalculate(visible: VisibleRange): void;
  setMode(mode: PriceScaleMode): void;
  setRange(min: number, max: number): void;
  toY(value: number): number;
  fromY(y: number): number;
  ticks(count: number): PriceScaleTick[];
}
```

This is the same division of responsibility as the live reference platform scale:
source membership, projection, autoscale, and axis formatting all belong to the
scale object.

#### Modules and flow

```text
core/scale.ts                PriceScale: standard scale + projection + autoscale
core/scale-source.ts         source adapters (main series, study, Compare, Volume)
core/scale-placement.ts      placement intent -> pane + scale resolution
core/pane-layout.ts          Pane: geometry + PriceScale[] ownership
core/scale-axis.ts           per-scale axis views / rects / widths
render/scale-renderer.ts     paint axes and ticks from scale views
```

A small internal helper may allocate IDs and enforce the scale limit, but it is
not a second domain model.

Update flow:

```text
add / remove / move / config change
        ↓
resolve placement intent
        ↓
attach/detach source on the owning PriceScale
        ↓
PriceScale.recalculate(visible)
        ↓
build pane axis views from scales
        ↓
render and hit-test by scaleId
```

#### Autoscale contract

Each source exposes raw values or a raw range, plus its domain and visibility.
The scale decides:

- price/percent/indexed100: collect price-domain sources and project with the
  scale mode;
- percent/indexed100: compute `base` from the first visible value of
  `mainSource` (or the declared anchor) once per frame;
- volume: zero-based range from volume values, format `volume`;
- bounded: fixed domain such as 0–100;
- hidden overlay: ignore price autoscale, normalize to `visible-max`, anchor to
  the pane bottom, use `overlay.heightFraction`; never contribute to the main
  scale;
- `scaleSeriesOnly`: only the main series contributes;
- `no-scale`: no contribution;
- hidden/`display.none` outputs: no contribution.

This replaces the current split between `_updateScales`, `_updatePaneScales`,
and `applyStudyScaleRange`, which all mutate projection fields directly.

#### Axis and interaction architecture

The current layout has scalar `priceAxisW`/`leftAxisW`, and the axis painter
clips every scale into the same gutter. That cannot represent multiple
same-side scales. The new layout should expose:

```ts
interface PaneAxisLayout {
  left: ScaleAxisView[];
  right: ScaleAxisView[];
  leftWidth: number;
  rightWidth: number;
}
interface ScaleAxisView {
  scaleId: string;
  side: "left" | "right";
  rect: { x: number; width: number; top: number; bottom: number };
  ticks: PriceScaleTick[];
  visible: boolean;
}
```

Renderer and `_scaleAt` resolve by `scaleId` and axis rect, never by “first
scale with this side”. Same-side multiplicity becomes a layout policy instead
of a renderer assumption.

#### Invariants

1. A scale belongs to exactly one pane.
2. A source belongs to exactly one pane and exactly one binding: a scale ID or
   `null` for No Scale.
3. The main series is always attached to the main pane's reserved main scale.
4. A pane has at most eight **visible** scales. Hidden overlays do not consume a
   visible slot and are not user-addressable. Overflow falls back to No Scale.
5. Deleting/moving a source detaches it from its scale first; an empty
   non-main scale is removed; an empty non-main pane is removed.
6. A shared scale survives while any source is attached.
7. Percent/indexed100 base comes from the first visible bar of the scale's
   main source for the current frame.
8. A forced mode (for example Compare forcing main percent) is an owner token on
   the scale; clearing the owner restores the prior user mode.
9. No source in pane A may contribute to a scale in pane B.
10. Ranges persist in raw units; projected units are derived only.

#### Current-code migration

- Rewrite `core/scale.ts::PriceScale` to absorb the fields currently split
  across `PriceScale` and `PaneScaleState`.
- Delete `PaneScaleState`; `PaneState.scales` becomes the serializable
  `PriceScale` records.
- `PriceScaleMode` becomes `normal | log | percent | indexed100` (add
  `indexed100`; keep a migration alias for `linear`).
- `StudyScale` becomes the schema's default domain/mode hint. The instance's
  actual scale is always its `scaleId`.
- `StudyInstance.noScale` and the volume `forceScale` workaround are removed.
  No Scale is `scaleId: null`; main-pane Volume attaches to its hidden scale.
- `AtlasChart.paneScales` holds the rewritten `PriceScale` instances.
- `_updateScales` and `_updatePaneScales` call `PriceScale.recalculate` instead
  of writing projection fields from the chart.
- `applyStudyScaleRange` is replaced by source adapters.
- `renderer.ts` receives `PaneAxisLayout` instead of deriving one axis per side.
- `pinStudyScale` / `createStudyScale` become thin attach/detach/placement
  facades.

## 3. Placement rules

### Price study

- Default: source pane, `as-series`.
- Explicit `new-left`/`new-right`: create a new scale on that pane.
- `no-scale`: full-pane normalized; no axis.
- Moving the study to another pane detaches its scale reference first, then
  creates/reuses a scale in the destination.

### Non-price study

- Default: new pane, new right scale.
- `forceOverlay`: main pane, but **not** the main price scale by default; the
  study needs its own visible or hidden scale unless explicitly pinned.
- `as-series` is only valid when the target pane contains the main series;
  otherwise create a new scale.

### Volume

Volume is a native overlay source, not an ordinary price-scale series.

- Main-pane mode: hidden overlay scale, normalization relative to the visible
  maximum, height fraction (5–50%, default 20–30%), no axis, no price autoscale.
- Separate-pane mode: own volume scale with volume formatting and visible axis.
- Moving Volume removes/creates the corresponding hidden or visible scale.
- Its normalization scale must not be advertised as a normal price scale and
  must not accept price-study sources.

### Compare

Compare must be a study-like indicator with explicit placement:

```text
same % scale  → main pane, as-series scale, percent transform;
                both sources contribute to that scale; axis is percent
new price scale → main pane, new left/right scale, price transform
new pane      → new pane + new volume/price scale
```

Deleting Compare must:

1. remove the Compare source from its scale/pane;
2. delete a Compare-only pane;
3. delete a scale with no remaining sources;
4. restore the main scale's previous transform if Compare was the source that
   forced percent mode;
5. leave shared panes/scales untouched.

The main scale's forced-percent mode needs a restore stack/owner, not a local
"set percent" call.

## 4. Autoscale and ownership rules

Only sources whose value domain matches the scale may contribute:

- price study → price scale;
- non-price study → bounded/ratio/volume scale or `no-scale`;
- Compare normalized percent → percent scale;
- Compare new-price → price scale;
- Volume → volume/hidden overlay scale;
- relative markers → no scale contribution;
- absolute price markers → price scale;
- hidden/`display.none` outputs → no contribution;
- `scale price chart only` excludes non-primary sources from autoscale.

Scales are reference-counted by source. A scale is deleted when:

- it is not the main-series scale;
- no source references it;
- no user pin references it;
- no persisted pane-only overlay owns it.

This is the missing lifecycle in the current Atlas implementation:
`removeStudyFromPanes` removes empty panes but does not garbage-collect unused
scales in a surviving pane, and there is no restore ownership for a forced main
percent scale.

## 5. Current Atlas gaps

- `PriceScaleMode` is only `linear | log | percent`; IndexedTo100 and inversion
  are missing.
- `PaneScaleMode` conflates value domain (`price`, `percent`, `bounded`,
  `volume`) with a separate log flag.
- Scales can be created and pinned, but ownership/ref-count cleanup is missing.
- Hidden/overlay scales exist only as the volume band special case, not as a
  general scale kind. The current band is also much shorter than the live
  Reference platform: Atlas clamps it to roughly 14% of pane height
  (26–84 px in the current renderer), while the observed reference platform chart used
  25% (76 px of 304 px).
- There is no eight-scale limit or overflow-to-no-scale policy.
- No ownership for a Compare-forced main percent transform.
- No first-visible-bar base ownership per scale.
- No API-level placement model equivalent to `as-series`, `new-left/right`,
  `no-scale`, and `new pane`.
- Compare is not implemented.

## 6. Implementation order

1. **Scale contract and registry**
   - transforms: normal/log/percent/indexed100;
   - separate formatting;
   - base/reference per scale;
   - hidden overlay scale kind;
   - source references and ownership.
2. **Pane/scale lifecycle**
   - create/reuse/delete scales;
   - eight-scale limit;
   - move indicator between panes;
   - restore main scale mode;
   - tests for delete/move/shared-scale behavior.
3. **Volume migration** onto the hidden overlay-scale model.
4. **Compare indicator** using the now-correct placement model.
5. **Full scale interaction pass** (drag, A/L, invert, margins, label collision,
   DPR), using Compare and Volume as acceptance cases.
6. Sessions/replay after the scale/indicator contract is stable.

## 7. Acceptance cases

- Add/delete a price study pinned to a new main-pane scale; the scale disappears
  when the last owner is removed.
- Add/delete a non-price study in a new pane; the pane and scale disappear
  together.
- Move an indicator from pane A to pane B; old scale is cleaned only if unused.
- Add Compare with Same %, New price scale, and New pane; verify axis labels,
  normalization base, legend, and cleanup.
- Delete Compare in Same % mode; main scale returns to its previous mode.
- Add Volume in main pane; price autoscale is unaffected and the hidden
  normalization uses the specified height fraction.
- Move Volume to a separate pane; a visible volume scale appears and price scale
  is unaffected.
- Add more than eight scales to one pane; additional sources fall back to
  `no-scale`.
- Delete the last source on a scale while another source is pinned to it; the
  scale remains.
