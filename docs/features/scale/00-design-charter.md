# Scale design charter

**Status:** Canonical  
**Owner:** Chart platform  
**Last updated:** 2026-10-26

## 1. This is Atlas's scale model

The scale specification in this folder defines Atlas's own model.

It is not a port of another chart engine, and it is not constrained by the
current implementation's technical debt. The old implementation is migration
input, not architecture.

The model is:

- one standard `PriceScale`;
- owned by a pane;
- bound to sources;
- explicit about placement, mode, format, and domain;
- raw-state authoritative and projected-state derived;
- independent of the renderer, studies, and the data feed.

## 2. Reference behavior is evidence, not authority

Observed behavior from other charts is useful for:

- checking edge cases;
- validating formulas and ranges;
- understanding interaction expectations;
- building differential fixtures.

It does not define our class names, file layout, persistence schema, or internal
ownership. We do not copy an implementation, and we do not preserve a behavior
merely because another chart does it.

When observed behavior and the Atlas contract disagree, the contract is reviewed
deliberately. The implementation is not silently changed to match an observation.

## 3. No legacy baggage

The following are explicitly **not** part of the target architecture:

- a separate `ScaleState` model alongside `PriceScale`;
- `PaneScaleState` as a second source of scale truth;
- one-scale-per-side assumptions in the renderer;
- a volume-band special case with private normalization;
- `noScale` flags that duplicate `scaleId: null`;
- study modes that double as scale placement;
- projected ranges stored in documents;
- chart controllers writing scale min/max directly;
- feature-specific behavior embedded in the scale contract.

Legacy fields may appear in migration code and in the migration plan. They must
not leak into the new runtime model.

## 4. Documentation authority

The canonical documents are:

1. [Scale model](./01-scale-model.md)
2. [PriceScale](./02-price-scale.md)
3. [Ownership and placement](./03-ownership-and-placement.md)
4. [Autoscale and modes](./04-autoscale-and-modes.md)
5. [Axes and interaction](./05-axes-and-interaction.md)
6. [Implementation plan](./06-implementation-plan.md)
7. [Verification](./07-verification.md)

These documents define the target. If code and documentation disagree, the
documentation is reviewed first, then the code and tests are corrected.

Feature-specific behavior belongs to the consuming feature:

- [Indicator](../indicator/README.md)
- [Volume indicator](../indicator/01-volume.md)
- [Compare indicator](../indicator/02-compare.md)

## 5. Change rules

- A new scale behavior is documented before implementation.
- A migration shortcut is temporary and must not become an abstraction.
- A new feature gets its own feature document if it needs feature-specific
  policy.
- A scale capability is added only when at least one real source needs it.
- No new scale type is introduced for a source-specific presentation. Use
  configuration or a documented scale variant.
- A public behavior change updates the fixture or adds a new one.

## 6. Current implementation status

The scale subsystem is being rebuilt against this contract. The old
implementation remains only as migration input while the new `PriceScale` and
ownership model replace it.

Implementation status is tracked in the
[implementation plan](./06-implementation-plan.md). The design documents remain
the target even while the code is in transition.
