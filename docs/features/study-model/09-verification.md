# Verification

**Status:** Canonical  
**Owner:** Chart platform  
**Last updated:** 2026-10-26

## 1. What this document verifies

This is a **document verification**, not an implementation verification. It
checks:

- that every claimed reference model behavior is supported by its source;
- that every required output family can be represented in the proposed model;
- that multiple plots, multiple candle series, markers, and drawings are
  distinct and complete;
- that worker, data, streaming, and persistence behavior is specified rather
  than hand-waved;
- that the engine abstraction is not redesigned;
- that the return model is genuinely engine-independent;
- that reference platform claims are labeled observed, documented, inferred, or
  unknown.

No Atlas or reference model code was executed for this pass. Confidence and limitations are
stated in §10.

## 2. Sources read

### Reference model

| File | What was checked |
| --- | --- |
| `reference-source/src/core/ports/ScriptingEngine.ts` | Port shape, prepare/execute/session, capabilities, handlers, data gateway, history state, context snapshot. |
| `reference-source/src/core/model/indicator.ts` | `IndicatorModel` as a data return; fields that conflate definition/placement/output. |
| `reference-source/src/core/model/series.ts` | Value series kinds, candle series, marker series, display surfaces, scale membership. |
| `reference-source/src/core/model/scene.ts` | `Scene`, panes, fills, backgrounds, price lines. |
| `reference-source/src/core/model/drawings.ts` | Line/box/label/polyline/linefill/table shapes and coordinates. |
| `reference-source/src/core/model/trades.ts` | Trade execution marker fields. |
| `reference-source/src/core/model/patch.ts` | Value vs schema patches; full drawing/trade snapshots. |
| `reference-source/src/core/model/strategy.ts` | Neutral strategy account state and round trips. |
| `reference-source/src/core/engine/EngineOrchestrator.ts` | Session creation, model application, pane stamping, value patch, blanking, context pull. |
| `reference-source/src/core/engine/inspect.ts` | Renderer-independent family counts. |
| `reference-source/src/core/native-indicators/NativeIndicator.ts` | Native emit subset, bespoke `pushData` layer, capabilities. |
| `reference-pine/src/pinets/PineEngine.ts` | Static/live session, backfill deferral, context. |
| `reference-pine/src/pinets/runtime.ts` | Context normalization, plot/warning/alert mapping, live provider, dedupe, stream. |
| `reference-pine/src/pinets/toScene.ts` | Plot/candle/marker/fill/background/hline/drawing/strategy mapping. |
| `reference-pine/src/pinets/normalizeContext.ts` | Declaration detection, context drift, duplicate timestamps, strategy ledger. |
| `reference-pine/src/pinets/drawings.ts` | Live drawing containers, deleted objects, table merges. |
| `reference-pine/src/pinets-worker/PineWorkerEngine.ts` | Worker session, bar snapshots, pending-run coalescing, data requests. |
| `reference-pine/src/pinets-worker/protocol.ts` | Serializable message protocol. |
| `pinets/src/PineTS.class.ts` | Pagination, stream loop, state snapshots, rollback, tail update. |
| `pinets/src/Context.class.ts` | Drawing rollback and context state. |
| `pinets/src/namespaces/Plots.ts` | Plot/fill/hline/bgcolor/barcolor/plotcandle/plotshape behavior. |
| `pinets/src/namespaces/request/methods/security.ts` | HTF/LTF secondary contexts, gaps/lookahead, cache, error policy. |
| `pinets/src/namespaces/request/methods/security_lower_tf.ts` | LTF arrays, bucket boundaries, request budget. |

### Atlas

| Source | What was checked |
| --- | --- |
| `docs/features/scale/README.md`, `00`–`07` | Scale ownership, source binding, autoscale, placement vocabulary. |
| `docs/features/pane/README.md`, `01`–`05` | Pane ownership, scale slots, layout, lifecycle. |
| `docs/features/indicator/00-first-principles.md` | Requirements, output families, the boundary failure this set corrects. |
| `docs/features/indicator/README.md` | Instance/placement/Volume/Compare policy. |
| `packages/charts/docs/parity/T14-indicator-runtime-architecture.md` | Requirement/data/worker model and its output notice. |
| `packages/charts/docs/parity/T14-indicator-runtime-capabilities.md` | legacy platform/Pine capability matrix, limits, gaps/lookahead. |
| `packages/charts/docs/parity/T05-studies.md` §15–§17 | reference platform client study data-space contract, labels/tables. |
| `packages/charts/src/core/study-types.ts` | Current output contract and the legacy fields to delete. |
| `packages/charts/src/core/script-engine.ts` | Current engine port and `ScriptModel` conflation. |
| `packages/charts-pinets/src/pine/scene.ts`, `normalize.ts` | Existing Pine mapping and normalization. |

### Reference platform probe artifacts

Captured runtime probes exist under
`.parity-evidence/reference-platform/2026-10-24-live/` (`probe-create.json`,
`probe-id.json`, `probe-shapes.json`, `runtime-constants.json`, plus the captured
client bundles). They cover client runtime/drawing behavior, not study
computation. There is no server-side study probe, so any claim about server
study internals remains inferred or unknown.

