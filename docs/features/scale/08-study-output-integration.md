# StudyOutput consumer integration

**Status:** Implemented  
**Owner:** Chart platform  
**Last updated:** 2026-10-27  
**Parent contract:** [02 — PriceScale](./02-price-scale.md)  
**Consumer plan:** [Study scale integration](../study-model/11-scale-integration.md)

## 1. Why this document exists

The scale model in this folder was frozen and implemented on **2026-10-26**,
before the study-model TypeScript integration. It already defined the correct
scale object, placement, modes, domains, ownership, hidden overlays, and mode
leases.

On **2026-10-27**, the study runtime changed from chart-owned legacy results to
the engine-independent `StudyOutput` contract:

- outputs are time-keyed and element-level;
- native, Pine, and Compare all emit the same output families;
- output values are raw; presentation is host-owned;
- Compare no longer has a chart cache or result injection;
- the study instance's placement no longer implies one aggregated study source.

The scale object does **not** need a redesign for this. The missing piece is a
host-side adapter between `StudyOutput` and the existing scale contract.

## 2. What triggered the change

| New study-model fact | Why the old chart-to-scale adapter no longer fits |
| --- | --- |
| A study can emit many independently declared elements. | The chart created one aggregate `ScaleSource` per study instance. That lost element identity and made “ten plots = ten sources” false. |
| Output ranges are derived from time-keyed points. | The chart still sampled `StudyPlotResult` arrays by source index. |
| Output declares `pane` and `scale` per element. | The chart still mapped scale ownership from definition-level plot fields. |
| Compare emits raw prices only. | The chart previously rewrote Compare values into the primary percent domain. The output contract forbids that. |
| Placement is host-owned and independent of output. | Output cannot contain a `scaleId` or mode lease. |
| Profiles, bands, markers, and price lines have explicit contribution rules. | The chart aggregated them into one source range instead of honoring each element's source policy. |

The motivating requirement is:

> Same % Compare changes scale mode only. Compare output values remain raw.

A single scale-wide percent base cannot render two raw price series correctly.
The consumer must map the Compare source into the primary raw-price domain before
handing a source to the existing scale.

## 3. What is not changing

The following core contracts remain frozen:

- `PriceScale` class and its public methods;
- `ScaleSource` interface;
- `PriceScale.recalculate`, `project`, `toY`, `fromY`, and `ticks`;
- percent/indexed base selection from the main source;
- four modes and four formats;
- hidden overlay scales;
- mode leases and restore behavior;
- pane ownership, source binding, eight-visible-scale limit, and cleanup;
- scale snapshots and persistence.

No `PriceScale`/`ScaleSource` source file is edited for this integration. The
only scale-core work is expected to be none; any core edit requires a separate
review because existing scale tests are the regression contract.

## 4. The actual delta

### 4.1 Element-level sources

```text
before: study instance → one aggregated ScaleSource → scale
after:  study element  → one ScaleSource       → scale
```

Consequences:

- ten plots produce ten sources;
- candle high/low are measured from the candle element;
- markers, bands, price lines, and profiles retain their own contribution
  policy;
- source IDs are stable element IDs, not a composite study ID;
- the scale can attach/detach one plot without disturbing the others.

This is implemented entirely in the study-scale consumer and chart wiring. The
existing `ScaleSource` contract already supports multiple sources and IDs.

### 4.2 Scale-owned raw range

`PriceScale` already owns range computation. The consumer must expose raw ranges
and stop the chart from writing ranges through `applyStudyScaleRange`.

The new flow is:

```text
StudyOutput element
  → StudyScaleSource.rawRange(...)
  → PriceScale.recalculate(visible)
  → projected min/max/base
```

No core method changes.

### 4.3 Host-side source normalization for Same %

Same % is handled by a host adapter, not by extending `ScaleSource`:

```text
raw secondary price
  → StudyScaleProjection (host adapter)
  → primary-price-equivalent raw value
  → existing PriceScale source/range/toY path
  → percent projection once
```

Formula:

```text
mappedRaw(price) = primaryBase * price / secondaryReference
```

Rules:

- `StudyOutput` values remain raw.
- The mapped value is a **primary-price-equivalent raw value**, not percent.
- `PriceScale` applies percent projection exactly once.
- The adapter is used for both the source range and the rendered layer values.
- Ordinary studies use identity mapping.
- The adapter lives in the study consumer/chart adapter layer, not in
  `core/scale.ts`.

### 4.4 Source-aware painting without changing PriceScale

