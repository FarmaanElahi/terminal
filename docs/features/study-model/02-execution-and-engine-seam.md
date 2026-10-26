# Execution and engine seam

**Status:** Canonical  
**Owner:** Chart platform  
**Last updated:** 2026-10-26

## 1. What a scripting engine is

A scripting engine turns **source in a language** into a **stream of neutral
study outputs**. It is the runtime.

It owns:

- source preparation and compilation;
- input and declaration-prop resolution;
- per-bar execution over the chart's bars;
- language state: `var`, series history, `na`, loops, functions, objects;
- calculation-timeframe execution, if the language has it;
- data requests through the host gateway;
- output compilation into the neutral families;
- live streaming, tail re-execution, and rollback;
- read-only context snapshots;
- alerts, warnings, and errors;
- strategy broker state, when the language has strategies.

It does not own:

- the primary bar array, its loading, or its cache;
- the secondary data cache, network, or subscriptions;
- panes, scales, the renderer, the legend, or the data window;
- the persisted document;
- alert delivery;
- the return model's consumers.

The engine is not "pure" in the functional sense: it is stateful across bars.
It is **I/O-free** from the chart's point of view. All data arrives through the
host, and all output leaves as data.

## 2. The port is not redesigned

The engine seam already exists in the product direction. This document pins the
payload and the semantics; it does not replace the port with a new abstraction.

The conformance shape is:

```ts
interface ScriptReference {
  engine: string;
  scriptId: string;
  revision?: string;
}

interface ScriptingEngine {
  readonly language: string;
  readonly capabilities: StudyEngineCapabilities;

  /** Cheap, async, data-free parse of an engine-held source reference. */
  prepare(reference: ScriptReference, instanceId: string): Promise<PreparedStudy>;

  /** Returns a control surface immediately; results arrive through handlers. */
  execute(
    request: StudyExecutionRequest,
    handlers: StudyExecutionHandlers,
  ): StudySession;
}
```

The names are deliberately close to the existing port. `ScriptReference` is
the existing neutral source reference; source location and caching remain the
engine's responsibility. The one deliberate payload change is that
`PreparedStudy` does not carry a static `study` schema; the observed output
shape belongs to the run, not the definition. An engine that already implements
`prepare` / `execute` / a session handle is conformant once its output mapper
emits `StudyOutputDraft`; the host stamps identity to form `StudyOutput`.

### 2.1 What may be added without redesigning the port

Additive, optional fields are allowed when a real engine needs them:

- `PreparedStudy.requirements?` for prefetchable data declarations;
- `StudyExecutionRequest.fetchLowerTimeframe?` and `.fetchFootprint?` for data
  classes beyond OHLCV;
- `StudySession.getCheckpoint?` / `.restoreCheckpoint?` are **not** part of the
  port. Checkpoints stay engine-internal. The host may ask an engine-specific
  worker to persist its own state, but the neutral session does not expose it.
- `StudyExecutionHandlers.onOutput` may be named `onModel` in existing code.
  The payload is what matters.

Do not add renderer handles, pane ids, scale objects, DOM access, or a second
execution API to the port.

## 3. Prepare

`prepare` is async and data-free. It inspects source only.

```ts
interface PreparedStudy {
  language: string;
  /** Input schema. Owned by the definition, not the output. */
  inputs: InputSchema[];
  /** Declaration props (strategy capital, precision, …). Optional. */
  props?: InputSchema[];
  meta: StudyMeta;
  /** Static guess; refined after the first run. */
  reactsToViewport: boolean;
  /** Optional prefetch declarations; dynamic requests still go through the gateway. */
  requirements?: StudyRequirement[];
  /** Optional alert conditions exposed before the first run. */
  alertDeclarations?: AlertDeclaration[];
  /** Engine-private, structured-clone-serializable. Never in the output. */
  readonly token: unknown;
}
```

`meta` carries declaration facts that affect placement and legend:

