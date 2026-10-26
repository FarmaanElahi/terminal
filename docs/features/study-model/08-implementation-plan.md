# Implementation plan

**Status:** Canonical  
**Owner:** Chart platform  
**Last updated:** 2026-10-26

## 1. Starting position

Atlas already has a scale model, a pane model, a renderer, and a scripting-engine
port. The study output model is the missing boundary.

The implementation does **not** start by renaming fields in the current Atlas
`StudyResult` / `ScriptModel`, or by copying reference model's `IndicatorModel`. It starts from
[03 — Return model](./03-return-model.md), builds a validator and a hand-built
fixture, then projects that model into the existing scale/pane/renderer. Only
after that does an engine adapter produce it.

This order is deliberate:

1. Prove the model is complete with fixtures.
2. Prove consumers can read it.
3. Prove an engine can produce it.
4. Prove streaming and workers preserve it.
5. Migrate the Pine/native adapters.
6. Delete the old output paths.

## 2. What is built on top of what

| Layer | Disposition | Reason |
| --- | --- | --- |
| `PriceScale`, source binding, autoscale, modes, axes | **Reuse** | The study output is a source producer; scale behavior is already specified. |
| Pane ownership, scale slots, layout, cleanup | **Reuse** | Placement and lifecycle are host concerns; only the intent must be mapped. |
| `ScriptingEngine` port, registry, capability flags | **Reuse** | The seam is correct. `PreparedStudy` payload changes; the port methods do not. |
| Renderer layer interfaces and chart types | **Reuse** | The renderer paints data-space items; it should not learn a new engine. |
| Indicator instance/Volume/Compare placement policy | **Reuse** | Compare is a normal study; special policy stays in the indicator feature. |
| Atlas data feed / provider registry | **Reuse as the gateway backend** | The host already owns data; add a study-facing cache/dedupe layer. |
| Current Atlas `StudyResult` / `ScriptModel`; reference model `IndicatorModel` as reference | **Replace** | Their output fields conflate schema, placement, and values. |
| Current per-plot OHLC / `valueShape` / Compare cache | **Delete** | They are the failure modes the new boundary removes. |

## 3. What is new

| New component | Responsibility | First proof |
| --- | --- | --- |
| **Output model** | `StudyOutputDraft` → host-stamped `StudyOutput`, `StudyRun`, all families, ids, bar space. | Hand-built fixture with every family. |
| **Stable id helper** | Content-addressed ids across families. | Same source twice → same ids. |
| **Validator** | Structural, semantic, identity, limit checks. | Reject/accept fixtures. |
| **Inspector** | Deterministic family/id counts. | Mixed fixture. |
| **Output projector** | Adapt output to scale sources, pane intent, renderer input. | No engine. |
| **Host run assembly** | Wrap output + alerts + warnings + strategy + data trace. | Fake engine. |
| **Data gateway** | Raw secondary/LTF/footprint cache, dedupe, revisions, budgets. | Two studies share one load. |
| **Session bridge** | Drive the engine port, static/live, stale rejection. | Fake engine + live ticks. |
| **Worker protocol** | Serializable prepare/execute/output/data/context. | In-process vs worker parity. |
| **Pine/PineTS adapter** | Map the existing PineTS context to `StudyOutputDraft`. | Existing Pine scenarios. |
| **Native adapter** | Map native calculator to `StudyOutputDraft`. | One native study. |
| **Persistence** | `PersistedStudyInstance` only. | Reload recomputes. |

## 4. Migration input only

The following files may be read for behavior, tests, and edge cases. They are
not the target architecture.

| File | What is useful | What must not survive |
| --- | --- | --- |
| `packages/charts/src/core/study-types.ts` | Input type vocabulary; native study list; some style names. | Per-plot OHLC, `valueShape`, optional shape inference, `StudyPlotSchema` as the output contract, single profile, result-level markers. |
| `packages/charts/src/core/script-engine.ts` | The port shape: prepare/execute/session/capabilities. | `ScriptModel` carrying `study` + `result` + input values, and `PreparedScript.study` as a static output schema. |
| `packages/charts/src/core/study-engine.ts` | Native execution lifecycle, tail/caching ideas. | Output normalization that treats `StudyResult` as the canonical scene. |
| `packages/charts/src/core/study-worker-runtime.ts` | Worker execution and message shape. | Full-context `StudyContext.bars` as the script data contract; one-shot request shape. |
| `packages/charts/src/render/study-*.ts` | Projection, text measurement, hit testing, scale contribution. | Any branch that infers shape from values/titles or reads a chart-owned Compare cache. |
| `packages/charts-pinets/src/pine/normalize.ts` | Declaration detection, context outer-shape normalization, plot dedupe. | Fabricated default meta on zero-bar runs. |
| `packages/charts-pinets/src/pine/scene.ts` | Plot/drawing mapping logic, including drawing containers. | Optional OHLC arrays, index-aligned assumptions that the new time-keyed model does not need. |
| `packages/charts-pinets/src/PineEngine.ts` / `PineWorkerEngine.ts` | Session lifecycle, data gateway, worker transport. | `ScriptModel` payload; `StudyResult` mapping. |
| `docs/features/indicator/00-first-principles.md` | Requirements and output families; the failure analysis. | The runtime/return conflation and the product/channel contract as the target. |