The model renderer gets an optional presentation callback:

```ts
valueForLayer?: (layer, value, visible) => number | null
```

For normal studies it is absent/identity. For Same % Compare it maps the raw
output value into the primary raw domain before calling the existing
`PriceScale.toY`. `PriceScale.toY` itself is unchanged.

This keeps the scale contract frozen while ensuring the renderer does not apply
a percent transform twice.

### 4.5 Volume and profile domains

The output contract defines pane intent and contribution, not a scale domain.
The host supplies:

- instance scale domain (`price`, `volume`, `bounded`);
- price-pane domain;
- element-level source identity.

Volume remains a hidden overlay scale with `domain: "volume"`. Profile bins
contribute their price extent to the scale they are bound to. Neither changes
`PriceScale`.

## 5. Why this is not a scale redesign

The scale already supports:

- multiple sources;
- arbitrary source IDs;
- raw ranges;
- domains and hidden overlays;
- percent mode;
- mode leases;
- main-source base selection.

The new work is in how a **consumer** produces sources and presentation values.
It does not add a parallel scale, a second projection mode, or a source-level
mode API.

## 6. Invariants

1. Core `PriceScale` and `ScaleSource` contracts remain unchanged.
2. A study instance may produce one or many scale sources.
3. A source ID is content-stable and element-scoped.
4. The scale base is still the main source's first visible value.
5. A host normalization adapter never changes `StudyOutput` values.
6. A host normalization result is raw scale-domain units, never percent units;
   the scale projects once.
7. A mode lease changes mode/format only; it does not own range or source
   membership.
8. Hidden overlays remain normal scales and never contribute to price autoscale.
9. The chart never aggregates study elements into one pseudo-source.
10. Legacy `StudyPlotResult` sampling cannot be used to build a scale source.

## 7. Removal requirements

After the consumer migration:

- delete `render/study-scale.ts`;
- delete `applyStudyScaleRange`;
- delete chart-level `_studyScaleSource` aggregation;
- delete `StudyEvaluation.result` scale reads;
- keep `ScaleSource` and `PriceScale` as the only scale path.

No compatibility shim is retained for the pre-integration study scale path.

## 8. Regression strategy

Existing scale tests are a frozen contract. They must not be rewritten to match
new integration behavior.

Before merge:

1. `core/scale.ts` and `core/scale-source.ts` must have no diff.
2. Existing scale tests must pass unchanged:
   - `scale.test.ts`;
   - `price-scale.test.ts`;
   - `scale-runtime.test.ts`;
   - `study-scale-contribution.test.ts`;
   - `study-model-consumers.test.ts`.
3. Add separate tests for the new integration:
   - element source IDs/membership;
   - ten plots → ten sources;
   - source range contribution;
   - volume/profile domains;
   - host Compare normalization;
   - renderer value mapping;
   - scale cleanup.
4. If an existing scale test fails, treat it as a regression. Fix the adapter or
   revert; do not update the scale assertion unless the scale contract itself is
   deliberately reopened.
5. Chart tests may change only where old aggregated study source IDs are
   replaced by element IDs; scale-core tests remain untouched.

## 9. Verification additions

- element-level source IDs and membership;
- ten plots → ten sources;
- profile/band/marker contribution rules;
- separate scale and pane cleanup;
- hidden volume overlay with `domain: "volume"`;
- Same % Compare:
  - raw output values unchanged;
  - main scale percent lease;
  - mapped raw value equals `primaryBase * raw / secondaryReference`;
  - Percent projection applied once;
- new scale/new pane Compare:
  - no percent lease;
  - output unchanged;
  - only placement changes;
- mode lease release restores the prior scale mode;
- no chart-side aggregated study source remains;
- no legacy result sampling remains.

## 10. Reviewer briefing

The Phase 7 review must state:

- the scale contract was already implemented and is not being redesigned;
- the study-output integration required a host-side adapter only;
- `core/scale.ts` and `core/scale-source.ts` are unchanged;
- existing scale tests are unchanged and passing;
- new tests cover element sources, Compare normalization, volume/profile
  domains, and cleanup;
- no legacy chart scale path remains.

The reviewer must verify those claims independently from source and diffs.

## 11. Rollout (completed)

1. Host adapter and element sources implemented without touching core scale.
2. Element sources attached directly in the chart.
3. Same % Compare host normalization added.
4. Legacy scale path deleted.
5. Frozen scale suite plus new integration tests passed.
6. Full chart and Pine suites passed.
7. Docs updated to `Implemented`.
