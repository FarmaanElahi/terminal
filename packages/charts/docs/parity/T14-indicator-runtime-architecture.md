# T14A — Indicator runtime architecture

> **Output-model notice:** The requirement/resolution/lifecycle model in this
> document remains useful. Its output section predates the canonical
> channel/product contract. For the current output model, use
> [`docs/features/indicator/00-first-principles.md`](../../../../docs/features/indicator/00-first-principles.md).
> In particular, optional per-plot OHLC arrays, renderer shape inference, and
> chart-side Compare injection are not valid targets.

**Status:** proposed, implementation frozen pending review  
**Date:** 2026-10-25  
**Scope:** user-authored indicators, native study data access, secondary
symbols/timeframes, execution, worker transport, chart integration, persistence,
and failure behavior.  
**Non-goals for this design:** editor UI, PineTS, remote compute, exact
label/table visual parity.

This document supersedes the “keep extending the full-series JavaScript body”
decision in `T14-indicator-runtime.md`. The current `registerJavaScriptStudy`
source path is a prototype, not the target architecture.

The language/runtime boundary is specified in
[`T14-script-engine-port.md`](./T14-script-engine-port.md).

---

## 1. Failure modes this design must prevent

- A custom indicator fetching data itself, directly or indirectly.
- Different studies independently fetching and aligning the same SPY/NVDA data.
- Look-ahead bias from a higher-timeframe series.
- A study silently computing against incomplete data.
- A full-history replay on every live bar.
- A worker owning subscriptions or cache state that the chart cannot reason
  about.
- Requirements changing without a defined re-plan/reload path.
- A custom-script API that cannot be used by native studies.
- A chart left half-integrated: layout/catalog work but computation is waiting on
  data with no status.
- Source reload losing the definition while the persisted study instance remains.

---

## 2. Invariants

1. **The host owns data.**
   The script/runtime declares requirements. The data broker loads, caches,
   aligns, retries, and cancels. No indicator code performs I/O.

2. **The primary chart series is the timeline.**
   Secondary series are projected onto the primary bars with explicit,
   testable alignment rules.

3. **No look-ahead.**
   A higher-timeframe or secondary value may only use information available at
   the point of the primary bar being computed.

4. **Computation is deterministic.**
   Same primary bars, inputs, resolved data, and script version produce the same
   outputs. No ambient clock, random source, network, or mutable host state in
   compute.

5. **Per-bar computation is the custom-script contract.**
   Historical load computes each bar once; a live append computes the new bar;
   a correction recomputes from the dirty bar. The runtime may replay from a
   saved state snapshot when that is semantically safe.

6. **Data access is shared, not script-only.**
   Native studies and scripts consume the same requirement/resolved-series
   contract. A capability must not exist only for JavaScript.

7. **Outputs are declarative.**
   Indicators return plots/fills/markers/levels/bands/drawings. They never
   mutate the chart, feed, study instances, or another study.

8. **Requirements are declarative and canonical.**
   They can be generated dynamically from inputs/context, but the runtime owns
   the resulting request graph and its lifetime.

9. **Failures are isolated and visible.**
   Missing data, provider errors, compile errors, and script errors produce a
   per-study status. They do not block the main series or unrelated studies.

10. **No hidden fallback paths.**
    A requirement is either resolved or has an explicit pending/error/`na`
    policy. There is no “try the main thread with full history” fallback for a
    contract that says otherwise.

---

## 3. Terms

- **Primary series:** the chart’s current symbol/timeframe bars.
- **Study definition:** metadata + inputs + computation; native or script.
- **Script:** user-authored source executed in a restricted per-bar runtime.
- **Requirement:** a declaration for data needed by one study instance.
- **Canonical request:** normalized, deduplicated provider-level request derived
  from one or more requirements.
- **Resolved reference (`ref`):** host-provided, read-only series aligned to the
  primary timeline, addressed by a requirement key.
- **Plan:** the immutable result of resolving a study’s requirements for a
  particular definition version, inputs, primary symbol/timeframe, and range.
- **Runtime state:** per-instance script state, output cursor, and last
  checkpoint.
- **Broker:** chart-owned data service that owns requests, cache, subscriptions,
  alignment, and cancellation.

