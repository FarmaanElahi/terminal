# T14C — PineTS capability and architecture review

**Status:** research / architecture input, no implementation  
**Date:** 2026-10-25  
**Repository:** `LuxAlgo/PineTS`  
**Reviewed commit:** `7e04d6be1ef8f9ac52e97b940604a70da27e314c`  
**Package version:** `0.13.0`  
**License:** AGPL-3.0-only, with a commercial license option

PineTS is relevant because it is a serious attempt to run Pine Script outside
reference platform. It also exposes several capabilities that Atlas still needs. It is
not, however, a drop-in replacement for the runtime we are defining.

---

## 1. What PineTS exposes

### 1.1 Public API

- `new PineTS(source, tickerId?, timeframe?, limit?, sDate?, eDate?)`
  - source: a data provider or an OHLCV array
  - built-in providers: Binance, FMP, Alpaca, Mock
- `pine.run(script | Indicator, periods?, pageSize?)`
  - returns `Promise<Context>` or an async generator for pagination
- `pine.stream(script, { pageSize, live, interval })`
  - event API: `data`, `error`, `warning`, `alert`
- `pine.update(script?)`
  - cached rerun; viewport-dependent scripts rerun on visible-range change
- `pine.runPretranspiled(fn, inputs, periods?)`
  - used internally for lower-timeframe slices
- `pine.setVisibleRange(left, right)`
- `pine.setImportResolver(...)`
- `pine.setAlertMode('realtime' | 'all')`
- `pine.setMaxLoops(n)`
- `pine.setTimezone(...)`

`Indicator` is the source-of-truth wrapper:

- owns the source and cached transpiled function
- exposes `.input` and `.prop` proxies
- exposes `getInputsMeta()` / `getPropsMeta()` for host UI construction
- supports input overrides without re-transpiling

`Context` is the result/runtime object:

- `result` — returned object with one array per output key
- `plots` — plot map; each plot has `data`, `options`, `title`
- `marketData`, `idx`, `data`, `inputs`
- `warnings`, `alerts`
- `dataVersion`, `indicator` declaration props

### 1.2 Inputs and metadata

PineTS parses native Pine `input.*` declarations and builds an input schema.
`Indicator.input` can be read/written by `varId` (recommended) or title.
Declaration props (`overlay`, `format`, `precision`, `timeframe`,
`timeframe_gaps`, `max_bars_back`, `calc_bars_count`, etc.) are scanned and
exposed as mutable `.prop` values, although many are currently stored and not
fully wired into execution (source TODO at `src/namespaces/Core.ts:246`).

This is a useful pattern for Atlas: one object owns source, compile cache, input
schema, and declaration metadata. It is better than re-parsing source in the
editor, settings UI, and runtime separately.

### 1.3 Language and execution

PineTS has two front ends:

1. Native Pine v5/v6 source, transpiled through a Pine-to-JS front end.
2. PineTS syntax: JavaScript-like source using `($) => { ... }` with
   `$.data` and `$.pine`.

Both converge on a JavaScript AST transformation pipeline:

- series lookbacks (`close[1]`) become indexed series reads
- `let` / `const` / `var` become context-backed series
- TA calls receive generated call-site IDs for state isolation
- comparisons become NaN-aware helpers
- tuples and scopes are normalized
- async/await is propagated through functions containing `request.security`
- the final generated JavaScript is compiled with `new Function(...)`

Execution is per bar, oldest to newest. The runtime awaits the transpiled
function for each bar (`src/PineTS.class.ts:1332`), because `request.security`
can be asynchronous.

### 1.4 Series, state, and incremental TA

- `Series` stores data in chronological order and provides reverse indexing
  (`get(0)` = current, `get(1)` = previous).
- TA functions use `context.taState` and call-site IDs to keep O(1) incremental
  state. This is a strong pattern we should reuse.
- `var` state is snapshotted before the last bar, so a live/streaming update can
  roll back and re-execute the forming bar without corrupting history
  (`PineTS.class.ts:1017-1097`).
