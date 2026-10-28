# Worker DO — the container

**File (target):** `apps/web/src/server/container/TerminalDO.ts`
**Binding:** `TERMINAL_DO` · **Instance:** `idFromName("market:india")`
**Replaces:** `ScannerDO` (Phase 6), `ChartDO` (deleted), `AlertsDO` (deleted)

---

## 1. What the container is

A container is a process. `TerminalDO` is one process that:

- hydrates state on wake,
- owns the clock (the scheduler),
- owns the client sockets,
- owns the outbound sockets,
- routes messages to engines,
- persists state.

It does **not** know what a candle is. It does not compile formulas, parse ticks, or decide when the
market opens. Those are engine concerns.

| Container owns | Engine owns |
|---|---|
| `setAlarm` / `deleteAlarm` | What work exists and when it is due |
| `ctx.acceptWebSocket` / attachments | The application protocol on the socket |
| `ctx.storage` + R2 access | Which fields to persist and when to call save |
| Provider lifecycle (connect/disconnect) | Tick normalisation, dedupe, bar patching |
| Error containment per invocation | Evaluation, membership, broadcast cadence |
| Budget counters | — |

The dividing line is: **the container may be replaced by a different runtime (Node, Bun, a test
harness) without touching an engine.** If an engine file imports `cloudflare:workers`, the boundary
is broken.

---

## 2. Class skeleton

```ts
import { DurableObject } from "cloudflare:workers";
import type { Env } from "../env.js";
import { Scheduler } from "./scheduler.js";
import { ClientSockets } from "./sockets.js";
import { ScannerEngine } from "../engine/scanner/ScannerEngine.js";
import { R2Snapshots } from "../adapters/r2-snapshots.js";
import { UpstoxProvider } from "../adapters/upstox.js";

export class TerminalDO extends DurableObject<Env> {
  private readonly sockets: ClientSockets;
  private readonly scheduler: Scheduler;
  private readonly engine: ScannerEngine;
  private ready = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);

    this.sockets = new ClientSockets(ctx);
    this.scheduler = new Scheduler(ctx.storage);

    this.engine = new ScannerEngine({
      market: "india",
      snapshots: new R2Snapshots(env.SYMBOLS_BUCKET),
      provider: new UpstoxProvider(env, { maxInstruments: 5_000 }),
      clients: this.sockets.port(),
      clock: { now: () => Date.now() },
      log: (e) => console.log(JSON.stringify(e)),
    });

    // One gate for everything: no message is processed before this resolves.
    ctx.blockConcurrencyWhile(async () => {
      const snapshot = await this.engine.restore();   // R2 → matrix + sessionDate
      this.sockets.restore(snapshot.subscriptions);    // hibernated clients
      this.registerWork();                             // code-defined registry
      await this.scheduler.plan();                     // next alarm from persisted due times
      this.ready = true;
    });
  }
}
```

`blockConcurrencyWhile` is the only correctness guarantee on wake. It must do **all** hydration
before any message is dispatched; otherwise a scan can read a half-loaded matrix.

---

## 3. Lifecycle and the wake protocol

There is no shutdown hook. Every wake must behave identically.

```
wake (constructor)
  ├─ restore snapshot from R2
  │    ├─ 1 Class B read, 32 MB, ~15–30 ms
  │    └─ sessionDate, symbols[], instruments (cached)
  ├─ restore hibernated client sockets from attachments
  │    └─ rebuild subscriptions WITHOUT evaluating (client already has a view)
  ├─ rebuild the work registry from code
  ├─ merge persisted due times (storage key `schedule:v1`)
  └─ plan the next alarm

if session is open and provider is not connected:
      connect provider, REST prefetch, then serve
```

### Invariants

1. **Nothing in memory is trusted.** The matrix always comes from R2, never from a previous life.
2. **Resume is idempotent.** Running the wake path twice produces the same state.
3. **Restoring a client socket never sends a message.** The client keeps its cached view until the
   first real tick produces a diff.
4. **The provider is connected only inside the session window.** Opening it on wake at 23:00 would
   pin the object for 15 minutes for no reason.
5. **A missed job runs at most once.** If the object was asleep for three periods, run one catch-up,
   then align to the next boundary. Never replay N times.

### What survives what

