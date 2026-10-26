# Study model

**Status:** Canonical  
**Implementation:** Specification, Phase 0 fixtures, Phase 1 neutral model, and Phase 2 consumer projections, Canvas paint target, and live render-source seam. Visual baselines are next. The current indicator implementation is migration input.  
**Owner:** Chart platform  
**Last updated:** 2026-10-26  
**Depends on:** [Scale](../scale/README.md), [Pane](../pane/README.md)  
**Supersedes:** the runtime/return boundary in [Indicator first principles](../indicator/00-first-principles.md); the output section of `T14-indicator-runtime-architecture.md`; Atlas `ScriptModel` / `StudyResult` and reference model's reference `IndicatorModel` output contracts  
**Superseded by:** —

## 1. What this feature is

This feature defines the **engine-independent study output model** and the
boundary between that model and any scripting engine.

It answers two separate questions:

1. What does a scripting engine do while it runs a study?
2. What does every engine return, in a form every consumer can read without
   knowing the language, the runtime, or the implementation?

The first question belongs to the engine/runtime contract. The second belongs
to the return model. They are not the same contract, and this document set is
deliberately built around that separation.

## 2. The correction

reference model's `IndicatorModel` is a **return value**, not a runtime. Atlas currently
spells its return `ScriptModel` / `StudyResult`; both are migration input.

It is plain data: titles, series, overlays, drawings, trades. It has no
`prepare`, `execute`, `notifyBars`, `update`, `setVisibleRange`, `stop`, or
`getContext`. It holds no per-bar state, no compiler, no session, no data
cache, and no subscription. Calling it an "indicator" obscured that, and the
old contract drifted into putting input schemas, input values, pane routing, and
presentation state on the return value.

The runtime is the scripting engine:

```text
ScriptingEngine
  ├─ PineEngine / PineWorkerEngine   (PineTS, existing)
  ├─ a reference-platform-style adapter
  ├─ a native study adapter
  └─ a future external adapter
```

The existing implementation is **Pine/PineTS**. It is preserved and adapts to
this model; it is not reimplemented here.

The engine owns preparation, execution, per-bar state, streaming, rollback,
and data requests. The return model owns **only what is drawn, announced, or
inspected for one run**.

The canonical names in this feature are:

| Old name | Canonical name | Meaning |
| --- | --- | --- |
| reference model `IndicatorModel` | `StudyOutput` | The declarative scene one run produces. |
| (none) | `StudyRun` | Host record: one `StudyOutput` plus run identity, alerts, warnings, strategy state, and data trace. |
| `ScriptingEngine` | `ScriptingEngine` | The runtime port. Unchanged in shape. |
| `ExecutionSession` | `StudySession` | The live control surface. Unchanged in shape. |

reference model's `IndicatorModel` may survive only as a reference/migration alias. It is
not the name of the runtime and must not regain runtime fields.

The scene alone is not the whole return. One execution returns a **run**: the
scene (`StudyOutput`) plus alerts, warnings, diagnostics, strategy state, and a
data trace (`StudyRun`). Renderers read the scene; alert and strategy consumers
read the run sidecars. This keeps drawing data declarative without dropping
events from the return contract.

## 3. First principles

1. **The engine is the runtime; the output is data.** A return value never
   executes, subscribes, fetches, or holds a session.
2. **One primary timeline.** Every bar-aligned output is keyed to the chart's
   primary bar times. Secondary series are resolved by the host and projected
   by the engine before they reach the output.
3. **Time is canonical; index is derived.** Bar-aligned values carry their bar
   time. An array position is never an implicit bar index.
4. **Every element declares its family and identity.** A value series, a candle
   series, a marker, and a drawing are different families with different
   consumers and validation rules.
5. **Multiple plots and multiple candle/bar series are first-class.** One study
   may return any number of each, subject to host limits.
6. **Presentation is data, not inference.** Colors, widths, dashes, display
   surfaces, and scale contribution are declared. A consumer never derives a
   shape from a title, a value count, or the first four values.
7. **Missing data is `null` or an error.** No zero fill, close fill, first-four
   inference, implicit interpolation, or stale carry.
8. **Definition, execution, return, and persisted state are separate.** Input
   schemas belong to the definition; per-bar state belongs to the session;
   values belong to the return; only configuration is persisted.
9. **The host owns data and placement.** Engines call a host gateway for
   secondary data. The host owns the cache, network, pane, and scale. Engines
   declare intent; consumers resolve placement.
10. **The return is renderer-neutral and worker-safe.** It is plain,
    structured-cloneable data. No engine token, class instance, DOM node,
    function, or live reference crosses the boundary.
11. **Streaming does not weaken the contract.** Every emission is a complete,
    self-consistent output. Rollback, deduplication, and snapshots are explicit
    requirements, not renderer guesses.
