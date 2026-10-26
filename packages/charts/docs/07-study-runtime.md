# Study / scripting runtime: deferred decision

> **Output-model notice:** The runtime seam and evaluation criteria in this
> document remain useful. The “current output contract” section is historical:
> optional per-plot OHLC arrays, single-value shape inference, and the old
> `StudyResult` sidecar bag are removed by
> [`docs/features/indicator/00-first-principles.md`](../../../docs/features/indicator/00-first-principles.md).
> Do not implement a new indicator output family against this document.

**Status: deliberately undecided.**
The chart engine can ship its 41 built-in studies with native calculations. A scripting runtime is a separate product capability with its own license, security, compatibility, and operational risks. Do **not** block the chart recreation on this choice.

This document defines the interface seam, the evaluation criteria, and the bake-off plan to run **after** the chart foundation (through P4) is signed off.

---

## 1. Why this is separate

The chart needs:

- a stable study/plot contract;
- correct native calculations for the built-ins;
- inputs/plots/fills/panes;
- incremental updates and worker evaluation;
- error isolation.

A scripting runtime adds:

- a language and execution semantics;
- a public/private script API;
- loops, arrays, maps, requests, and security isolation;
- third-party license obligations;
- a compatibility promise for user scripts;
- debugging, versioning, and migration;
- resource limits (CPU, memory, output size).

Those are product/platform decisions, not renderer decisions. Coupling them early would freeze the wrong abstraction.

---

## 2. The seam

The chart talks to studies through a runtime-agnostic contract:

```ts
interface StudyRuntime {
  readonly id: string;
  readonly version: string;

  validate(source: ScriptSource, context: RuntimeContext): ValidationResult;
  compile(source: ScriptSource, context: RuntimeContext): Promise<CompiledStudy>;
  execute(
    compiled: CompiledStudy,
    input: StudyExecutionInput,
    signal: AbortSignal
  ): Promise<StudyExecutionResult>;
  dispose(compiled: CompiledStudy): void;
}

interface StudyExecutionInput {
  bars: ReadonlyArray<Bar>;
  inputs: Readonly<Record<string, unknown>>;
  symbol: SymbolInfo;
  timeframe: Timeframe;
  session: SessionInfo;
  visible: { from: number; to: number };
  previous?: StudyExecutionResult; // incremental hint
}

interface StudyExecutionResult {
  plots: StudyPlotResult[];        // aligned series, markers, fills, shapes
  fills?: StudyFillResult[];
  drawings?: RuntimeDrawing[];
  alerts?: RuntimeAlertDefinition[];
  logs?: RuntimeLogEntry[];
  diagnostics?: RuntimeDiagnostic[];
  meta: { runtime: string; version: string; durationMs: number; peakMemory?: number };
}
```

### Current output contract

The native runtime now produces the same rich result a future script runtime
must produce: numeric series, synthetic OHLC series, per-bar colors/dashes/
text, source `barcolor` component overrides, background flags, static
levels/fills, and indicator drawing events (`line`, `label`, `box`, `table`).
A plot declares or implies `valueShape` (`scalar` or `ohlc`); the settings UI
and compare capability use that shape rather than hardcoded study names.
Alert operands are restricted to scalar numeric plot outputs.

### Rules

- The runtime may only produce data, plots, fills, drawings, alerts, logs, and diagnostics. It cannot touch the DOM, network, storage, or the chart instance.
- Execution happens in a worker with a timeout and memory/capability limits.
- Results are validated against the plot schema before the renderer sees them.
- The chart's native studies implement the same result shape internally, so the renderer and legend do not branch on runtime.
- A runtime failure marks the study errored and leaves the chart alive.
- No runtime is bundled until the decision gate and legal review are complete.

### Native adapter

```ts
class NativeStudyRuntime implements StudyRuntime {
  // built-ins are registered as pure calculators, not scripts
  async execute(compiled, input, signal) {
    const definition = registry.get(compiled.id);
    const result = definition.calculate(buildContext(input), input.inputs);
    return toRuntimeResult(result, definition);
  }
}
```

This keeps the built-ins fast and deterministic while proving the seam a future runtime will use.

---

## 3. Options

| Option | What it means | Strengths | Risks / costs |
| --- | --- | --- | --- |
| **A. Native only (launch)** | 41 built-ins as pure TS; no user scripting | Fastest, safest, smallest, no license risk; covers the chart recreation | No custom scripts; users coming from Pine-like workflows lose that capability |
| **B. PineTS (leading candidate)** | Pine-compatible runtime compiled/evaluated in a worker | Familiar language; existing ecosystem/mental model; potentially faster to custom studies | License/distribution terms must be reviewed (AGPL/commercial); compatibility gaps; performance/worker memory; API stability; debugging; long-term maintenance |
| **C. Existing in-house runtime** | Reuse the current script engine behind the seam | Known behavior; existing scripts may port | Coupling to old architecture; unknown licensing/provenance; maintenance; may not fit the plot schema |
| **D. Build our own runtime** | A small, purpose-built language/API for Atlas | Control, licensing, performance, exact semantics | Highest cost; needs language design, debugger, security, compatibility, docs; likely a multi-quarter effort |
| **E. Hybrid** | Native built-ins + optional external runtime behind a flag | Ship the chart without blocking; add scripting after validation | Two paths to maintain; must keep result semantics aligned |

