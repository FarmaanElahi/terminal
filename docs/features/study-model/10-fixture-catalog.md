# Fixture catalog

**Status:** Canonical  
**Owner:** Chart platform  
**Last updated:** 2026-10-26  
**Phase:** 0 — contract and fixtures

## 1. Purpose

This document is the executable inventory for the study-model contract. It
maps every output family, validation rule, and acceptance case to a fixture or
a named mutation recipe.

The fixture set is deliberately **engine-free**. It proves the model can be
built and inspected without Pine, a worker, a chart, or a data provider.

## 2. Fixture location

All Phase 0 fixtures live under:

```text
packages/charts/tests/fixtures/study-model/
  mixed-run.json
  invalid/
    legacy-plot-ohlc.json
```

`mixed-run.json` is a full `StudyRun` with one nested `StudyOutput`. It is the
source of truth for structural coverage. Visual, streaming, worker, persistence,
and Compare fixtures are produced from it in later phases, not hand-copied.

The fixture gate is:

```text
packages/charts/tests/unit/study-model-fixtures.test.ts
```

## 3. Base timeline

The fixture uses four one-minute bars:

| Bar | Open time | Role |
| --- | --- | --- |
| 0 | `1704067200000` | First evaluated bar |
| 1 | `1704067260000` | Second bar |
| 2 | `1704067320000` | Third bar |
| 3 | `1704067380000` | Last evaluated bar |

`barSpace` is host-stamped:

```text
startIndex = 0
endIndex = 3
startTime = 1704067200000
endTime = 1704067380000
intervalMs = 60000
chartBarCount = 4
completeness = "complete"
```

## 4. Mixed fixture coverage

`mixed-run.json` must contain exactly this top-level output coverage.

| Family | Count | IDs |
| --- | ---: | --- |
| Value series | 10 | `vs-line`, `vs-step`, `vs-area`, `vs-hist`, `vs-columns`, `vs-circles`, `vs-cross`, `vs-linebreaks`, `vs-stepbreaks`, `vs-stepdiamonds` |
| Candle/bar series | 2 | `cs-candle`, `cs-ohlc` |
| Marker outputs | 3 | `mk-arrows`, `mk-absolute`, `mk-text` |
| Fills | 2 | `fill-series-price`, `fill-series-series` |
| Backgrounds | 2 | `bg-session`, `bg-signal` |
| Price lines | 2 | `pl-upper`, `pl-lower` |
| Bands | 2 | `band-inner`, `band-scale` |
| Drawings | 6 | `draw-line`, `draw-box`, `draw-label`, `draw-polyline`, `draw-linefill`, `draw-table` |
| Bar-color layers | 1 | `barcolor-main` |
| Trades | 2 | `trade-entry`, `trade-exit` |
| Profiles | 1 | `profile-session` |

The linefill has two **local** embedded line ids (`lf-line-1`, `lf-line-2`).
They are not top-level drawing ids and do not participate in top-level id
uniqueness.

The run adds:

| Sidecar | Count | Purpose |
| --- | ---: | --- |
| Alerts | 2 | live alert, replay alert |
| Warnings | 1 | user-visible data note |
| Diagnostics | 1 | structured validation note |
| Logs | 1 | engine log entry |
| Strategy state | 1 | account snapshot |
| Rounded trades | 1 | round-trip ledger |
| Data trace | 1 | lazy secondary request |

### 4.1 Acceptance mapping

| Fixture evidence | Acceptance |
| --- | --- |
| Ten value series with distinct render styles | A01, B01 |
| Two candle series with different colors | A02, B02 |
| Marker output and label drawing on the same bar | A03, B03 |
| Fills anchored by series and price | A08, B07 |
| Background runs with a gap | A01, B07 |
| Price lines with and without axis label | A01, B07 |
| Band with no opt-in and band with `scaleContribution: "price"` | A19, B14 |
| Drawing line, box, label, polyline, linefill, table | A01, A10, B09 |
| Main-chart bar-color layer | A01, B13 |
| Entry and exit trades | A01, B10 |
| Profile bins | A11, B08 |
| Alerts, warnings, diagnostics, logs | A16 |
| Strategy state and rounded ledger | A17 |
| Data trace request/response record | A18 |

## 5. Per-family intent

### 5.1 Value series

The ten value series cover the principal `render` families:

- line, step, area, histogram, columns;
- circles, cross;
- lineBreaks, stepBreaks, stepDiamonds.

`areaBreaks` is type/validator-covered and gets a dedicated visual variant in
Phase 2; it is not one of the ten structural fixture series.

At least one value point uses `paint: false`, one uses a per-point color, and
one uses a per-point dash. A `null` value is a gap, never zero.

### 5.2 Candle/bar series

One `candle` series and one `ohlcBar` series. They carry per-point colors so the
fixture can prove that colors live on candle points, not in parallel arrays.
Every candle point satisfies:

```text
high >= max(open, close)
low  <= min(open, close)
```