```ts
interface StudyMeta {
  title: string;
  shortTitle?: string;
  displayTitle?: string;
  overlay: boolean;
  precision?: number;
  format?: string;
  legend?: boolean;
}
```

Rules:

- `inputs` and `props` are schemas, not values. Values belong to the instance.
- `token` is opaque to the host and must not be inspected by consumers.
- `prepare` must not fetch market data.
- A source with imports may resolve libraries during prepare; that is source
  preparation, not market data.
- A script that cannot be parsed fails here with a typed preparation error.
- `reactsToViewport` is a static guess. The engine may refine it in place after
  the first real run.

## 4. Execute

`execute` returns the session synchronously, even though work is asynchronous.

```ts
interface StudyExecutionRequest {
  prepared: PreparedStudy;
  instanceId: string;
  market: StudyMarket;
  /** Initial bar snapshot, ascending, with open times. */
  bars: readonly Bar[];
  /** Nominal bar interval; helps future slots and background run ends. */
  barIntervalMs?: number;
  /** Live accessor for a streaming session. */
  getBars?: () => readonly Bar[];
  /** Host-owned secondary OHLCV gateway. */
  fetchSeries?: FetchSeries;
  /** Optional richer gateway for lower-timeframe arrays and footprints. */
  fetchLowerTimeframe?: FetchLowerTimeframe;
  fetchFootprint?: FetchFootprint;
  inputs?: Record<string, InputValue>;
  props?: Record<string, InputValue>;
  visibleRange?: VisibleBarRange;
  mode: "static" | "live";
  historyState?: "backfill" | "complete";
  /** Host limits; the engine must respect them, not silently truncate. */
  limits?: StudyLimits;
}

interface StudyMarket {
  symbol: string;
  timeframe: string;
  session?: string;
  timezone?: string;
  symbolInfo?: SymbolInfo;
  /** Metadata only. The bars are already the style's view. */
  chartStyle?: string;
  tickSize?: number;
  currency?: string;
}
```

The request carries no pane id, scale id, renderer, or DOM. The engine emits
intent; the host resolves placement.

### 4.1 The primary data inversion

The host owns the primary bars and passes them in. The engine never calls a
provider for the chart's own series. A secondary series is requested through
`fetchSeries` / `fetchLowerTimeframe` / `fetchFootprint`, all host-owned.

Why:

- causality: every engine sees the same ordered, deduplicated history;
- streaming: the host controls the forming-bar policy;
- worker: bars can be shipped as data;
- testability: an engine can be run against a fixture with no network.

### 4.2 Static and live

| Mode | Meaning | Who chooses |
| --- | --- | --- |
| `static` | Run on demand; re-run on `update`, `setVisibleRange`, or `notifyBars`. | Host, when the chart is not live, the script is viewport-dependent, or the engine cannot stream. |
| `live` | Keep a persistent context; re-execute the tail on ticks. | Host, only when the chart is live, the script is not viewport-dependent, and `capabilities.streaming` is true. |

An engine that does not stream still updates on live data: the host calls
`notifyBars` and the engine re-runs statically. That is a valid implementation,
not a fallback.

## 5. The session

```ts
interface StudySession {
  /** Stop streaming and release everything. Idempotent. */
  stop(): void;

  /** Re-run/re-stream with merged input and prop overrides. */
  update(
    inputs: Record<string, InputValue>,
    props?: Record<string, InputValue>,
  ): void;

  /** Push a new visible window. No-op for non-viewport scripts. */
  setVisibleRange(range: VisibleBarRange): void;

  /**
   * Signal that the host's bars changed.
   * undefined = live tick / forming bar; 'backfill' = older history prepended;
   * 'complete' = the history load finished (exactly once per load).
   */
  notifyBars(reason?: "backfill" | "complete"): void;

  /** Read-only copy of the execution context, or null before a run. */
  getContext?(select?: ContextSelect): Promise<EngineContextSnapshot | null>;
}
```

### 5.1 Session state machine

