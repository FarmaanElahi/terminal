# Streaming, lifecycle, and state

**Status:** Canonical  
**Owner:** Chart platform  
**Last updated:** 2026-10-26

## 1. Lifecycle at a glance

```text
configure instance
  → prepare source
  → create session
  → run initial history
  → mount output
  → live tick / append / correction / inputs / viewport
  → re-run or tail re-execute
  → validate and publish a new output
  → replay / market switch / stop
  → dispose session
```

The return model is declarative. That does not make streaming optional. The
session owns the state machine; the output is a complete snapshot at each
publish point.

## 2. Run causes

Every `StudyRun` carries why it happened.

| Cause | Meaning | Typical policy |
| --- | --- | --- |
| `initial` | First full run over the supplied history. | Full evaluation. |
| `backfill` | Run over a partial or prepended history. | Defer for stateful engines; progressive engines may paint a partial output. |
| `append` | A new closed bar was appended. | Compute the new bar; keep previous state. |
| `tick` | The forming bar changed. | Restore state before the bar; re-execute the bar. |
| `barClose` | The forming bar became final. | Finalize the bar; snapshot before the next bar. |
| `correction` | A past bar was replaced. | Recompute from the dirty bar, or full replay. |
| `inputs` | An input value changed. | Follow `affects`; full replay for compute/data/history. |
| `props` | A declaration prop changed. | Same as inputs. |
| `viewport` | The visible window changed. | Re-run only viewport-dependent scripts. |
| `market` | Symbol/timeframe/session changed. | Stop, reset, run over the new bars. |
| `replay` | The chart is replaying a cut history. | Run over the cut snapshot; no future data. |
| `resume` | A worker/session resumed from a checkpoint. | Restore, verify, continue. |

A run cause is diagnostic and policy input. It never changes the output schema.

## 3. Bar-change protocol

The existing session control is sufficient:

```ts
session.notifyBars(reason?: "backfill" | "complete"): void;
```

- No reason: a live tick or a new bar at the tail.
- `"backfill"`: older history was prepended and the load is still in progress.
- `"complete"`: the history load finished. Exactly once per load.

The host also publishes `historyState` on `execute`:

- `"backfill"`: the initial snapshot is partial.
- `"complete"` (or absent): the initial snapshot is the history the host has.

### 3.1 What each side guarantees

**Host guarantees:**

- Bars are ascending, deduplicated, and revision-stamped.
- A single `"complete"` follows a backfill, including an aborted or
  genesis-limited load.
- A session created after the load finished never receives a `"complete"`; it
  reads `historyState`.
- A market switch stops the old session before new bars are applied.
- A stale run is rejected by identity and revision.

**Engine guarantees:**

- It reads the current bars at the time of the run, not a stale snapshot.
- It does not emit a final output from a partial prefix.
- It emits a complete `StudyOutputDraft` scene, with
  `barSpace.completeness` set; the host stamps identity.
- It holds or drops a stale run rather than emitting over a new market.
- A stopped session emits nothing.

## 4. Backfill

History loads progressively to keep the chart interactive. A stateful script
over a partial prefix is usually wrong, and re-running once per chunk at full
history cost is wasteful. The engine owns the policy.

### 4.1 Deferred engines

A stateful engine (Pine-style `var` and series history) should:

1. On `execute` with `historyState: "backfill"`, create the session but do not
   run the script body.
2. On `notifyBars("backfill")`, ignore the notification.
3. On `notifyBars("complete")`, run once over the complete history.
4. Emit one output with `barSpace.startIndex = 0`,
   `completeness: "complete"`.

The host keeps the loading placeholder mounted. No partial curve is presented
as final.

### 4.2 Progressive engines

A language designed for incremental prefixes may run on each chunk. It must:

- mark each output `completeness: "partial"` until the completion notification;
- never present a partial output as the final result;
- replace the entire output on completion, not append to a stale prefix;
- accept that the host may blank or fade partial content.

### 4.3 Prepend and indices

A prepend changes chart indices. The model is time-keyed, so value series remain
valid. Index-addressed drawings are not stable across a prepend:

- the engine must re-run or rebase them;
- the host updates `barSpace.startIndex`;
- a drawing that used a run-local index is re-resolved against the new start.

This is why drawings are full snapshots per run, not persistent user drawings.

### 4.4 Host behavior during backfill

- The old output may remain visible only if marked stale/partial.
- A market identity change blanks the old scene before the new bars paint.
- A pending study shows a per-study status, not a fabricated zero line.
- Unrelated studies continue running.

## 5. Tail re-execution

A streaming engine keeps a persistent context. A live tick usually changes only
the forming bar.

```text
state before bar N ── snapshot ──▶ execute bar N ──▶ publish
                                      ▲
tick for bar N ── restore snapshot ───┘
```

Rules:

1. Before executing the last bar, take a state snapshot.
2. On a tick for the same bar, restore that snapshot and re-execute the bar.
3. On a new bar, finalize the previous bar and snapshot before the new last bar.
4. On a correction to bar K, restore the latest snapshot before K (or replay
   from a safe earlier point) and re-execute K..last.
5. On a prepend, discard snapshots and replay; a snapshot cannot be extended
   backward.
6. On an input/data change, reset state and replay.

The snapshot must cover:

- language variables (`var`, `let` where the language persists them);
- TA helper state;
- strategy broker state;
- drawing live set and creation marks;
- result/plot buffers and their lengths;
- market-data series lengths;
- data version.

A snapshot that does not reproduce the full-run result is invalid. The engine
must verify or fall back to a full replay.

## 6. Drawing rollback

Drawings are stateful objects in many languages. A re-executed bar must not
append duplicate drawings.

### 6.1 Engine obligation

Before re-executing bar K, remove every drawing created at or after K. Then
re-execute and emit the final live set.

- A drawing created on the forming bar and then deleted has no tombstone in the
  output.
- A drawing mutated by `line.set_*` is emitted with its final coordinates, not
  its history.
- A drawing set is capped; old drawings are garbage-collected according to the
  engine's limits.

### 6.2 Return obligation

`StudyOutput.drawings` is the **complete live set** after rollback. It is not an
append log and it contains no tombstones.

### 6.3 Host obligation

The host applies drawings atomically per run:

- mount: replace the drawing set;
- patch: replace the drawing set in full;
- never merge a new drawing delta into an old set by position.

reference model's value patch uses the same pattern: drawings are full snapshots per tick
because the set is small and already final. Adopt that rule.

## 7. Plot deduplication

A streaming engine may re-append a plot point for the same bar on each tick. The
neutral output must contain one point per bar time.

Rules:

1. The engine deduplicates by `time`, keeping the **last** evaluation.
2. Points are strictly ascending by time.
3. A duplicate timestamp in `StudyOutput` is invalid. The host rejects the run
   with a `duplicate-point` diagnostic rather than silently picking one.
4. A former point's per-point color, paint flag, and value are replaced
   together. Do not mix a new value with an old color.
5. A plot shifted by `offset` is re-timed to its target slot; it still must not
   collide with an existing point in the same series.
6. A `show_last` window becomes `paint: false`/`value: null` for excluded
   points, not a shortened array that shifts positions.

An engine adapter that receives an append-only internal plot buffer must dedupe
before mapping to `StudyOutput`. This is a required adapter step, not an
optional optimization.

## 8. Snapshots and checkpoints

Three different things share the word "snapshot". Keep them separate.

| Kind | What it is | Consumer | Persisted |
| --- | --- | --- | --- |
| **Output** | `StudyOutput` for one run. | Renderer/legend/scale/pane | No |
| **Context snapshot** | Read-only copy of engine state for inspection. | Inspector, host UI, `script:run` record | No |
| **Checkpoint** | Engine-private serializable state for resume/rollback. | Engine only | No (host may keep in memory) |

### 8.1 Context snapshot

- `getContext(select?)` returns a copy.
- `select` limits extraction cost.
- It reports phase, bar index, meta, plots, source-named variables, strategy,
  trades, warnings.
- It is not the output and must not be rendered as one.
- It is not persisted.

### 8.2 Checkpoint