Minified client code was not read as source. The REA JavaScript application
workflow analyzed the selected `js/97858...js` bundle; the parent evidence is
`ev_e2e2c550160cc1947e33a3b4d12a9a14b77465d6590a868f8cf81f4da18eef81`.
Coverage is partial (unselected bundle files remain unknown), and static syntax
is not runtime proof. Legacy platform's minified bundle is a candidate for the same
workflow but was not re-run in this pass.

### Key source ranges

| Source | Ranges checked |
| --- | --- |
| reference model `ScriptingEngine.ts` | 43–216 (prepared script, capabilities, request, handlers, session, port). |
| reference model `indicator.ts` | 36–129 (model fields and conflation). |
| reference model `series.ts` | 14–152 (series kinds, candle/marker series, display, scale membership). |
| reference model `scene.ts` | 77–90 (scene families). |
| reference model `drawings.ts` | 24–236 (drawing shapes/coordinates). |
| reference model `trades.ts` | 10–28 (trade marker fields). |
| reference model `patch.ts` | 7–73 (value/schema patches, full drawing/trade snapshots). |
| reference model `strategy.ts` | 11–76 (account state, round trips). |
| reference model `EngineOrchestrator.ts` | 2349–2421 (session), 2905–2981 (apply), 3023–3039 (pane stamping), 3217–3257 (value patch). |
| reference model `NativeIndicator.ts` | 19–73 (native output/context), 109–163 (descriptor). |
| reference-pine `PineEngine.ts` | 89–220 (static/live/backfill). |
| reference-pine `runtime.ts` | 236–314 (run/model), 404–447 (klines), 516–579 (live stream). |
| reference-pine `toScene.ts` | 26–152 (plot/family mapping), 211–239 (series), 330–343 (per-point color/value mapping). |
| reference-pine `normalizeContext.ts` | 47–58 (dedupe), 81–117 (context). |
| reference-pine `drawings.ts` | 39–44 (live objects), 375–399 (merges). |
| reference-pine `PineWorkerEngine.ts` | 140–183 (execute), 197–239 (bar changes), 263–310 (data/context). |
| reference-pine `protocol.ts` | 24–76 (serializable messages). |
| PineTS `PineTS.class.ts` | 555–699 (paginated/stream), 872–924 (tail restore/rollback). |
| PineTS `Context.class.ts` | 643–647 (drawing rollback). |
| PineTS `Plots.ts` | 148–459 (plot/fill/hline/bgcolor/barcolor/candle/shape). |
| PineTS `security.ts` / `security_lower_tf.ts` | Secondary contexts, gaps/lookahead, LTF buckets. |
| Atlas `T05-studies.md` | §15–§17 (data-space client contract). |
| Atlas `T14-indicator-runtime-capabilities.md` | §4.2–§4.7 (Pine gaps/lookahead, limits). |

### REA analysis of minified artifacts

Minified client code was debugged with the REA JavaScript application workflow,
not read as if it were source:

- Reference platform `js/97858.de0dbfc0a641fb184c9f.js` (85 KB; selected file SHA-256
  `a85a6422e208211639d7bba7eff3ba3833b4d3f0c92338a232884f23fdb50baa`, within
  captured directory SHA-256
  `ea72fc7792a0e978c8eb4cc1778ddb25d9057857b1a9895da3d619b831e0fba4`)
  - parent evidence: `ev_e2e2c550160cc1947e33a3b4d12a9a14b77465d6590a868f8cf81f4da18eef81`
  - summary view: `ev_93a80c361fe1012dca1c5c14447074f2f6b07ec2d6a6d9e1cff628bd0e9113c6`
  - observed: 32 webpack modules, 151 findings; the selected artifact contains
    the study state shape `{ data, nonseriesindexes, graphics }`.
- A second REA run selected `js/studies.6e4807d695c2b31d2cde.js` for the study
  catalog/strategy report path: parent
  `ev_740b0a2038857f1ee98ccfbb05c9ec424029ac4198feeeafeaf6ae6e1f5caeeb`,
  81 modules, 521 findings. It is not the primary data-space evidence.
- Coverage is partial by construction: the selected source path is parsed as
  inert text; unselected bundle files remain unknown. This evidence supports
  the **client contract** only, never server internals.
- Legacy platform's minified bundle is a candidate for the same workflow; this pass did
  not re-run it. Any legacy platform claim remains subject to that pass.

### Searches

- `RSP`, `5DS`: no study runtime, engine, or model. **Assumption:** these are
  external identifiers; their interfaces are unknown and not invented here.
- Pine: `packages/charts-pinets` is the existing Pine implementation in the
  workspace; it is a PineTS adapter, not a separate runtime. It is preserved by
  this contract.

## 3. Claim verification