---

## 4. Execution model

Every study instance follows the same phases:

```text
configure -> plan -> resolve -> prepare -> compute -> publish
                   ^                         |
                   +------ replan -----------+
```

### 4.1 Configure

- definition/script identity and version
- input defaults and validation
- output schema
- primary symbol, timeframe, session
- source availability status

### 4.2 Plan

The study produces zero or more requirements from a pure function of inputs and
a read-only setup context:

```ts
resolveRequirements(inputs, context): Requirement[]
```

The setup context contains:

- primary symbol metadata
- primary timeframe
- session/calendar metadata
- feed timeframe capabilities
- chart-visible range (for range planning, not values)
- inputs

It intentionally does **not** contain secondary data values. Otherwise
requirements could depend on data that has not been resolved yet.

Planned v1 behavior: plan at study creation and whenever inputs,
symbol, timeframe, or the study’s data-provider capabilities change.

Bar-dependent requirement changes are not part of v1. If they are added later,
they run in a separate pre-compute phase; `compute` must never trigger a fetch.
The requirement format does not need to change for that future extension.

### 4.3 Resolve

The chart-owned broker:

- normalizes requirements
- validates symbols/timeframes/fields against provider capabilities
- deduplicates canonical requests across all studies
- calculates the primary/foreign history window, including warmup
- loads or subscribes
- returns aligned, read-only refs and per-ref status

The broker may be asynchronous. Computation waits for the plan to be ready, or
receives an explicit `na`/error status according to the requirement’s missing
policy.

### 4.4 Prepare

- compile the script/definition version
- create/reset runtime state
- attach refs
- validate output shape
- determine whether a previous checkpoint can be reused

### 4.5 Compute

For scripts, `compute(bar)` runs once per primary bar in order:

```ts
compute(bar, refs, state): IndicatorOutputs
```

`bar` contains only the current primary bar plus host helpers. The script does
not receive the full primary `bars` array and does not receive raw foreign
history arrays.

For native studies, the existing full-series `calculate(context, inputs)` path
remains valid. Native studies that need secondary data use the same
requirements and refs through a resolved `StudyContext`; they do not fetch.

### 4.6 Publish

Outputs are normalized into the existing `StudyResult`/render-item pipeline.
No paint or hit-test path changes are required by this architecture.

---

## 5. Requirement contract

```ts
export type SeriesField = "open" | "high" | "low" | "close" | "volume";

export interface SeriesRequirement {
  /** Stable handle for compute: refs[key]. Must be unique per study. */
  key: string;

  /** "chart" means the primary series. */
  symbol: string;

  /** "chart" means the primary timeframe. */
  timeframe: Timeframe | "chart";

  fields: readonly SeriesField[];

  /** Bars of history needed before the first computed primary bar. */
  lookback: number;

  /**
   * How a foreign or higher-timeframe value is selected for a primary bar.
   * Defaults are review items; they must be explicit in the plan.
   */
  alignment: {
    mode: "asof" | "exact";
    completedOnly: boolean;
    allowPartial: boolean;
    time: "open" | "close";
    gap: "none" | "forward";
  };

  /** What happens when the provider cannot supply a value. */
  missing: "strict" | "na" | "hold";

  /** Adjustments are provider capabilities, not script capabilities. */
  adjustments?: "raw" | "split" | "dividend";

  /** Optional symbol-level session override; normally provider metadata. */
  session?: "regular" | "extended";
}
```

Requirement rules:

- `refs[key]` is the only way a script reads another series.
- Duplicate keys with different requirement content are a plan error.
- `timeframe` must be supported by the feed/provider; there is no hard-coded
  interval list in the study runtime.
- `lookback` is warmup/history demand, not a request for an arbitrary array.
- The broker may return more history than requested; the runtime exposes only
  the contract’s current/history window.
- The same requirement shape can be used by native studies.
- A requirement is data-only; it cannot request callbacks, queries, or code.

### 5.1 Resolved reference shape

