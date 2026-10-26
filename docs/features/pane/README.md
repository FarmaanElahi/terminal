# Pane

**Status:** Implemented  
**Implementation:** Core pane runtime, scale slots, axis columns, layout, persistence, and chart integration complete  
**Owner:** Chart platform  
**Last updated:** 2026-10-26  
**Depends on:** [Scale](../scale/README.md), [Indicator](../indicator/README.md)

## 1. What a pane is

A pane is an independent vertical chart region that owns sources and price
scales.

A pane owns:

- its identity and order;
- its height hint, collapse state, and maximize state;
- its sources;
- its left and right visible scales;
- its hidden overlay scales;
- its main source and the main source's scale;
- its axis columns and source clipping.

A pane does not own:

- the chart's shared time scale;
- source calculations or study outputs;
- the renderer;
- the global theme;
- the data feed;
- the user's document history.

## 2. First principles

1. **A pane is an ownership boundary.** A source and its scale belong to exactly
   one pane. Nothing crosses panes implicitly.
2. **A pane is not a scale.** A pane may own zero or more visible scales and
   zero or more hidden overlay scales.
3. **The main pane always exists.** The main series lives in it and binds to the
   reserved main scale.
4. **Scales are pane-owned.** A scale does not choose its pane. A source does not
   own a scale.
5. **Source binding is explicit.** A source has one pane and one scale binding,
   or No Scale.
6. **Hidden overlays are pane-owned scales with no axis column.** They are not
   visible-scale entries and do not consume a visible-scale slot.
7. **Axis presentation is a pane concern.** A scale owns ticks and labels; the
   pane owns the axis columns, widths, and hit areas.
8. **Geometry is derived.** Pane height hints and maximize state feed layout;
   pixel geometry is recomputed and not persisted as authoritative state.
9. **Lifecycle follows ownership.** Remove a source, then an empty scale, then
   an empty non-main pane.
10. **The pane model is independent of current code.** Existing pane-layout
    code is migration input, not the contract.

## 3. Document map

| Document | Contract |
| --- | --- |
| [01 — Pane model](./01-pane-model.md) | Vocabulary, ownership graph, state categories, invariants. |
| [02 — Scale slots and axes](./02-scale-slots-and-axes.md) | Visible scales, eight-slot limit, scale selection, axis columns, hit-testing. |
| [03 — Lifecycle and layout](./03-lifecycle-and-layout.md) | Creation, source moves, deletion, height normalization, splitting, collapse, maximize. |
| [04 — Persistence and interaction](./04-persistence-and-interaction.md) | Persisted pane state, migration, header/splitter/source interactions. |
| [05 — Implementation and verification](./05-implementation-and-verification.md) | Build order, files, tests, reference evidence, remaining unknowns. |

## 4. Relationship to scale and indicator

- [Scale](../scale/README.md) defines `PriceScale`, source contribution,
  autoscale, modes, ranges, and ticks.
- [Indicator](../indicator/README.md) defines indicator instances and special
  indicators such as Volume and Compare.
- A pane owns the scales and the binding from sources to scales.
- A source's scale is not a source property in the pane model; the binding is
  explicit and validated by the pane.

## 5. Non-goals

- Study mathematics and output schemas.
- Data feed hydration.
- A specific visual theme.
- Workspace-level multi-chart layout.
- Replay, alerts, and drawing tools except where they affect pane geometry.
- Exact pixel parity with any other chart. Our pane model is Atlas's contract.