- `varip` intentionally survives a rollback.
- History prepend and full recompute are handled by replaying from the oldest
  available bar; state is not assumed to survive.

### 1.5 Outputs and drawings

PineTS does not render a chart. It produces:

- `context.plots`: keyed by plot title/callsite, with per-bar
  `{ time, value, options }` data
- drawing helper plots: labels, lines, boxes, tables, polylines, linefills
- `context.result`: returned object arrays
- `context.warnings` and `context.alerts`

A host chart adapter (reference model) maps these to a renderer. This is a sensible
calculation/render boundary, but it is not a typed output schema. Plot identity
is title-keyed, with collision suffixes; there is no declarative output
contract equivalent to Atlas’s `StudyResult`.

### 1.6 Layout and data

- Providers implement:
  - `getMarketData(tickerId, timeframe, limit?, sDate?, eDate?)`
  - `getSymbolInfo(tickerId)`
- `BaseProvider` handles close-time normalization and candle aggregation when a
  provider does not natively support a requested timeframe.
- Built-in providers: Binance, FMP, Alpaca, Mock.
- Custom OHLCV arrays are accepted.
- Data is capped around 5,000 candles in the documented default/limit path;
  pagination and streaming are available.
- `stream()` polls providers on an interval; it does not provide a push
  subscription contract.
- `request.security` can fetch secondary data during script execution.

---

## 2. How PineTS implements `request.security`

This is the most important part to compare with legacy platform and Atlas.

### 2.1 Architecture

For a unique symbol/timeframe/expression call site:

1. The primary script calls `request.security(...)` during a bar.
2. The runtime checks a per-context cache.
3. On a miss, it creates a new `PineTS` instance for the secondary
   symbol/timeframe.
4. It marks that instance as a secondary context to prevent recursive
   `request.security`.
5. It runs the **same script** (or a transpile-time lower-timeframe slice) on
   the secondary context.
6. It extracts the requested expression’s values from the secondary context.
7. It aligns the secondary result to the primary bar.
8. It caches the secondary context and updates it when primary data changes.

Key source paths:

- `src/namespaces/request/methods/security.ts`
- `src/namespaces/request/utils/runSecondary.ts`
- `src/namespaces/request/utils/findSecContextIdx.ts`
- `src/namespaces/request/utils/findLTFContextIdx.ts`
- `src/namespaces/request/methods/security_lower_tf.ts`

### 2.2 Consequences

- **Data fetching is lazy and execution-coupled.** The first call for a
  secondary context can fetch inside the bar loop; there is no preflight plan
  or separate resolve phase.
- **The secondary evaluates the whole script**, not just the requested
  expression, unless a lower-timeframe slice is available. This can be
  expensive and can carry secondary state/side effects.
- **Caching is per script run/call site.** It is not a shared broker across
  indicators, and there is no requirement deduplication graph.
- **Requests are async.** The per-bar loop awaits the script; computation and
  data loading are not separated.
- **Limits are request-level.** Up to 40 unique secondary contexts, and up to
  100,000 `calc_bars_count`.
- **`gaps` and `lookahead` are implemented**, but not legacy platform’s raw/aligned
  accessor model and not a general data-requirement model.
- **Only `security`, `security_lower_tf`, and `footprint` have data behind
  them.** `currency_rate`, `dividends`, `earnings`, `economic`, `financial`,
  `quandl`, `seed`, and `splits` are callable stubs returning `na` with a
  warning.
- `request.security_lower_tf` returns arrays per primary bar; it has a fast path
  for pure built-in expressions and a slower slice/script path otherwise.

### 2.3 Alignment behavior

- Higher timeframe: `findSecContextIdx` finds a secondary bar whose
  `open <= primary.open < close`.
- `lookahead=false`: use the secondary bar if it closed by the primary close;
  otherwise use the previous bar. On the realtime last bar, use the current
  developing secondary bar.
- `lookahead=true`: use the containing secondary bar directly.
- `gaps_on` for higher timeframes returns a value only when the secondary index
  changes; `gaps_off` carries the latest value.