```ts
interface SeriesRef {
  key: string;
  status: "ready" | "pending" | "error" | "partial";
  symbol: string;
  timeframe: string;
  /** Current aligned values, if available. */
  value: Partial<Record<SeriesField, number | null>>;
  /** Host-managed history access for TA helpers and lookback. */
  history(field: SeriesField, offset: number): number | null;
}
```

The exact read surface is an open decision because it determines what TA
helpers can do without exposing raw arrays. The invariant is that it is
read-only, host-backed, and aligned to the primary timeline.

---

## 6. Data broker

### 6.1 Ownership

One `StudyDataBroker` per chart instance. It is constructed with:

- the primary chart data snapshot
- a secondary data provider (initially the chart feed, later adapters)
- symbol/session/timeframe capabilities
- cache/queue/limits

It has no global mutable study registry and no knowledge of rendering.

### 6.2 Provider contract

The provider boundary must support more than the current primary `ChartFeed` use
case:

```ts
interface StudyDataProvider {
  resolveSymbol(symbol: string, signal?: AbortSignal): Promise<ResolvedSymbolInfo>;
  loadBars(request: BarRequest): Promise<BarPage>;
  subscribeBars?(request: BarSubscription): () => void;
  timeframeConfigForSymbol?(symbol: string): FeedTimeframeConfigInput | undefined;
  cancelBars?(requestId: number): void;
}
```

An adapter can wrap the existing `ChartFeed`. A future multi-venue or
server-side provider implements the same contract. The chart’s primary feed
remains the primary source; the broker does not re-fetch the primary series on
every study evaluation.

### 6.3 Canonical requests and sharing

Normalize each requirement to a canonical request key containing:

- provider/source id
- normalized symbol
- canonical timeframe
- fields
- adjustments/session
- alignment-relevant metadata

Two studies asking for SPY/1D/close share one load and one subscription. The
broker maintains reference counts and releases data when no study needs it.

### 6.4 Cache layers

1. Raw loaded pages, keyed by provider/symbol/timeframe/range.
2. Canonical aligned series, keyed by request + primary timeline.
3. Per-plan refs, keyed by requirement and primary range.
4. Per-study runtime state/checkpoints, separate from data cache.

Invalidate on:

- symbol/timeframe change
- provider reset
- corporate-action/adjustment change
- primary reset/replay
- requirement/plan change
- explicit feed `onResetCacheNeeded`

### 6.5 Range and history

The broker loads enough data to cover:

- the primary bars being computed
- the study’s warmup
- the maximum requirement `lookback`
- an update margin so appends do not immediately starve the tail
- one extra foreign bar where `completedOnly` needs the prior close

For higher timeframes, the broker must account for the primary bar being inside
a foreign bar. For lower timeframes, it must account for aggregation and the
current partial bucket.

### 6.6 Subscriptions and updates

- Primary append/replace is delivered by the chart.
- Secondary subscriptions update the broker’s raw/aligned cache.
- A secondary update marks the affected primary alignment slots dirty.
- The runtime evaluates only the dirty primary tail.
- If a required secondary value is pending, the study status is `pending` or
  the requirement’s missing policy is applied; compute does not fetch.
- Duplicate provider updates are coalesced per primary bar.
- Unused subscriptions are cancelled.

### 6.7 Backpressure and cancellation

- Per-chart request concurrency limit.
- Per-plan cancellation on input/symbol/timeframe change or study removal.
- Abort signals flow to the provider.
- Stale plan responses are discarded by generation id.
- A slow provider must not block the primary chart series or paint.

---

## 7. Alignment semantics

Alignment is part of the public behavior of indicators; it must be specified and
tested, not inferred.

### 7.1 Default policy

Recommended conservative default:

- primary timeline is authoritative
- `mode: "asof"`
- `completedOnly: true`
- `allowPartial: false`
- `gap: "none"`
- no forward fill across session boundaries
- a foreign bar is available only if its close is at or before the primary
  evaluation time

The exact `time: "open" | "close"` choice needs review; it must be explicit for
same-timeframe, higher-timeframe, and lower-timeframe cases.

### 7.2 Higher timeframes

Examples: primary 1m, reference 1D.

- default: last completed daily bar
- current daily bar is not used unless `allowPartial` is true
- partial/current values are marked `partial`
- session/holiday calendars come from the referenced symbol
- a daily bar that starts during the primary session is not considered complete
  until its close time