| # | Claim | Evidence | Status | Confidence |
| --- | --- | --- | --- | --- |
| 1 | `IndicatorModel` is a return value, not a runtime. | `indicator.ts` defines only data fields; `ScriptingEngine.execute` returns an `ExecutionSession`; `onModel(model)` receives the return. | **Source-verified** | High |
| 2 | The engine owns preparation, execution, streaming, and snapshots. | `ScriptingEngine.ts` `prepare`/`execute`/`ExecutionSession`; `PineEngine.ts` live/static paths; `PineTS` stream loop. | **Source-verified** | High |
| 3 | reference model can carry multiple value series and multiple candle series in one model. | `series.ts` `SeriesSpec[]`; `CandleSeries`; `toScene` loops all plots and emits multiple series. | **Source-verified** | High |
| 4 | reference model models markers as a series kind, not a distinct family. | `series.ts` `SeriesKind` includes `markers`; `MarkerSeries`. | **Source-verified** | High |
| 5 | reference model's Pine adapter maps `plotshape` to labels, not the `markers` series kind. | `toScene.ts` `case 'markers'` pushes `markersToLabels`; `markersToLabels` returns `DrawingLabel[]`. | **Source-verified** | High |
| 6 | reference model separates drawings from series. | `drawings.ts`; `IndicatorModel.lines/boxes/labels/...`; `Scene` drawings. | **Source-verified** | High |
| 7 | reference model supports engine-initiated secondary data through a host gateway. | `FetchSeries`; `ExecutionRequest.fetchSeries`; `EngineOrchestrator.fetchSeries`; `PineWorkerEngine.serveFetch`. | **Source-verified** | High |
| 8 | reference model worker requests are request/response and serializable. | `protocol.ts` `fetchSeries`/`fetchSeriesResult`; comments on plain data; `PineWorkerEngine`. | **Source-verified** | High |
| 9 | reference model's Pine engine defers stateful runs during backfill. | `PineEngine.ts` `historyState === 'backfill'` defers; `notifyBars('complete')` starts; static `deferred`. | **Source-verified** | High |
| 10 | The Pine adapter deduplicates PineTS streaming plot points by time. | `normalizeContext.ts` `dedupeByTime`, last point per timestamp. | **Source-verified** | High |
| 11 | PineTS rolls back drawings on re-execution. | `PineTS.class.ts` `rollbackDrawings(processedUpToIdx)`; `Context.rollbackDrawings`; `LineHelper.rollbackFromBar`. | **Source-verified** | High |
| 12 | PineTS snapshots variable/strategy state and restores it for the tail. | `PineTS.class.ts` `_snapshotVarState` / `_restoreVarState`; strategy snapshot/restore; `updateTail`. | **Source-verified** | High |
| 13 | reference model has neutral strategy account state and round trips. | `strategy.ts` `StrategyState`/`StrategyTrade`; `trades.ts` fill markers. | **Source-verified** | High |
| 14 | reference model's native path emits a subset of the same model and has a bespoke layer escape hatch. | `NativeIndicator.ts` `NativeIndicatorOutput`; `pushData`; orchestrator `buildNativeModel`. | **Source-verified** | High |
| 15 | reference model mutates a model with `paneId` and sends full drawing/trade snapshots in value patches. | `EngineOrchestrator.placeModel` stamps `paneId`; `modelToValuePatch` includes full drawings/trades. | **Source-verified** | High |
| 16 | reference model's `IndicatorModel` carries input schemas/values and placement fields. | `indicator.ts` fields `paneId`, `ownScale`, `anchorTime`, `inputs`, `inputValues`, `props`, `propValues`. | **Source-verified** | High |
| 17 | reference platform study results are data-space, and the client projects them. | T05 §15; REA `ev_e2e2c550...` analysis of `js/97858` shows the study state shape `{ data, nonseriesindexes, graphics }`; client applies graphics and projects time/price. | **Observed** (captured client contract + REA) | High for client |
| 18 | reference platform computes native studies on a server, not in the captured client. | T05 §15: no native Pine evaluator identified in the analyzed client bundles; server computation is inferred from the client contract. | **Inferred** | Medium |
| 19 | Pine `request.security` has independent `gaps` and `lookahead` controls. | Public Pine docs; T14 capability audit; PineTS `security.ts` implements both. | **Documented + source-verified in PineTS** | High |
| 20 | Atlas has no RSP/5DS study runtime; the existing engine is PineTS. | Repository search; the PineTS adapter is the only study engine found. | **Assumption** | Medium |
| 21 | The current Atlas contract conflates output with schema/placement. | `study-types.ts` `StudyPlotResult` OHLC arrays; `script-engine.ts` `ScriptModel` carries `study` + `result` + inputs. | **Source-verified** | High |
| 22 | Time-keyed output is a deliberate delta from reference model's index-aligned model. | reference model `SeriesPoint`/`CandleSeries` are index-aligned with `anchorTime`; this model keys by `time` and host-stamps `barSpace.startIndex`. | **Design decision** | High (rationale), migration risk |
| 23 | Markers vs drawings is a deliberate delta from reference model's Pine adapter. | reference model uses `DrawingLabel` for `plotshape`; this model uses `MarkerOutput`. | **Design decision** | Medium; needs visual tests |
| 24 | Profiles are representable but not implemented in reference model's neutral model. | reference model model has no profile family; Atlas old contract has a single `profile`; this model has `ProfileOutput[]`. | **Design extension** | Medium |
| 25 | Compare can be modeled as a normal secondary-series study. | Old `00-first-principles` §10.4; generic `fetchSeries`; scale mode lease. | **Design** | High, needs integration test |

## 4. Output family coverage

