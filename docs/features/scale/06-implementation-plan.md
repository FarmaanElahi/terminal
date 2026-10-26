# Scale implementation plan

**Status:** Implemented  
**Implementation status:** Core phases 1–6 complete; consumer indicator features remain separate  
**Owner:** Chart platform  
**Last updated:** 2026-10-26

## 1. Purpose

This document is the build order for the scale feature. It is intentionally
ordered so the scale model is correct before any consumer feature depends on it.

Consumer behavior is tracked separately in the
[Indicator](../indicator/README.md) specification. Pane ownership and scale
slots are tracked in the [Pane](../pane/README.md) specification.

The implementation must preserve the existing projection math while replacing
the object model around it. The existing `PaneScaleState`/`PriceScale` split is a
migration baseline, not an architectural constraint; see the
[design charter](./00-design-charter.md).

## 2. Target file ownership

```text
packages/charts/src/core/scale.ts            PriceScale: standard scale model
packages/charts/src/core/scale-source.ts     source adapters and contribution rules
packages/charts/src/core/scale-placement.ts  placement intent resolution
packages/charts/src/core/pane-layout.ts      pane geometry + PriceScale ownership
packages/charts/src/core/scale-axis.ts       per-scale axis views
packages/charts/src/core/scale-mode.ts       mode/base/range transition policy
packages/charts/src/render/scale-renderer.ts axis painting (if split from renderer)
```

The exact file split can change, but the responsibilities must not.

## 3. Phase 0 — Freeze the contract

Before touching runtime code:

- [x] Define the canonical scale model.
- [x] Define the `PriceScale` contract.
- [x] Define ownership and placement.
- [x] Define autoscale and modes.
- [x] Define axes and interaction.
- [x] Define generic hidden-overlay and mode-lease capabilities.
- [x] Define acceptance cases.
- [x] Resolve decisions listed in §11.
- [x] Mark the feature `Canonical`.

Exit criteria:

- The documents are internally consistent.
- No implementation detail contradicts a contract.
- The test matrix is accepted.

## 4. Phase 1 — Standalone PriceScale — complete

**Status:** Complete. `PriceScale`, `ScaleSource`, mode leases, overlay geometry,
autoscalar range calculation, and snapshot round-trip are implemented with
synthetic-source tests. Chart/pane integration remains Phase 2+.

Build `PriceScale` in isolation with synthetic sources and deterministic tests.

Scope:

- identity, side, mode, format, domain;
- source attach/detach and main source;
- projection and inverse for all four modes;
- base selection;
- raw/projected range;
- flat/empty handling;
- margins;
- manual range, auto, lock, reset;
- invert;
- ticks and labels;
- overlay height and normalization;
- serialization/deserialization of scale state.

Do not integrate with the chart yet.

Tests:

- projection fixtures for each mode;
- percent base at first visible bar;
- indexed100 first value;
- log invalid values;
- flat/empty ranges;
- manual range round-trip;
- lock/reset;
- attach/detach and main-source promotion;
- source domain rejection;
- overlay geometry;
- persist/reload equivalence.

Exit criteria:

- The class has no chart imports.
- All tests are deterministic and DOM-free.
- Range/base calculations are covered by table-driven fixtures.

## 5. Phase 2 — Replace PaneScaleState

Replace the split state model with `PriceScale`.

Current state:

- `PaneScaleState` stores side, mode, log, manual min/max, series-only.
- `PriceScale` stores mode/base/labelMode/min/max, but not source membership or
  visibility.
- `AtlasChart.paneScales` maps scale ids to projection objects.

Target:

- `PaneState.scales: PriceScale[]` (or serialized `PriceScaleState[]` hydrated
  into `PriceScale`).
- `PriceScale` owns source membership, visibility, domain, autoscale, and
  projection.
- `PaneScaleState` is deleted.
- `StudyInstance.scaleId` remains the persisted binding.

Migration:

- bump `PaneLayoutState.version` from 1 to 2;
- map old `mode`:
  - `price` -> `domain: "price"`, `mode: "normal"`, `format: "price"`
  - `percent` -> `domain: "price"`, `mode: "percent"`, `format: "percent"`
  - `bounded` -> `domain: "bounded"`, `mode: "normal"`, `format: "number"`
  - `volume` -> `domain: "volume"`, `mode: "normal"`, `format: "volume"`
- map `log: true` to `mode: "log"` unless the domain forbids it;
- convert `linear` to `normal` with a compatibility alias;
- carry manual min/max as raw units;
- preserve side and series-only;
- rebuild source membership from study bindings.

Tests:

- v1 document loads with identical visible scale behavior;
- v2 document round-trips;
- unknown/invalid scale data falls back safely;
- existing main-scale tests remain green.

Exit criteria:

- No production code reads `PaneScaleState`.
- Main-pane visual behavior is unchanged.
- Existing unit and browser tests pass.

## 6. Phase 3 — Chart autoscale integration

Move range calculation out of the chart controller.

Current mutation points:

- `_updateScales` writes main scale min/max;
- `_updatePaneScales` writes pane scale min/max;
- `applyStudyScaleRange` sets ranges from study modes.

Target:

- chart builds source adapters;
- chart attaches/adjusts sources;
- `PriceScale.recalculate(visible)` owns range/base;
- renderer reads the resulting scale views.

Tests:

- main high/low range;
- study overlay contribution;
- scaleSeriesOnly;
- hidden/display.none exclusion;
- profile/drawing contribution;
- shared scale range;
- pan/zoom base changes.

Exit criteria:

- The chart no longer computes scale min/max directly.
- Main scale, study scale, and bounded scale tests pass.
- No visual regression in existing screenshots.

