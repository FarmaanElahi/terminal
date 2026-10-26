# Plot and drawing architecture — independent reference platform comparison

- **Reviewer:** independent render/RE subagent (reference platform runtime evidence + Atlas probes)
- **Atlas commit:** `61e506b` + uncommitted phase changes
- **Verdict:** aligned with follow-ups; no unresolved blocker after remediation
- **Evidence:** captured reference platform chart bundles + `window.__chart` probes
  (streaming study update, 17-study frame cost, 100-drawing cost, hidden-plot
  scale, compare autoscale).

## Where the architecture aligns

- Studies calculate in `core`; renderers consume data; panes/scales are DOM-free.
- Drawings are plain data, not canvas objects.
- Layer split is close to reference platform: opaque grid/data plus transparent
  drawings/overlay; panes share the chart canvas background.
- Invalidation is rAF-driven and frame-atomic; wick/body geometry now shares a
  device pixel center.
- Indicator drawings are transient, owner-less by design, and cannot leak into
  user drawing persistence.

## Structural deltas from reference platform

reference platform makes each study a **data source with pane views, renderers, and
renderer-owned hit tests**. Atlas has study **results** plus one centralized
renderer and a parallel hit-test implementation.

reference platform makes drawings **first-class sources** with owner, z-order, pane,
hit test, and persisted line-tool state. Atlas has flat `Drawing[]` records and
a chart-controller hit test.

## Findings

| Severity | Finding | Resolution |
| --- | --- | --- |
| **Blocker** | `pushBar` updated data/scales but never re-evaluated studies; live indicator values stayed stale until another path forced evaluation | Fixed: `pushBar` now calls `_evaluateStudies()` before scales; browser regression probe verifies changed/restored values |
| **High** | Hidden study plots still contributed to separate-pane autoscale | Fixed: pane-scale collection now checks effective plot visibility |
| **High** | Compare overlays were excluded from main autoscale and clipped; overlays rebuilt every data frame | Fixed: compare OHLC/baseline contributes to main range; overlay build is cached by data/replay/viewport |
| **High** | Renderer and hit-test duplicate scale selection and geometry | Partially fixed: shared `studyScaleFor` and `collectStudyScaleValues`; drawing text hit bounds now use measured width. Full renderer-owned geometry/render items remains a follow-up. |
| **High** | `study-renderer.ts` is a 1,500+ line type switch; no render-item cache; paths stroke per segment | Deferred: per-plot pane-view items, renderer registry, batched paths |
| **High (scripting)** | Indicator drawings have no id/owner/pane/z-order/hit test; user `Drawing` lacked pane/group/z-order/owner | Partially fixed: user drawings and study drawing events now carry pane/z-order/identity fields; owner-aware source model deferred |
| **Medium** | Invalidation repaints all layers for data/grid; no study/source bits | Deferred: typed invalidation and render caches |
| **Medium** | Study engine recalculates all studies on visible-range changes; no incremental runtime input | Deferred: per-study revision cache and worker delta protocol |
| **Low–Medium** | Schema fields are no-ops (`priceLine`, `fillToIntersection`, table `crosshairReactive`, etc.) | Documented as reserved until scripting |

## Recommended sequence

1. Shared study geometry/render-item cache consumed by both paint and hit test.
2. Renderer-owned hit tests for studies and drawings.
3. Typed invalidation masks (`series`, `studies`, `drawings`, `overlay`, `axes`).
4. Per-study revision/dependency cache and incremental worker protocol.
5. Owner-aware drawing source model for Pine/TS line/label/box/table.
6. Multi-select/grouping/z-order UI on the new drawing identity fields.

## Probe results

- `pushBar`: SMA stayed `52.9315` before and after close `78.42`; forcing
  evaluation produced `54.1815`. Now the push path produces the new value
  directly.
- 17 studies: paint `1.7–6.5 ms` vs `3.0 ms` baseline.
- 100 drawings: paint `≈2.6 ms`; hit test `≈0.068 ms/call`.
- Hidden-plot scale: previously unchanged `51.063–66.582`; now hidden plots do
  not contribute.
- Compare: primary `41.846–70.364`, percent overlay `26.03–84.17` previously
  clipped; compare values now participate in main autoscale.
