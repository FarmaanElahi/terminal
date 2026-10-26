# Study model design charter

**Status:** Canonical  
**Owner:** Chart platform  
**Last updated:** 2026-10-26

## 1. This is Atlas's study boundary

This folder defines Atlas's own model for what a scripting engine returns. It is
not a port of another chart's internal study schema, and it is not constrained
by the current implementation's field names or technical debt.

The model is:

- one **runtime seam** (`ScriptingEngine` / `StudySession`);
- one **definition** layer (static metadata, inputs, capabilities, alert
  declarations);
- one **return model** (`StudyOutput`) and one host **run record**
  (`StudyRun`);
- one **persisted instance** layer (configuration only);
- one **data gateway** owned by the host.

The old implementation is migration input, not architecture.

## 2. The boundary that failed

The previous attempts failed at the same place: the return value was treated as
the whole indicator feature.

The symptoms are specific:

- an output type carried input schemas and input values, so settings state and
  execution output were indistinguishable;
- an OHLC product was inferred from four scalar plots, so multiple candle
  outputs and marker/drawing distinctions were impossible to express cleanly;
- a chart-owned Compare cache injected results outside the output model;
- pane ids and scale ownership were stamped onto the return, so a renderer
  could not tell declaration from placement;
- streaming details leaked into renderer behavior because the return did not
  state its run identity, completeness, or revision;
- engine-specific vocabulary appeared in host-facing fields because no single
  neutral model existed.

This charter fixes the boundary first. Compare, Volume, strategies, alerts, and
worker transport are then ordinary consumers or adapters.

## 3. Four separate things

Do not collapse these into one type.

| Layer | Question it answers | Owner | Lifetime | Persisted |
| --- | --- | --- | --- | --- |
| **Definition** | What can this study declare? | Definition registry / engine `prepare` | Static, versioned | Definition reference and version only |
| **Execution / session** | What is running, and how is it driven? | Scripting engine | One live session | Never |
| **Return** | What did this run produce? | Engine produces; host validates | One immutable run | Never |
| **Persisted instance** | What did the user configure? | Chart / document | Across reloads | Yes |

A **checkpoint** and a **context snapshot** are execution state, not return
state. A **shape snapshot** (the output keys and families seen on a previous
run) is a cache for UI, not a definition and not a persisted contract.

## 4. Return is data

`StudyOutput` is a plain, immutable, structured-cloneable value. It must not
contain:

- functions, promises, classes, proxies, DOM nodes, `Map`/`Set` of live objects;
- the prepared script, engine token, AST, compiler, or runtime context;
- an execution session, data cache, subscription, timer, or network handle;
- input schemas or input values;
- pane objects, scale objects, renderer handles, or pixel coordinates;
- a mutable `paneId` that the engine owns.

The host **stamps** host-owned identity and routing information onto a copy of
the engine's draft scene (`instanceId`, `revision`, `barSpace.startIndex`,
`barSpace.chartBarCount`, or a resolved pane binding). The engine's scene is
complete without those fields; stamping changes identity/routing only, never
values, families, or element ids.

## 5. Engine-independent means independently testable

A model is engine-independent only if all of the following are true:

1. An output can be constructed by hand, without an engine, and passed through
   validation and every consumer.
2. Two engines that produce the same values produce the same output except for
   their `engine` metadata (which lives on the run, not the scene).
3. Removing the engine leaves a valid `StudyOutput` that the renderer, legend,
   scale, and data window can read.
4. No consumer branches on `language`, `runtime`, `source`, or `token`.
5. Every output family has a named consumer and an acceptance test that does
   not depend on a particular engine.

If any consumer needs to ask "which engine made this?", the model is wrong.

## 6. Reference behavior is evidence, not authority

reference model is the primary structural reference because its model is renderer-neutral
and gives broad structural coverage of the output families. Its source is read
directly; it is not reverse engineered. PineTS is the existing Atlas implementation and is preserved, not
replaced. Reference platform is the semantic reference: public Pine documentation,
captured client bundles, and the existing capability audit. We do not claim
access to reference platform server internals, and we do not copy a behavior merely
because it is observed.

Evidence categories used in this set:

| Category | Meaning |
| --- | --- |
| **Source-verified** | Read in reference model, PineTS, or Atlas source. |
| **REA-verified** | Derived from a minified captured artifact using the REA analysis workflow; the artifact digest and evidence id are recorded. |
| **Documented** | Stated in public Pine/Advanced Charts documentation. |
| **Captured** | Observed in a captured client bundle or runtime probe; client contract, not server internals. |
| **Inferred** | Reasoned from documented/captured behavior; needs a probe before it becomes a gate. |
| **Assumption** | No source found; stated explicitly and tracked as a risk. |

### 6.1 Source versus minified evidence

The evidence method is part of the claim:

- **Readable source** (reference model, PineTS, Atlas) is read directly. Do not prettify,
  de-minify, or infer around it.
- **Minified or bundled artifacts** (reference platform, legacy platform, other shipped
  clients) are debugged with REA, not treated as readable source. Record the
  artifact digest, selected source path, evidence id, and coverage limits.
- A raw string match in a minified bundle is a **captured syntax observation**;
  it is not proof of runtime behavior. Runtime behavior needs a probe or a
  source path.
- A minified artifact that REA cannot resolve to a source graph remains an
  unknown. Do not fill the gap with a plausible story.

When evidence and the Atlas contract disagree, the contract is reviewed
deliberately. The implementation is not silently changed to match an
observation.

## 7. What is explicitly not part of the target

- A chart-owned Compare series, Compare cache, or `_injectCompareResults()`.
- `StudyPlotResult.open/high/low/close` and any other per-plot OHLC array.
- Inferring a data shape from `values.length`, a title, or array position.
- Zero, close, or first-four fallbacks for missing data.
- A mutable `paneId` / `ownScale` on the engine return.
- Input schemas or input values on the return.
- Engine-specific fields at the top level of the output.
- A renderer-specific payload smuggled through `extensions`.
- Persisting channel arrays, evaluated output, data caches, or checkpoints as
  authoritative document state.
- A second data path for a "special" study.
- A separate study runtime for native, script, and Compare studies.

## 8. Documentation authority

The canonical documents are:

1. [Model and vocabulary](./01-model-and-vocabulary.md)
2. [Execution and engine seam](./02-execution-and-engine-seam.md)
3. [Return model](./03-return-model.md)
4. [Data resolution](./04-data-resolution.md)
5. [Streaming, lifecycle, and state](./05-streaming-lifecycle-and-state.md)
6. [Engine adapters](./06-engine-adapters.md)
7. [Consumers](./07-consumers.md)
8. [Implementation plan](./08-implementation-plan.md)
9. [Verification](./09-verification.md)

If code and documentation disagree, the documentation is reviewed first, then
the code and tests are corrected.

Feature-specific behavior belongs to the consuming feature:

- [Indicator](../indicator/README.md) for instance, Volume, and Compare policy;
- [Scale](../scale/README.md) for projection, autoscale, and axes;
- [Pane](../pane/README.md) for layout and scale slots.

## 9. Change rules

- A new output family is documented before implementation.
- A new field is validated and has a named consumer. A field with no consumer
  is not added.
- A migration shortcut is temporary and must not become an abstraction.
- Engine-specific data is namespaced on the run (`engine`) and never leaks into
  the scene.
- A new engine capability is added only when at least one real engine needs it.
- A public behavior change updates the acceptance matrix or adds a new case.
- A contract change updates `contractVersion` according to
  [07 — Consumers](./07-consumers.md#13-versioning).
- No compatibility reader is written for the legacy OHLC arrays, Compare cache,
  or chart-side injection. Legacy documents are rejected with a typed error.

## 10. Success criteria

The boundary is correct when:

1. A hand-built `StudyOutput` with two value plots, two candle series, markers,
   a fill, a background, an hline, a line, a box, a label, a table, trades, an
   alert event, and strategy state passes validation and renders.
2. The same output can be produced by a Pine adapter, a native adapter, and a
   hand-written fixture without changing a consumer.
3. A live tick updates the last bar, rolls back a drawing created on that bar,
   deduplicates the plot point, and leaves no duplicate timestamp.
4. A deep backfill produces one final output, not a sequence of repainted
   partial curves presented as final.
5. A worker sends and receives only serializable data; the main thread rejects a
   stale run by identity and revision.
6. Persistence round-trips the instance configuration and recomputes the output;
   no output values are read from the document.
7. Compare is a normal secondary-series study, with no chart cache and no
   injection path.

These are the contract's top-level acceptance cases. Detailed cases are in
[09 — Verification](./09-verification.md).