| Thing | Eviction | Deploy | Hibernation |
|---|---|---|---|
| Hibernatable client WS | survives | terminated (client reconnects) | survives |
| Outbound provider WS | **dies** | dies | dies (an open socket prevents hibernation) |
| In-memory matrix | dies | dies | dies |
| Alarm | survives | survives | survives |
| `ctx.storage` | survives | survives | survives |
| Attachments | survive | survive | survive |

The provider socket is the one thing that is *never* durable. The wake path must always call
`provider.ensureConnected()`.

---

## 4. The scheduler

### 4.1 Model

Modules do not set alarms. They declare **when they next need to run**. The scheduler owns the single
alarm and runs only what is due.

```ts
export interface WorkItem {
  readonly id: string;                 // stable; registry is keyed by it
  readonly priority?: number;          // lower runs first
  readonly everyMs?: number;           // periodic
  readonly atMs?: number;              // one-shot (absolute, UTC ms)
  run(ctx: WorkContext): Promise<void>;
}

export interface WorkContext {
  readonly now: number;
  readonly signal: AbortSignal;        // fires at the per-item deadline
  log(event: Record<string, unknown>): void;
}
```

```ts
class Scheduler {
  private readonly next = new Map<string, number>(); // id → dueAt

  /** Called by modules. Overwrites that module's own due time. */
  schedule(id: string, dueAt: number): void { /* validate, clamp, plan */ }

  /** Min due time across all work, or null when nothing is pending. */
  plan(): Promise<void> {
    const due = Math.min(...this.next.values());
    if (!Number.isFinite(due)) return this.storage.deleteAlarm();
    return this.storage.setAlarm(Math.max(due, Date.now() + 1_000));
  }

  async tick(now: number): Promise<void> {
    const due = [...this.next.entries()]
      .filter(([, at]) => at <= now)
      .sort((a, b) => this.priorityOf(a[0]) - this.priorityOf(b[0]));

    for (const [id] of due) await this.runOnce(id, now);  // sequential, contained
    await this.persist();
    await this.plan();
  }
}
```

### 4.2 Alarm policy: fixed inside, dynamic outside

| Window | Alarm | Effect |
|---|---|---|
| **Session** (09:00–16:05 IST) | `session-tick` every **30 s** | Predictable; the object stays resident (~3,188 GB-s). |
| **Outside session** | Earliest due job only | Object hibernates between jobs (~0 GB-s). |
| **Nothing pending** | `deleteAlarm()` | True hibernation. |

The `session-tick` item itself is registered only while the session is open. It is what turns
"dynamic" into "fixed" during trading, without a second code path.

```ts
function registerWork(): void {
  this.scheduler.define({ id: "session-tick", everyMs: 30_000, run: () => this.onSessionTick() });
  this.scheduler.define({ id: "quotes-refresh", everyMs: 30_000, run: () => this.refreshQuotes() });
  this.scheduler.define({ id: "flush", everyMs: 2_000, run: () => this.engine.flush(Date.now()) });
  this.scheduler.define({ id: "snapshot-save", everyMs: 300_000, run: () => this.saveSnapshot() });
  this.scheduler.define({ id: "telemetry", everyMs: 60_000, run: () => this.logTelemetry() });
  this.scheduler.define({ id: "eod", cron: { tz: "Asia/Kolkata", hour: 16, minute: 5, days: [1,2,3,4,5] }, run: () => this.runEod() });
}
```

Note `flush` at 2 s does **not** imply a 2 s alarm. The alarm stays at 30 s; flush is normally driven
by ticks. The scheduler entry is a safety net for "ticks stopped but state is dirty", and it is
cheap because `flush` returns immediately when nothing is dirty.

### 4.3 The registry

| Job | Period / time | Purpose | Cost |
|---|---|---|---|
| `session-tick` | 30 s, in-session | Keep resident, check provider health, flip session state | 850 alarms/day |
| `quotes-refresh` | 30 s, in-session | REST OHLCV reconciliation (7 subrequests) | 850 invocations |
| `flush` | 2 s (tick-driven) | Drain dirty scanners | negligible |
| `snapshot-save` | 5 min, in-session | Survive an eviction mid-day | 1 R2 put/5 min |
| `telemetry` | 60 s | Log tick rate, source, memory | negligible |
| `session-open` | 09:00 IST | Connect provider, prefetch | 1/day |
| `session-close` | 16:05 IST | Disconnect provider, final save | 1/day |
| `eod` | 16:05 IST (cron → RPC) | TradingView download, prune, persist | 1/day |
| `holiday-refresh` | weekly | Refresh the trading calendar | 1/week |