- Lower timeframe: `findLTFContextIdx` picks the last fully contained intrabar;
  `lookahead=true` picks the first.
- The model is Pine-shaped, not a declarative `gaps`/`raw`/`aligned` accessor
  model.

---

## 3. Security and execution boundary

PineTS is **not a sandbox**.

- The final generated JavaScript is compiled with `new Function(...)` in the
  host realm (`src/transpiler/index.ts:290`).
- Native Pine source goes through a closed-world verifier that blocks free host
  identifiers, prototype-chain access, dynamic member access, and most `new`
  expressions. It is a source-level restriction, not a realm boundary.
- PineTS syntax (the JavaScript-like path without `//@version`) is explicitly
  first-party JavaScript and is not closed-world verified.
- There is no CPU, memory, or wall-clock sandbox around script execution. Loop
  guards (500,000 default), collection limits (100,000), request limits (40), and
  `calc_bars_count` limits are runtime guards, not isolation.
- A host can run PineTS in a Web Worker (reference model has a `PineWorkerEngine`), but the
  worker itself is not a capability sandbox for same-origin JavaScript.
- Provider calls are host code; the script can request data through the runtime,
  but it does not receive a general `fetch` API.

For Atlas, PineTS is therefore a **language/TA reference**, not a security
model. We should not let an untrusted indicator run through PineTS’s `new
Function` path on the main thread.

---

## 4. Streaming and state

PineTS’s streaming model is worth studying:

- `stream()` loads history in pages, then polls for live data on an interval.
- The open/last candle is re-executed when data changes.
- `_snapshotVarState` captures `var`/`let`/`const`/`params` series lengths and
  last values before the last bar.
- `_restoreVarState` rolls back to that snapshot and re-runs the last bar.
- `varip` is preserved across the rollback.
- Drawings are rolled back/synced with the bar.
- Data arrays and result arrays are trimmed to the snapshot.

This is a valid last-bar update pattern, but it is not a checkpointed
per-instance tail engine. There is no serialized plan/requirements object, no
per-study data lease, and no cross-study data sharing.

---

## 5. What PineTS gets right that Atlas needs

1. **Series-first runtime**
   - Forward storage with reverse indexing is the right primitive.
   - It makes `close[1]`, lookbacks, and TA state natural.

2. **Incremental TA with call-site IDs**
   - `context.taState` + generated `_taN` IDs prevent state collisions.
   - This should be copied conceptually.

3. **Source/input metadata as a single source of truth**
   - `Indicator` owns source, transpile cache, inputs, and declaration props.
   - An editor/settings UI can inspect the schema without re-parsing.

4. **Last-bar snapshot/rollback**
   - A live bar can be re-executed without corrupting prior state.
   - This is a useful pattern for streaming, even if the full PineTS engine is
     not adopted.

5. **Provider adapter + aggregation**
   - A provider interface with symbol info, native timeframes, and automatic
     aggregation is useful.
   - Atlas needs a stronger broker, but the provider boundary is a good starting
     point.

6. **Headless result model**
   - `plots` / `result` / `warnings` / `alerts` are cleanly separated from
     rendering.
   - Atlas’s `StudyResult` is more typed, but the separation is correct.

7. **Closed-world verification idea**
   - A compile-time allowlist/denylist is useful defense in depth.
   - It is not a substitute for a sandbox.

8. **Test discipline**
   - The project treats reference platform as the behavioral oracle and tests real
     indicators.
   - This is the right standard for our parity work.

---

## 6. What Atlas should not copy

1. **Lazy data fetching inside execution**
   - `request.security` discovers needs while the script is running.
   - Atlas should extract requirements in a plan phase, load them, then compute.
   - This is the main architectural difference from legacy platform and the one we
     should preserve.

2. **Whole-script secondary execution**
   - Running the entire indicator on another symbol/timeframe just to evaluate
     one expression is expensive and hard to reason about.
   - Atlas should use host-resolved accessors/refs, not a second full script
     execution.

