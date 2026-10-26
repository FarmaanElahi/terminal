# Study model and vocabulary

**Status:** Canonical  
**Owner:** Chart platform  
**Last updated:** 2026-10-26

## 1. Purpose

This document defines the nouns and the ownership graph for the study model. It
is the foundation for the engine seam, the return model, and every consumer.

The model has four layers and one data plane:

```text
                    ┌──────────────────────────────────────┐
                    │ Persisted instance                   │
                    │ definition ref · inputs · placement  │
                    │ visibility · style overrides         │
                    └───────────────┬──────────────────────┘
                                    │ resolve
                                    ▼
┌──────────────────┐       ┌──────────────────────┐
│ Definition       │──────▶│ Prepared study       │
│ metadata · inputs│       │ schemas · meta ·     │
│ requirements ·   │       │ requirements · token │
│ alert declarations│      └──────────┬───────────┘
└──────────────────┘                  │ execute
                                      ▼
                           ┌──────────────────────┐
                           │ StudySession         │
                           │ per-bar state ·      │
                           │ streaming · rollback │
                           │ snapshots            │
                           └──────────┬───────────┘
                                      │ onModel(output)
                                      ▼
                           ┌──────────────────────┐
                           │ StudyOutput          │
                           │ series · markers ·   │
                           │ overlays · drawings  │
                           │ trades · profiles    │
                           └──────────┬───────────┘
                                      │ host assembles
                                      ▼
                           ┌──────────────────────┐
                           │ StudyRun             │
                           │ output · alerts ·    │
                           │ warnings · strategy  │
                           │ data trace · engine  │
                           └──────────┬───────────┘
                                      │
              ┌───────────────┬───────┴────────┬───────────────┐
              ▼               ▼                ▼               ▼
          Renderer        Legend /         Alert host /     Inspector /
          (scene)         data window      strategy panel   diagnostics
```

The **host data gateway** sits beside the session. The engine calls it for
secondary series; the host owns cache, network, alignment inputs, and
cancellation. It never sits *inside* the return model.

## 2. Vocabulary

| Term | Meaning |
| --- | --- |
| **Scripting engine** | A language runtime implementing `ScriptingEngine`: prepare source, execute a session, own per-bar state and streaming. |
| **Study definition** | Static, versioned metadata and configuration schema for a study: title, input schema, props, capabilities, optional requirement templates, alert declarations. |
| **Study instance** | A configured study on a chart: definition reference/version, input values, props, visibility, placement, output style overrides. This is the persisted unit. |
| **Prepared study** | The engine's parse result: input/props schemas, declaration metadata, static viewport flag, optional requirement templates, and an engine-private token. |
| **Study session** | The live control surface returned by `execute`: stop, update inputs, set visible range, notify bars, resolve a context snapshot. |
| **Study output** | The engine-independent declarative scene one run produces: every series, marker, overlay, drawing, trade, and profile. |
| **Study run** | The host's immutable record of one output plus run identity, alerts, warnings, strategy state, diagnostics, data trace, and engine metadata. |
| **Output family** | A top-level kind of scene content: value series, candle/bar series, markers, overlays, drawings, bar colors, trades, profiles. |
| **Output element** | One identified member of a family, for example one value series or one table. |
| **Product** | Legacy synonym for a rendered output element. The target model uses the specific family name; "product" is not a type. |
| **Channel** | Legacy synonym for one scalar value sequence. The target model uses `value` series points; a candle series carries its own OHLC points. |
| **Bar space** | The run's evaluated bar window: first/last chart index, first/last time, interval, total chart bar count, and completeness. |
| **Bar time** | The bar's open time in epoch milliseconds. The canonical key for bar-aligned data. |
| **Bar index** | The chart's zero-based bar position. Used only where a coordinate explicitly says `bar_index`. |
| **Anchor** | An explicit reference from an overlay to a series, price line, or constant price. |
| **Display surface** | `pane`, `priceScale`, `legend`, or `dataWindow`. |
| **Pane intent** | What the engine asks for: `price` (force overlay) or `study` (default). The host resolves the actual pane id. |
| **Scale contribution** | Whether an output element contributes values to its pane's scale: `auto`, `none`, or `price`. |
| **Data requirement** | A declaration that a study needs a series or data class; either prefetched from `PreparedStudy` or requested lazily through the gateway. |
| **Data gateway** | The host-owned service behind `fetchSeries` / lower-timeframe / footprint calls. It owns cache, network, dedupe, and cancellation. |
| **Context snapshot** | A read-only, serializable copy of engine state for inspection: phase, bar index, plots, variables, strategy, warnings. |
| **Checkpoint** | Engine-private, serializable state used to resume a stream. It is not the return and not authoritative persisted state. |
| **Run cause** | Why the run happened: initial, backfill, append, tick, correction, inputs, props, viewport, market, replay, resume. |
| **Revision** | A host identity for data or output: `dataRevision`, `runId`, `sequence`. Consumers use it to reject stale runs. |
| **Shape snapshot** | A cached list of output keys/families observed on a previous run, used for settings UI. It is not a definition. |