### 5.3 Markers

Three marker outputs:

- relative arrows (`aboveBar`, `belowBar`);
- absolute price marker;
- text marker.

A `DrawingLabel` is also present. The fixture proves markers and drawing labels
are distinct families.

### 5.4 Overlays

Two fills:

- a value series to a constant price;
- a value series to another value series.

Two backgrounds with a deliberate gap. Two price lines, one with `axisLabel`.
Two bands:

- `band-inner` has no scale opt-in;
- `band-scale` has `scaleContribution: "price"` and `axisLabel: true`.

### 5.5 Drawings

One top-level element for each drawing family. The linefill is self-contained:
its embedded lines are snapshots, not top-level drawings.

The table has a merged top row. The absorbed cell is `null`, and the merge
region is explicit.

### 5.6 Run sidecars

The run carries alerts, warnings, diagnostics, logs, strategy state, rounded
trades, and one data-trace record. None of these are placed inside
`StudyOutput`.

The replay alert has `cause: "replay"`; the live alert has `cause: "live"`.

## 6. Invalid fixtures

Phase 0 ships one static invalid fixture:

```text
invalid/legacy-plot-ohlc.json
```

It is a minimal persisted-looking output containing the deleted `plots` record,
per-plot `open/high/low/close`, and `valueShape`. Phase 1 must reject it before
any consumer sees it. A persisted document with the same fields uses
`schema-unsupported`.

The remaining invalid cases are deterministic mutations of `mixed-run.json`;
they do not need separate copies.

| ID | Mutation | Expected result |
| --- | --- | --- |
| A04 | Duplicate a value-series `id` | Reject: `duplicate-id` |
| A05 | Duplicate a value point `time` | Reject: `duplicate-time` |
| A06 | Set one candle `high` below `close` | Reject: `invalid-candle` |
| A07 | Replace a value with `NaN` | Reject: `non-finite` |
| A08 | Point a fill at a missing series id | Reject: `unresolved-anchor` |
| A09 | Mix a study-pane fill anchor with a price-pane anchor | Reject: `cross-pane-fill` |
| — | Make a table merge extend outside the grid | Reject: `invalid-merge` |
| A12 | Add `inputValues`, a token, a run sidecar, or a function to the output | Reject: `legacy-field`/`non-serializable` |
| A13 | Use a negative `bar_index` beyond the run start, or a fractional index | Reject: `outside-bar-space`/`invalid-bar-index` |
| A14 | Exceed `maxDrawings`, `maxLines`, `maxTrades`, or another family limit | Reject: `limit-exceeded` |
| A15 | Build the same fixture twice | Same ids and values |

## 7. Legacy fields and rejection