### 4.4 Edge cases

These are the ones that will actually bite. Each has a defined behaviour.

| # | Edge case | Behaviour |
|---|---|---|
| 1 | **Alarm delivered late** (seconds to minutes) | Treat as "at or after". Run due work once, never N times. |
| 2 | **Alarm delivered early** (clock skew) | If `now < dueAt`, re-plan without running. Guard with a 1 s floor in `setAlarm`. |
| 3 | **A job throws** | Catch, log `{id, error}`, schedule the next run with exponential backoff (max 5 min). Never let one job kill the tick. |
| 4 | **A job runs long** | Per-item soft deadline (`AbortSignal`). Alarms have a **15 min wall**; anything longer must be an RPC, not a job. |
| 5 | **Two modules schedule at once** | `schedule(id, …)` is last-write-wins per id. Different ids never interfere. |
| 6 | **`setAlarm` overwritten** | Impossible by construction: only `Scheduler` calls it. Enforced by lint + review. |
| 7 | **Storage write fails** | Keep the in-memory schedule; retry on the next tick. The alarm is already set for the in-memory minimum. |
| 8 | **Deploy in the middle of a job** | The job is killed. Because every job is idempotent, the next wake re-runs it. |
| 9 | **Object evicted with work overdue** | On wake, `plan()` sees `dueAt < now`, the first alarm fires immediately, one catch-up run. |
| 10 | **Duplicate registration on wake** | `define()` is idempotent by `id`. |
| 11 | **Clock jump (NTP)** | Recompute everything from `Date.now()` at the start of each invocation. Never cache "now". |
| 12 | **DST / timezone** | All persisted times are UTC ms. IANA zone is used only to compute session boundaries and cron times. India has no DST; the US does. |
| 13 | **Holiday** | `isTradingDay` is consulted by `session-open`; if false, the session jobs are not registered and the object sleeps. |
| 14 | **Missed session-open** (deploy at 09:10) | On wake, if the session is open, connect immediately and prefetch. `session-open` is a convenience, not a prerequisite. |
| 15 | **No work pending** | `deleteAlarm()`. Leaving a stale alarm is how objects stay resident for no reason. |
| 16 | **Job re-entrancy** | `tick` is sequential. If a job calls `schedule()` for itself, it only affects the *next* run. |
| 17 | **Two container versions during deploy** | RPC surface is versioned (`/v1/...` semantics via message `v` field). Old clients get a 409 and reconnect. |
| 18 | **Alarm storm** (bug sets a 1 s alarm) | Guard in `schedule()`: `dueAt >= now + 1_000`; a 30 s floor for periodic items; log a warning if a periodic item is < 10 s. |
| 19 | **Session boundary during a slow job** | Session state is derived from `Date.now()` inside each job, never cached at process level. |
| 20 | **Provider connected outside session** (manual RPC) | The container disconnects it after the call if the session is closed. |

### 4.5 Why not a 30 s alarm 24/7?

It would work (10,800 GB-s, 83%), but it burns budget for nothing and leaves only 2,200 GB-s of
headroom — one more resident object, or one memory bug, and the account is capped again. The
inside/outside split keeps the same predictability during trading and costs nothing at night.

---

## 5. Client sockets

### 5.1 Handshake

```ts
if (req.headers.get("Upgrade")?.toLowerCase() === "websocket") {
  const { 0: client, 1: server } = new WebSocketPair();
  this.ctx.acceptWebSocket(server);            // hibernatable, never ws.accept()
  return new Response(null, { status: 101, webSocket: client });
}
```

### 5.2 Attachments

Every socket carries its subscriptions, so a hibernation wake can rebuild without a round-trip:

```ts
interface SocketAttachment {
  readonly subs: Record<string, ScanRequest>;   // subId → request
  readonly tickSymbols: string[];
  readonly v: 2;
}
```

Attachments are capped at 2 KB per socket. If a subscription set can exceed that, store a
`subId` and keep the request in `ctx.storage` keyed by socket id.

### 5.3 Keepalive without cost