3. **`new Function` in the host realm for untrusted code**
   - Not acceptable for user-authored or multi-tenant indicators.
   - Use a sandbox/worker boundary and a restricted API.

4. **Title-keyed plot output**
   - Plot keys collide; PineTS adds `#N` suffixes depending on execution order.
   - Atlas needs stable output IDs declared in the script/manifest.

5. **No typed output schema**
   - `plots` plus drawing helpers is flexible but not enough for stable
     settings, alerts, hit testing, and persistence.
   - Atlas should keep `StudyResult` and extend it deliberately.

6. **No requirement graph or shared data broker**
   - Per-context caches cannot dedupe SPY/NVDA across ten indicators.
   - That is a product/scalability requirement, not an optimization.

7. **Unverified “API coverage” claims**
   - README lists broad capabilities, but request coverage is partial and
     language coverage has gaps.
   - Do not treat PineTS as complete Pine parity without fixture-level proof.

8. **License assumptions**
   - AGPL-3.0 or a commercial license is a product decision, not just a
     dependency decision. If Atlas is distributed or offered as a service, this
     must be resolved before embedding PineTS.

---

## 7. Fit options

### Option A — Reference only (recommended)

Use PineTS as a source of design patterns and behavioral fixtures:

- study its series/TA/state model
- borrow input-schema and snapshot ideas
- compare Pine semantics in tests
- do not embed its runtime or transpiler

This keeps Atlas’s data broker, security boundary, and output contract under our
control. It also avoids an immediate AGPL/commercial dependency decision.

### Option B — Pine compatibility adapter later

Use PineTS as a Pine-to-JS front end behind an Atlas adapter:

- run only native Pine source through the closed-world path
- execute in a restricted worker/sandbox
- replace its provider access with Atlas’s requirement broker
- replace its plot/drawing output with `StudyResult`
- accept its lazy `request.security` limitations or wrap/preflight them
- resolve licensing

This is plausible for a future “Pine indicator” feature, but it is a large
adapter, not a drop-in.

### Option C — Full runtime

Adopt PineTS as the indicator runtime directly. This conflicts with:

- host-owned data requirements and preflight resolution
- deterministic per-bar compute without in-loop fetch
- shared data broker and dedupe
- Atlas’s stable output model
- capability-sandbox requirements

Not recommended.

---

## 8. Impact on the Atlas architecture

The PineTS review strengthens the existing direction:

1. **Keep the host-owned requirement graph.**
   PineTS shows why lazy `request.security` execution is tempting and why it
   creates coupling. Atlas should plan/resolve before compute.

2. **Add a language/TA layer separate from data.**
   PineTS’s series and TA implementation are useful references. The TA layer
   should be host-owned and usable by native studies, scripts, and later
   PineTS.

3. **Use per-bar state and call-site IDs.**
   This is needed for incremental and streaming behavior regardless of engine.

4. **Keep source/input metadata centralized.**
   An `Indicator`-like object owning source, compiled form, input schema, and
   declaration props is a good pattern.

5. **Use a snapshot/rollback model for live bars.**
   Atlas needs the same semantics, but with explicit checkpoints and a defined
   tail protocol.

6. **Do not equate “Pine-compatible” with “safe.”**
   PineTS’s closed-world verifier is useful, but execution still needs a real
   sandbox/worker boundary.

7. **Plan for licensing before code reuse.**
   If we copy AGPL code or embed PineTS, the product distribution model changes.

---

## 9. Review questions

1. Is PineTS reference-only, a future Pine adapter, or a runtime candidate?
2. If adapter later, do we require a commercial license or accept AGPL?
3. Which PineTS patterns do we adopt now: series semantics, TA state IDs,
   input metadata, snapshot/rollback, provider adapter?
4. Which PineTS behaviors are unacceptable: lazy fetch, whole-script
   secondaries, `new Function`, title-keyed outputs?
5. Do we use PineTS fixtures as a behavioral oracle for Pine parity?
6. Does Atlas need native Pine compatibility at all in the first runtime
   version, or is a legacy platform-like JS source sufficient?
