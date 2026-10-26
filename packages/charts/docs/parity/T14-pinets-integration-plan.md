# T14E — PineTS integration plan (separate package)

**Status:** package implemented; in-process/worker engines, core output
mapping, secondary-data round-trip, context snapshots, and 13 native/Pine
overlap parity cases pass. Native studies remain native and are not ported en
masse.  
**Date:** 2026-10-25  
**Target package:** `packages/charts-pinets` (working name)  
**License boundary:** the addon is AGPL-3.0-only because it depends on
`pinets`; the chart core must not import `pinets`, directly or transitively.

## 0. What is already implemented

- `packages/charts-pinets` exists as a separate AGPL-3.0 package.
- `PineEngine` resolves `ScriptReference` source, prepares inputs/props/meta,
  runs PineTS in-process, and maps plots, candles/OHLC, fills, bands, levels,
  backgrounds, barcolors, markers, chars, labels, lines, boxes, tables,
  alerts, and trades into `ScriptModel`/`StudyResult`.
- `PineWorkerEngine` + worker protocol execute PineTS in a host-supplied
  worker, including `fetchSeries` round-trips and context snapshots.
- A chart integration test registers the addon and renders Pine outputs
  through the normal Atlas study renderer.
- Native-vs-Pine parity passes for SMA, EMA, WMA, VWMA, HMA, OBV, Stochastic,
  RSI, ATR, ROC, CCI, Williams %R, MACD, and Bollinger Bands (13 parity tests).

Native studies are first-class and are not required to have Pine equivalents.
Pine is for custom/imported scripts; parity is enforced only for the overlap
we explicitly support. Remaining: financial request families (parked), source entitlement policy, and
a packaged browser worker build. Source library imports, force-overlay routing,
output fidelity, tooltips, footprints, and worker transport are implemented.

## 1. Goal

Run native Pine Script v5/v6 on an Atlas chart through the public
`ScriptingEngine` port, without putting PineTS or AGPL code in the chart core.

```text
Atlas chart core
  └── ScriptingEngine port
        ├── native engine (built-in studies, current path)
        └── @terminal/charts-pinets
              ├── PineEngine        (in-process)
              └── PineWorkerEngine  (Web Worker)
                    └── pinets
```

The chart must continue to work without the addon installed. The addon is a
separate package, separate peer dependency, and separate license obligation.

## 2. What PineTS provides

Use PineTS for:

- native Pine v5/v6 parsing/transpilation
- series and TA semantics
- `request.security` secondary data (through a host provider)
- plots, labels, lines, boxes, tables, backgrounds, fills, alerts
- strategy broker emulation (optional; chart trade rendering is separate)
- live streaming and pagination

Do not make PineTS responsible for:

- the chart's primary data source
- chart rendering
- chart study records/panes/legend
- source authorization/entitlement
- workspace persistence

## 3. Package shape

```text
packages/charts-pinets/
  package.json
  src/
    index.ts
    PineEngine.ts
    PineWorkerEngine.ts
    PineSourceLibrary.ts
    pine/
      colors.ts
      ids.ts
      normalize.ts
      scene.ts
      utils.ts
    worker/
      entry.ts
      index.ts
      protocol.ts
      worker.ts
  tests/
```

`@terminal/charts` is a workspace/peer dependency; `pinets` is a peer and
runtime dependency of the addon. The addon may be published separately.

## 4. Engine contract

### 4.1 Prepare

`prepare(reference, instanceId)`:

1. Resolve `reference.scriptId` through the host's `SourceResolver`.
2. Cache by `{scriptId, revision}`; source resolution is outside market data.
3. Build a PineTS `Indicator` (or equivalent source artifact).
4. Extract:
   - input schema
   - declaration props
   - title/short title/overlay/precision
   - static viewport dependence
5. Return a `PreparedScript` with:
   - `reference`
   - neutral inputs/props/meta
   - opaque token containing source/libraries and a revision
   - a **provisional** `study` schema

Pine output declarations are not reliably discoverable before the first run.
The engine must therefore be allowed to refine the study schema from the first
`ScriptModel`.

### 4.2 Execute

`execute(request, handlers)`:

1. Convert chart `Bar[]` to PineTS klines using the chart's symbol/session
   metadata.
2. Build a virtual PineTS provider:
   - primary chart symbol/timeframe → in-memory chart bars
   - any other symbol/timeframe → `request.fetchSeries`
   - symbol metadata → host `symbolInfo`