### 7.3 Lower timeframes

Examples: primary 1D, reference 1m.

- aggregate within the primary bucket by explicit field rules
- define open/high/low/close/volume aggregation
- current partial bucket policy is explicit
- no future sub-bars
- volume/price adjustments follow the referenced symbol

### 7.4 Equal timeframes

- `exact`: timestamp must match
- `asof`: last completed bar at/before the primary evaluation time
- no assumption that timestamps are aligned across symbols/sessions

### 7.5 Gaps, sessions, and timezones

- timestamps are UTC epoch milliseconds
- display/session timezones never determine alignment
- exchange session calendars determine valid foreign bars
- missing bars remain null unless `gap: "forward"` is requested
- forward fill never crosses a session boundary unless explicitly requested
- early closes/holidays are required tests

### 7.6 Warmup and missing data

- values before enough history are `null`, not silently zero
- `strict` requirement: study status is pending/error until complete
- `na`: compute receives null for the unavailable field
- `hold`: last valid value, only within the allowed gap policy
- the runtime records which refs were incomplete for the evaluation

---

## 8. Script runtime contract

### 8.1 Source model

The target source is a restricted indicator script, not an arbitrary JavaScript
module:

```js
globalThis.indicator = {
  name: "SPY/NVDA spread",
  inputs: { ... },
  outputs: { ... },
  requiredHistory: ({ inputs }) => ...,
  resolve: (inputs) => [
    { key: "spy", symbol: "SPY", timeframe: "chart", fields: ["close"], lookback: 200 },
    { key: "nvda", symbol: "NVDA", timeframe: "chart", fields: ["close"] },
  ],
  compute: (bar, refs, state) => ({
    plots: {
      spread: { value: refs.nvda.value.close - refs.spy.value.close },
    },
  }),
};
```

Exact syntax and metadata ownership are review items. The capability boundary is
not:

- no `fetch`, XHR, WebSocket, storage, DOM, timers, or host message APIs
- no direct chart/study/feed mutation
- no full primary `bars` array
- no raw foreign history array
- no async work inside `compute`
- state only through the runtime-provided state object
- outputs only through the declared output/drawing commands

### 8.2 Per-bar lifecycle

- initial historical load: compute every eligible bar in order
- primary append: compute the new bar
- primary replace: recompute from the dirty bar; use a checkpoint if safe
- input change: reset state and replay
- primary symbol/timeframe change: reset state and replan
- secondary update: recompute affected primary tail
- worker restart: resume from a checkpoint or replay from the last safe point

### 8.3 State and checkpoints

State must be:

- per study instance
- deterministic
- serializable or reconstructible for worker restart/replay
- invalidated by definition/source version or input changes
- independent from the data cache

A study that cannot checkpoint may be replayed; the runtime must decide and
record which path is valid. A script must not rely on module-global state that
the runtime cannot snapshot.

### 8.4 Native studies

Native full-series calculators remain supported. They receive resolved refs in
`StudyContext` when they declare requirements and continue to use their existing
`calculate` contract. `tailLookback` remains the native incremental optimization.
The shared output/requirement contracts are what make the capability common,
not a forced migration of every native calculator to `compute(bar)`.

---

## 9. Worker architecture

The worker is an execution boundary, not a data source.

### 9.1 Ownership split

**Main thread**

- primary series and paint
- data broker, provider subscriptions, cache
- plan generations, cancellation, stale response rejection
- study status and catalog

**Worker**

- restricted script compilation/evaluation
- per-bar compute
- runtime state/checkpoints
- output generation

**Never in the worker**

- fetching market data
- subscriptions owned by the chart
- direct chart mutation
- persistence of source/data
- global registry mutation

### 9.2 Protocol shape

Replace the current one-shot full-context request with a lifecycle protocol:

```text
main -> worker: open(planId, source/manifest, inputs, primary metadata)
worker -> main: requirements(planId, Requirement[])
main -> worker: data(planId, primary bars/window, aligned refs, revisions)
worker -> main: ready(planId, state/checkpoint info)
main -> worker: compute(planId, mode=initial|append|replace, dirty range)
worker -> main: result(planId, outputs, status, next checkpoint)
main -> worker: update(planId, primary/ref deltas)
main -> worker: cancel(planId) / dispose()
```