### 2.1 Naming rule

reference model's `IndicatorModel` is the reference name for `StudyOutput`; Atlas currently
spells its return `ScriptModel` / `StudyResult`. It is the **return**, not
the runtime. A type that has `prepare`, `execute`, or `notifyBars` is a runtime;
a type that has only data is a return. Do not blur the two by adding methods or
session references to the output.

## 3. Ownership graph

```text
Chart
 ├─ StudyInstance[]                 persisted configuration
 │    ├─ definitionRef             id, version, language, source hash
 │    ├─ inputs / props            user values
 │    ├─ placement                 pane binding, scale binding
 │    ├─ visibility                instance-level show/hide
 │    └─ styleOverrides            per-output presentation
 │
 ├─ StudyRuntimeRecord[]           in-memory orchestration
 │    ├─ prepared                  schema/meta/token
 │    ├─ session                   live engine session
 │    ├─ lastRun                   StudyRun
 │    └─ shapeSnapshot             cached keys/families
 │
 ├─ StudyDataGateway               host-owned data plane
 │    ├─ raw secondary cache
 │    ├─ lower-timeframe cache
 │    ├─ footprint cache
 │    └─ in-flight requests
 │
 └─ Consumers
      ├─ Renderer
      ├─ Legend / data window
      ├─ Scale / pane
      ├─ Alert host / strategy panel
      ├─ Inspector / diagnostics
      └─ Document store
```

### 3.1 What each layer owns

| State | Owner |
| --- | --- |
| Definition metadata, input/props schema, capabilities, alert declarations | Definition registry / `prepare` |
| Per-bar variables, TA state, drawing rollback state, stream cursor, checkpoint | Study session (engine) |
| Output values, element identity, style, display, scale contribution | Study output (engine produces; host validates) |
| Run identity, alerts, warnings, strategy state, data trace, engine metadata | Study run (host assembles) |
| Primary bars, visible range, chart time axis | Chart |
| Secondary data cache, network, dedupe, cancellation | Host data gateway |
| Pane binding, scale binding, pane geometry, scale range | Chart / pane / scale |
| Legend presentation, data-window formatting | Legend/data-window consumer |
| Alert delivery, deduplication, permissions | Alert host |
| Persisted instance configuration | Document store |

No row is owned by two layers.

### 3.2 Definition and instance types

```ts
interface StudyDefinitionRef {
  id: string;
  version: string;
  contractVersion: string;
  language: string;
  /** Optional source/library revision. */
  sourceHash?: string;
}

/**
 * The engine obligation when this input changes.
 * Absent = "compute" (safe default: replay from the affected bar).
 */
type InputAffect = "style" | "compute" | "history" | "data" | "placement";

interface InputSchema {
  key: string;
  title: string;
  type: string;
  defval: string | number | boolean;
  affects?: InputAffect;
  /** Presentation and validation fields are engine-neutral. */
  min?: number;
  max?: number;
  options?: Readonly<Record<string, string>>;
}

interface StudyDefinition {
  id: string;
  version: string;
  contractVersion: string;
  language: string;

  title: string;
  shortTitle?: string;
  category?: string;

  inputs: InputSchema[];
  props?: InputSchema[];

  capabilities: StudyEngineCapabilities;
  /** Optional prefetchable data declarations. */
  requirements?: StudyRequirement[];
  /** Optional alert conditions exposed before the first run. */
  alertDeclarations?: AlertDeclaration[];

  defaultPrecision?: number;
  defaultFormat?: string;
}

interface StudyInstance {
  id: string;
  definition: StudyDefinitionRef;

  inputs: Record<string, InputValue>;
  props?: Record<string, InputValue>;

  visible: boolean;
  /** Host-owned placement. */
  placement: { paneId: string; scaleId: string | null };

  /** Presentation overrides keyed by stable output element id. */
  styleOverrides?: Record<string, OutputStyleOverride>;
  /** Canonical per-element hide flags. */
  outputVisibility?: Record<string, boolean>;
}
```

