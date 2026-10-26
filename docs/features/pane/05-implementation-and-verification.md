# Pane implementation and verification

**Status:** Implemented  
**Owner:** Chart platform  
**Last updated:** 2026-10-26

## 1. Purpose

This document defines the build order and verification for the pane feature. It
assumes the scale core in [`PriceScale`](../scale/02-price-scale.md) is already
available.

## 2. Target modules

```text
packages/charts/src/core/pane.ts          Pane model and ownership
packages/charts/src/core/pane-scale.ts    scale selection and slots
packages/charts/src/core/pane-layout.ts   geometry and height normalization
packages/charts/src/core/pane-axis.ts     axis column layout
packages/charts/src/render/pane-renderer.ts pane/axis painting (if split)
```

The exact split can change. Responsibilities must not.

## 3. Phases

### Phase 1 — Pane ownership

Build a DOM-free pane model:

- pane id, main flag, order;
- left/right scale collections;
- overlay scale map;
- source bindings;
- main source;
- attach/detach/move;
- cleanup.

Tests:

- main pane creation;
- source attach/detach;
- main source promotion;
- empty scale/pane removal;
- overlay scale not in visible collections.

Exit criteria:

- Pane has no renderer or DOM dependency.
- Ownership tests pass with synthetic sources and scales.

### Phase 2 — Scale slots

Implement the scale-selection strategy:

- explicit target;
- overlay request;
- grouping key;
- same source;
- price-study fallback;
- new visible scale on the less-populated side;
- overlay fallback at the eight-scale limit.

Tests:

- price study reuses main scale;
- non-price study creates a pane/scale;
- new scale side balance;
- eight-scale cutoff;
- overlay fallback;
- explicit new-left/right;
- shared scale survives source removal.

Exit criteria:

- Pane source insertion is deterministic.
- No placement logic is in the renderer.

### Phase 3 — Axis columns

Build pane axis layout:

- one column per visible scale;
- column width measurement;
- side width sum;
- stable order with main scale first;
- chart-wide slot count;
- stub padding for panes with fewer scales;
- hit-testing by column and scale id.

Tests:

- two right scales produce two separate columns;
- main scale first;
- left/right columns;
- hidden overlay has no column;
- hit-test selects the correct scale;
- width changes reflow the plot;
- drag only affects one scale.

Exit criteria:

- Axis columns are separate, non-overlapping, and hit-testable.
- Pane layout contains axis views, not a single scalar gutter.

### Phase 4 — Height and layout

Implement:

- height hints;
- normalization;
- minimum height;
- proportional expansion/shrink;
- scroll extent;
- splitter arithmetic;
- collapse;
- maximize;
- pane order.

Tests:

- extra space distribution;
- shrink to minimum;
- overflow scroll extent;
- splitter sum preservation;
- collapse/expand;
- maximize restore;
- reorder persistence.

Exit criteria:

- Pane geometry is derived from persisted hints.
- Every scale receives updated bounds on resize.

### Phase 5 — Persistence and migration

Implement pane document v2:

- pane records;
- source bindings;
- scale snapshots;
- overlay map;
- height hints;
- main source;
- migration from v1;
- deterministic repair.

Tests:

- round-trip;
- hidden overlay;
- collapsed pane;
- multi-scale pane;
- migration of log/percent/bounded/volume;
- invalid binding repair report.

Exit criteria:

- Reload reconstructs ownership and axis columns.
- No projected range or pixel geometry is persisted.

### Phase 6 — Chart integration

Replace the old `PaneState`/`PaneScaleState` split with the pane model.

- Chart feeds source evaluation results into scale adapters.
- Chart no longer writes scale min/max.
- Chart layout consumes pane axis views.
- Existing visual behavior is preserved where required.

Tests:

- main chart autoscale;
- study overlays;
- study panes;
- pane resize;
- axis drag/reset;
- volume hidden/visible;
- chart document reload.

Exit criteria:

- No production code reads `PaneScaleState`.
- Chart autoscale is owned by `PriceScale.recalculate`.
- Pane ownership is the only source of placement truth.

## 4. Reference observations

The live reference target used for pane verification is:

`ev_a8bf241bdd67dfab1033261d6f89b28c1a8504a680a2cea31b9ab3ce07f42a14`

Verified behavior:

| Behavior | Observation |
| --- | --- |
| Visible scale limit | `8` |
| Side choice | fewer visible scales first |
| Invisible/overlay scale | not in left/right arrays |
| Scale position | `left`, `right`, or `overlay` |
| Pane source insertion | source resolves scale then attaches |
| Source removal | empty scale is removed |
| Pane height | updates every visible and overlay scale |
| Pane state | sources, main source, left/right axis states, overlay map |
| Axis columns | one widget per visible scale |
| Two right scales | offsets `0`/`64`, widths `64`/`68`, container `132` |
| Main scale order | first column |
| Chart-wide slots | max visible scales per side across panes |
| Label alignment | enabled by default; anchored to main source, labels moved by measured height |
| Stub slot | fills missing slot; width aligns to chart-wide slot (`68` in probe) |
| Narrow width | 500 px viewport kept 132 px axis slots; plot shrank |

## 5. Verified implementation state

- `PriceScale` core is implemented and tested.
- 13 dedicated `PriceScale` tests cover modes, sources, autoscale, manual/lock,
  overlays, leases, persistence, inversion, and formatting.
- Full chart package: 82 test files, 611 tests passing.
- Pane runtime, scale slots, axis columns, persistence, and chart integration are implemented.

## 6. Remaining unknowns

- Exact stub menu/gear presentation is UI chrome; its layout slot behavior is
  verified.
- Cross-pane axis alignment under mobile layout.
- Pane mode variants outside the standard regular pane.
- Drawing ownership when drawings are moved to non-main panes.

Label alignment and narrow-width slot behavior are no longer unknowns. The
reference aligns labels around a main-source anchor and preserves chart-wide
axis slot widths when the viewport narrows; the plot area shrinks instead.

## 7. Acceptance matrix

| Case | Expected |
| --- | --- |
| Main pane only | one main scale, one axis column |
| Add price study | reuses main scale |
| Add non-price study | new pane and scale |
| Add second right scale | two axis columns |
| Eight visible scales | allowed |
| Ninth default source | overlay fallback |
| Move source between panes | old scale/pane cleaned |
| Remove shared source | scale remains |
| Hidden volume overlay | no axis column, no price autoscale |
| Separate volume pane | visible volume column |
| Pane resize | scale heights update |
| Collapse | axes hidden, state retained |
| Maximize | other panes hidden, state retained |
| Reload | ownership and columns restored |
| Corrupt binding | deterministic repair and report |

## 8. Definition of done

- Pane owns scales and source bindings.
- Scale selection follows the pane strategy.
- Axis columns are per-scale and hit-testable.
- Height and splitter math are deterministic.
- Persistence round-trips and migration is explicit.
- Chart autoscale uses `PriceScale.recalculate`.
- All acceptance tests pass.
- This document and the pane feature documents are updated to `Implemented`.
