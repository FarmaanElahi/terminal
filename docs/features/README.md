# Feature specifications

This folder contains the canonical specifications for product and engine
features. A feature specification is not a research note. It defines the
contract that the implementation and tests must satisfy.

## Structure

```text
features/
  _TEMPLATE.md
  README.md
  <feature>/
    README.md          Feature index, status, principles, document map
    01-*.md            Concepts and model
    02-*.md            Primary contract
    03-*.md            Ownership, lifecycle, or placement
    04-*.md            Behavior and algorithms
    05-*.md            Presentation and interaction
    06-*.md            Specialized source or feature
    07-*.md            Specialized source or feature
    08-*.md            Implementation plan
    09-*.md            Verification
```

Not every feature needs every numbered document. A feature whose contract is
small may use a single `README.md`; Volume and Compare are current examples.
The sequence is a starting point, not a constraint. A feature must always have:

- a `README.md` with status and document map;
- a contract that states what the feature owns;
- an ownership and lifecycle section;
- acceptance cases;
- a verification plan.

## Adding a feature

1. Copy [`_TEMPLATE.md`](./_TEMPLATE.md) into a new feature folder.
2. Create the feature `README.md` from the template.
3. Write the model and contract documents before implementation.
4. Add the feature to the table below.
5. Keep the status current. Do not mark a feature `Canonical` until its open
   decisions are resolved.
6. Add the acceptance cases to the test plan in the same change set as the
   implementation.

## Features

| Feature | Status | Documents | Summary |
| --- | --- | --- | --- |
| [Scale](./scale/README.md) | Implemented | [Charter](./scale/00-design-charter.md), [Model](./scale/01-scale-model.md), [PriceScale](./scale/02-price-scale.md), [Ownership](./scale/03-ownership-and-placement.md), [Autoscale](./scale/04-autoscale-and-modes.md), [Axes](./scale/05-axes-and-interaction.md), [Plan](./scale/06-implementation-plan.md), [Verification](./scale/07-verification.md) | The scale object, source and pane ownership, placement, autoscale, and axes. |
| [Pane](./pane/README.md) | Implemented | [Model](./pane/01-pane-model.md), [Scale slots/axes](./pane/02-scale-slots-and-axes.md), [Lifecycle/layout](./pane/03-lifecycle-and-layout.md), [Persistence/interaction](./pane/04-persistence-and-interaction.md), [Implementation/verification](./pane/05-implementation-and-verification.md) | Pane ownership, scale slots, source lifecycle, layout, axes, persistence, and interaction. |
| [Study model](./study-model/README.md) | Canonical | [Charter](./study-model/00-design-charter.md), [Model](./study-model/01-model-and-vocabulary.md), [Engine seam](./study-model/02-execution-and-engine-seam.md), [Return model](./study-model/03-return-model.md), [Data](./study-model/04-data-resolution.md), [Streaming](./study-model/05-streaming-lifecycle-and-state.md), [Adapters](./study-model/06-engine-adapters.md), [Consumers](./study-model/07-consumers.md), [Plan](./study-model/08-implementation-plan.md), [Verification](./study-model/09-verification.md) | The engine-independent study output/return model, every output family, the scripting-engine seam, data resolution, streaming, worker transport, consumers, and migration. |
| [Indicator](./indicator/README.md) | Canonical (boundary superseded) | [First principles](./indicator/00-first-principles.md), [Overview](./indicator/README.md), [Volume](./indicator/01-volume.md), [Compare](./indicator/02-compare.md) | Indicator instance, placement, Volume, and Compare policy. Its runtime/return section is superseded by [Study model](./study-model/README.md); do not use it as the output contract. |

The study model is the canonical boundary for what a scripting engine returns.
The indicator feature remains canonical for the instance, placement, Volume, and
Compare policy; its runtime/return contract is retained for history only.

## Status conventions

- **Draft** — the contract is still being written; implementation should be
  limited to experiments that can be discarded.
- **Canonical** — the contract is the source of truth and implementation may
  proceed.
- **Implemented** — the contract is implemented, tests pass, and the
  verification record is complete.
- **Superseded** — the document remains for history but must not be used for
  new work.