## 5. Build sequence

### Phase 0 — Contract and fixtures (no product code)

Deliver:

- this document set;
- the [fixture catalog](./10-fixture-catalog.md): every family, multiple plots,
  multiple candles, marker vs drawing, fills with each anchor kind, bands, bar
  colors, tables, trades, alerts, profiles, and run sidecars;
- the hand-built `mixed-run.json` fixture and its structural gate test;
- the acceptance matrix in [09](./09-verification.md);
- an explicit list of deleted legacy fields.

Exit criteria:

- every output family has a fixture and a named consumer;
- no fixture contains an engine token or input schema in the output;
- the open questions that block implementation are resolved or marked
  non-blocking.

### Phase 1 — Neutral model, ids, validator, inspector

Deliver:

- `StudyOutputDraft` / `StudyOutput` / `StudyRun` types and host stamping;
- `stableId`;
- `validateOutput` / `validateRun`;
- `inspectOutput`;
- deep-clone/serialization tests.

Exit criteria:

- a hand-built mixed output passes;
- duplicate time, invalid OHLC, bad fill anchor, bad table merge, missing id,
  NaN, and forbidden field each fail with a specific diagnostic;
- a non-serializable value fails before a worker is involved;
- ids reproduce across two identical builds.

No renderer, engine, or data work in this phase. The model must stand alone.

### Phase 2 — Consumers without an engine

Deliver:

- scale source adapter for value/candle/marker/band/profile;
- pane intent resolution;
- renderer mount/patch for every family;
- legend and data-window projection;
- `inspectOutput()` / `inspectRun()` wired to the output;
- hand-built fixtures in the demo/test harness.

Exit criteria:

- the mixed fixture renders: ten value plots, two candles, markers, fill,
  background, hline, band, line/box/label/table, bar color, trade, profile;