12. **A consumer may be absent; it may not have a private data path.** Compare,
    Volume, and any future study use the same output model. No chart-owned
    result cache or injection path.

## 4. Scope

### In scope

- The scripting-engine seam: prepare, execute, session, data gateway, streaming,
  snapshots, alerts, warnings, errors.
- The engine-independent return model: every output family, identity,
  coordinates, style, display, scale contribution, and validation.
- Data resolution: primary bars, secondary symbols and timeframes,
  lower-timeframe arrays, footprints, prefetch and lazy requests.
- Streaming, backfill, viewport reruns, rollback, deduplication, and checkpoints.
- Worker transport for prepared state, bars, inputs, requests, output, alerts,
  warnings, and context snapshots.
- Consumers: renderer, legend, data window, scale, pane, alert host, strategy
  panel, persistence, inspection, validation, limits, and versioning.
- A build plan and acceptance matrix.

### Out of scope

- Implementing an engine or a renderer.
- Language semantics (Pine, JavaScript, and other engine languages).
- Study mathematics.
- The scale's projection algorithms and the pane's geometry algorithms; those
  are owned by the [scale](../scale/README.md) and [pane](../pane/README.md)
  specifications.
- UI styling, workspace layout, and editor UX.
- The final persisted document format beyond the study-instance record.

## 5. Document map

| Document | Contract |
| --- | --- |
| [00 — Design charter](./00-design-charter.md) | Why the boundary is rebuilt, what is authoritative, reference policy, and change rules. |
| [01 — Model and vocabulary](./01-model-and-vocabulary.md) | Definitions, instance, session, run, output; ownership graph; the four state categories. |
| [02 — Execution and engine seam](./02-execution-and-engine-seam.md) | What a scripting engine does, the preserved port methods, capabilities, session controls, and failure behavior. |
| [03 — Return model](./03-return-model.md) | The complete `StudyOutput` / `StudyRun` type model, every output family, identity, coordinates, and invariants. |
| [04 — Data resolution](./04-data-resolution.md) | Primary, secondary, lower-timeframe, footprint, cache, alignment, prefetch, lazy requests, and limits. |
| [05 — Streaming, lifecycle, and state](./05-streaming-lifecycle-and-state.md) | Run causes, tail re-execution, backfill, rollback, dedupe, snapshots, checkpoints, replay, and stale rejection. |
| [06 — Engine adapters](./06-engine-adapters.md) | The existing Pine/PineTS adapter, reference-platform-style mapping, and native adapter without changing engine internals. |
| [07 — Consumers](./07-consumers.md) | Renderer, legend, data window, scale, pane, alerts, strategy, persistence, validation, limits, versioning, inspection. |
| [08 — Implementation plan](./08-implementation-plan.md) | From-scratch build order; what is reused from scale/pane/engine; migration input only; exit criteria. |
| [09 — Verification](./09-verification.md) | Acceptance matrix, source verification, confidence, limitations, and remaining gaps. |
| [10 — Fixture catalog](./10-fixture-catalog.md) | Phase 0 fixture inventory, family coverage, invalid mutations, legacy-field rejection, and the Phase 1 gate. |

## 6. Relationship to the existing feature documents

- [Scale](../scale/README.md) remains the authority for `PriceScale`, source
  binding, autoscale, modes, ranges, and axes. This feature adds a **study
  output source adapter**; it does not define scale behavior.
- [Pane](../pane/README.md) remains the authority for pane ownership, scale
  slots, layout, and lifecycle. This feature declares a study's **pane intent**;
  the pane resolves it.
- [Indicator](../indicator/README.md) remains the home of the indicator
  instance, Volume, and Compare feature policy. Its runtime/return section is
  superseded by this set; its instance, placement, and special-indicator
  material remains useful.
- The scripting-engine abstraction is not redesigned here. Its methods are
  preserved; `PreparedStudy` drops the static `study` schema. This set pins the
  payload and the semantics the existing port must satisfy.

## 7. Status and authority

The model in this folder is the target. The current implementation is migration
input only:

- `packages/charts/src/core/study-types.ts`
- `packages/charts/src/core/script-engine.ts`
- `packages/charts/src/core/study-engine.ts`
- `packages/charts/src/core/study-worker-runtime.ts`
- `packages/charts-pinets/src/pine/scene.ts`

Those files may inform a migration, but their field names, optional OHLC arrays,
shape inference, Compare cache, and chart-side result injection are not part of
the target architecture. See [08 — Implementation plan](./08-implementation-plan.md)
for the disposition of each.

Implementation must not start from the old model and rename fields. It starts
from the model and validator in [03](./03-return-model.md), then adds a
projector, then adapters. The [09 — Verification](./09-verification.md) document
records what has been checked against reference model and public reference platform semantics and
what remains unverified.
