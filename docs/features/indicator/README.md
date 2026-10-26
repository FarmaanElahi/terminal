# Indicator

**Status:** Canonical (boundary superseded)  
**Implementation:** In progress  
**Owner:** Chart platform  
**Last updated:** 2026-10-26  
**Depends on:** [Scale](../scale/README.md)  
**Runtime/return contract:** [Study model](../study-model/README.md)

> **Boundary notice:** The canonical engine-independent return model is now
> [Study model](../study-model/README.md). The runtime/return contract in
> [First principles](./00-first-principles.md) is retained for requirements and
> output-family history only; it is not the target output contract. This folder
> remains the authority for the indicator instance, placement, Volume, and
> Compare policy.

## 1. What an indicator is

An indicator is a source that evaluates inputs into visible outputs on a chart.

An indicator may be:

- a native indicator implemented in the chart engine;
- a script-backed indicator evaluated by the scripting engine;
- a special built-in indicator with its own data source or placement rules.

The indicator feature owns the instance contract: identity, inputs, visibility,
pane binding, scale binding, and lifecycle. The engine-independent output
contract belongs to the [Study model](../study-model/README.md); this folder
does not define a competing output schema.

The scale feature owns the value-axis contract. An indicator does **not** own a
scale or define a scale type. It binds to a scale through the scale contract.

## 2. Indicator types

| Type | Description | Scale relationship |
| --- | --- | --- |
| Native indicator | Built into the chart engine and computed locally. | Binds to a scale through normal placement. |
| Script indicator | Evaluated by the scripting engine; definition can be dynamic. | Binds to a scale through normal placement. |
| Special indicator | A built-in source with behavior that is not just a plot calculation. | Uses the generic scale contract plus feature-specific placement rules. |

### Special indicators

| Indicator | Document | Why it is special |
| --- | --- | --- |
| Volume | [01 — Volume](./01-volume.md) | Has a hidden overlay configuration and a visible-pane configuration. |
| Compare | [02 — Compare](./02-compare.md) | Plots a second symbol and has explicit same-scale/new-scale/new-pane placements. |

Volume and Compare are not separate scale types. They are indicator sources with
feature-specific placement and scale configuration.

## 3. Indicator contract

At the public contract level an indicator instance has:

```ts
interface IndicatorInstance {
  id: string;
  definitionId: string;
  inputs: Record<string, unknown>;
  visible: boolean;

  paneId: string;
  scaleId: string | null;   // null = No Scale
}
```

An indicator definition declares:

- input schema and declaration props;
- engine/language and capabilities;
- optional prefetchable data requirements;
- default pane/scale intent;
- alert declarations;
- viewport/warmup requirements.

The concrete output shape is produced by a run and validated by the
[Study model](../study-model/README.md). It is not a static definition field.

The concrete engine types remain in `packages/charts`; this document defines the
behavior and ownership rules those types must satisfy.

## 4. Ownership

An indicator instance:

- owns its inputs, visibility, and output presentation;
- has one pane binding;
- has one scale binding or No Scale;
- does not own its pane or scale object;
- does not own the renderer, legend, or scale axis.

The chart owns the indicator collection. The pane owns the indicator's placement
and the scale it points at. The scale owns the indicator's source membership while
attached.

## 5. Outputs

A run may produce any of the families defined by the
[Study model](../study-model/README.md): value series, candle/bar series,
markers, fills, backgrounds, price lines, bands, drawings, tables, bar colors,
trades, profiles, alerts, warnings, and strategy state.

Only outputs that are visible and scale-eligible contribute to a scale. The
indicator does not decide the scale range; its source adapter supplies raw values
to the scale.

## 6. Lifecycle

```text
create definition
  → create instance
  → resolve pane/scale placement
  → attach source adapter to scale
  → evaluate
  → render
  → update inputs / move / hide
  → detach / delete
```

Deleting an indicator:

1. detaches its source adapter from the scale;
2. releases any mode lease;
3. recalculates the affected scale;
4. removes an empty non-main scale;
5. removes an empty non-main pane;
6. removes the instance.

## 7. Relationship to scale

The indicator feature consumes the scale contract:

- price indicators normally bind to the main scale;
- non-price indicators normally create a new pane and scale;
- an indicator can be pinned to an existing scale;
- an indicator can use No Scale;
- a special indicator can use a hidden overlay scale.

The indicator does not define scale modes, ranges, projection, or axis layout.
Those live in the [scale specification](../scale/README.md).

## 8. Relationship to existing engine documents

The chart engine has deeper implementation and research documents that remain
useful:

- [`packages/charts/docs/07-study-runtime.md`](../../../packages/charts/docs/07-study-runtime.md)
- [`packages/charts/docs/parity/T14-indicator-runtime.md`](../../../packages/charts/docs/parity/T14-indicator-runtime.md)
- [`packages/charts/docs/parity/T14-indicator-runtime-architecture.md`](../../../packages/charts/docs/parity/T14-indicator-runtime-architecture.md)
- [`packages/charts/docs/parity/T14-indicator-backlog.md`](../../../packages/charts/docs/parity/T14-indicator-backlog.md)

This feature document is the public umbrella. The special indicator documents
own their feature-specific contracts. The engine documents above are useful for
runtime history and implementation details, but their optional per-plot OHLC
arrays and shape-inference text are superseded by the
[Study model](../study-model/README.md). The old
[first-principles document](./00-first-principles.md) is historical output-family
evidence only.

## 9. Invariants

1. An indicator is a source, not a scale.
2. An indicator instance has a stable id independent of its definition id.
3. An indicator has one pane binding and one scale binding (or No Scale).
4. An indicator cannot contribute to a scale in another pane.
5. An indicator does not own a scale or pane object.
6. Deleting an indicator follows the scale lifecycle cleanup rules.
7. Volume and Compare use the scale contract; they do not define separate scale
   classes.
8. Indicator-specific behavior lives in the indicator feature documents, not in
   the scale contract.
9. The return shape is owned by the [Study model](../study-model/README.md);
   this feature does not define an alternative output schema.
10. No renderer or consumer infers a family, shape, or channel from values,
    titles, or array positions.
11. Chart-side result injection and optional per-plot OHLC arrays are removed
    outright, with no compatibility reader or writer.

## 10. Document map

| Document | Contract |
| --- | --- |
| [00 — First principles](./00-first-principles.md) | Historical requirements/output-family evidence. Its runtime/return boundary is superseded by the [Study model](../study-model/README.md). |
| [01 — Volume](./01-volume.md) | Volume indicator: hidden overlay and visible volume pane. |
| [02 — Compare](./02-compare.md) | Compare indicator: Same %, new price scale, new pane, mode lease, cleanup. |

Future indicator types add documents here rather than extending the scale
contract with feature-specific behavior.

## 11. Acceptance cases

- A native indicator binds to the main scale by default.
- A non-price indicator creates a new pane and scale.
- An indicator can be pinned to an existing scale.
- An indicator can use No Scale.
- Deleting an indicator removes an empty scale/pane.
- A special indicator uses its own feature document for placement.
- No indicator defines its own scale class.