There is **no application-level ping**. Instead:

```ts
this.ctx.setWebSocketAutoResponse(
  new WebSocketRequestResponsePair("ping", "pong"),
);
```

The edge answers `ping` with `pong` without waking the object, without duration, and without a
request. If the client needs a liveness check, this is it.

### 5.4 Close handling

```ts
async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
  this.sockets.remove(ws);           // drop subscriptions, update demand
  this.engine.onClientGone(ws);
  ws.close(code, reason);
}
```

Do **not** call `refreshFeedDemand`-style logic that can throw here (the old code sends an
uncorrelated `{type:"error"}` if `subscribe` throws — see §7).

---

## 6. RPC surface

The container exposes a small, versioned API. Everything else goes over the WebSocket.

| Method | Caller | Purpose | Bounded? |
|---|---|---|---|
| `scan(req)` | Worker `/api/screener/scan` | One-shot scan | yes, in-memory |
| `status()` | `/api/health` | Engine + budget snapshot | yes |
| `eod()` | cron 16:05 IST | EOD routine | **no** (RPC wall is unlimited) |
| `snapshotSave()` | cron / manual | Persist matrix | yes |
| `bootstrap(symbols?)` | manual | Full rebuild | **no** |
| `reset()` | manual | Drop sockets, evacuate | yes |

Rules:

- `scan` must be pure: no provider connect, no persistence. Freshness comes from the last tick or
  the last REST refresh; if neither is recent, return `snapshotAgeMs` and let the client decide.
- `eod` and `bootstrap` are the only long operations. They are called by cron, never by a user
  request, and never from an alarm.
- Every response includes `v: 2` and `tookMs`.

---

## 7. Error model

The current failure that makes the screener look "broken" is an error with no correlation id:

```ts
catch (err) {
  ws.send(JSON.stringify({ type: "error", message: ... }));  // no id
}
```

The client waits for `scan_result` with its `id`, times out after 10 s, and reports
"Scanner query timed out". The user cannot tell a bug from a slow network.

**New rule: no message is sent without the `id` that caused it.**

```ts
type ServerMessage =
  | { v: 2; type: "scan_result"; id: string; subId?: string; data: ScanResponse }
  | { v: 2; type: "scan_update"; subId: string; data: ScanResponse }
  | { v: 2; type: "error"; id: string; code: ErrorCode; message: string; retryable: boolean }
  | { v: 2; type: "pong"; ts: number };
```

Error codes: `BAD_REQUEST`, `NOT_READY`, `SESSION_CLOSED`, `PROVIDER_DOWN`, `BUDGET_GUARD`,
`INTERNAL`. `retryable` tells the client whether to back off or surface the error.

---

## 8. Contract with the ScannerEngine

This is the integration point. The container never reaches into engine internals.

```ts
export interface ScannerEnginePort {
  /** Load R2 → matrix. Returns the snapshot the client sockets need. */
  restore(): Promise<{ sessionDate: string; subscriptions: SocketAttachment[] }>;

  /** Called on every normalised tick, in order. */
  onTick(tick: NormalizedTick): void;

  /** Called by the 30 s session job. Handles session transitions + health. */
  onSessionTick(now: number): Promise<void>;

  /** Drain dirty subscriptions. Safe to call at any frequency. */
  flush(now: number, force?: boolean): void;

  /** One-shot scan. Pure and synchronous against the matrix. */
  scan(req: ScanRequest): ScanResponse;

  /** Client protocol. */
  subscribe(client: ClientHandle, req: ScanRequest, subId: string): Promise<void>;
  unsubscribe(client: ClientHandle, subId?: string): void;
  onClientGone(client: ClientHandle): void;

  /** Persistence. */
  snapshot(): Promise<{ bytes: ArrayBuffer; meta: SnapshotMeta }>;
  persist(): Promise<void>;

  /** Health. */
  status(): EngineStatus;

  /** Long jobs. */
  runEod(): Promise<EodResult>;
  bootstrap(symbols?: string[]): Promise<BootstrapResult>;
}
```

`ClientHandle` is an opaque object supplied by the container:

```ts
export interface ClientHandle {
  readonly id: string;
  send(message: ServerMessage): void;   // must never throw
  isOpen(): boolean;
}
```