- Opaque, versioned, serializable.
- Valid only for the same engine version, source hash, inputs hash, and data
  revision family.
- Restoring it must produce the same output as a full run. If not, discard and
  replay.
- The host never inspects it, never renders it, and never persists it as
  authoritative document state.
- A worker may keep a checkpoint to survive a restart.

### 8.3 Output snapshots

- Every `onOutput` emission is a complete `StudyOutputDraft` scene; identity is
  host-stamped.
- The host may compute a patch by diffing against the previous output, but the
  authoritative value is the full output.
- An engine may send deltas over the worker wire only if the main thread
  reconstructs and validates the full output before handing it to consumers.

## 9. Patches and remounts

The host decides how to apply an output.

| Change | Application |
| --- | --- |
| Same element ids, new point values/times | Value patch: update the series tail or replace points by time. |
| Same element ids, new style/display | In-place style update. |
| Added/removed series, family change, pane intent change | Structural remount of the affected elements. |
| Drawings changed | Full drawing-set replacement. |
| Trade set changed | Full trade-set replacement. |
| `barSpace.startIndex` changed | Structural re-resolution of index-addressed drawings. |
| Meta title/legend changed | Legend/meta update, no series remount. |

Rules:

- Ids are the patch key. A missing/renamed id is a structural change.
- Never patch by array position.
- Drawings and trades are replaced, not diffed, in v1.
- A value patch must not change a family or a data shape.
- A remount must preserve the instance, settings dialog state, and pane binding
  unless the host explicitly moves it.

## 10. Worker protocol

The worker is the same port over messages. The protocol is transport, not a
second contract.

### 10.1 Main to worker

```ts
type MainToWorker =
  | {
      kind: "hello";
      protocolVersion: string;
      contractVersion: string;
      engineLanguage: string;
      engineVersion: string;
      limits: StudyLimits;
    }
  | {
      kind: "prepare";
      reqId: number;
      reference: ScriptReference;
      instanceId: string;
    }
  | {
      kind: "execute";
      sessionId: string;
      generation: number;
      prepared: PreparedStudy;
      instanceId: string;
      runId: string;
      sequence: number;
      dataRevision: string;
      market: StudyMarket;
      bars: readonly Bar[];
      barIntervalMs?: number;
      inputs: Record<string, InputValue>;
      props?: Record<string, InputValue>;
      visibleRange?: VisibleBarRange;
      mode: "static" | "live";
      historyState?: "backfill" | "complete";
      limits: StudyLimits;
      /** Gateway availability flags; absent = false. */
      canFetchSeries?: boolean;
      canFetchLowerTimeframe?: boolean;
      canFetchFootprint?: boolean;
    }
  | {
      kind: "update";
      sessionId: string;
      inputs: Record<string, InputValue>;
      props?: Record<string, InputValue>;
      /** Current host data revision for this incremental run. */
      dataRevision?: string;
    }
  | {
      kind: "setVisibleRange";
      sessionId: string;
      range: VisibleBarRange;
      dataRevision?: string;
    }
  | {
      kind: "notifyBars";
      sessionId: string;
      reason?: "backfill" | "complete";
      /** Full snapshot or live tail; omitted means use the session's bars. */
      bars?: readonly Bar[];
      dataRevision?: string;
    }
  | {
      kind: "getContext";
      sessionId: string;
      reqId: number;
      select?: ContextSelect;
    }
  | {
      kind: "dataResult";
      sessionId: string;
      reqId: number;
      revision?: string;
      bars?: readonly Bar[];
      footprint?: readonly FootprintBar[];
      lowerTimeframe?: LowerTimeframeSeries;
      error?: string;
    }
  | { kind: "stop"; sessionId: string };
```

### 10.2 Worker to main