Every family named in the requirements is representable. “Representable” means
the model has a field, the consumer reads it, and there is an acceptance case.

| Family | Representation | Renderer | Legend | Data window | Scale | Alert | Acceptance |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Multiple scalar plots | `series[]` with `family: "value"` | Yes | Yes | Yes | Values | Yes | A01/B01 |
| Multiple candle/bar series | `series[]` with `family: "candle"`, `render: candle/ohlcBar` | Yes | Close | OHLC | High/low | Close | A02/B02 |
| Markers / shapes / chars / arrows | `markers[]` | Yes | Yes | Yes | Absolute/explicit | No | A03/B03 |
| Fills | `overlays[]` `family: "fill"` | Yes | No | No | No | No | A01/B07 |
| HLines / price lines | `overlays[]` `family: "priceLine"` | Yes | No | No | Explicit | No | A01/B07 |
| Backgrounds | `overlays[]` `family: "background"` | Yes | No | No | No | No | A01/B07 |
| Bands | `overlays[]` `family: "band"` | Yes | No | No | Opt-in | No | A19/B14 |
| Bar colors | `barColors[]` | Yes (main) | No | No | No | No | A01/B13 |
| Lines / boxes / labels / polylines / linefills | `drawings[]` | Yes | No | No | No | No | A01/B09 |
| Tables | `drawings[]` `family: "table"` | Yes | No | No | No | No | A10/B09 |
| Trades | `trades[]` | Yes (price) | No | No | No | No | A01/B10 |
| Alerts | `StudyRun.alerts` | No | No | No | No | Yes | A16 |
| Strategy state | `StudyRun.strategy` / `roundedTrades` | Panel | No | No | No | No | A17 |
| Profiles | `profiles[]` | Yes | No | No | Bins | No | A11/B08 |
| Logs / diagnostics | `StudyRun` sidecars | Host log | No | No | No | No | A16 |
| Secondary data | Gateway + `dataTrace` | — | — | — | — | — | A18, C01–C10 |
| LTF arrays | `fetchLowerTimeframe` | — | — | — | — | — | C02 |
| Footprints | `fetchFootprint` | — | — | — | — | — | C03 |
| Streaming/rollback | Session + full output | — | — | — | — | — | D01–D10 |
| Worker | Protocol | — | — | — | — | — | E01–E05 |
| Persistence | `PersistedStudyInstance` | — | — | — | — | — | F01–F05 |

## 5. Multi-case walkthroughs

### 5.1 Ten plots and two candle series

- `series` is an array; each element has a distinct id, title, render, style, and
  scale policy.
- Two candle series each carry their own points and high/low scale contribution.
- Fill anchors reference series ids, not indices.
- The legend creates one entry per visible series; the data window creates one
  row per series and an OHLC group per candle series.
- No field limits the study to one plot or one candle.

**Result:** representable; acceptance A01/A02/B01/B02.

### 5.2 Marker and label on the same bar

- `markers[]` holds the `plotshape`/`plotchar` output.
- `drawings[]` holds the `label.new` output.
- They have different ids, different consumers, and different hit-test paths.
- Neither a marker nor a drawing is an alert operand; the driving value series is.

**Result:** distinct families; acceptance A03/B03.

### 5.3 Fill between a series and an hline

- `FillOutput.from` is a series anchor; `to` is a price-line anchor.
- Both resolve to the same pane.
- A mixed pane is rejected.
- The fill has per-time colors/gradients; it never contributes to scale.

**Result:** representable; acceptance A01/B07.

### 5.4 Table with merged cells

- `cells` is row-major `cells[row][col]`.
- `merges` lists explicit regions.
- An absorbed cell must not render; the origin spans.
- The renderer measures text and lays out; the model does not supply pixels.

**Result:** representable; acceptance A10/B09; matches reference platform's data-space
label/table contract (T05 §17).

### 5.5 Streaming tick with a drawing on the forming bar

- The engine restores the pre-bar state.
- It removes drawings created at/after the bar.
- It re-executes and emits the complete live set.
- Plot points are deduped by time; the last value/color wins.
- The host replaces drawings atomically.

**Result:** specified; acceptance D01/D02; reference model source supports the same pattern
(`rollbackDrawings`, full drawing snapshots).

### 5.6 Backfill prepend with a bar-index drawing

- Time-keyed series remain valid.
- `barSpace.startIndex` changes.
- A `bar_time` drawing stays on its bar.
- A `bar_index` drawing is re-resolved through the new start; if the engine
  cannot rebase, it re-runs or the run is rejected.
- The index-addressed test is explicitly required.

**Result:** specified; acceptance D03/D05.

## 6. Worker, data, streaming, and persistence audit