```text
created
  │ execute()
  ▼
running ── static run ──▶ idle ──poke──▶ running
  │
  ├─ live stream ──▶ streaming ──tick──▶ streaming
  │                     │
  │                     └─ stop ──▶ stopped
  └─ error ──▶ error ── stop ──▶ stopped
```

`getContext().phase` reports `computing`, `streaming`, `idle`, or the engine's
equivalent. A stopped session must not emit outputs.

### 5.2 Input changes

An input change can change the output shape, the data requirements, the history
warmup, or only presentation. The engine decides what to replay, but it must
follow the declared `affects` dependency:

| `affects` | Engine obligation |
| --- | --- |
| `style` | May emit a new output without re-running the calculation. |
| `compute` | Re-run the calculation from the earliest affected bar. |
| `history` | Re-request history / warmup before re-running. |
| `data` | Replan and re-request secondary data. |
| `placement` | Host-only; the engine output does not change. |

Absent `affects` means `compute`; there is no implicit style-only optimization.
A prop change follows the same rule. The host never edits output values and
calls it an input change.

### 5.3 Bar-change policy

The engine owns the policy, but it must be explicit and testable:

- `historyState: 'backfill'` at session start means the bar snapshot is
  partial. A stateful engine should defer its first output until `'complete'`.
- `notifyBars('backfill')` during a load means older bars were prepended. A
  stateful engine must not emit a final output from a partial prefix.
- `notifyBars('complete')` fires exactly once. It means the host is done
  changing history, not that the requested depth exists.
- `notifyBars()` (no reason) is a tick or a new bar. A streaming engine may
  re-execute the tail; a static engine re-runs.
- A session created after the load finished never receives `'complete'`; it
  reads `historyState: 'complete'` at start.

## 6. What the engine does per bar

A language engine may differ internally, but the neutral semantics are:

1. **Sequential execution.** Bars are processed oldest to newest. Hidden warmup
   bars may be processed but need not be emitted.
2. **State continuity.** `var` state persists across bars; local `let` state
   resets; loops are bounded; `na` propagates according to the language.
3. **History access.** The engine may read previous values from its own series
   buffers. It must not read a full chart array from the host unless the
   language explicitly provides one.
4. **Data access.** Secondary data is requested through the gateway and aligned
   by the engine's language rules. The host does not silently aggregate
   timeframes.
5. **Output recording.** Each bar may contribute points to one or more output
   families, create or mutate drawings, emit an alert, or change strategy
   state. Outputs are recorded in the engine's context, not painted.
6. **Finalization.** After the run, the engine compiles the final context into
   one complete `StudyOutputDraft`: the scene is complete except for host-owned
   identity/bar-window fields. It does not emit a partial scene and rely on the
   renderer to fill gaps.

### 6.1 What "na" means at the boundary

`na` is a language value. At the boundary it becomes one of:

- a missing point (`value: null`) in a value series;
- an omitted candle point;
- no marker at that bar;
- no fill at that bar;
- no alert event.

It never becomes `0`, the previous close, the first four values, or an
interpolated value. `NaN` and `Infinity` are not valid output numbers. An engine
must normalize or omit them; the validator rejects them.

### 6.2 Loops and state safety

Loops and recursive functions are engine concerns. The engine must enforce its
own loop/time limits and report a warning or error. The host does not inspect
the engine's AST or count its loops.

A streaming re-execution must restore the state that existed before the
re-executed bar. See [05 — Streaming, lifecycle, and state](./05-streaming-lifecycle-and-state.md).

## 7. Capabilities

```ts
interface StudyEngineCapabilities {
  /** Persistent incremental context for live ticks. */
  streaming: boolean;
  /** Understands viewport-dependent built-ins. */
  visibleRange: boolean;
  /** Publishes an input schema. */
  inputs: boolean;
  /** Publishes a declaration-props schema and honors overrides. */
  props?: boolean;
  /** Can request lower-timeframe arrays through the optional gateway. */
  lowerTimeframe?: boolean;
  /** Can request footprints through the optional gateway. */
  footprints?: boolean;
  /** Emits alert events. */
  alerts?: boolean;
  /** Has strategy semantics and emits strategy state/fills. */
  strategy?: boolean;
  /** Can compute on a timeframe other than the chart's. */
  calculationTimeframe?: boolean;
}
```