## 7. Phase 4 — Hidden overlay capability

Build the generic hidden-overlay variant of `PriceScale`.

Scope:

- `axisVisible: false`;
- `overlay.heightFraction`;
- `overlay.normalization`;
- bottom-anchored geometry;
- no axis view;
- no contribution to another scale;
- source-specific overlay normalization through the source adapter, not through
  a chart-level band special case.

Tests:

- overlay geometry follows pane resize;
- overlay has no axis view;
- overlay range is zero-based when configured as `visible-max`;
- overlay source is excluded from the main scale;
- attach/detach/cleanup uses the standard lifecycle.

Exit criteria:

- A hidden overlay is just a `PriceScale` configuration.
- No chart-level band normalization remains.
- The generic tests pass with synthetic overlay sources.

Feature-specific behavior and acceptance are tracked in the consumer feature
document.

## 8. Phase 5 — Placement and lifecycle

Move placement resolution into a dedicated module.

Scope:

- `as-series`, `new-left`, `new-right`, `existing`, `no-scale`,
  `hidden-overlay`, `new-pane`;
- visible-scale limit;
- detach/attach/cleanup;
- main scale protection;
- forced mode lease release;
- empty scale/pane removal.

Tests:

- price study default;
- non-price study new pane;
- explicit new-right;
- existing shared scale;
- no-scale;
- move within pane;
- move across panes;
- delete last source;
- delete shared source;
- 8-scale overflow;
- main pane never removed;
- unicode/duplicate IDs safe.

Exit criteria:

- No placement logic remains in the study normalizer or renderer.
- Scale/pane cleanup is covered by unit tests.
- Existing indicator placement behavior is preserved where required.

## 9. Phase 6 — Axis views and interaction

Introduce `PaneAxisLayout` and per-scale hit-testing.

Scope:

- axis view construction;
- per-scale axis column widths from labels;
- multiple scales per side as separate columns;
- main-scale-first ordering;
- hit-test by `scaleId`;
- drag/wheel/reset per scale;
- A/L/invert controls per scale;
- last-value chips.

Tests:

- single right scale;
- second right scale;
- left + right;
- multiple same-side labels;
- hit-test on each scale;
- drag only one scale;
- reset only one scale;
- hidden overlay has no axis;
- pane resize preserves manual range.

Exit criteria:

- Renderer consumes axis views, not raw scale arrays.
- `_scaleAt` no longer uses the first scale on a side.
- Multiple scales are usable without ambiguity.

## 10. Consumer integration gates

Consumer indicators are implemented by their own feature plans after the scale
capabilities they depend on are green.

| Consumer | Required scale capabilities | Feature plan |
| --- | --- | --- |
| Indicator sources | source binding, hidden overlay, mode lease, placement, new scale/pane, cleanup | [Indicator](../indicator/README.md) |

The scale plan is complete when the capabilities exist and are tested with
synthetic sources. Indicator-specific acceptance remains in the indicator
feature documents.

## 11. Decisions

| Decision | Decision | Rationale |
| --- | --- | --- |
| Same-side axis layout | One axis column per visible scale; side width is the sum of columns; main scale first | Verified live: two right scales used columns at offsets 0 and 64 with widths 64 and 68. |
| Visible scale limit | 8 visible scales, main scale included; hidden overlays excluded | A bounded, accessible axis set. |
| Lock semantics | Freeze projected range and base | Lock is a comparison aid; it must not drift while data updates. |
| Manual range on mode change | Preserve the raw manual range if the new mode can represent it; otherwise reset to auto | Avoids silently converting a range into a different meaning. |
| Scale color | Assigned by scale; inherited from its main source and updated when the main source changes | Axis labels need a stable owner; the source still drives legend styling. |
| Hidden overlay height default | Configurable; default 25% | The generic overlay capability needs a default; consumers may override it. |

## 12. Cross-cutting rules

- Do not add a second scale model beside `PriceScale`.
- Do not store projected ranges in documents.
- Do not let the renderer mutate scale state.
- Do not let placement logic live inside scale projection.
- Do not create a scale without a source unless the operation is `new-*`
  placement or an explicit transaction that immediately attaches one.
- Keep the projection math under test while the object model changes.
- Consumer behavior lives in the consumer feature document, not here.

## 13. Phase 7 — StudyOutput consumer integration

**Status:** In progress.

The completed scale model is now consumed by the engine-independent study output.
The extension is deliberately narrow and does not change the core scale:

- study scale sources become element-level in the host adapter;
- the chart stops aggregating a study into one pseudo-source;
- Same % Compare is normalized by a host-side source adapter before it reaches
  the existing scale;
- raw `StudyOutput` values are never rewritten;
- `PriceScale` and `ScaleSource` remain unchanged;
- `render/study-scale.ts`, `applyStudyScaleRange`, and legacy result sampling are
  removed after the consumer migration.

The “why” and the exact contract delta are in
[08 — StudyOutput integration](./08-study-output-integration.md). No second
scale model is introduced.

Exit criteria:

- all study scale contributions are element sources;
- default percent base behavior is unchanged;
- Same % Compare uses host-side source normalization into the raw scale domain;
- hidden volume/profile behavior is preserved;
- legacy scale sampling is deleted.

## 14. Definition of done

- `PriceScale` owns source membership, mode, format, domain, visibility,
  autoscale, range, and projection.
- `PaneScaleState` is gone.
- Hidden overlays and mode leases are generic scale capabilities.
- Scale cleanup is automatic and tested.
- Axis views support multiple scales per side.
- The verification matrix passes.
- These documents are updated to `Implemented`.