**Current working assumption:** ship native-only for the chart recreation, design the seam, then run a bake-off. Do not commit to PineTS or any runtime in the chart plan. The leading candidate may be PineTS, but “leading” is not “chosen.”

---

## 4. Evaluation criteria

Score each option 1–5 with evidence; weights are proposed, not final.

| Criterion | Weight | Questions |
| --- | --- | --- |
| License/distribution | 20% | Can we bundle and distribute it in our product and on-prem/embedded? Any copyleft, attribution, commercial terms? |
| Semantic compatibility | 18% | Does it support the constructs our users rely on (series, loops, `security`, `request`, arrays, alerts, drawings)? What breaks? |
| Performance | 15% | Compile/execute time, memory, 50k bars, multiple scripts, worker overhead, incremental updates? |
| Security/isolation | 12% | Can it be sandboxed? CPU/memory limits? Network/storage disabled? Escape analysis? |
| API/plot model fit | 10% | Can it emit our plots/fills/drawings/alerts without hacks? |
| Maintenance/ecosystem | 8% | Release cadence, TypeScript support, community, debugging, docs, testability? |
| Incremental updates | 7% | Recompute tail vs full; stateful series; replays; streaming? |
| Migration | 5% | Can existing scripts be converted? What tooling/report is needed? |
| Operability | 5% | Logs, errors, versions, feature flags, canary, metrics? |

### Must-pass gates (any option)

- License review approved for the intended distribution model.
- No network/storage access from user scripts.
- Timeout/cancellation and output-size limits.
- Deterministic results for fixed inputs.
- Errors are isolated and typed.
- The chart remains responsive while scripts run.
- A documented compatibility matrix and migration story.

---

## 5. Bake-off plan (after P4 sign-off)

**Duration:** 3–4 weeks, timeboxed.
**Inputs:** a representative script corpus (with permission), the 41 built-in formulas as a ground truth, and 50k-bar fixtures.

### Phase 1 — Paper evaluation (3–5 days)

- License review with legal.
- API/semantics matrix: series, math, loops, arrays, maps, `security`/multi-symbol, `request`/data access, alerts, drawings, `var`/state, `strategy`-like features.
- Security model and sandbox options.
- Integration effort estimate.

### Phase 2 — Executable spikes (2 weeks)

Build the same five scripts on each viable candidate:

1. A moving-average crossover with a fill and alert.
2. A multi-timeframe request (e.g. daily RSI on an intraday chart).
3. A stateful trailing stop/Supertrend.
4. A volume-profile-like calculation with arrays/loops.
5. A drawing/alert-heavy script.

Measure:

- compile/execute p50/p95 on 50k bars;
- memory peak;
- incremental tail update support;
- output correctness vs native;
- error behavior and cancellation latency;
- worker integration effort;
- lines of glue code and API friction.

### Phase 3 — Product/ops review

- Compatibility gaps and migration effort.
- Support/debugging story.
- Version pinning and rollback.
- Cost (license, infrastructure, maintenance).
- Security review.
- Decision memo with scores and dissenting views.

### Phase 4 — Decision gate

Pick one:

- **A. Native only for launch**, revisit later.
- **B. PineTS** behind the seam, with a compatibility layer and legal sign-off.
- **C. Existing runtime** behind the seam.
- **D. Build our own**, with a funded multi-quarter program.
- **E. Hybrid**, with an explicit maintenance plan.

The decision is recorded as an ADR; the chart plan does not wait for it.

---

## 6. Compatibility semantics to define before any runtime ships

- **Series model:** indexing, `[1]` history, `var`/state persistence, `na` propagation.
- **Execution cadence:** once per bar, intrabar updates, bar close, replay.
- **Data access:** current symbol/timeframe, multi-timeframe requests, lookahead policy, session filtering.
- **Inputs:** numbers, sources, timeframes, symbols, colors, booleans, enums; UI schema and defaults.
- **Outputs:** plots, fills, markers, shapes, text, drawings, alerts; z-order and pane assignment.
- **Limits:** max bars, max loops, timeout, memory, output series, logs.
- **Determinism:** seeded math, timezone, no wall clock/network/randomness unless explicitly exposed.
- **Errors:** compile vs runtime diagnostics with line/column, warnings, partial results.
- **Versioning:** script version, engine version, migration, deprecation.
- **Security:** no DOM/network/storage; capability allowlist; audit logs.
- **Replay:** no look-ahead; alerts evaluated at the replay cursor.

---

## 7. Operational requirements (any runtime)

- Worker pool with a queue, cancellation, and per-script timeout.
- CPU/memory telemetry by script and user.
- Result validation and size limits (e.g. max plots, points, drawings).
- Feature flag per runtime and per cohort.
- Error reporting with script hash/version, not raw user data.
- A script linter/formatter and a safe “examples” library.
- Versioned compatibility fixtures run in CI.
- A kill switch that disables custom scripts without disabling native studies.

---

## 8. Recommendation for this phase

1. **Ship the chart with native built-ins.** The 41-study inventory is fully specified and does not require an external runtime.
2. **Freeze the `StudyRuntime` seam now** (this document).
3. **Do not bundle PineTS or any runtime** in the chart recreation.
4. **Run the bake-off after P4**, with legal and security at the table.
5. Treat “Pine-compatible” as a hypothesis to validate, not a product promise.

The chart plan is intentionally complete without this decision. The runtime can be added behind a feature flag without changing the renderer, drawing engine, data model, or UI shell.