Requirements are extracted in the worker only if the script owns their
definition. The main thread validates and resolves them. If requirements are
host-supplied metadata, the broker may be able to plan before the worker starts.

### 9.3 Staleness and failure

- every plan/request has a generation id
- responses for superseded plans are discarded
- worker timeout/crash produces a per-study error; primary chart remains usable
- a restarted worker receives the plan and enough data/checkpoint to resume
- one worker cannot share mutable state between chart instances

---

## 10. Chart integration

### 10.1 Broker placement

`AtlasChart` owns a `StudyDataBroker`. It adapts:

- primary `DataStore` snapshot
- chart `ChartFeed` for secondary data
- symbol/session/timeframe capabilities
- chart lifecycle events

### 10.2 Lifecycle hooks

- study add/remove/input update: replan; diff requirements; load/release
- `setSymbol`/`setTimeframe`: cancel plans, reset states, plan against new primary
- `pushBar`: update primary, update refs, compute dirty tail
- backfill/prepend: update primary range; if state cannot be extended backward,
  replay
- replay/seek/reset: reset computed range and runtime state
- destroy: cancel all broker requests/subscriptions and terminate the worker

### 10.3 Chart behavior while resolving

- main series, scales, axes, drawings, crosshair, and paint stay synchronous
- a study with unresolved requirements shows a per-study pending/error status
- existing evaluations may remain displayed until the new plan is ready, but the
  chart must indicate staleness
- unrelated studies continue evaluating

### 10.4 API surface

Keep chart-local study registry/runtime injection, but do not extend the current
`registerJavaScriptStudy` API until the contract is agreed.

Proposed host-facing concepts:

- `StudyDataProvider` / broker option
- `StudyDefinition.resolveRequirements`
- `StudyContext.refs`
- script registration with source + manifest
- per-study status/error reporting

No new public API is final until the review decisions are resolved.

---

## 11. Persistence

Persist:

- study instance id/type/inputs/placement/styles
- definition/source identity and version
- script source if the host permits it
- checkpoint metadata only if it is safe across reloads

Do not persist:

- resolved market data
- active subscriptions
- worker/session state as a substitute for replay validation

On load:

1. restore definitions/sources
2. validate versions
3. plan requirements
4. resolve data
5. compute or replay
6. publish

If source is missing or invalid, the study is retained with an error state; do
not silently delete it or substitute a different definition.

---

## 12. Security and limits

This is a later phase but must not be designed away:

- worker isolation is not a capability sandbox by itself
- the script bridge exposes only host-approved functions
- no network/storage/DOM in the script environment
- deterministic clock/random policy
- CPU/memory/output/recursion limits
- source size and compile limits
- a future QuickJS or interpreter adapter behind the same script runtime contract

Security is orthogonal to the data-requirement contract; we can choose the
sandbox implementation after the data/runtime model is settled.

---

## 13. Test strategy

### 13.1 Contract tests

- requirement canonicalization/deduplication
- duplicate key/conflicting requirement errors
- provider capability validation
- feed timeframe capabilities, no hard-coded intervals
- primary current-symbol handling

### 13.2 Alignment matrix

For primary timeframes 1m/1D and secondary 1m/1D/1W:

- exact timestamp
- as-of
- higher timeframe completed
- higher timeframe partial
- lower timeframe aggregation
- missing bar
- session gap
- holiday/early close
- timezone boundary
- warmup
- no lookahead
- forward-fill opt-in
- current/live partial bar

Each case should assert both the value and the status.

### 13.3 Broker tests

- shared subscription across two studies
- ref-count release/cancellation
- range union
- provider failure/retry/timeout
- stale response generation
- cache invalidation on symbol/timeframe/reset
- backpressure/coalescing
- no primary re-fetch

### 13.4 Runtime tests

- input-driven requirement changes
- per-bar compute order
- state continuity
- initial/full, append, replace, reset
- native and script share refs/output pipeline
- output normalization and drawing semantics
- missing-data policy