A script definition may not know its full output shape until the first run.
`StudyDefinition` therefore declares **configuration and capabilities**, not a
mandatory list of plots. The observed shape is cached as a shape snapshot for
settings UI; it is not part of the definition and not persisted as authority.

### 3.3 What the engine does not own

The engine does not own:

- the primary bar array or its loading;
- the secondary cache or network;
- the pane object, scale object, or final pane id;
- the renderer, legend, or data window;
- the persisted document;
- the alert delivery transport;
- the chart's time axis or pixel geometry.

The engine owns **execution** and **the declarative output**. Everything else is
host or consumer.

## 4. Four state categories

Every piece of study state belongs to exactly one category.

### 4.1 Definition state

Static and versioned:

- study id, version, contract version;
- language id;
- title, short title, category;
- input schema and declaration-props schema;
- capabilities;
- optional requirement templates;
- alert declarations;
- default precision/format;
- pane intent defaults.

Definition state may be cached and shared. It is not the output.

### 4.2 Execution state

Owned by the session and never persisted as authoritative state:

- compiled source / prepared token;
- per-bar variables (`var`, `let`, accumulators);
- TA helper state;
- loop and `na` state;
- strategy broker state;
- streaming cursor;
- drawing live set and rollback marks;
- secondary request bookkeeping;
- context snapshot at the last computed bar.

A **checkpoint** is a serializable subset of execution state. It is opaque,
versioned, and optional. It is never the return and never a substitute for
recomputing a full result.

### 4.3 Return state

Produced per run and immutable:

- output identity and revision;
- meta and pane intent;
- bar space;
- series, markers, overlays, drawings, bar colors, trades, profiles;
- run alerts, warnings, diagnostics, strategy snapshot, data trace;
- engine metadata (on the run, not the scene).

Return state is validated, consumed, and discarded. It is never persisted.

### 4.4 Persisted state

Required to reconstruct the study after a reload:

- instance id;
- definition id, version, language, and optional source hash;
- input values and prop values;
- visible flag;
- pane binding and scale binding;
- output style overrides keyed by stable output id;
- per-output visibility overrides;
- contract version used at write time.

Not persisted:

- output values or element arrays;
- input/props schemas (they come from the definition);
- data caches;
- context snapshots;
- checkpoints;
- alerts;
- shape snapshots;
- resolved secondary series;
- pane/scale projected geometry.

## 5. Engine-independent versus engine-specific

| Concern | Neutral? | Where it lives |
| --- | --- | --- |
| Input types and defaults | Yes | Definition / prepared study |
| Declaration props | Yes | Definition / prepared study |
| Title, short title, overlay intent | Yes | Output meta |
| Value series, candle series, markers, overlays, drawings | Yes | `StudyOutput` |
| Coordinates: bar time, bar index, price, pane position | Yes | Output elements |
| Colors, widths, dashes, display surfaces | Yes | Output elements |
| Scale contribution | Yes | Output elements |
| Alerts and warnings | Yes | `StudyRun` |
| Strategy account state | Yes | `StudyRun.strategy` |
| Strategy fills | Yes | `StudyOutput.trades` |
| Data request identity and status | Yes | `StudyRun.dataTrace` |
| Language id, runtime version, compiler diagnostics codes | Namespaced | `StudyRun.engine` / diagnostic `code` |
| Prepared token, AST, compiler, runtime context | No | Session-internal only |
| Call-site counters, scope names, variable mangling | No | Session-internal; `variables` snapshot must un-mangle |
| DOM, functions, promises, class instances | No | Never crosses the boundary |

### 5.1 The engine namespace

The only engine-specific metadata allowed on the return path is:

```ts
interface EngineRunInfo {
  language: string;
  engineVersion?: string;
  runtimeVersion?: string;
  computeMs?: number;
  peakMemoryBytes?: number;
}
```

It lives on `StudyRun`, not `StudyOutput`. It is diagnostic. A consumer must
never branch on it to decide how to draw.

