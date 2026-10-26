# Scale

**Status:** Implemented  
**Implementation:** Core scale, source ownership, pane integration, and chart autoscale complete. StudyOutput consumer integration is in progress.  
**Owner:** Chart platform  
**Last updated:** 2026-10-27  
**Supersedes:** `packages/charts/docs/15-panes-scales.md` (historical)  
**Superseded by:** —

## 1. What a scale is

A scale is the object that turns source values into a visible axis and a pixel
mapping.

A scale owns:

- the sources that contribute values to it;
- a main source used for reference values and label formatting;
- a projection mode: normal, logarithmic, percentage, or indexed-to-100;
- a label format: price, percent, volume, or number;
- an axis: visible or hidden;
- automatic/manual range state, lock state, margins, and inversion;
- the raw range and the projected range;
- the conversion between raw values and vertical pixels.

A scale does not own:

- a study's inputs or outputs;
- the pane's vertical geometry;
- the renderer;
- the legend;
- the chart's data feed;
- the user's document history.

A pane owns scales. A source points to a scale. A renderer paints a scale's axis
and values. Those are separate responsibilities.

## 2. Principles

1. **One standard scale object.** The main scale, a new indicator scale, a
   shared scale, a hidden overlay, and a visible scale are all instances of the
   same `PriceScale` concept. Differences are configuration, not separate
   types.
2. **A scale is a value model, not a drawing.** The scale computes ranges,
   projection, labels, and ticks. The renderer draws them.
3. **Placement is not mode.** "Same scale" describes where a source is bound.
   "Percentage" describes how a scale projects values. They are different axes
   of configuration.
4. **Raw state is authoritative.** Manual ranges and source values are stored in
   raw units. Projected min/max are derived.
5. **Ownership is explicit.** A pane owns its scales. A source has exactly one
   binding: a scale id or No Scale. A scale owns its source membership.
6. **No Scale means no scale.** It is not a hidden scale, not a pane coordinate
   system object, and not a scale with a different name. It is the absence of a
   scale binding.
7. **Hidden overlays are still scales.** A hidden overlay has a real source list,
   a real range, and a real pixel mapping. It simply has no visible axis.
8. **Every source has one range contract.** The scale does not know whether a
   value came from a series, a study, or a feature source. It consumes raw
   ranges through a source adapter.
9. **Lifecycle follows ownership.** Remove the source, then remove an empty
   non-main scale, then remove an empty non-main pane. Shared scales remain.
10. **Behavior is documented before it is implemented.** This specification is
    the reference. A behavior that is not documented is not part of the
    contract.

## 3. The four orthogonal concepts

| Concept | Question | Values |
| --- | --- | --- |
| Placement | Where does this source live? | `as-series`, `new-left`, `new-right`, `existing`, `no-scale`, `hidden-overlay`, `new-pane` |
| Mode | How are raw values projected? | `normal`, `log`, `percent`, `indexed100` |
| Format | How are labels printed? | `price`, `percent`, `volume`, `number` |
| Domain | What kind of values does this source produce? | `price`, `ratio`, `volume`, `bounded`, `flag` |

Examples:

- The main series is placed on the main scale, domain `price`, mode `normal`,
  format `price`.
- A percentage comparison is placed on the main scale; the scale changes mode
  to `percent` and format to `percent`; both sources still contribute raw price
  values.
- A hidden overlay is a scale with a hidden axis and a normalization policy.
- A bounded oscillator in its own pane is a scale with domain `bounded`, mode
  `normal`, format `number`, and a fixed 0–100 range.

## 4. Document map

| Document | Contract |
| --- | --- |
| [00 — Design charter](./00-design-charter.md) | Atlas ownership, reference-behavior policy, legacy boundaries, change rules. |
| [01 — Scale model](./01-scale-model.md) | Vocabulary, ownership graph, state categories, invariants. |
| [02 — PriceScale](./02-price-scale.md) | The standard scale class: fields, API, projection, formatting, ticks, persistence. |
| [03 — Ownership and placement](./03-ownership-and-placement.md) | Pane/source/scale lifecycle, placement intents, No Scale, scale limits, cleanup. |
| [04 — Autoscale and modes](./04-autoscale-and-modes.md) | Contribution rules, range computation, base selection, mode transitions, margins. |
| [05 — Axes and interaction](./05-axes-and-interaction.md) | Axis views, multiple scales per side, hit-testing, drag, reset, lock, invert. |
| [06 — Implementation plan](./06-implementation-plan.md) | Phases, migration, file ownership, exit criteria. |
| [07 — Verification](./07-verification.md) | Test matrix, evidence, reference observations, and remaining unknowns. |
| [08 — StudyOutput integration](./08-study-output-integration.md) | Consumer-driven source/projection extension required by the Phase 7 TypeScript integration. |

## 5. Consumers

Scale is a platform contract. Features that use it have their own specifications
and own their feature-specific behavior:

| Feature | Relationship to scale |
| --- | --- |
| [Indicator](../indicator/README.md) | Indicator sources bind to scales; special indicators such as Volume and Compare use hidden overlays, mode leases, new scales, and new panes. |

The scale documents define the generic capabilities that indicator sources
consume: source binding, hidden overlays, mode leases, scale creation, cleanup,
and axis views. Indicator-specific behavior lives in the
[indicator specification](../indicator/README.md).

## 6. Design authority

This specification is Atlas's model. It is informed by observed reference
behavior, not derived from another implementation, and it is not constrained by
the current codebase's technical debt.

The old implementation is migration input only. Legacy fields and code paths may
appear in the migration plan, but they are not part of the target architecture.

See the [design charter](./00-design-charter.md) for the boundaries and change
rules.

## 7. Non-goals for this feature

- Study mathematics and output schemas.
- Data feed hydration for consumer sources.
- Legend and settings UI styling.
- Replay, sessions, alerts, and drawings.
- Persisting the full workspace document format; this feature defines the scale
  state that persistence must store.