The engine calls `send` and nothing else. It never sees a `WebSocket`, never sees `ctx`, never sees
`env`.

### Who calls what, when

| Moment | Container | Engine |
|---|---|---|
| Wake | hydrate R2, restore sockets, plan alarm | `restore()` |
| First tick of session | — | shift ring (once), set `sessionDate` |
| Tick | route to engine | `onTick()` → patch → mark dirty |
| 30 s | `session-tick` | `onSessionTick()` → health, transitions |
| 2 s / on tick | — | `flush()` → diff broadcast |
| Client scan | parse + route | `scan()` |
| Client subscribe | accept + attach | `subscribe()` → initial evaluation |
| 16:05 | cron → `eod()` | `runEod()` → download → persist |
| Eviction | nothing (no hook) | nothing (state already persisted) |

---

## 9. Memory

| Phase | Resident |
|---|---:|
| Steady state (daily-only matrix + runtime) | ~43 MiB |
| During `snapshot()` (one copy) | ~73 MiB |
| During EOD (download buffers) | ~93 MiB |

Rules:

- The matrix is the only large allocation. Never hold two copies outside the save path.
- `exportSnapshot()` must write in place or stream after Phase 5. Until then, the copy is budgeted
  and the peak is measured in `/api/health`.
- Growth: `ensureCapacity` adds 32 slots (320 KB). At 3,900 symbols, stop and log `BUDGET_GUARD`
  rather than OOM at 09:20.
- Never cache scan responses whose symbol count grows unboundedly (`SnapshotCache` is capped at 10k).

---

## 10. Deploy and migrations

Migrations are **immutable**. Never edit an existing tag.

```jsonc
// Phase 1: delete the dormant objects. Irreversible — back up first.
{ "tag": "v8", "deleted_classes": ["AlertsDO", "ChartDO"] }

// Phase 6: name the container. New class, new namespace.
{ "tag": "v9", "new_sqlite_classes": ["TerminalDO"] }

// Phase 7: retire the old name once TerminalDO is live and drained.
{ "tag": "v10", "deleted_classes": ["ScannerDO"] }
```

Rules from the repo guide, restated because they are easy to get wrong:

1. Every class in a migration must be exported from the Worker entrypoint at that moment —
   including classes being deleted.
2. `env.prod` overrides top-level bindings. Update **both** or the binding silently disappears in
   production.
3. Deletion destroys storage permanently. Export anything you need first.
4. A DO is shut down on every deploy; WebSockets are terminated and clients reconnect.

---

## 11. Observability

`GET /api/health` returns:

```json
{
  "v": 2,
  "engine": {
    "ready": true,
    "stockCount": 3186,
    "ramBytes": 31860000,
    "sessionDate": "2026-10-22",
    "source": "upstox",
    "lastTickAgeMs": 412,
    "snapshotAgeMs": 8200
  },
  "schedule": {
    "nextJobAt": "2026-10-22T10:30:00.000Z",
    "jobs": ["session-tick", "quotes-refresh", "flush"]
  },
  "budget": {
    "activeSecondsToday": 9120,
    "gbSecondsToday": 1140,
    "alarmsToday": 304
  }
}
```

The budget counters are in-memory and reset on wake — they are a smoke alarm, not an invoice. The
invoice is the GraphQL query in `PLATFORM_BUDGET.md` §12.

---

## 12. Failure modes

| Symptom | Likely cause | Response |
|---|---|---|
| `Exceeded allowed duration` | Cap hit (account-wide) | Wait for 00:00 UTC; find the resident object. |
| Scan returns 0 rows for `volume > 100k` | Bar 499 empty: no shift, or prefetch never ran | Check `sessionDate`, `lastTickAgeMs`. |
| Scan times out at exactly 10 s | Uncorrelated error or a hung job | Check logs for `{id}`-less errors; check the 15 min alarm wall. |
| `ramBytes` ≠ `stockCount × 10,000` | Snapshot format v1 read as v2 | Refuse to hydrate; force a bootstrap. |
| Object resident all night | Outbound socket or a pending `waitUntil` | Check `schedule.jobs`; check provider disconnect at close. |
| Two objects resident | A second binding was woken | Check the namespace table; delete the binding. |
| Duplicate broadcasts | `flush` called from both tick and alarm without the timestamp gate | The gate lives in `Scanner`, not the container. |