The deletion map in
[08 — Implementation plan](./08-implementation-plan.md#7-deletion-map) is the
authority. The fixture gate treats the following as forbidden in
`StudyOutput`:

- `plots`, `StudyPlotResult`, or per-plot `open/high/low/close`;
- `valueShape` and shape inference;
- `inputs`, `inputValues`, `props`, `propValues`;
- `native`, `paneId`, `ownScale`, `anchorTime`;
- `_compareSeries`, `_injectCompareResults`, `compareRestoreMode`;
- engine token, AST, runtime context, or session handle.

The old fields are not migrated and no compatibility reader is added.

## 8. Phase 1 consumption

Phase 1 loads `mixed-run.json` and must prove:

1. the draft can be derived by removing host-stamped identity and bar-window
   fields;
2. the host can stamp the draft back to the fixture identity without changing
   values or element ids;
3. `validateOutput` accepts the mixed output;
4. `inspectOutput` returns the counts in §4;
5. `inspectRun` returns the same output counts plus sidecar counts;
6. every invalid mutation fails with a typed diagnostic;
7. every fixture remains JSON-serializable and contains no functions,
   `undefined`, or class instances.

## 9. Gate

Phase 0 is complete when:

- this catalog exists;
- `mixed-run.json` contains every family in §4;
- the fixture test passes;
- every family in the catalog has a named consumer and an acceptance case.

`legacy-plot-ohlc.json` is carried into Phase 1 as the first validator
rejection test. It is not a Phase 0 product-code task.

### 9.1 Current status

As of 2026-10-26:

- the catalog and `mixed-run.json` exist;
- the structural fixture gate passes six tests;
- the Phase 1 neutral model is implemented at
  `packages/charts/src/core/study-model/`;
- `validateOutput` accepts the mixed fixture and rejects the legacy fixture;
- `stampOutput` round-trips the mixed output without changing scene values;
- `inspectOutput` returns the counts in §4;
- `validateRun` and `inspectRun` cover the run sidecars;
- the contract test file passes fourteen tests;
- the full chart package passes typecheck and 640 tests;
- the independent Phase 1 review is **PASS** with no P0/P1/P2 findings;
- Phase 2 host projections are implemented at
  `packages/charts/src/core/study-model/consumers/`:
  - timeline and pane/price intent resolution;
  - `ScaleSource` adapters for series, candles, markers, price lines, bands, and profiles;
  - ordered render scene, scene diff, target operations, and mount/patch application;
  - legend and data-window projection;
- the consumer test file passes five tests;
- the Canvas paint/contract test passes four tests;
- the full chart package passes typecheck and 739 tests;
- the Phase 2 P2 test-only gaps are closed:
  - exact layer paint order and one mount per layer;
  - per-family hit tests for value, candle, marker, price line, band, drawing,
    table, trade, profile, background, fill, and bar-color exclusion;
  - price-pane hit clipping above the volume pane (and the corresponding
    clipping fix in `StudyModelRenderSource.hitTest`);
  - `setScene` pane/scale rebinding and custom study-pane scales;
  - cross-source paint order and idempotent unregister/replace operations;
- Phase 3 host data resolution is implemented at
  `packages/charts/src/core/study-model/data/`:
  - canonical raw cache keys, in-flight dedupe, open/limit-only tail bypass,
    closed-through cache eligibility, content revisions, bounded entry/byte
    LRU, and typed errors;
  - series, lower-timeframe, and footprint loaders with per-execution-run
    request and bar budgets, load-token charging for repeated tails, bounded
    run-budget retention, concurrency limits, timeout-or-abort cancellation,
    and clear;
  - prefetch planning with separate study warmup plus requirement lookback,
    explicit time spans instead of a primary-count limit, chart-timeframe
    selector resolution, and a lazy-request fallback;
  - compact alignment summaries and optional `alignSecondary` /
    `alignLowerTimeframe` helpers;
  - `ScriptDataBroker` delegates to the gateway and exposes prefetch, trace,
    revision, cancel, and cache invalidation;
  - `AtlasChart.prefetchScriptData`, `getScriptDataTrace`,
    `drainScriptDataTrace`, `cancelScriptDataRequests`, and
    `getScriptDataRevision` expose the host seam;
  - `ExecutionRequest.fetchLowerTimeframe` / `.fetchFootprint` and
    `AtlasChartOptions.studyData` provide engine-initiated data and host
    loaders;
  - `BarRequest` forwards provider, session, adjustments, and fields selectors;
  - replay transitions invalidate cached snapshots, and lazy primary requests
    are served from the chart's canonical bars instead of the feed;
  - Pine `request.security_lower_tf` and `request.footprint` route through
    `ExecutionRequest.fetchLowerTimeframe` / `.fetchFootprint` in-process and in
    the worker protocol;
  - Compare hydration now loads through the shared gateway and never caches an
    empty failure as a data snapshot; moving Compare's calculation fully onto
    the normal native-study output path is covered by Phase 6;
  - the gateway test file passes forty-four tests;
  - the session and worker test files pass eight and twelve tests respectively;
  - the Pine output-contract suite passes fourteen tests;
  - the native adapter, persistence, and Compare-model suites add eleven tests;
  - the chart script-engine test file passes fourteen tests;
- the PineTS package passes typecheck and 48 tests, including secondary,
  lower-timeframe, footprint, and worker data round-trips.

The Canvas painter, `StudyCanvasTarget`, `StudyModelRenderSource`, and
`AtlasChart.registerStudyModelSource` now provide the live frame-planner seam.
The live seam is independently **PASS** with no P0/P1 findings; the remaining P2
test-only gaps have been closed. Image-based visual baselines for the mixed
fixture remain the next visual gate. No scripting engine is involved in the
projection or paint path.

Phase 3 is independently **PASS** with no P0/P1/P2 findings. The review verified
the gateway contract, prefetch/lazy trace behavior, budgets, cancellation,
timeouts, typed LTF/footprint routes, run-scoped invalidation, primary
no-refetch, Compare data ingress, and the Phase 2 clipping closure. Phase 4 is independently **PASS** with no P0/P1/P2 findings:
  - `StudySessionHost` drives the existing `ScriptingEngine` port, stamps and
    validates in-process drafts, assembles `StudyRun` sidecars, rejects stale or
    stopped emissions, and returns cloned context snapshots;
  - `StudyWorkerSession` implements the host-side serializable worker transport,
    including generation/run/data-revision rejection, context calls, and gateway
    data requests;
  - `installStudyWorker` provides the worker-side runtime over the same port;
  - fake engines cover static, live/tick, backfill deferral, stop, invalid
    output, and context isolation;
  - fake/local workers cover stale and duplicate output rejection, data
    requests, context copies, causes, and error sidecars.
Phase 5 (Pine adapter mapping) is independently **PASS** with no P0/P1/P2
findings. Phase 6 (native adapter, persistence, Compare relocation) is independently
**PASS** with no P0/P1/P2 findings. Phase 7 (TypeScript integration) is in
progress: host-stamped StudyOutput publication and model-source painting are
implemented; legacy legend/scale/data-window consumers and legacy result-field
deletion remain.