The core trusts these flags. An engine that advertises a capability must be able
to honor it; a false advertisement is a correctness bug, not a reason for a
fallback.

A capability is a promise about **behavior**, not about the presence of a
method. For example, `streaming: true` means "I keep a persistent context and
can re-execute the tail"; it does not mean "I have a method called stream".

## 8. Handlers and the return path

```ts
interface StudyExecutionHandlers {
  /** Fires on the first run and every re-run / live tick. */
  onOutput(output: StudyOutputDraft): void;

  /**
   * Optional low-latency alert mirror. If used, the same event must not also
   * appear in the host's run record; the host dedupes by event id.
   */
  onAlert?(alert: AlertEvent): void;

  onWarning?(warning: StudyWarning): void;
  onError?(error: Error): void;

  /** A static run finished. Not fired for an open live stream. */
  onDone?(): void;
}
```

`onOutput` is a stream, not a one-shot. Every emission must be a complete,
self-consistent output. The host is allowed to drop an emission that is stale or
invalid; the engine must be able to produce the next one.

The host wraps the output into a `StudyRun`:

```ts
interface StudyRun {
  runId: string;
  instanceId: string;
  sequence: number;
  cause: RunCause;
  mode: "static" | "live";
  dataRevision: string;
  definitionVersion?: string;
  sourceHash?: string;
  output: StudyOutput;
  alerts: AlertEvent[];
  warnings: StudyWarning[];
  diagnostics: StudyDiagnostic[];
  logs?: StudyLogEntry[];
  strategy?: StrategyState;
  roundedTrades?: StrategyTrade[];
  dataTrace?: DataRequestRecord[];
  engine?: EngineRunInfo;
  startedAt: number;
  durationMs?: number;
}
```

The engine does not need to construct `StudyRun`. It returns a **draft**
`StudyOutput` through `onOutput`; the host adds identity, sidecars, and the
run record. This keeps the engine port small and makes the return model
independently testable.

Host stamping rule:

- the engine supplies the scene, sidecars that belong to the run, and a local
  bar-space window;
- the host stamps `instanceId`, `revision.runId`, `revision.sequence`,
  `revision.dataRevision`, `barSpace.startIndex`, `barSpace.endIndex`, and
  `barSpace.chartBarCount` on a deep-cloned copy; the implementation also
  exposes `stampOutputSafe` for a diagnostic result instead of a typed clone
  exception;
- the host validates the stamped copy;
- consumers only ever receive the stamped copy;
- the engine may set placeholders, but placeholders are not authoritative and
  are overwritten.

This makes run identity a host concern, not a language/runtime concern. Strategy
account state and round-trip ledgers are pulled explicitly through
`getContext(["strategy", "trades", "warnings"])` (or delivered as an optional
run sidecar) so an ordinary output does not pay for a deep strategy ledger.

## 9. Context snapshots

`getContext(select?)` returns a copy of the engine's state at the last computed
bar. It is for inspection, not rendering.

```ts
interface EngineContextSnapshot {
  language: string;
  phase: "idle" | "computing" | "streaming";
  barIndex: number;
  meta: StudyMeta;
  /** Named outputs, time-keyed points. */
  plots: Record<string, Array<{ time: number; value: unknown }>>;
  /** Variables keyed by the names written in source. */
  variables: Record<string, unknown>;
  strategy?: StrategyState;
  trades?: StrategyTrade[];
  warnings: StudyWarning[];
}
```

Rules:

- Always a copy; mutating it never touches the engine.
- `variables` uses source names. If a transpiler mangles names, the engine
  un-mangles them and drops scope buckets.
- Never include per-bar series buffers. A snapshot is a point-in-time view, not
  a data export.
- `select` limits extraction cost, especially across a worker.
- A stopped session may return `null` or `idle`.