- scale contribution matches the table in [07](./07-consumers.md#6-scale-contribution);
- legend/data window show null placeholders, not zero;
- no consumer branches on engine/language;
- drawings and trades replace atomically on update.

### Phase 3 — Data gateway

Deliver:

- host cache with canonical key, in-flight dedupe, revision, LRU;
- `fetchSeries`, optional `fetchLowerTimeframe`, optional `fetchFootprint`;
- range planning and warmup;
- request budgets and cancellation;
- data trace production.

Exit criteria:

- two studies share one secondary load;
- a tail request bypasses the snapshot cache;
- a forming bar is never cached as closed;
- an error becomes a diagnostic and a pending/error status, not a zero line;
- LTF and footprint requests return typed data, not OHLCV substitutes;
- a worker data request round-trips.

### Phase 4 — Session bridge and worker protocol

Deliver:

- host session driver for the existing `ScriptingEngine` port;
- static and live modes;
- run assembly (`StudyRun`);
- stale rejection by instance/generation/dataRevision;
- context snapshot path;
- in-process and worker transports;
- fake engine fixtures for streaming, backfill, rollback, and errors.

Exit criteria:

- an engine that emits complete draft scenes (host-stamped) drives the renderer;
- a streaming fake emits ticks, and only the last point per time survives;
- a backfill fake defers until complete;
- a stale worker result is rejected;
- a context snapshot is a copy;
- a stopped session emits nothing.

### Phase 5 — Pine/PineTS adapter

Deliver:

- prepare mapping (inputs/props/meta/token/requirements);
- context normalization and declaration detection;
- plot/candle/marker/overlay/drawing mapping;
- strategy and alert mapping;
- streaming rollback/dedupe;
- Pine in-process and worker parity tests.

Exit criteria:

- existing Pine scenario catalog runs through both engines and produces the
  same `StudyOutput` (ignoring engine metadata and timing);
- multiple `plot`, `plotcandle`, `plotbar`, `plotshape`, `label.new`, table, and
  strategy cases pass;
- `display`, `force_overlay`, `offset`, `show_last`, `barcolor`, `bgcolor`, and
  `hline` map correctly;
- a streaming tick does not duplicate a plot or drawing;
- no PineTS internals are changed.

### Phase 6 — Native adapter, persistence, Compare

Deliver:

- native calculator → `StudyOutputDraft`, host-stamped to `StudyOutput`;
- `PersistedStudyInstance` and reload;
- Compare as a normal secondary-series study;
- delete the chart-owned Compare path;
- delete per-plot OHLC and shape inference from the public schema.

Exit criteria:

- a native study and a script study produce the same output shape for the same
  values;
- a native bespoke layer is not in the output;
- reload recomputes output and restores inputs/placement/styles;
- Compare same-pane/new-scale/new-pane works through placement only;
- Same % changes scale mode only;
- a legacy document is rejected with `schema-unsupported`.

### Phase 7 — TypeScript integration

**Status:** In progress. The chart now publishes host-stamped `StudyOutput` for
native, Pine, and Compare studies, applies instance presentation overrides, and
paints through the neutral model render source. Remaining work: migrate legend,
scale, data-window, and remaining metadata consumers; then delete the legacy
`StudyResult` / `StudyPlotResult` fields, renderer branches, and chart document
study schema.

Deliver:

- the chart consumes `StudyOutput` end to end through the Phase 2 consumers:
  scene projection, canvas source, legend, data window, scale, alerts, and
  placement;
- native, Pine, and Compare studies produce the same host-stamped output path;
- native and script sessions feed model render sources instead of the legacy
  `ScriptModel` / `StudyResult` renderer seam;
- delete the Stage-A study renderer branches and the legacy per-plot fields
  they consumed: `StudyPlotResult.open/high/low/close`, result-level markers,
  levels, bands, drawings, profile, and parallel color/text/dash arrays;
- migrate workspace/document persistence to `PersistedStudyInstance` without a
  compatibility reader;
- keep user drawings, chart data, alerts, and settings outside the study output
  boundary.

Exit criteria:

- existing chart study scenarios pass through the new `StudyOutput` path;
- native, Pine, and Compare studies use one renderer, legend, data-window, and
  scale path;
- the legacy study output fields are gone from public types and persisted
  documents;
- no consumer reads an engine token or context snapshot for rendering;
- worker output drives the same model source as in-process output.

### Phase 8 — Hardening

Deliver:

- limits and quota errors;
- replay;
- viewport reruns;
- alert dedupe and replay suppression;
- strategy ledger selection;
- profiles (if not earlier);
- performance tests: 10 studies, 3 secondary symbols, 50k bars;
- documentation and verification record.

Exit criteria:

- all acceptance cases in [09](./09-verification.md) pass;
- no full-history replay on an ordinary live append;
- worker transfer stays under the payload limit for the stress fixture;
- replay sees no future data;
- alerts do not duplicate across ticks.

## 6. Proposed file map

Names are proposals; the ownership boundaries matter, not the exact filenames.

```text
packages/charts/src/study/
  model.ts              StudyOutput, StudyRun, families
  ids.ts                stableId
  validate.ts           validateOutput / validateRun
  inspect.ts            inspectOutput
  project.ts            scale/pane/renderer projection
  run.ts                host run assembly
  session.ts            host driver for ScriptingEngine
  data-gateway.ts       raw cache/dedupe/revisions/budgets
  worker-protocol.ts    serializable messages
  worker-runtime.ts     worker-side host

packages/charts-pinets/src/
  PineEngine.ts         session bridge
  PineWorkerEngine.ts   worker session bridge
  pine/normalize.ts     context normalization
  pine/mapper.ts        context → StudyOutputDraft
  pine/drawings.ts      drawing parsing
  pine/strategy.ts      trades/account state

packages/charts/src/study-native/
  adapter.ts            calculator → StudyOutput
```

The existing Pine/PineTS package is reused; it is not replaced by a new
language runtime or a second process adapter.

The engine packages must not import renderer/pane/scale modules. The renderer
must not import engine packages. The host study module owns the boundary.

## 7. Deletion map

| Legacy field/path | Action |
| --- | --- |
| `StudyPlotResult.open/high/low/close` | Delete from the type and runtime. |
| `StudyPlotSchema.valueShape` | Delete; use a candle series family. |
| `StudyPlotSchema.type` as an output shape | Delete from the channel schema; the output element declares `family`/`render`. |
| `StudyPlotSchema.open/high/low/close` | Delete; a candle series carries points. |
| `StudyPlotSchema.fillTo`/`fillColor` | Delete; use a `FillOutput` anchor. |
| `StudyPlotSchema.overlay` | Delete; use element `pane: "price"`. |
| `StudyPlotSchema.markerShape/location/size` | Delete; use `MarkerOutput`. |
| `StudyPlotSchema.display` | Delete; use `OutputElementBase.display`. |
| `StudyPlotSchema.alertable` | Delete; use the alert declaration/event policy. |
| `StudyPlotSchema.scaleContribution` | Delete; use element `scale`. |
| `StudyPlotSchema.structural`/`outputKind` | Delete; use element family + scale/legend flags. |
| `StudyPlotSchema.aligned` | Delete; use a profile/drawing family. |
| `StudyResult.markers` | Delete; use `MarkerOutput`. |
| `StudyResult.profile` | Delete; use `ProfileOutput[]`. |
| `StudyResult.levels` / `.bands` / `.drawings` | Delete; use `overlays` / `drawings`. |
| `StudyResult.plots` record with optional OHLC | Delete; use `series[]`. |
| `StudyPlotResult.colors` / `.texts` / `.dashes` / `.bodyColors` / `.wickColors` / `.borderColors` | Delete; use element/point fields. |
| `ScriptModel.study` / `.result` split | Delete; one `StudyOutput`. |
| `ScriptModel.anchorTime` | Delete; time-keyed points + `barSpace.startIndex`. |
| `ScriptModel.inputs/inputValues/props/propValues` | Delete; definition/instance. |
| `_compareSeries` / `_injectCompareResults()` | Delete from the chart. |
| `StudyInstance.compareRestoreMode` | Delete; scale mode lease is runtime-only. |
| `mapCandle` optional OHLC arrays / zero fill | Delete; a candle series carries points. |
| Chart-owned Compare cache | Delete. |

No compatibility reader is written for any row. A document containing a deleted
field is rejected, not migrated.

## 8. Risks and mitigations

| Risk | Why it matters | Mitigation |
| --- | --- | --- |
| Time-keyed points are larger than index-aligned arrays | Worker payload and memory. | Dense arrays with a shared `barSpace`; measure the stress fixture; allow a compact transport encoding later without changing the semantic model. |
| `bar_index` drawings resolve differently across a prepend | Visual drift. | Host stamps `startIndex`; drawings are full snapshots; test a prepend with index and time drawings. |
| Pine parity regressions | The engine is the reference implementation. | Run the existing Pine scenario/oracle catalog through both forms; compare outputs ignoring engine/timing. |
| The renderer is asked to infer shape | Reintroduces the old bug. | Hand-built fixtures with ambiguous values; assert the renderer reads `family`/`render` only. |
| Worker output exceeds the payload limit | UI stalls. | Output limits; full snapshot in v1; measure; add a transport delta later while reconstructing full output. |
| Persistence migration is expected | Old documents exist. | Reject with a typed error; no silent mapping; provide a host-side export/reset path if needed. |
| Native bespoke layers leak into the model | Engine/renderer coupling. | Explicit rule: bespoke layers are renderer layers, not study output. |
| Profiles and calculation timeframe expand scope | Delivery risk. | Model now; implement in later phases; do not block the core boundary. |
| A shared alignment helper becomes a second semantics | Inconsistent engines. | Optional helper only; Pine keeps its own `gaps`/`lookahead`; trace the policy. |

## 9. Definition of done

1. A hand-built output with every family validates and renders.
2. A Pine adapter and a native adapter produce the same model without consumer
   changes.
3. Two candle series and ten value plots coexist in one output.
4. Markers and drawings are distinct and independently inspectable.
5. An engine-initiated secondary/LTF/footprint request is representable and
   traceable.
6. Streaming ticks dedupe plots and roll back drawings.
7. Backfill produces one final output, not a repainted partial curve presented
   as final.
8. A worker round-trips prepared state, bars, output, alerts, warnings, and
   context without functions.
9. Persistence stores configuration only; reload recomputes output.
10. Compare is a normal study with no chart cache or injection.
11. The legacy fields are deleted, and a legacy document is rejected.
12. The acceptance matrix in [09](./09-verification.md) passes.

## 10. Open decisions before Phase 1

| Decision | Options | Recommendation |
| --- | --- | --- |
| Is `key` required for alerts/fills? | Always / only where referenced | Only where referenced; ids are enough after a run. |
| Are profiles v1? | Yes / later | Model now, implement in Phase 6/7. |
| Is calculation-timeframe compute v1? | Yes / later | Later; keep the request/mode representable. |
| Does the host expose a checkpoint API? | Yes / engine-internal | Engine-internal; no port expansion. |
| Are drawings ever persisted? | Yes / no | No; indicator drawings are recomputed. |
| Is a shape snapshot persisted? | Yes / no | No; cache only. |
| Does the validator reject or quarantine? | Reject / lenient | Reject by default; a host may opt into quarantine. |