| Area | Check | Result |
| --- | --- | --- |
| Worker prepare | Prepared schemas + token are serializable; token opaque. | Specified in [02 §11](./02-execution-and-engine-seam.md#11-worker-transport) and [05 §10](./05-streaming-lifecycle-and-state.md#10-worker-protocol). |
| Worker bars | Full snapshot or live tail; worker reconstructs canonical array. | Specified; matches reference model worker protocol. |
| Worker output | Plain `StudyOutputDraft`; host stamps and validates. | Specified. |
| Worker data | Request/response with correlation id; main owns cache/network. | Specified; matches reference model `fetchSeries` round-trip. |
| Worker stale | `generation`/`runId` reject old results. | Specified. |
| Worker limits | Payload/time/memory limits; no truncation. | Specified in [07 §12](./07-consumers.md#12-limits). |
| Data cache | Raw cache keyed by provider/symbol/timeframe/session/adjustments/range. | Specified; no study-specific cache. |
| Data alignment | Engine-owned policy object; host returns raw bars. | Specified; does not force Pine semantics on other engines. |
| Data missing | `strict`/`na`/`hold`; no zero/close/first-four. | Specified. |
| Streaming tail | Snapshot before last bar; restore; re-execute. | Specified; reference model/PineTS source supports. |
| Drawing rollback | Engine removes drawings at/after re-executed bar; output is full set. | Specified; reference model source supports. |
| Plot dedupe | Last point per time; strict ascending; duplicates rejected. | Specified; PineTS source supports. |
| Backfill | Defer stateful engines; progressive may mark partial. | Specified; Pine source supports. |
| Replay | Cut bars; no future; alerts suppressed by default. | Specified. |
| Persistence | Configuration only; output recomputed. | Specified. |
| Legacy | Reject, do not migrate. | Specified. |

No area is left as “the renderer will figure it out.”

## 7. Engine abstraction audit

The port shape is preserved:

| Existing port element | New document |
| --- | --- |
| `prepare(reference, instanceId)` | Same signature; `PreparedStudy` no longer carries a static `study` schema. |
| `execute(request, handlers)` → session | Same, with `StudyExecutionRequest` and `StudySession`. |
| `capabilities` | Same four flags, plus optional additive capabilities. |
| `stop` / `update` / `setVisibleRange` / `notifyBars` | Same. |
| `getContext(select?)` | Same; read-only copy. |
| `onModel` | Renamed `onOutput`; the payload is `StudyOutputDraft`, host-stamped to `StudyOutput`. |
| `onAlert` / `onWarning` / `onError` / `onDone` | Same. |
| `fetchSeries` | Same positional gateway; optional LTF/footprint gateways added. |
| Worker protocol | Same request/response pattern; output payload changes. |

What changed is the **payload**, not the runtime abstraction. The document does
not add a second engine API, a renderer handle, or a chart-owned cache.

## 8. Engine independence audit

Checklist for a neutral output:

- [x] No `language`, `runtime`, `token`, `source`, or `AST` in `StudyOutput`.
- [x] No input schema or input value in `StudyOutput`.
- [x] No `paneId`, `scaleId`, `ownScale`, renderer handle, or pixel coordinate.
- [x] No function, promise, class instance, DOM node, or live reference.
- [x] No engine-specific field at the top level.
- [x] Every family has a neutral type and a named consumer.
- [ ] A hand-built fixture with no engine passes validation (design target;
      Phase 1 gate).
- [ ] Two engines producing the same values produce the same scene except
      `StudyRun.engine` metadata (design target; Phase 5 gate).

The only namespaced engine data is `StudyRun.engine`; it never affects drawing.

### 8.1 Design decisions and evidence

| Decision | Evidence | Confidence |
| --- | --- | --- |
| Split the scene (`StudyOutput`) from the run record (`StudyRun`). | reference model's `onModel` carries the scene; alerts/context are separate handlers; Atlas consumers need different sidecars. | High |
| Make bar time canonical and keep index only for explicit coordinates. | reference model's index-aligned model needs `anchorTime`; prepends and worker suffixes make an offset fragile. Time is already the host's canonical identity. | Medium-high |
| Make markers a distinct family. | reference model has a `markers` series kind, but its Pine adapter maps `plotshape` to labels. The distinction matches the construct: plot vs drawing. | Medium; visual tests required |
| Emit a complete draft scene per run; patch on the host. | reference model emits a full model on every run and builds value patches by id; drawings/trades are full snapshots. | High |
| Replace drawings wholesale. | reference model's value patch carries full drawing/trade snapshots. | High |
| Keep the engine port shape. | The existing port already has prepare/execute/session/handlers/capabilities; the `PreparedStudy` payload changes, but the methods remain. | High |
| Keep data in the host gateway. | reference model's `fetchSeries` and worker request/response; host cache/network ownership. | High |
| Put alerts/strategy on the run, not the scene. | Alerts are events; strategy is account state. Reference model keeps them on handlers/context. | High |
| Persist configuration only. | Scale/pane docs already separate persisted/runtime/derived state; output is recomputed. | High |
| Treat Compare as a normal study. | Old first-principles §10.4; generic gateway + placement + scale mode. | High; integration test pending |

## 9. Reference platform semantics: observed vs inferred

| Claim | Evidence | Status |
| --- | --- | --- |
| Pine `request.security` exposes `gaps` and `lookahead`. | Public Pine docs; T14 capability audit; PineTS implementation. | **Documented + source-verified in PineTS** |
| `gaps_off` fills missing values; `gaps_on` returns `na`. | Public docs; `security.ts` gap logic. | **Documented + source-verified** |
| `lookahead_off` aligns by close and avoids future leaks; `lookahead_on` can see beyond the current bar. | Public docs; `security.ts` `_lookahead`/index selection. | **Documented + source-verified in PineTS** |
| `request.security_lower_tf` returns per-primary-bar arrays. | Public docs; `security_lower_tf.ts` bucket loop. | **Documented + source-verified** |
| Native study results are data-space plots + non-series graphics, projected by the client. | T05 §15 captured client contract. | **Observed client contract** |
| The server computes native studies and does not send pixels. | T05 §15 inference from client contract. | **Inferred** |
| Exact server merge/lookahead internals. | Not available. | **Unknown** |
| Charting Library custom studies use the server study service. | T05 §15 says custom JS studies are client/host-executed. | **Observed/documented distinction** |
| Pine drawing limits (500 line/box/label, 100 polylines, 9 tables). | Public docs; T14 capability audit. | **Documented** |
| Study labels/tables are data-space; the client measures/places. | T05 §17 captured `study-pane-views`. | **Observed client contract** |

Public references used for the documented Pine behavior:

- <#reference-documentation>
- <#reference-documentation>
- <#reference-documentation>
- <#reference-documentation>
- <#reference-documentation>

We do not claim access to reference platform server internals. Where the document
needs server semantics, it marks the claim inferred or unknown.

## 10. Confidence and limitations

| Area | Confidence | Limitation |
| --- | --- | --- |
| reference model model structure | **High** | Read from source; no runtime execution. |
| reference model engine/session behavior | **High** | Static source reading; no live probe of reference model or PineTS. |
| PineTS rollback/backfill and adapter dedupe | **High** | Source-verified; no execution of a streaming fixture in this pass. |
| Atlas scale/pane integration | **Medium** | Scale/pane docs are canonical but implementation was not re-verified. |
| Pine adapter mapping | **Medium** | Mapping logic exists; the new marker-vs-label choice needs visual tests. |
| reference platform semantics | **Medium** | Public docs + captured client contract + REA of a minified client bundle; server internals unavailable. |
| Time-keyed model vs reference model's index alignment | **Medium** | Rationale is strong; migration and payload size are unmeasured. |
| Worker protocol | **High** | Mirrors reference model; no actual worker round-trip in this pass. |
| Persistence | **Medium** | Target design; current persistence/migration behavior not executed. |
| Profiles / calculation timeframe | **Low–Medium** | Modeled but not implemented or probed. |

Overall: **high confidence in the boundary and family coverage; medium
confidence in migration effort; low confidence in any external RSP/5DS
integration.**

## 11. Remaining gaps and risks

| Gap | Why it matters | Next probe / owner |
| --- | --- | --- |
| No runtime execution of reference model/PineTS/Atlas in this pass. | Source reading cannot prove painting or performance. | Build hand-built fixtures and a fake engine; run the acceptance matrix. |
| `plotshape`/`plotchar`/`plotarrow` mapped to markers, while reference model's Pine adapter uses labels. | Visual differences in bubbles, text, and hit testing. | Side-by-side visual fixtures; decide marker vs label per construct. |
| `show_last` connected-line segment and `offset` slot retiming. | Easy to be one bar off. | Golden fixtures against Pine behavior. |
| `bar_index` host stamping across prepends. | Drawing drift. | Prepend test with index and time drawings. |
| Profiles are modeled but not implemented in reference model. | Volume/VPVR migration risk. | One profile fixture end to end; scale contribution test. |
| Calculation-timeframe compute is modeled but not detailed. | A real engine may need it. | Prototype with a second-timeframe fixture; keep out of v1 if possible. |
| Native bespoke layers (reference model `pushData`) are excluded. | Atlas Volume may need a custom layer or a profile/columns output. | Decide Volume's representation before deleting the layer path. |
| Worker output size for large drawings/trades. | UI stalls. | Stress fixture; measure structured-clone cost; consider transport delta later. |
| RSP/5DS interface unknown. | Adapter may be blocked. | Obtain the external API; otherwise mark non-conformant. |
| Persistence migration policy. | Old documents exist. | Confirm reject-vs-export product decision; no silent migration. |
| The model uses `time` keys; some renderers may expect index arrays. | Performance and patch complexity. | Prototype the renderer adapter; measure a 50k-bar, 10-study scene. |
| Alert declaration `sourceKey` resolution before the first run. | Settings UI may need a condition list before output exists. | Shape snapshot or prepare-time declarations; test. |

## 12. Acceptance matrix

The matrix is the implementation gate. “Layer” is the cheapest test that can
prove the case; a visual check is required for paint.

### A — Model and validation

| ID | Case | Expected | Layer |
| --- | --- | --- | --- |
| A01 | Mixed output: 10 value plots, 2 candle series, 3 markers, 2 fills, 2 backgrounds, 2 hlines, 2 bands, line/box/label/polyline/linefill/table, bar color, trade, profile. | Validates; every output family counted by `inspectOutput()`. | Unit |
| A02 | Two candle series with different up/down colors. | Both validate; ids distinct; each contributes high/low. | Unit |
| A03 | Marker and label on the same bar. | Different families, ids, consumers; no inference. | Unit |
| A04 | Duplicate element id. | Reject with `duplicate-id`. | Unit |
| A05 | Duplicate series timestamp. | Reject with `duplicate-time`. | Unit |
| A06 | Candle with `high < close`. | Reject with `invalid-candle`; engine should omit with diagnostic. | Unit |
| A07 | `NaN`/`Infinity` value. | Reject; no zero coercion. | Unit |
| A08 | Fill anchor to a missing series. | Reject with `unresolved-anchor`. | Unit |
| A09 | Fill anchors on different panes. | Reject. | Unit |
| A10 | Table merge with an absorbed cell. | Valid; absorbed cell not painted. | Unit |
| A11 | Profile bins out of order / POC outside range. | Reject with `invalid-profile-anchor`. | Unit |
| A12 | Forbidden field (`inputs`, `token`, `paneId`, run sidecar, function). | Reject with `legacy-field`/`non-serializable`. | Unit |
| A13 | Bar-index drawing with `startIndex = 100`; negative valid index; fractional index. | Resolves to chart index 100 + x; fractional rejects with `invalid-bar-index`. | Unit |
| A14 | Over-limit drawings/trades or per-family drawing limit. | Reject with `limit-exceeded`; no truncation. | Unit |
| A15 | Two runs with identical source. | Same ids; same values. | Unit |
| A16 | Run sidecars: alert, warning, diagnostic, log. | Sidecars validate on `StudyRun`; `StudyOutput` stays pure. | Unit |
| A17 | Strategy state and rounded ledger. | Account state and round trips validate; no extra output schema. | Unit |
| A18 | Data trace request/response records. | Records symbol, timeframe, session, adjustments, alignment, result status. | Unit |
| A19 | Band with and without scale opt-in. | No scale contribution by default; `scaleContribution: "price"` contributes upper/lower. | Unit |

### B — Renderer, legend, data window, scale, pane

| ID | Case | Expected | Layer |
| --- | --- | --- | --- |
| B01 | Ten value plots. | Ten paths; ten legend entries; ten scale sources. | Visual |
| B02 | Two candle series. | Both paint; legend shows both closes; scale includes both high/low. | Visual |
| B03 | Marker vs label. | Marker glyph and label bubble paint independently; hit tests target the right family. | Visual |
| B04 | `display.pane: false`, `priceScale/legend/dataWindow: true`. | No pane paint; still legend/data/scale. | Visual |
| B05 | `null` value at the last bar. | Legend/data-window empty placeholder, not 0. | Visual |
| B06 | Candle data window. | Full OHLC row group. | Visual |
| B07 | Fill/background/hline. | Fill and background contribute no scale; hline contributes only with `axisLabel`. | Visual |
| B08 | Profile. | Bins paint; scale expands to bins. | Visual |
| B09 | Drawing/table. | Paint; no scale/legend; table merged layout. | Visual |
| B10 | Trade on a study-pane study. | Paints on price pane. | Visual |
| B11 | Value patch vs structural remount. | Values update in place; added series remounts; no flicker. | Integration |
| B12 | Drawing set replaced. | Old drawings disappear; no tombstone. | Integration |
| B13 | `barColors` layer. | Main candles recolor; candle series colors unchanged. | Visual |
| B14 | Band, default and scale-opt-in. | Default paints without scale; opt-in contributes upper/lower and can show an axis label. | Visual |

### C — Data resolution

| ID | Case | Expected | Layer |
| --- | --- | --- | --- |
| C01 | 1m chart, daily secondary, completed-only. | Last completed daily value; null before first close. | Unit/integration |
| C02 | Daily chart, 1m LTF array. | Per-primary-bar arrays; no future sub-bars. | Unit |
| C03 | Footprint request. | Typed levels; no OHLCV fallback. | Unit |
| C04 | Two studies request SPY/1D. | One load/in-flight promise. | Integration |
| C05 | Tail request. | Not served from snapshot cache. | Unit |
| C06 | Forming bar. | Never cached as closed. | Unit |
| C07 | Missing required secondary. | `pending`/`error`; no zero/close. | Integration |
| C08 | Request budget exceeded. | Diagnostic/error; no silent truncation. | Unit |
| C09 | Worker data request. | Round-trip; timeout handled. | Worker |
| C10 | Prefetch miss → lazy. | Same output. | Integration |

### D — Streaming and lifecycle

| ID | Case | Expected | Layer |
| --- | --- | --- | --- |
| D01 | Three ticks on forming bar. | One point per time; last value/color. | Integration |
| D02 | Drawing created then deleted on forming bar. | Final output has no drawing/tombstone. | Integration |
| D03 | Session starts in backfill. | No output until complete; then one full output. | Integration |
| D04 | Progressive engine during backfill. | `completeness: partial` then `complete`. | Integration |
| D05 | Prepend. | `startIndex` updates; time drawing stable; index drawing resolved/rejected. | Integration |
| D06 | Correction to bar K. | Replays K..last; no duplicates. | Integration |
| D07 | Viewport change. | Only viewport script re-runs; cause `viewport`. | Integration |
| D08 | Market switch. | Old scene blanked; old in-flight output dropped. | Integration |
| D09 | Replay. | No future bars; historical alerts suppressed. | Integration |
| D10 | Checkpoint restore. | Same output as full replay; strategy fills not duplicated. | Unit |

### E — Worker

| ID | Case | Expected | Layer |
| --- | --- | --- | --- |
| E01 | Prepare + execute in worker. | Prepared/output match in-process. | Worker |
| E02 | Serialization. | No functions/DOM/classes; `structuredClone` succeeds. | Unit |
| E03 | Stale generation. | Old output rejected. | Worker |
| E04 | Data request timeout. | Session reports error, does not hang. | Worker |
| E05 | `getContext` copy. | Mutation does not affect next output. | Worker |

### F — Persistence and versioning

| ID | Case | Expected | Layer |
| --- | --- | --- | --- |
| F01 | Reload. | Inputs/placement/styles restored; output recomputed. | Integration |
| F02 | Legacy OHLC/Compare document. | Rejected `schema-unsupported`. | Unit |
| F03 | Contract major mismatch. | Worker/session rejected. | Unit |
| F04 | Unknown style id. | Reported/ignored, not rebound by position. | Unit |
| F05 | Output in document. | Rejected/ignored; never used as authoritative. | Unit |

### G — Adapters

| ID | Case | Expected | Layer |
| --- | --- | --- | --- |
| G01 | Pine: 10 plots + 2 plotcandle + plotshape + label.new + table + strategy fill. | One valid output; all families. | Integration |
| G02 | Pine: `display`, `offset`, `show_last`, `barcolor`, `bgcolor`, `hline`. | Correct mapping. | Unit/visual |
| G03 | Pine: drawing rollback/dedupe. | No duplicates; full live set. | Integration |
| G04 | Pine: strategy/alerts. | Trades, account state, alert events. | Integration |
| G05 | Native. | Same output shape; bespoke layer excluded. | Unit |
| G06 | Hand-built fixture (no engine). | Valid output; every family; no engine/runtime fields. | Unit |
| G07 | reference-platform-style payload with screen coordinates. | Rejected. | Unit |
| G08 | Pine in-process vs worker. | Same output (ignore engine/timing). | Worker |

### H — Compare

| ID | Case | Expected | Layer |
| --- | --- | --- | --- |
| H01 | Compare same pane. | Normal value/candle output; no special path. | Integration |
| H02 | Compare new scale/new pane. | Placement only; output unchanged. | Integration |
| H03 | Same %. | Scale mode lease only; raw values unchanged. | Integration |
| H04 | Remove Compare. | Sources/scale/pane removed; no cache. | Integration |
| H05 | Compare document with cache. | Rejected. | Unit |

## 13. Verification report

### 13.1 Verdict

The document set passes the **structural** verification:

- every claimed reference model behavior cited above is supported by its source;
- every required family has a representation, consumer, and acceptance case;
- multiple plots, multiple candle series, markers, and drawings are distinct;
- worker, data, streaming, rollback, snapshots, and persistence are specified;
- the engine port methods are preserved; `PreparedStudy` payload changes are
  explicit;
- the return model is engine-independent and forbids engine/runtime fields.

It does **not** claim implementation verification. The following are unproven
until the acceptance matrix runs:

- pixels, hit testing, and performance;
- Pine visual parity for marker-vs-label choices;
- exact `show_last`/`offset` edge behavior;
- index-drawing rebasing across prepends;
- worker payload size on a realistic scene;
- profile rendering;
- any external RSP/5DS adapter.

Those gaps are tracked in §11.

### 13.2 Implementation status

As of 2026-10-26, Phases 1–3 are implemented and independently reviewed; the
Phase 2 P2 test-only gaps are closed. Phase 3 review is **PASS** with no
P0/P1/P2 findings:

| Cases | Status | Evidence |
| --- | --- | --- |
| C01, C02, C03 | Covered by the gateway/alignment tests and the PineTS LTF/footprint tests. | `study-data-gateway.test.ts`, `PineLowerTimeframe.test.ts`, `PineFootprints.test.ts` |
| C04, C05, C06, C08, C10 | Covered by gateway dedupe, tail-bypass, closed-boundary cache eligibility, revision, budget, timeout, cancellation, and prefetch-fallback tests. | `study-data-gateway.test.ts`, `script-data-broker.test.ts` |
| C07 | Gateway emits typed errors and error trace entries; the session bridge rejects invalid/stale output and records diagnostics. | `study-data-gateway.ts`, `study-model-session.test.ts` |
| C09 | Pine and the generic worker session round-trip secondary/LTF/footprint requests. | `PineWorkerEngine.test.ts`, `study-model-worker.test.ts` |
| A18 | Trace entries implement `DataRequestRecord` and are drainable from the chart. | `study-data-gateway.ts`, `chart-script-engine.test.ts` |

The full chart package currently passes typecheck and 739 tests; the PineTS
package passes typecheck and 62 tests. Compare now loads through the shared
gateway and evaluates as a normal native secondary-series study. Phase 4 (session bridge
and worker protocol) is independently **PASS** with no P0/P1/P2 findings.
Phase 5 (Pine adapter mapping) is independently **PASS** with no P0/P1/P2
findings. Phase 6 (native adapter, persistence, Compare relocation) is independently
**PASS** with no P0/P1/P2 findings. Phase 7 (TypeScript integration) is in
progress: host-stamped StudyOutput publication and model-source painting are
implemented; legacy legend/scale/data-window consumers and legacy result-field
deletion remain.