An engine that needs a language-specific field should first ask whether it can
be expressed neutrally. If not, it belongs in the context snapshot or the
engine's own diagnostics, not the scene.

## 6. Identity model

Every output element has:

- `id`: stable within the instance, content-addressed, used by patches,
  persistence, hit testing, and diffing;
- `key`: the engine's logical output key (for example a Pine plot key), used by
  the engine to map alerts and fills; it is not a display name;
- `title`: human-readable, presentation only.

Rules:

1. `id` is reproducible across re-runs of identical source with the same output
   shape. It is not random and not based on array position alone.
2. Recommended minting:
   `stableId({ instanceId, family, title, ordinal })`, with `ordinal` reset at
   the start of every run.
3. `id` is unique across the whole output, not only within one family, except
   the embedded line ids inside a `DrawingLinefill`, which are local.
4. A re-run that changes the output shape may add/remove ids. Persisted style
   overrides for missing ids are reported and ignored; they are not rebound by
   position.
5. A host may stamp routing data (pane binding, bar-space start index) onto a
   copy, but must not change `id`, `key`, or values.

## 7. What is built on top of what

The study model is **not** a replacement for scale or pane. It is a producer for
them.

| Layer | Status | Relationship |
| --- | --- | --- |
| `PriceScale`, source binding, autoscale, axes | Existing, canonical | The study output is adapted into scale sources. |
| Pane ownership, scale slots, layout, cleanup | Existing, canonical | The study instance has one pane binding; output elements declare intent, not ids. |
| `ScriptingEngine` port, registry, capabilities | Existing, canonical | Reused. The payload changes; the seam does not. |
| Renderer layer interfaces | Existing, canonical | The renderer receives a validated output and paints it. |
| Indicator instance, Volume, Compare policy | Existing, partly canonical | Reused for placement/special policy; output goes through this model. |
| Old Atlas `StudyResult` / `ScriptModel`; reference model `IndicatorModel` as reference | Migration input | Replaced family by family, with no compatibility reader. |

## 8. Invariants

These rules define the model and become test names.

1. A runtime is not a return. A return has no methods.
2. One study output belongs to exactly one instance and one run.
3. Every bar-aligned point carries its bar time.
4. No output element infers its family from another element.
5. Multiple value series, candle series, marker outputs, and drawing elements
   coexist in one output.
6. Markers and drawings are different families.
7. Every fill/overlay anchor names a real series, price line, or constant price.
8. Every output element has a unique stable id, except the embedded line ids
   inside one linefill, which are local to that linefill.
9. An output contains no input schema, input value, token, session, or engine
   runtime object.
10. An output contains no pane object or scale object; it declares intent and
    contribution only.
11. A run is rejected if its `instanceId`, `runId`, or `dataRevision` does not
    match the current session.
12. A consumer never reads a different data path for a "special" study.
13. A persisted document contains configuration only.
14. An engine-specific field is namespaced on the run and never affects drawing.
15. Deleting a study removes its output, session, data references, pane binding,
    and empty scale/pane through the existing scale/pane lifecycle.

## 9. Acceptance cases

- [ ] A hand-built output with every family passes validation and renders.
- [ ] Two engines producing the same values produce identical scenes except for
      run metadata.
- [ ] A return cannot be executed; there is no `execute`/`notifyBars` on it.
- [ ] Removing `inputValues` and `inputs` from the old model loses no renderer
      behavior because the renderer reads configuration from the instance.
- [ ] A pane intent of `price` is resolved by the host; the output never carries
      a final pane id.
- [ ] A style override for a removed id is reported and ignored.
- [ ] Persistence round-trips configuration and recomputes output.

## 10. Open questions

| Question | Why it matters | Current position |
| --- | --- | --- |
| Is `key` necessary on every family, or only where alerts/fills need it? | It helps engine adapters map logical outputs; it may be redundant. | Keep optional `key`; require it only for alert/fill references. |
| Should profiles be v1 or a later family? | Profiles are important for Volume/VPVR but add validator and renderer work. | Model them now; implementation can phase them. |
| Should a study be allowed multiple study panes? | Current pane model gives one pane binding per instance. | No. Use one instance per pane; only `price` overlay is cross-pane. |
| Is a shape snapshot worth caching? | Settings UI needs keys before the first run. | Yes, as a cache; never persisted as authority. |