```ts
type WorkerToMain =
  | {
      kind: "helloAck";
      protocolVersion: string;
      contractVersion: string;
      engineLanguage: string;
      engineVersion: string;
      tokenSerializable: boolean;
      gateway: {
        series: boolean;
        lowerTimeframe: boolean;
        footprint: boolean;
      };
      error?: string;
    }
  | {
      kind: "prepared";
      reqId: number;
      prepared?: PreparedStudy;
      error?: string;
    }
  | {
      kind: "output";
      sessionId: string;
      generation: number;
      runId: string;
      dataRevision: string;
      output: StudyOutputDraft;
    }
  | {
      kind: "alert";
      sessionId: string;
      runId: string;
      alert: AlertEvent;
    }
  | {
      kind: "warning";
      sessionId: string;
      warning: StudyWarning;
    }
  | {
      kind: "error";
      sessionId: string;
      runId?: string;
      message: string;
      code?: string;
    }
  | { kind: "done"; sessionId: string; runId: string }
  | {
      kind: "reactsToViewport";
      sessionId: string;
      value: boolean;
    }
  | {
      kind: "contextResult";
      sessionId: string;
      reqId: number;
      snapshot: EngineContextSnapshot | null;
    }
  | {
      kind: "dataRequest";
      sessionId: string;
      reqId: number;
      kindOf: "series" | "lowerTimeframe" | "footprint";
      symbol: string;
      timeframe: string;
      range: BarRange;
      fields?: readonly SeriesField[];
      session?: string;
      adjustments?: "raw" | "split" | "dividend";
      alignment?: string;
      computationTimeframe?: string;
      waitForClose?: boolean;
    };
```

### 10.3 Protocol rules

- All payloads are structured-cloneable plain data. No functions, DOM, class
  instances, or live references.
- `prepared.token` is serializable; if it is not, the engine cannot support the
  worker form.
- The handshake negotiates protocol/contract major versions and tells the worker
  which gateways exist. A missing gateway is a capability value, not a request
  failure.
- `execute` carries the run identity used to stamp the returned output; the host
  still overwrites/validates it.
- Bars are shipped as data. A live session may ship only the tail at/after the
  last sent bar, but the worker reconstructs the canonical array.
- A `dataRequest` is always answered or timed out. The worker never fetches.
- `generation` and `runId` reject stale output. A result whose generation does
  not match the current session is dropped.
- The worker coalesces bar changes while a run is in flight: mark dirty, run
  once with the newest snapshot. Live sessions bypass static pending-run
  bookkeeping; they stream.
- The main thread validates every output again before rendering.
- A worker crash/timeout tears down the session and reports an error; it does
  not leave a half-updated scene. Restart from a checkpoint or a full replay.

## 11. Replay, viewport, market, and inputs

### 11.1 Replay

- The host supplies bars cut at the replay cursor. Future bars are absent, not
  hidden.
- The engine runs over the cut snapshot. It must not read `getBars()` beyond
  what is supplied.
- Alerts on historical replay bars are suppressed by default. The host may
  enable replay alerts explicitly; the event carries `cause: "replay"` and is
  still deduped.
- On seek/reset, the session is reset or replayed from the new cut.
- On replay end, the live session is recreated over the full bars.

### 11.2 Viewport

- The host debounces viewport changes and calls `setVisibleRange`.
- Only `reactsToViewport` scripts re-run.
- A viewport run emits a complete draft scene with `cause: "viewport"`.
- It does not change persisted state and does not create a new alert unless the
  script explicitly does so.
- A viewport-dependent script is not streamed live in the default host policy;
  it uses static re-runs.

### 11.3 Market switch

- Stop the old session.
- Blank the old scene before the new bars paint.
- Do not apply an in-flight output from the old market.
- Create a new session over the new symbol/timeframe/session.
- Invalidate alignment and checkpoints. The raw data cache may be keyed by
  symbol/timeframe and reused.
- Persisted instance configuration survives; output does not.

### 11.4 Input and prop changes

- `affects: "style"` may update presentation without a full calculation.
- `affects: "compute"` replays from the earliest affected bar.
- `affects: "history"` reloads warmup before replay.
- `affects: "data"` replans and reloads secondary data.
- `affects: "placement"` is host-only; the engine output does not change.
- A schema change (an input added/removed by a code update) preserves values
  whose keys still exist and drops stale keys. It never silently maps by
  position.

## 12. Stale-run rejection

Every run has identity:

```text
instanceId + runId + dataRevision + sequence
```

`generation` is transport/session state, not part of `StudyRun` identity. The
worker uses it to discard messages from a superseded connection/run cycle. The
host rejects a run when:

- the instance was removed;
- the session was stopped or replaced;
- the market/timeframe/session generation changed;
- the data revision is older than the current revision in a way that affects
  the output;
- the run was produced for a different `prepared` token/source hash;
- the output fails validation.

Rejection is silent to the chart but recorded as a diagnostic. It never paints
a stale scene over new bars.

## 13. Alert deduplication

- Alert event ids are deterministic:
  `(instanceId, declarationId, barTime, occurrenceIndex)`.
- A re-evaluated forming bar does not re-deliver the same event.
- Historical runs do not announce alerts unless replay alerts are enabled.
- An engine may emit an alert through `onAlert` before its output; the host
  dedupes by id. Do not deliver the same event twice.
- Alert delivery, permissions, and rate limits belong to the alert host.

## 14. Strategy continuity

- The broker state is part of the pre-bar checkpoint.
- Restoring a checkpoint must not duplicate fills or round trips.
- `StudyOutput.trades` is the complete fill set for the run; the host replaces
  it, not appends by position.
- `StudyRun.strategy` is the account at the last computed bar.
- `StudyRun.roundedTrades` is selected explicitly; a deep backtest ledger is
  large.
- A strategy script and an indicator script share the same session mechanics;
  only the broker state and output families differ.

## 15. Invariants

1. Every emission is a complete `StudyOutputDraft` scene; the host-stamped copy
   is the only consumer-visible `StudyOutput`.
2. A final output is never produced from a partial history prefix.
3. A prepend invalidates index-addressed drawings and checkpoints.
4. A re-executed bar rolls back drawings created at or after it.
5. A duplicate plot timestamp is invalid.
6. A drawing output is a complete live set, not a delta.
7. A context snapshot is a copy; a checkpoint is opaque.
8. A stopped session emits nothing.
9. A stale run is rejected by identity and revision.
10. Alerts are not re-delivered for the same event id.
11. Strategy state is restored with the pre-bar checkpoint.
12. The worker protocol is fully serializable and generation-checked.

## 16. Acceptance cases

- [ ] Stream three ticks on the forming bar: the output has one point for that
      time, with the last value and color.
- [ ] Create a drawing on the forming bar, tick again, then delete it: the final
      output has no drawing and no tombstone.
- [ ] Start a session during backfill: no output is emitted until `"complete"`;
      then one full output with `startIndex: 0`.
- [ ] A progressive engine emits `completeness: "partial"` during backfill and
      one `"complete"` output at the end.
- [ ] A prepend shifts `barSpace.startIndex`; a `bar_time` drawing stays on its
      bar; a `bar_index` drawing is re-resolved or rejected.
- [ ] A correction to bar K replays K..last and produces no duplicate points.
- [ ] A viewport change re-runs only the viewport-dependent script; the output
      cause is `viewport`.
- [ ] A market switch blanks the old scene and drops an in-flight old output.
- [ ] A stale worker result is rejected by generation.
- [ ] A context snapshot mutation does not affect the next output.
- [ ] A checkpoint restore produces the same output as a full replay.
- [ ] A strategy checkpoint restore does not duplicate fills.
- [ ] A replay run sees no future bars and suppresses historical alerts.
- [ ] A worker data request times out without hanging the session.

## 17. Open questions

| Question | Why it matters | Current position |
| --- | --- | --- |
| Should the host expose a checkpoint API on the session? | It would simplify worker restart but expands the port. | No; keep checkpoints engine-internal. |
| Should drawings support incremental deltas? | Full replacement can be expensive for hundreds of drawings. | v1 full replace; optimize later if measured. |
| Should output patches be part of the engine contract? | It would reduce worker payloads but risks divergence. | No; engine emits full output; host diffs. |
| How long may a partial backfill output remain visible? | UX vs correctness. | Mark stale; never present as final. |
| Should bar-change carry a dirty range? | It would help corrections. | Add as an optional host hint later; not required for the boundary. |