## 10. Errors, warnings, and isolation

| Condition | Result |
| --- | --- |
| Source parse/compile failure | `prepare` rejects; no instance output; host keeps the instance in an error state. |
| Runtime error during a run | `onError`; the last valid output is marked stale or removed; other studies continue. |
| Missing optional data | Warning/diagnostic; engine applies its declared missing policy; output contains `null`/omits points. |
| Missing required data | Run failure or `pending`, according to the requirement's policy. No fallback values. |
| Output validation failure | Host rejects the run; diagnostic names the element and field; last valid output may remain only with a stale marker. |
| Limit exceeded | Host rejects the run with `limit-exceeded`; no silent truncation. |
| Worker crash/timeout | Host tears down the session, reports an error, and may restart from a checkpoint or a full re-run. |

A failure never blocks the primary chart series or unrelated studies. A failure
never leaves a fabricated output on screen as current.

## 11. Worker transport

The worker is a transport for the same port, not a second engine API.

```text
main ── prepare(reference, instanceId) ───────────▶ worker
main ◀─ prepared | error ───────────────────────── worker

main ── execute(request) ─────────────────────────▶ worker
main ◀─ output | alert | warning | error | done ── worker
main ◀─ dataRequest(symbol, timeframe, range) ───── worker
main ── dataResult(bars | error) ──────────────────▶ worker
main ── update / visibleRange / notifyBars ───────▶ worker
main ── stop ─────────────────────────────────────▶ worker
main ◀─ contextResult ──────────────────────────── worker
```

Rules:

- Everything is structured-cloneable: prepared token, bars, inputs, output,
  alerts, warnings, context snapshots. No functions, DOM, class instances, or
  live references.
- `prepared.token` must be serializable; an engine that cannot serialize its
  token cannot support the worker form.
- Bars are shipped as data for each run. A live session may ship only the tail
  after the last sent bar, but the worker must reconstruct the same canonical
  array.
- Data requests are request/response pairs. The worker never opens a connection.
- Every run carries a `runId` and a `dataRevision`; the main thread rejects a
  result from a superseded generation.
- The worker enforces time/memory/output limits; the main thread validates the
  output again before rendering.
- A worker restart must resume from a checkpoint or replay from a safe point.
  The host never treats a checkpoint as authoritative output.

The full protocol is specified in
[05 — Streaming, lifecycle, and state](./05-streaming-lifecycle-and-state.md#10-worker-protocol).

## 12. Invariants

1. `prepare` is async, data-free, and returns a serializable prepared descriptor.
2. `execute` returns a session synchronously.
3. The engine never fetches the primary series.
4. Secondary data only arrives through a host gateway.
5. Every output emission is a complete `StudyOutputDraft`; the host stamps
   identity before validation/consumption.
6. Every run has a stable `runId` and `dataRevision`.
7. A stopped session emits nothing.
8. `getContext` returns copies, never live references.
9. Capability flags are honest.
10. The worker speaks the same port in serializable messages.
11. Engine-specific state never enters the output.
12. No engine implementation lives in the chart core.

## 13. Acceptance cases

- [ ] A static engine runs once, emits one output, and fires `onDone`.
- [ ] A streaming engine emits repeated complete outputs for forming-bar ticks.
- [ ] A non-streaming engine updates on a live bar by re-running statically.
- [ ] A session created during backfill emits nothing until `'complete'`.
- [ ] A session created after backfill runs immediately.
- [ ] `update` changes inputs and re-emits; `setVisibleRange` re-runs only a
      viewport-dependent script.
- [ ] A worker round-trips prepared token, bars, output, alert, warning, and
      context snapshot without functions.
- [ ] A worker data request reaches the host cache and returns bars.
- [ ] A stale worker result is rejected by `runId`/`dataRevision`.
- [ ] A stopped session's later emissions are ignored.
- [ ] A parse error leaves no output and does not crash the chart.
- [ ] An output validation error is reported per element and is isolated.