### 13.5 Worker tests

- plan/data/compute handshake
- dirty-tail updates
- stale plan response
- restart/replay
- cancellation/dispose
- no worker-owned data source

### 13.6 Chart integration tests

- add study before/after data ready
- primary append with secondary refs
- primary symbol/timeframe change
- input change
- backfill
- replay/seek
- destroy while pending
- persistence/restore with source
- unrelated study isolation

### 13.7 Performance tests

- 10 studies, 3 secondary symbols, 50k primary bars
- append-only tail cost
- alignment cache reuse
- worker transfer volume
- no full-history replay on live append

---

## 14. Phases and review gates

### Phase 0 — Architecture review (this document)

No code until these are agreed:

- requirement timing (setup/input vs per-bar)
- alignment defaults
- provider interface
- source/metadata ownership
- native data-access adoption

### Phase 1 — Contract + data broker

- requirement types and canonicalization
- provider adapter
- primary/current-symbol path
- secondary symbol/timeframe loading, sharing, cancellation
- alignment matrix and tests
- no chart behavior change yet beyond internal plumbing

### Phase 2 — Script runtime + worker protocol

- per-bar compute contract
- resolve/plan phase
- refs and state
- worker session protocol
- initial compute on chart
- complete pending/error status

### Phase 3 — Incremental lifecycle

- append/replace/backfill/replay
- checkpoints
- secondary updates
- performance/backpressure
- chart integration end-to-end

### Phase 4 — Authoring surface

- source metadata/validation
- persistence
- editor/diagnostics
- TA helpers/drawing commands/limits
- PineTS adapter later

Each phase must end with a complete, tested path. Do not land a chart API that
cannot resolve its requirements.

---

## 15. Open decisions for review

1. **Requirement timing:** study/input-level only for v1, or a separate
   per-bar pre-compute requirement phase?
2. **Alignment default:** completed-only as-of at bar open, or a different
   current-bar policy? How should same-timeframe references behave?
3. **Provider API:** adapt existing `ChartFeed`, or introduce a distinct
   `StudyDataProvider` now?
4. **Metadata:** does the script source declare inputs/outputs/requirements, or
   does the host supply a manifest? Or both with validation?
5. **Ref surface:** should scripts see only current values plus `ta` helpers, or
   also bounded host-managed history windows?
6. **Native adoption:** add requirements to native definitions now, or only
   after the broker exists?
7. **State:** require serializable checkpoints, or allow replay-only scripts?
8. **Worker ownership:** one worker per chart, shared worker with per-chart
   namespaces, or host-provided worker?
9. **Persistence:** source stored in the chart document, in a host library, or
   both?
10. **Prototype disposition:** remove `registerJavaScriptStudy`/full-series
    source before Phase 2, or keep it private behind an experimental flag?

---

## 16. Current code disposition

Keep:

- chart-local `StudyRegistry`/`StudyEngine` injection
- `registerStudyDefinition` for trusted/native definitions
- shared `StudyDefinition`/`StudyResult`/render-item pipeline
- native `tailLookback` and cache/tail tests

Do not extend:

- `compileJavaScriptStudy` as an arbitrary full-series `new Function` runtime
- `registerJavaScriptStudy` as the public authoring API
- `StudyWorkerRequest` full-context request shape
- `StudyContext.bars` as the script data-access contract

These are prototype scaffolding. The target contract is the per-bar,
host-resolved data model above.

---

## 17. What “done” means for the first production slice

A chart can:

1. register a custom indicator that declares SPY and NVDA requirements,
2. show a pending state while the broker loads them,
3. compute the study per primary bar with aligned close values,
4. append a new primary bar and recompute only the new bar,
5. update a secondary bar and recompute the affected primary tail,
6. switch primary symbol/timeframe and replan correctly,
7. report missing data/errors without blocking the chart,
8. preserve the study definition across restore,
9. run the same requirement/alignment path for a native study,
10. pass alignment, broker, worker, chart, and performance tests.

Until that path exists end-to-end, the authoring/editor layer should not be
built on top of it.


See `T14-indicator-edge-cases.md` for remaining non-scale edge cases and `T14-scale-parking.md` for parked scale work.
