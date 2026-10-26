# Compare indicator

**Status:** Canonical  
**Implementation:** Placement implemented; runtime path pending contract migration  
**Owner:** Chart platform  
**Last updated:** 2026-10-26  
**Parent:** [Indicator](./README.md)  
**Type:** Special indicator  
**Depends on:** [Scale](../scale/README.md), [First principles](./00-first-principles.md)

> **Runtime notice:** The placement and scale rules in this document remain
> canonical. The current chart-owned Compare hydration, `_compareSeries` cache,
> and `_injectCompareResults()` path are legacy and will be deleted, not
> migrated. Compare must become a normal study with a host-resolved secondary
> requirement and an explicit series family, as defined in
> [Study model — Compare](../study-model/07-consumers.md#15-compare-as-a-normal-study).
> Sections below that describe Compare as a standalone source adapter are
> removed as part of that refactor.

## 1. Purpose

Compare is a special indicator that plots a second symbol against the chart. It
is not a scale type and it is not a separate chart mode.

Compare placement decides which pane and scale it uses:

1. **Same % scale** — main pane, main series scale, percent mode.
2. **New price scale** — main pane, a new scale.
3. **New pane** — a new pane and a new scale.

Compare depends on the scale contract's source binding, mode leases, hidden
overlays, and cleanup. Its runtime implementation uses those contracts rather
than adding Compare-specific scale classes.

This document owns Compare-specific behavior: the source, the three placement
modes, mode leases, multi-Compare behavior, and cleanup. The generic scale,
placement, and mode-lease contracts belong to the
[scale specification](../scale/README.md).

## 2. Compare as a source

```ts
interface CompareSource extends ScaleSource {
  id: string;
  domain: "price";
  visible: boolean;
  symbol: string;
  rawRange(visible): { min: number; max: number } | null;
  firstVisibleValue(visible): number | null;
}
```

Rules:

- Compare values are raw prices, not pre-normalized percentages.
- Missing secondary bars are skipped, never treated as zero.
- A Compare source does not change the primary symbol's data.
- A Compare source does not own the scale; it has a binding.
- Compare's legend color/name are presentation, not scale state.

## 3. Same % scale

Placement:

```ts
paneId: "main"
scaleId: "scale-main-price"
```

Scale changes:

```ts
scale.mode = "percent"
scale.format = "percent"
```

Both the primary series and Compare use the same scale. The scale's main source
remains the primary series, and the scale's percent base is the primary series'
first visible value. A Compare source's raw price is projected into that price
domain using the Compare's own first visible value, so the scale's single
percent transform produces the Compare's own percentage move.

### 3.1 Mode lease

Compare must not set `percent` permanently. It acquires a mode lease:

```ts
interface ModeLease {
  ownerId: string;
  mode: PriceScaleMode;
  format: PriceScaleFormat;
  restore: {
    mode: PriceScaleMode;
    format: PriceScaleFormat;
  };
}
```

Scale behavior:

- First lease stores the current mode/format as `restore`.
- Additional owners may join the same lease; the restore snapshot is taken once.
- Releasing an owner removes it from the lease.
- When the last owner releases, the scale restores `restore.mode` and
  `restore.format`.
- A user mode change while leased clears the lease and leaves the user's mode in
  place.

This prevents one Compare from restoring a mode while another Compare still
needs percent.

### 3.2 Base

- The axis base is the primary series' first visible finite value.
- Every Compare source shares that axis base.
- A Compare's own first visible close is projected to the axis base, so the
  primary and every Compare start at 0% together.
- If the primary base is missing, the scale uses the documented fallback from
  [Autoscale and modes §6](../scale/04-autoscale-and-modes.md#6-base-selection).
- If a Compare has no first visible price, its values are missing; it does not
  contribute zero.

## 4. New price scale

Placement:

```ts
paneId: "main"
scaleId: <new visible right or left scale>
scale.mode = "normal"
scale.format = "price"
scale.domain = "price"
```

Rules:

- Create a new visible scale in the main pane.
- The new scale's main source is the Compare source.
- The primary main scale is untouched.
- The new scale autoscales on Compare values only.
- The new scale does not force the main scale's mode.
- Deleting Compare removes the scale if empty; the main scale remains.

This is the correct choice when the user wants to see real prices of both
symbols at once.

## 5. New pane

Placement:

```ts
paneId: <new pane>
scaleId: <new visible scale>
scale.mode = "normal"
scale.format = "price"
scale.domain = "price"
```

Rules:

- Create a new pane and a new scale.
- The pane contains the Compare source.
- The main pane is untouched.
- Deleting Compare removes the pane if it has no other sources.
- A separate pane is the correct choice when lines overlap too much.

## 6. Multiple Compare sources

### Same % scale

- All shares use the same main scale.
- There is one mode lease with multiple owners.
- One shared base from the primary series.
- Removing one owner does not restore the mode while others remain.

### New price scale

- Each Compare may get its own visible scale.
- Each scale has one main source.
- The pane's visible-scale limit applies.
- If the limit is exceeded, the Compare placement falls back to No Scale or is
  rejected according to the caller's policy.

### New pane

- Each Compare gets its own pane by default.
- A future “existing pane” option may attach to an existing Compare pane, but it
  is not part of the initial contract.

## 7. Lifecycle

### Add

1. Hydrate the Compare source data.
2. Resolve placement.
3. Create the pane/scale if needed.
4. Attach the source.
5. Acquire the mode lease if Same %.
6. Recalculate the affected scales.
7. Rebuild axis views.

### Delete

1. Detach the source.
2. Release the mode lease if held.
3. Recalculate the affected scale.
4. Delete an empty non-main scale.
5. Delete an empty non-main pane.
6. Restore a forced main mode if the lease ended.

### Move

Moving Compare between placements is detach + resolve + attach + cleanup.

- Same % to new price scale: release the lease, detach from main scale, create
  new scale, attach.
- New price scale to new pane: detach, create pane/scale, attach.
- New pane to same %: remove the pane/scale, attach to main scale, acquire lease.

## 8. Data and normalization

- The hydrated Compare source stores raw prices.
- The scale performs the only percentage/indexed normalization.
- Same % projects a Compare's raw price into the primary price domain with
  `primaryBase * comparePrice / compareFirstVisible`; this preserves the
  Compare's own percentage move without pre-normalizing to percent.
- Compare's first visible value can differ from the primary's; its projection
  maps that value to the shared axis base.
- If the secondary series has a different session or missing bars, skip missing
  values; do not interpolate.
- Changing the chart timeframe or symbol invalidates the hydrated data; the
  source remaps to the current time scale.

## 9. Interaction

- Compare legend rows are separate from the scale.
- Compare values can be hidden without deleting the source.
- Hiding a Compare source removes it from autoscale contribution but retains its
  binding.
- Compare source overlay labels are not axis ticks.
- A Compare source on a new price scale can show its own last-value chip.
- Same % mode uses the main scale's percent axis and label format.

## 10. Invariants

1. Compare is a source, not a scale.
2. Hydrated Compare data is stored as raw prices.
3. Same % uses the main scale, one shared axis base, and a mode lease.
4. New price scale uses a new visible scale in the main pane.
5. New pane uses a new pane and scale.
6. The primary main scale is never changed by the new-scale or new-pane modes.
7. Removing the last lease owner restores the prior mode/format.
8. Deleting Compare cleans up its pane/scale.
9. Multiple Compare owners share the axis base while each keeps its own
   first-visible projection.
10. Missing Compare data never becomes zero.
11. Compare never contributes to a scale in another pane.

## 11. Acceptance cases

- Add Compare with Same %; main axis becomes percent, both lines start at 0%.
- Pan the chart; both lines rebase to the first visible primary value.
- Delete Same % Compare; main scale restores its previous mode/format.
- Add two Same % Compare sources; deleting one leaves percent active.
- Add Compare with New price scale; main scale remains normal and a second scale
  appears.
- Delete the new-scale Compare; the new scale is removed and the main scale is
  untouched.
- Add Compare with New pane; a new pane and scale are created.
- Delete it; the pane and scale are removed.
- Move Compare from Same % to New price scale; the lease is released and the
  main scale restores.
- Missing secondary bars do not produce zero values or distort the range.

## 12. Verification

Compare’s placement UI is paywalled for anonymous reference sessions. The
runtime contract is implemented and covered by unit, integration, and demo
browser checks; the live reference placement behavior remains unverified.

Test matrix:

| Case | Expected |
| --- | --- |
| Same % | main mode percent; both lines 0% at first visible bar |
| Same % pan | base follows the first visible primary bar |
| Same % delete | previous mode/format restored |
| Same % multi | percent remains until the last owner releases |
| New price scale | main scale unchanged; second scale exists |
| New pane | new pane and scale exist |
| Delete new scale | scale removed; main scale retained |
| Delete new pane | pane and scale removed |
| Missing secondary data | skipped; no zero contribution |
| Move Same % → new scale | lease released; main scale restored |
| Move new pane → Same % | pane removed; lease acquired |

Not yet verified:

- live Compare placement behavior (paywall);
- Compare with two owners on a manually adjusted main scale;
- Compare on a chart timeframe with missing secondary bars;
- Compare new-scale axis layout with the main scale on the same side.
