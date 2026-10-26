# T14D — Scripting engine and workspace registry

**Status:** port + workspace registry + chart script host + schema split implemented  
**PineTS addon:** separate `packages/charts-pinets` package (AGPL-3.0-only)
**Date:** 2026-10-25  
**Code:**
`packages/charts/src/core/script-engine.ts`,
`packages/charts/src/core/indicator-registry.ts`,
`packages/charts/src/core/study-types.ts`  
**Tests:** `tests/unit/script-engine.test.ts`,
`tests/unit/indicator-registry.test.ts`,
`tests/unit/chart-indicator-registry.test.ts`,
`tests/unit/chart-script-engine.test.ts`,
`tests/unit/script-data-broker.test.ts`; separate package tests in
`packages/charts-pinets/tests`

## 1. Architecture

```text
Process-wide
  native indicator descriptors       StudyRegistry (built-in native definitions)
  scripting engines                  language -> ScriptingEngine

Per chart / workspace
  IndicatorRegistry                  id -> native | script record
```

Native indicators are **not** forced through `ScriptingEngine`. They are native
records with a descriptor and instance. Script indicators (Pine and future
languages) are records with a `ScriptReference`, prepared artifact, and session.

Both record kinds share:

- one per-chart registry
- one instance/lifecycle path
- one study/render schema
- one catalog surface

The chart's `studyInstances` view is now derived from the per-chart
`IndicatorRegistry`.

## 2. Native descriptors

`StudyRegistry` is the process-wide native descriptor registry. Charts no longer
clone it or maintain a second local definition registry. The chart-level
`registerStudyDefinition`/`registerJavaScriptStudy` prototype paths and the
full-series JavaScript runtime were removed.

## 3. Script references

Source is not stored in the workspace document and prepared tokens are not
persisted. A script is referenced by:

```ts
interface ScriptReference {
  engine: ScriptLanguage;
  scriptId: string;
  revision?: string;
}
```

The engine resolves the reference during `prepare`, outside computation. It may
fetch source from a host library, database, URL, or local store. Market data is
still only supplied by the chart through the execution request/`fetchSeries`
gateway.

## 4. Port

The port mirrors the reference model `ScriptingEngine` surface:

- `prepare(reference, instanceId)`
- `execute(request, handlers)`
- capabilities: `streaming`, `visibleRange`, `inputs`, `props`
- prepared inputs/props/meta/token
- bars, live bars, market metadata, visible range, mode, history state
- model/alert/warning/error/done handlers
- session `stop`, `update`, `setVisibleRange`, `notifyBars`, `getContext`
- `ScriptModel`/`StudyResult` and read-only context snapshots

The port is independent of PineTS, QuickJS, or any external runtime.

## 5. Schema/evaluation split

Renderer metadata is now `StudySchema`. Only native studies extend it with
`calculate`:

```ts
interface StudySchema { id, name, inputs, plots, pane, scale, warmup, ... }
interface StudyDefinition extends StudySchema { tailLookback?; calculate(...) }
```

`StudyEvaluation.definition` is a `StudySchema`. Engine-backed evaluations use
the prepared schema directly; there is no throwing `calculate` stub and no
synthetic `StudyDefinition` for script studies.

## 6. What is implemented

- `ScriptingEngine` port/types and host bridge.
- `ScriptReference` and script-ID preparation.
- `IndicatorRegistry` with native/script records.
- Chart native records backed by the registry; `studyInstances` derives from it.
- Process-wide native descriptor registry as the only native definition source.
- Chart script host:
  - `registerScriptEngine()` / `scriptEngines` option
  - `addScriptStudy({ reference, inputs, config })`
  - prepare → script record → execution session
  - `ScriptModel` → `StudyEvaluation` through the existing renderer
  - engine-backed definition lookup for pane/layout/settings
  - bar append/replace notification
  - input updates, visible range, removal, and destroy cleanup
  - `fetchSeries` gateway backed by `ChartFeed.loadBars`
- Unified `getStudyCatalog()` with native/script `kind` and `engine` fields.
- `IndicatorEvaluationCoordinator` for native/script evaluation merge.
- Per-chart `ScriptDataBroker` for secondary-series cache/dedupe; tail requests
  refresh on primary ticks, matching reference model's cache-tail model.
- Script references persisted with the study instance (`StudyInstance.script`)
  and restored through the chart document.
- Removal of the prototype full-series JavaScript study path and the
  `NativeStudyScriptEngine` adapter.
- Removal of the synthetic throwing `calculate` stub for script studies.
- Separate PineTS addon: in-process `PineEngine`, `PineWorkerEngine`, worker
  protocol, source library/resolver, context snapshots, alerts, and output
  mapping for plots, fills, bands, levels, markers, labels, lines, boxes, and
  tables.
- Persistent Pine sessions: `PineEngine` uses PineTS `stream()` with a
  provider that serves the chart's current bars as a deduped tail; the worker
  holds the same session and receives tail-only bar messages. History backfill,
  viewport restarts, and input restarts follow the reference model model.
- Script hide/show suspension and `complete` backfill notification.
- Pine strategy fills render as main-pane entry/exit markers with pixel
  headroom; `ScriptModel.trades` flows through `StudyEvaluation.trades`.
- Meridian script-registration UI in the single `@terminal/charts-demo` package.
- Workspace persistence for script references and declaration props.
- Pine autoscale contribution rules: relative markers excluded, absolute-price
  markers included, display-surface gating, histogram baselines, and visible
  study drawings.
- Pine-to-Atlas interface fixtures under
  `packages/charts-pinets/tests/interface/`: real `.pine` scripts are executed
  through `PineEngine`, normalized to the chart-facing `ScriptModel`, and
  checked with snapshots covering inputs, plot schemas/results, candle colors,
  levels, markers, labels, boxes, tables/merges, and drawings.
- Declaration identity mapping: overlay and pane placement come from the
  source declaration rather than runtime defaults, and blank short titles fall
  back to the full title.

## 7. Pending

- PineTS output fidelity for unsupported constructs (remaining drawing/style
  edge cases); 13 overlap cases pass, and native studies are deliberately not
  ported to Pine.
- Financial transport is parked as a later feature. PineTS hardcodes
  `request.financial`/dividends/splits/earnings/economic/currency/quandl/seed
  as unsupported and exposes no provider hook; a `resolveSymbol` field alone
  cannot activate them. Worker footprint transport is implemented.
- Source authorization/entitlement policy beyond the host resolver/source
  library seam.
- Pine worker CSP/hosted-worker deployment policy; the demo uses a Blob URL
  built from the inlined worker bundle.
- Input groups/tooltip presentation is deferred UI work; the engine schema
  carries the metadata where available.


## 8. Budget note

The Meridian demo now includes the Pine addon and is a separate package
(`@terminal/charts-demo`): 2412.1 KiB, budget 2600 KiB (includes the
native-study and Pine worker bundles). The chart core has no demo dependency
and remains independent of PineTS.

## 9. Workspace state

The workspace document stores the instance id, engine, script reference,
inputs/props, and placement. It never stores source code, prepared tokens, or
market data. Script-reference export/import is implemented through
`StudyInstance.script`; native study instances persist as before.