3. Run PineTS over the bars.
4. Map the PineTS context to `ScriptModel`:
   - `study` schema
   - `StudyResult` plots/fills/drawings
   - inputs/values
   - warnings/alerts
   - optional trades
5. Return a static/live session matching the core port.

No `fetch` inside the indicator. All secondary data goes through the host
gateway.

## 5. Mapping PineTS to Atlas

### 5.1 Inputs

Map PineTS `input.*` metadata to Atlas `InputSchema`:

| PineTS | Atlas |
|---|---|
| number/int/float | `int`/`float` |
| bool | `bool` |
| string/select | `string` |
| source | `source` |
| symbol | `symbol` |
| timeframe | `timeframe` |
| color | `color` |
| price | `price` |
| session | `session` |
| text area | `text_area` |

The chart-side `StudyInputSchema` needs a lossless mapping for the settings UI.
If a Pine type has no native counterpart, add it rather than coercing.

### 5.2 Outputs

Map PineTS context plots to `ScriptModel.study` and `StudyResult`:

- line/step/area/columns/histogram/OHLC/candle → plot schema + series
- marker/chars → marker plot result
- bgcolor/barcolor → structural plot or source-candle color result
- hline/band/fill → levels/bands/fills
- labels/lines/boxes/tables → drawings
- alert events → engine alerts

Stable IDs:

- use the PineTS plot key/callsite identity, normalized through a stable
  instance-scoped id map
- never use array order alone
- plot IDs must survive re-runs and worker round-trips

The mapping must preserve:

- NULL/`na` holes
- per-bar colors
- offsets
- pane/scale metadata
- output order/z-order
- tables and drawing updates

### 5.3 Context snapshots

Map PineTS context to `EngineContextSnapshot`:

- phase/bar index
- plot points
- source-visible variables
- strategy state/trades (optional)
- warnings

Snapshots are copies; never expose PineTS live objects.

## 6. Core changes required

### 6.1 Dynamic engine schema

PineTS discovers plots/outputs during execution. This is now implemented in
core; `PreparedScript.study` is provisional and `ScriptModel.study` refines it.

Required behavior:

- `ScriptModel.study` is authoritative for the engine-backed instance after the
  first model.
- `IndicatorRegistry`/chart can replace a script definition when the model
  supplies a refined schema.
- Prepare may return a provisional schema with meta + empty/partial plots.
- Chart layout/legend/scale updates after the first model and remains stable.
- Worker models carry the same schema.

This is required for PineTS. It is also useful for future script engines.

### 6.2 Script source resolution

The chart must not store source. Define a host/engine `SourceResolver`:

```ts
interface PineSourceResolver {
  resolve(ref: ScriptReference): Promise<{
    source: string;
    revision: string;
    libraries?: Record<string, string>;
  }>;
}
```

- cache in the addon
- authorization/entitlement stays in the host
- missing/invalid source → per-indicator error
- revision changes invalidate prepared tokens

### 6.3 Secondary data broker

The current chart `fetchSeries` calls `ChartFeed.loadBars` directly. PineTS
needs repeated `request.security` calls.

Implement a chart-owned broker:

- canonical request key
- cache and in-flight dedupe
- reference counting
- cancellation
- alignment policy (as-of/exact/completed)
- subscription/update hooks
- provider capability checks

The addon only sees the gateway; it does not own the cache.

### 6.4 Worker transport

Worker implementation mirrors the in-process engine:

- prepared token/source metadata
- bars snapshot or tail
- `fetchSeries` request/response round-trip
- model/alerts/warnings/error/done messages
- `getContext` snapshots
- `stop`/`update`/`setVisibleRange`/`notifyBars`
- coalesced runs and stale-request rejection

The worker owns PineTS; the main thread owns chart data/source resolution.

### 6.5 Catalog/capabilities

The unified catalog must expose:

- engine language
- native or script kind
- source availability
- engine capabilities
- input/props schema after preparation
- supported symbol/timeframe restrictions

The addon reports `streaming: true`, `visibleRange: true`, `inputs: true`,
`props: true` only if the actual PineTS build supports them.

### 6.6 Trade/alerts

PineTS strategies can emit fills. The addon supports indicator alerts and
strategy fills on the main price pane (entry/exit markers with PnL labels).
Strategy settings/props remain a separate surface; unsupported surfaces must be
reported honestly rather than exposed.

## 7. Parity requirement

“Pine and native must produce the same result” is a testable claim only for a
defined overlap and semantics. It does not require porting native indicators to
Pine. For each supported overlap case:

1. Use the native implementation as the reference.
2. Use a Pine equivalent with the same inputs.
3. Compare `StudyResult` values with explicit tolerances and alignment.
4. Compare warm-up/null/edge behavior.
5. Compare in-process and worker outputs.
6. Compare re-run/append behavior.

Native-only indicators use the native engine directly. PineTS is intentionally
not a full reference platform clone; do not claim parity for unsupported
request.*/strategy/drawing features.

## 7.1 Implemented parity matrix

Native studies are the primary implementation. This matrix verifies the Pine
overlap; it is not a plan to reimplement the native catalog in Pine.

| Native study | Pine equivalent | Status |
|---|---|---|
| SMA | `ta.sma` | pass |
| EMA | `ta.ema` | pass |
| WMA | `ta.wma` | pass |
| VWMA | `ta.vwma` | pass |
| HMA | `ta.hma` | pass |
| OBV | `ta.obv` | pass |
| Stochastic | `ta.stoch` + `ta.sma` | pass |
| RSI | `ta.rsi` | pass |
| ATR | `ta.atr` | pass |
| ROC | `ta.roc` | pass |
| CCI | `ta.cci` | pass |
| Williams %R | `ta.wpr` | pass |
| MACD | `ta.macd` (3 plots) | pass |
| Bollinger Bands | `ta.sma` + `ta.stdev` | pass |

Other native studies (profiles, sessions, pivots, proprietary composites)
remain native-only. A Pine script that cannot be represented faithfully must
fail visibly or report an unsupported capability; it must not fabricate
native parity.

## 7.2 Current core support status

- Dynamic script schemas: implemented.
- Script references/props persistence: implemented.
- Hide/show suspension: implemented.
- Backfill completion: implemented.
- Secondary fetch gateway/broker cache: implemented; PineTS owns timeframe alignment.
- Context snapshots and engine alerts: implemented.
- Unified evaluation coordinator: implemented.
- Catalog capabilities: exposed; filtering remains host work.

## 8. Implementation phases

### Phase 0 — package boundary

- create `packages/charts-pinets`
- license/peer dependencies
- no imports from chart core into addon internals
- engine skeleton

### Phase 1 — source + prepare

- source resolver
- input/props/metadata mapping
- provisional study schema
- prepare tests

### Phase 2 — simple in-process execution

- virtual provider from chart bars
- `PineTS.run`
- line/area/histogram/candle mapping
- `ScriptModel` → `StudyEvaluation`
- chart integration tests

### Phase 3 — secondary data + full output mapping

- `fetchSeries` broker
- request.security
- fills/drawings/tables/barcolors
- warnings/alerts
- dynamic schema refinement

### Phase 4 — worker

- protocol
- worker entry
- prepared/data/model transport
- fetchSeries round-trip
- cancellation/coalescing
- worker parity tests

### Phase 5 — parity and hardening

- corpus
- tolerances
- performance/memory
- error paths
- source/version tests
- browser smoke

## 8.0 Edge-case audit

See `T14-indicator-edge-cases.md` for the non-scale follow-up matrix and
`T14-indicator-data-feed.md` for the host feed contract.

## 8.1 Meridian registration UI

The shared Meridian demo accepts an optional host `scripting` adapter. The
Pine-enabled demo lives in `packages/charts-demo` and supplies:

- a `PineSourceLibrary` backed by the demo's local source store
- a fresh `PineEngine` per chart cell
- a small editor modal reached from **Indicators → Register Pine script…**

The editor calls `chart.addScriptStudy({ reference })`; the workspace persists
only the reference/inputs/props. The source library persists source text under
its own UI/demo storage key, never in the chart/workspace document. The
`@terminal/charts` package remains engine-free; only `@terminal/charts-demo`
bundles PineTS. Build and serve it with
`pnpm --filter @terminal/charts-demo demo:build` and open
`packages/charts-demo/dist/atlas-chart.html`.

## 8.2 Non-goal: no wholesale Pine port

There is no requirement to translate the native catalog into Pine. New native
indicators are registered natively. Pine remains the separate custom-script
surface. This keeps native behavior authoritative and avoids semantic drift.

## 9. Acceptance gates

- core tests remain green without the addon installed
- addon can be omitted from the chart app
- `chart.registerScriptEngine(new PineEngine(...))` works
- `chart.addScriptStudy({ reference, inputs })` renders
- request.security reaches `fetchSeries`, not the network inside the script
- in-process and worker produce the same model
- source is resolved by reference and never persisted
- unsupported Pine features fail visibly, not silently
- AGPL boundary is documented and enforced by package boundaries/tests
