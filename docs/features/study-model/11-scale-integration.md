# Scale integration for StudyOutput

**Status:** Implemented  
**Owner:** Chart platform  
**Last updated:** 2026-10-27

## 1. Why the consumer must change

The scale model was implemented before the study-output integration. The renderer
and scale consumer were still using the chart-owned `StudyEvaluation.result`
path.

The new model is element-level and raw:

- one study may emit many series, markers, fills, drawings, and profiles;
- outputs are time-keyed;
- scale contribution is declared per element;
- output values are raw and must not be rewritten for presentation;
- Compare Same % is a scale-mode policy, not a value transform in the study.

The scale object itself does not need a redesign or a new contract. The missing
work is a host-side adapter between `StudyOutput` and the existing scale.

## 2. Core scale stays frozen

`PriceScale` and `ScaleSource` are unchanged.

No changes are allowed to:

- `PriceScale` methods, fields, projection, ticks, or snapshots;
- `ScaleSource` interface;
- scale mode leases;
- hidden overlay scales;
- scale ownership or cleanup;
- existing scale tests.

If a core scale edit appears necessary, stop and reopen the scale design. It is
not part of this integration.

The rationale is documented in
[`Scale 08 — StudyOutput integration`](../../scale/08-study-output-integration.md).

## 3. Host-side adapter

### 3.1 Element-level sources

The study-scale consumer creates one source per contributing element, not one
per study instance.

```text
before: StudyEvaluation.result → aggregate study source → PriceScale
after:  StudyOutput element    → element source        → PriceScale
```

Each source keeps:

- element id;
- family;
- pane binding;
- scale binding;
- domain;
- raw range;
- visibility.

Stable source ID:

```text
output.instanceId:element.id:scale
```

### 3.2 Placement

The host resolves:

```ts
interface HostStudyPlacement {
  paneId: string;
  scaleId: string | null;
  pricePaneId: string;
  priceScaleId: string | null;
}
```

Rules:

- `pane: "study"` → instance pane/scale.
- `pane: "price"` → price pane.
- Price studies on a main-pane custom scale use that scale for price elements.
- Separate-pane price overlays use the main price scale.
- `scale: "none"` or hidden from pane + price scale → no source.
- Volume/profile source domain comes from the instance scale kind.

### 3.3 Scale ranges

`StudyScaleSource.rawRange(visible)` remains the existing `ScaleSource` contract.
The adapter returns raw values in the scale's raw domain. The existing
`PriceScale.recalculate` does all projection and range work.

No `applyStudyScaleRange` in the chart.

### 3.4 Same % Compare

Same % is a host presentation adapter:

```text
raw secondary price
  → primaryBase * price / secondaryReference
  → primary-price-equivalent raw value
  → existing PriceScale percent projection once
```

- `StudyOutput` remains raw.
- The mapped value is raw, never percent.
- The same map is used for source ranges and rendered values.
- The main scale remains the source of `base`.
- The Compare source does not change `PriceScale`.

The renderer gets an optional `valueForLayer` callback, default identity. It
calls the existing `PriceScale.toY` after mapping. No core change.

## 4. Volume and profiles

- Volume remains a hidden overlay `PriceScale` with `domain: "volume"`.
- Volume never contributes to main price autoscale.
- Profile bins contribute price extent to their bound scale.
- Band, price-line, marker, and drawing contribution follows `StudyOutput`
  declarations.
- Fills, backgrounds, bar colors, trades, and tables never contribute.

## 5. Chart changes

1. Replace `_studyScaleSource` for output studies with element sources.
2. Attach each source to its resolved scale.
3. Remove the aggregate/composite study source.
4. Keep a temporary fallback only for evaluations without output; delete it when
   all engines emit output.
5. Remove chart-side `applyStudyScaleRange`.
6. Delete `render/study-scale.ts`.

## 6. Regression strategy

Existing scale tests are frozen:

- `scale.test.ts`;
- `price-scale.test.ts`;
- `scale-runtime.test.ts`;
- `study-scale-contribution.test.ts`;
- `study-model-consumers.test.ts`.

Rules:

- do not modify existing scale assertions to make the integration pass;
- if an existing scale test fails, treat it as a regression;
- fix the adapter or revert;
- only update chart tests where old aggregated source IDs changed to element IDs;
- keep `core/scale.ts` and `core/scale-source.ts` diff-empty unless a deliberately
  reopened scale design is approved.

Baseline checks before merge:

- existing scale tests unchanged and passing;
- full chart suite;
- full Pine suite;
- new integration tests.

## 7. New integration tests

- one source per element;
- ten plots → ten sources;
- profile/band/marker contribution;
- volume hidden overlay domain and no price autoscale;
- separate scale/pane cleanup;
- default percent base unchanged;
- Same % Compare raw output and mapped raw range;
- Compare rendered value projected once;
- new scale/new pane output unchanged;
- no composite study source;
- no legacy result sampling.

## 8. Deletion (completed)

Deleted after migration:

- `render/study-scale.ts`;
- `applyStudyScaleRange`;
- chart `_studyScaleSource`;
- `StudyEvaluation.result` scale reads;
- legacy study result sampling in scale/consumer code.

## 9. Reviewer briefing

When Phase 7 is submitted, the review must explicitly state:

- the scale contract was already implemented on 2026-10-26;
- this change does not alter the core `PriceScale` or `ScaleSource`;
- the integration is a host-side consumer adapter;
- existing scale tests are unchanged;
- new tests cover element sources and Same % Compare;
- the reviewer must verify the core scale diff is empty and inspect the adapter
  for double projection or raw-value mutation.

## 10. Order (completed)

1. Element sources implemented in the consumer.
2. Sources attached in the chart.
3. Compare host normalization/render callback added.
4. Aggregate and legacy scale paths removed.
5. Integration tests added.
6. Frozen scale tests and full chart/Pine tests passed.
7. Phase 7 review waits only on the strict legacy-elimination sign-off.
