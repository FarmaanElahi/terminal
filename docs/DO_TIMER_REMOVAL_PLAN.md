# Removing `setInterval` from Durable Objects — Implementation Plan

**Status:** Implemented (commit 1: timers/flush; commit 2: feed demand lifecycle)
**Scope:** `apps/web/src/server` (ScannerDO and its services)
**Date:** 2026-10-19
**Related:** `AGENTS.md` Rule 3, `docs/CLOUDFLARE_QUIRKS_AND_ARCHITECTURAL_GUIDE.md` §3

---

## 1. Executive summary

All remaining `setInterval` usage in Durable Object code lives in the ScannerDO
process. `ChartDO`, `AlertsDO`, and `tv-realtime`'s `TradingViewProxyDO` contain
zero `setInterval` calls.

The change replaces fixed-interval loops with a **dirty-driven flush** that is
coalesced on real market data events (Upstox ticks, alarm-driven quote refreshes)
and bounded by the existing 30-second ScannerDO alarm.

No new alarms are introduced. No `wrangler.jsonc`, binding, migration, or wire
protocol changes are required. The screener payload format (`full` / `diff`,
`scan_update`, `scan_result`) is unchanged.

Expected outcome:

- ScannerDO can hibernate whenever there is no market activity and no scheduled work.
- The 60-second telemetry loop (which currently pins the DO in memory for whole trading days) is removed.
- Two intervals per screener subscription are removed.
- A dead quote-polling path is deleted.
- The Upstox feed is reference-counted against active screener subscriptions: it
  connects when the first listener subscribes, disconnects after the last one
  leaves, and never reconnects with zero demand.
- Regression guard prevents `setInterval` from returning to DO code.

---

## 2. Why this change is necessary

### 2.1 Billing and hibernation

Cloudflare bills Durable Object duration for every second the instance is
resident, with a **128 MB (0.125 GB) minimum billing floor**. A live
`setInterval` keeps the V8 event loop alive, so `ctx.acceptWebSocket()` can never
hibernate the object.

```
0.125 GB × 86,400 s = 10,800 GB-s/day for one always-on DO
free tier            = 13,000 GB-s/day
```

One resident DO therefore consumes ~83% of the daily free-tier budget before
doing useful work. The 60-second telemetry interval in
`live-market-feed.ts` is created during `initialize()` — which runs on the first
`/scan`, `/status`, or WebSocket connect after a cold start — and then persists
until the EOD cron tears the feed down. That is nearly a full day of residency
to emit a log line that is already emitted from `handleUpstoxTick()`.

### 2.2 Durability

`setInterval` lives only inside the current isolate. Eviction, redeploy, or a
crash silently removes it, with no record that the work was scheduled. Alarms are
persisted in DO storage, survive eviction, wake the object, and are the platform's
intended primitive for deferred/periodic work.

### 2.3 Redundant CPU

Screener state only changes when a tick arrives or `refreshLiveQuotes()` runs.
`ScannerState.shouldRunFilter()` and `shouldRunBroadcast()` already return false
when nothing is dirty, so the existing 5s/2s timers usually wake the isolate just
to decide there is nothing to do. Driving the same guards from data events keeps
the cadence while eliminating idle wakeups.

### 2.4 What the rule does not forbid

Bounded, event-armed `setTimeout` calls remain acceptable:

- `AlertsDO` 750 ms throttle timer (armed per tick, does not loop).
- `bootstrap-queue.ts` retry sleeps and `tv-ws-downloader.ts` command timeouts.

Indefinite reconnect loops (`upstox-ws-feed.ts`, `alerts/chart-connector.ts`) are
called out in §10 as a separate follow-up because they defeat hibernation in the
same way, even though they are not `setInterval`.

---

## 3. Current-state audit

| # | File | Location | Timer | Lifetime | Notes |
|---|------|----------|-------|----------|-------|
| 1 | `apps/web/src/server/scanner/live-market-feed.ts` | L186–190 | telemetry log every 60 s | created in `initialize()`, cleared in `dispose()` | Keeps ScannerDO resident after any cold wake |
| 2 | `apps/web/src/server/scanner/live-market-feed.ts` | L193–204 | quote polling every 30 s (`startPolling`) | until `dispose()` | Only caller is `ScannerDO.refreshQuotes()`, which has **no callers in the repo** — dead path |
| 3 | `apps/web/src/server/scanner/scanner-scheduler.ts` | L38–44 | filter every 5 s + broadcast every 2 s | one pair per screener subscription | Primary hibernation blocker while tabs are open |
| 4 | `apps/web/src/server/scanner/scanner.ts` | L55–58, L84–87, L221 | owns the scheduler | per Scanner | Must be refactored with #3 |

Supporting facts:

- `SubscriptionManager.broadcastTick()` (`subscription-manager.ts:42`) is the only
  place scanners are marked dirty. It is called exclusively from
  `ScannerDO`'s `onTickDirty` callback (`ScannerDO.ts:69`).
- `ScannerDO.alarm()` (`ScannerDO.ts:403`) already runs every 30 s while the market
  is active and stops itself after 60 s of quiet. It is the only alarm scheduled
  by ScannerDO, so there is no single-alarm conflict to resolve.
- `ScannerState` is already pure and timer-free (`scanner-state.ts:1-6`), which
  makes the throttling layer easy to move into `Scanner`.
- Tests use `vi.advanceTimersByTime()` (`scanner.test.ts`), so they must be
  rewritten alongside the implementation.

### 3.1 Related lifecycle defect: the feed is not client-gated

The timer audit exposes a larger issue that must be fixed in the same pass,
because removing the 60 s interval alone will not let the DO sleep while the
Upstox feed is connected.

Current behavior:

- `ScannerDO`'s constructor calls `initializeLiveDataPipeline()` on **every cold
  wake**, with or without clients (`ScannerDO.ts:95–102`).
- The WebSocket upgrade path calls it (`ScannerDO.ts:114–116`), and so does every
  one-shot `/scan` request (`ScannerDO.ts:197–199`).
- `UpstoxWsFeed` re-arms its reconnect timer indefinitely while
  `wantsConnection === true` (`upstox-ws-feed.ts:223`).
- The feed is only torn down by the EOD cron (`market-routines.ts:130–131`).
- "Demand" is not tracked at all: a socket with zero subscriptions still counts
  as a client as far as the current code is concerned.

Consequence: after any wake, ScannerDO keeps an outbound WebSocket open and keeps
retrying it, even when no browser is listening. Because an outbound WebSocket is
not hibernatable, this is a second, independent pin on the instance.

The target demand model is defined in §5.8.

---

## 4. Target architecture

### 4.1 Principles

1. **Data-driven, not clock-driven.** Do work when data changed, not when a timer fired.
2. **Coalesce, don't queue.** Multiple ticks inside the throttle window collapse into
   one evaluation/broadcast, exactly as the interval did.
3. **One safety net.** The existing 30 s alarm force-flushes any dirty state that did
   not get flushed by a tick (end of session, feed stall).
4. **No new alarms.** Avoid 2 s alarm churn and the single-alarm queue refactor.
5. **No timer objects in DOs.** Time comparisons are plain arithmetic over `Date.now()`.

### 4.2 Data flow

```
Upstox WS tick ─┐
                ├─► ScannerDO.onTickDirty(sym, tick)
Alarm refresh ──┘        │
                         ├─► subscriptionManager.onDataChanged(sym)
                         │       └─ for each Scanner:
                         │            markDirty(sym)
                         │            flush(now)          ← self-gated
                         │                ├─ filter  if now - lastFilter    >= 5 s and dirty
                         │                └─ broadcast if now - lastBroadcast >= 2 s and dirty
                         │
                         └─► liveTickService.dispatchTick(sym, tick)

ScannerDO.alarm() ──► ... ──► subscriptionManager.flush(now, force = true)
                                     (also runs before the quiet-market early return)
```

### 4.3 Cadence semantics

| Event | Old behavior | New behavior |
|-------|--------------|--------------|
| First `subscribe` | immediate full `scan_update` | unchanged (immediate full send in `start()`) |
| `updateRequest` | immediate full send + timers reset | unchanged (immediate full send + timestamps reset) |
| Tick arrives, < 2 s since last broadcast | buffered by timer | buffered by timestamp, flushed on a later tick |
| Tick arrives, ≥ 2 s since last broadcast | sent on next 2 s timer tick | sent immediately in the same tick callback |
| No ticks, dirty state pending | sent on timer | sent by the 30 s alarm force-flush |
| No ticks, nothing dirty | timer wake, no send | no wake |
| Tab closes | scanner disposed, intervals cleared | scanner disposed, no timers to clear |
| DO idle | never hibernates | hibernates |

**Latency trade-off:** normal operation keeps the existing ≤ 2 s cadence because
market ticks arrive many times per second. In the pathological case where the feed
goes silent with dirty state pending, the update is delayed until the 30 s alarm.
This is deliberate and is the only behavior regression in the plan.

### 4.4 Alternatives considered

| Option | Why rejected |
|--------|--------------|
| Schedule a 2 s alarm for scanner flushes | Adds ~11,000 billable alarm requests per trading day; requires a centralized alarm queue to avoid overwriting the 30 s quote-refresh alarm; no benefit over tick coalescing |
| Keep intervals but call `ctx.storage.deleteAlarm`/hibernate manually | Not possible: an active interval prevents eviction regardless of alarms |
| Move screener evaluation to the Worker request path | Loses DO-local matrix access and WebSocket fan-out; large architectural change for no gain |
| Use `waitUntil()` background tasks | Tied to request lifetime, not suitable for persistent subscriptions |

---

## 5. Detailed changes

### 5.1 `apps/web/src/server/scanner/live-market-feed.ts`

**Remove** the polling and telemetry intervals entirely.

Fields to delete:

```ts
private currentToken: string | null = null;
private pollingInterval: ReturnType<typeof setInterval> | null = null;
private telemetryInterval: ReturnType<typeof setInterval> | null = null;
```

Methods to delete:

```ts
startPolling(token?: string | null): void { ... }
private stopPolling(): void { ... }
```

In `initialize(token)`:

- Delete `this.currentToken = token;`
- Delete the `if (!this.telemetryInterval) { ... }` block.

In `dispose()`:

- Delete `this.stopPolling();`
- Delete the `telemetryInterval` cleanup block.
- Keep `this.upstoxWsFeed?.dispose()` and `this.isInitialized = false`.

Add a public telemetry entry point so the alarm can still emit periodic logs when
the feed is silent:

```ts
logTelemetryIfDue(now = Date.now()): void {
  this.telemetry.logTelemetryIfDue(now, this.symbolToInstrumentKey.size);
}
```

`handleUpstoxTick()` keeps its existing `logTelemetryIfDue(...)` call, so tick-driven
telemetry is unchanged.

Result: `LiveMarketFeedService` owns no timer objects at all. `refreshLiveQuotes()`
remains the single refresh entry point and is invoked only by the ScannerDO alarm
(or the debug RPC in §5.4).

---

### 5.2 `apps/web/src/server/scanner/scanner.ts`

Replace the scheduler with timestamp-gated flushing.

**Remove:**

```ts
import { ScannerScheduler } from "./scanner-scheduler.js";
private readonly scheduler: ScannerScheduler;
this.scheduler = new ScannerScheduler({ ... });
this.scheduler.start(...)
this.scheduler.stop()
```

**Add to `ScannerOptions`:**

```ts
/** Optional clock injection for deterministic tests. Defaults to Date.now. */
now?: () => number;
```

**Add fields:**

```ts
private readonly filterIntervalMs: number;
private readonly broadcastIntervalMs: number;
private readonly now: () => number;
private lastFilterTs = 0;
private lastBroadcastTs = 0;
```

Constructor:

```ts
this.filterIntervalMs = opts.filterIntervalMs ?? 5_000;
this.broadcastIntervalMs = opts.broadcastIntervalMs ?? opts.intervalMs ?? 2_000;
this.now = opts.now ?? Date.now;
```

`start()` — replace the scheduler arm with timestamp seeding:

```ts
async start(): Promise<void> {
  if (this.disposed) return;

  this.runFilterCycle();
  this.runBroadcastCycle(this.initialId, "full");
  this.state.commitBroadcast();

  const now = this.now();
  this.lastFilterTs = now;
  this.lastBroadcastTs = now;
}
```

`updateRequest()` — seed timestamps after the immediate send:

```ts
updateRequest(req: ScanRequest, id?: string): void {
  if (this.disposed) return;
  this.req = req;
  this.state.reset(req.liveFilter ?? false);

  this.runFilterCycle();
  this.runBroadcastCycle(id, "full");
  this.state.commitBroadcast();

  const now = this.now();
  this.lastFilterTs = now;
  this.lastBroadcastTs = now;
}
```

New method:

```ts
/**
 * Runs due filter/broadcast cycles. Called on every data change and by the
 * ScannerDO alarm as a safety net. Never schedules a timer.
 *
 * Timestamps are only advanced when a cycle actually ran, so a "not dirty"
 * flush does not delay the next real update.
 */
flush(now = this.now(), force = false): void {
  if (this.disposed) return;

  const filterDue = force || now - this.lastFilterTs >= this.filterIntervalMs;
  if (filterDue && this.state.shouldRunFilter()) {
    this.tickFilter();
    this.lastFilterTs = now;
  }

  const broadcastDue = force || now - this.lastBroadcastTs >= this.broadcastIntervalMs;
  if (broadcastDue && this.state.shouldRunBroadcast()) {
    this.tickBroadcast();
    this.lastBroadcastTs = now;
  }
}
```

`dispose()` — drop `this.scheduler.stop()`; keep `this.disposed = true` and
`this.state.reset()`.

Optional cleanup (recommended because the test file is being rewritten anyway):
remove the unused `getCandleVersion` option from `ScannerOptions`, `SubscriptionManager`,
and every test construction. It is stored nowhere and has been dead since the refactor.

---

### 5.3 `apps/web/src/server/scanner/subscription-manager.ts`

Replace `broadcastTick()` with an API that both marks and flushes, and add a
manager-level flush for the alarm.

```ts
/**
 * Marks dirty state on every active subscription and runs any due cycles.
 * Computes the clock once per tick, not once per scanner.
 */
onDataChanged(sym?: string, now = Date.now()): void {
  for (const scanner of this.scanners.values()) {
    scanner.markDirty(sym);
    scanner.flush(now);
  }
}

/** Safety-net flush used by the ScannerDO alarm. */
flush(now = Date.now(), force = false): void {
  for (const scanner of this.scanners.values()) {
    scanner.flush(now, force);
  }
}
```

Keep `size`, `subscribe`, `unsubscribe`, `removeSocket`, `disposeAll` unchanged.
Remove `getCandleVersion` from the `Scanner` construction if the optional cleanup
in §5.2 is taken.

Compatibility note: `broadcastTick` has exactly one caller, so no alias is needed.
If an external consumer appears during implementation, keep a one-line deprecation
wrapper rather than duplicating logic.

---

### 5.4 `apps/web/src/server/scanner/ScannerDO.ts`

**Callback wiring (L66–79):**

```ts
this.feedService = new LiveMarketFeedService({
  matrix: this.matrix,
  snapshotCache: this.snapshotCache,
  onTickDirty: (sym, tick) => {
    this.subscriptionManager.onDataChanged(sym);
    if (sym && tick) {
      this.liveTickService.dispatchTick(sym, tick);
    }
  },
  onValidTradeTick: () => {
    this.lastValidTradeTs = Date.now();
    this.ensureAlarmScheduled();
  },
});
```

**`alarm()` (L403–430):**

```ts
override async alarm(): Promise<void> {
  this.isAlarmScheduled = false;

  const now = Date.now();
  const isMarketActive = this.lastValidTradeTs > 0 && now - this.lastValidTradeTs < 60_000;

  if (!isMarketActive) {
    // Flush any trailing dirty state before allowing hibernation.
    this.subscriptionManager.flush(now, true);
    console.log(
      `[ScannerDO] Market quiet (idle ${Math.round((now - this.lastValidTradeTs) / 1000)}s). Terminating 30s alarm loop to allow hibernation.`,
    );
    return;
  }

  try {
    const token = await getUpstoxToken(this.env);
    if (token) {
      await this.feedService.refreshLiveQuotes(this.market, token, true);
    }
  } catch (err) {
    console.warn("[ScannerDO] Alarm refreshLiveQuotes error:", err);
  }

  // Preserve periodic observability even if the tick feed goes silent.
  this.feedService.logTelemetryIfDue(now);

  // refreshLiveQuotes triggers onTickDirty (non-forced). Force a final flush
  // to catch dirty state raised after the last tick.
  this.subscriptionManager.flush(Date.now(), true);

  this.ensureAlarmScheduled();
}
```

**`refreshQuotes()` RPC (L432–437):** `startPolling()` no longer exists. Either:

- **Preferred:** delete `refreshQuotes()` — it has no callers anywhere in the repo.
- **If kept as an ops hook:** `await this.feedService.refreshLiveQuotes(market, token, true);`
  and do not schedule anything.

No changes to `ensureAlarmScheduled()`, `isAlarmScheduled`, or the quiet-market
60-second threshold.

---

### 5.5 Delete `apps/web/src/server/scanner/scanner-scheduler.ts`

The file has no remaining purpose. Remove it and its import from `scanner.ts`.
There are no other importers (verified by repo-wide grep).

---

### 5.6 Test changes

#### `apps/web/src/server/scanner/__tests__/scanner.test.ts`

Remove `vi.useFakeTimers()` and all `vi.advanceTimersByTime()` calls. Use the
injected clock instead:

```ts
let clock = 1_000_000;
const scanner = new Scanner({
  ...,
  now: () => clock,
});

await scanner.start();

// not due yet
scanner.markDirty("NSE:RELIANCE");
scanner.flush();
expect(mockWs.send).toHaveBeenCalledTimes(1);

// broadcast due
clock += 2_000;
scanner.flush();
expect(mockWs.send).toHaveBeenCalledTimes(2);

// filter due (liveFilter subscriptions)
clock += 5_000;
scanner.flush();
```

Test matrix to cover:

| Test | Assertion |
|------|-----------|
| `start()` | immediate full send; no timers needed |
| `flush` before interval | no send |
| `flush` after `broadcastIntervalMs` | one diff send, dirty cleared |
| `flush` after `filterIntervalMs` with `liveFilter: true` | membership re-evaluated |
| `flush` with no dirty | no send |
| `flush` for non-matching symbol | no send |
| `flush` after `dispose()` | no send |
| `updateRequest()` | immediate full send and timestamps reset |
| `force = true` | sends without waiting for the interval |
| source fallback | full send carries `source: "tradingview"` |

Keep the existing behavioral assertions (row contents, `updateType`, membership
freezing) unchanged; only the time advancement mechanism changes.

#### New regression guard

`apps/web/src/server/__tests__/no-do-intervals.test.ts`:

```ts
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SERVER_ROOT = fileURLToPath(new URL("..", import.meta.url));
const TIMER_FREE_DIRS = ["scanner", "alerts", "chart"];

function listSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "__tests__") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...listSourceFiles(full));
    else if (entry.name.endsWith(".ts")) files.push(full);
  }
  return files;
}

describe("Durable Object timer hygiene", () => {
  it("contains no setInterval calls in DO code paths", () => {
    const offenders = TIMER_FREE_DIRS.flatMap((dir) => listSourceFiles(join(SERVER_ROOT, dir)))
      .filter((file) => {
        const code = readFileSync(file, "utf8")
          .split("\n")
          .filter((line) => !/^\s*(\/\/|\*)/.test(line))
          .join("\n");
        return /\bsetInterval\s*\(/.test(code);
      });

    expect(offenders).toEqual([]);
  });
});
```

This deliberately does **not** ban `setTimeout`: bounded, event-armed timeouts are
still allowed. It also skips test files and comment lines.

Optional: add the equivalent one-line guard to the `tv-realtime` app if it has a
test runner configured. Its DO currently has no `setInterval`.

---

### 5.7 Documentation updates

In `docs/CLOUDFLARE_QUIRKS_AND_ARCHITECTURAL_GUIDE.md`:

1. Add a “Dirty-driven flush pattern” subsection under §3 with the diagram from
   §4.2 and a link to this document.
2. Clarify the boundary: unbounded loops are forbidden; bounded, event-armed
   timeouts (throttle windows, retry sleeps) are permitted.
3. Extend the pre-deploy checklist with:
   - `setInterval` guard test passes.
   - Any remaining `setTimeout` is bounded and does not re-arm itself indefinitely.

No changes are needed in `AGENTS.md`; Rule 3 already states the policy.

---

### 5.8 Client-demand lifecycle for the Upstox feed

This is the other half of hibernation. Removing timers does not help while the
outbound Upstox WebSocket is reconnecting forever with nobody listening.

#### 5.8.1 What counts as demand

A **listener** is at least one active screener subscription (`subId` →
`ScanRequest`) on a connected socket. Demand is not:

- a connected socket that has not sent `subscribe`,
- a one-shot HTTP `/scan` request,
- a `/status` or `/health` probe,
- the mere existence of the DO instance.

One-shot scans should read the hydrated matrix and, if freshness is required,
make a single REST refresh. They must not open a persistent feed.

#### 5.8.2 Lifecycle

```
                  first active subscription (market open)
      IDLE ─────────────────────────────────────────────► STREAMING
        ▲                                                    │
        │  last unsubscribe / socket close                   │
        │  + IDLE_GRACE_MS elapsed (enforced by alarm)       │
        └────────────────────────────────────────────────────┘

      any state ── market session closes ──► dispose immediately
```

- `IDLE_GRACE_MS = 30_000`. The grace period absorbs tab switches and widget
  remounts, which momentarily drop the last subscription.
- The grace is enforced by the existing 30 s alarm, not a timer. While the feed is
  connected, valid trade ticks keep the alarm alive; the first alarm after the
  grace expires disposes the feed and does not reschedule.
- If an alarm is not already scheduled when the last listener leaves,
  `ensureAlarmScheduled()` is called once so the grace is still enforced.
- A new subscription during the grace clears `idleSince` and keeps the feed.

#### 5.8.3 Implementation

Demand is recomputed from both subscription surfaces, because a tick-only
listener (live chart ticks) also needs the market feed. `ScannerDO` owns a single
`refreshFeedDemand()` and calls it after every subscribe/unsubscribe/socket-close
and on cold wake:

```ts
private refreshFeedDemand(): void {
  const count =
    this.subscriptionManager.size + this.liveTickService.activeSubscriptionCount;
  this.subscriberCount = count;

  if (count > 0) this.acquireFeed();
  else this.releaseFeed();
}
```

A callback on `SubscriptionManager` was considered but rejected: tick
subscriptions live in `LiveTickService`, so a screener-only callback would miss
them. A single recompute in `ScannerDO` keeps both surfaces authoritative.

`ScannerDO` gains demand state and the acquire/release pair:

```ts
private subscriberCount = 0;
private idleSince: number | null = null;

private acquireFeed(): void {
  this.idleSince = null;

  if (this.feedService.initialized) return;
  if (!getMarketSession(this.market).isOpen) return;

  void this.initializeLiveDataPipeline();
}

private releaseFeed(): void {
  if (this.subscriberCount > 0) return;
  if (this.idleSince !== null) return; // do not reset the grace clock

  this.idleSince = Date.now();
  // Ensures the grace period is enforced even if no ticks are flowing.
  this.ensureAlarmScheduled();
}
```

The decision itself is a pure, unit-tested function in `feed-demand.ts`:
`decideFeedAction({ isMarketOpen, subscriberCount, idleSince, now, idleGraceMs })`
returns `"active" | "idle" | "dispose"`.

`alarm()` evaluates that decision **before** the quote refresh and quiet logic:

```ts
const now = Date.now();
const isMarketOpen = getMarketSession(this.market).isOpen;
const action = decideFeedAction({
  isMarketOpen,
  subscriberCount: this.subscriberCount,
  idleSince: this.idleSince,
  now,
  idleGraceMs: DEFAULT_IDLE_GRACE_MS,
});

if (action === "dispose") {
  this.subscriptionManager.flush(now, true);
  if (this.feedService.initialized) this.feedService.dispose();
  this.idleSince = null;
  return;
}

if (action === "idle") {
  this.subscriptionManager.flush(now, true);
  this.ensureAlarmScheduled();
  return;
}
// action === "active" -> existing refresh + flush + reschedule path
```

`dispose()` on `LiveMarketFeedService` already sets `wantsConnection = false` and
clears the reconnect timer via `closeSocket()` (`upstox-ws-feed.ts:234–256`), so no
change is needed there. This means the reconnect loop stops the moment demand
reaches zero and the grace expires.

Remove eager initialization:

- Constructor (`ScannerDO.ts:95–102`): keep R2 hydration, remove
  `initializeLiveDataPipeline()`.
- WebSocket upgrade (`ScannerDO.ts:114–116`): accept the socket only. The feed
  starts when the first `subscribe` arrives.
- `/scan` (`ScannerDO.ts:197–199`): replace `initializeLiveDataPipeline()` with a
  one-shot freshness path:

```ts
private async ensureFreshForOneShotScan(): Promise<void> {
  if (!getMarketSession(this.market).isOpen) return;

  const now = Date.now();
  if (this.feedService.lastFetchTs !== null && now - this.feedService.lastFetchTs < 15_000) {
    return;
  }

  const token = await getUpstoxToken(this.env);
  // REST only: does not open or keep the Upstox WebSocket alive.
  await this.feedService.refreshLiveQuotes(this.market, token);
}
```

Because `refreshLiveQuotes()` triggers `onTickDirty()`, it will call
`onDataChanged()` with zero subscribers; that is a no-op and does not create
demand.

#### 5.8.4 Hibernation state must be persisted (prerequisite)

This is the non-obvious failure mode. Once the outbound feed is gone, the DO can
hibernate **while client sockets remain open**. On hibernation the isolate is
evicted; `ctx.getWebSockets()` survives, but the in-memory `SubscriptionManager`
and `LiveTickService` maps do not.

`ARCHITECTURE.md` §5.1 historically claimed subscriptions were stored with
`ws.serializeAttachment({ req: msg.req })`, but no code called `serializeAttachment()`
or `deserializeAttachment()`. This change implements it. (The doc has since been
corrected to match.)

Without a fix, the sequence is:

1. Tab stays open after the feed disposes.
2. DO hibernates.
3. Client sends its 25 s ping; the DO wakes and re-runs the constructor.
4. `webSocketMessage("ping")` replies `pong`, but there are no scanners.
5. The socket never closed, so `ScannerTransport` never resubscribes.
6. The screener silently freezes until the page is reloaded.

Fix, implemented in `socket-attachment.ts` (pure, unit-tested helpers):

```ts
interface SocketAttachment {
  subs: Record<string, ScanRequest>;
  tickSymbols: string[];
}
```

- `readAttachment(ws)` / `writeAttachment(ws, attachment)` wrap
  `deserializeAttachment()` / `serializeAttachment()`, degrade safely on sockets
  without the API, and normalize untrusted/legacy payloads.
- `upsertSubscription` / `removeSubscription` / `addTickSymbols` /
  `removeTickSymbols` / `clearTickSymbols` are pure and never mutate their input.
- `ScannerDO` writes the attachment on every `subscribe` / `unsubscribe` /
  `subscribe_ticks` / `unsubscribe_ticks`.
- On cold wake, after R2 hydration, `restoreSocketSubscriptions()` iterates
  `this.ctx.getWebSockets()`, reads each attachment, and rebuilds scanners and
  tick subscriptions.

Restoration is **silent**. `SubscriptionManager.restore()` uses the new
`deferInitialEvaluation` scanner option: `start()` seeds the cadence timestamps
and marks an initial evaluation pending, but does not run the universe filter or
send. The first genuine flush (next tick or alarm flush) performs a full
evaluation and emits a `full` update. This avoids running an expensive universe
evaluation on every 25 s ping wake, at the cost of the client showing its cached
view until the next tick — which is correct, because the matrix was re-hydrated
to the same snapshot.

Tests: `socket-attachment.test.ts` covers the pure helpers and safe degradation;
`scanner.test.ts` covers the deferred initial evaluation ("first flush emits
`full`, not a diff").

Rejected alternative: close sockets on every wake and rely on the client to
resubscribe. `ScannerTransport.scheduleReconnect()` retries unconditionally every
2.5 s (`scanner-transport.ts:224–230`), so an idle tab would produce a
wake → close → reconnect → wake loop for the entire off-hours period.

#### 5.8.5 Market close

The EOD cron already disposes the feed (`market-routines.ts:130–131`). The session
gate in `acquireFeed()` and `alarm()` additionally prevents an off-hours `/scan`
or a late subscription from reconnecting it.

Do not close client sockets at market close. Attachments plus hibernation keep
them usable, and the client reconnects and resubscribes automatically if the
socket is ever lost.

Optimization note: with sockets hibernated, every 25 s client ping wakes the DO
and re-runs constructor hydration (one R2 snapshot read, ~12–15 ms). If this shows
up in metrics, make matrix hydration lazy and skip it for ping-only messages.

#### 5.8.6 Tests for this section

| Test | Assertion |
|------|-----------|
| Constructor with no sockets | feed not initialized |
| WebSocket upgrade with no `subscribe` | feed not initialized |
| First `subscribe` | `initialize()` called exactly once |
| Second `subscribe` | no duplicate initialization |
| Last `unsubscribe` | feed still initialized during grace |
| Alarm after grace | `dispose()` called; no next alarm |
| New `subscribe` during grace | no dispose, no re-init |
| Market closed + `subscribe` | no initialization |
| `/scan` with no listeners | REST refresh only; no WebSocket opened |
| Cold wake with attachments | scanners restored and receive broadcasts |
| Reconnect timer | cleared on dispose; no re-arm with zero demand |

---

## 6. Sequence, compatibility, and correctness notes

### 6.1 Message ordering

`onTickDirty` currently marks all scanners, then dispatches the live tick. The new
code marks and flushes, then dispatches. Screener updates and chart-tick updates
are independent transports; ordering between them is not observable by clients.

### 6.2 Full vs diff

Unchanged. `ScannerState` decides between `full` and `diff`; `flush` only decides
*when* to ask it. When `liveFilter` membership changes, `updateMembership()` sets
`needsFullBroadcastFlag`, and the same flush may promote the broadcast to `full`.

### 6.3 Filter and broadcast independence

The old implementation ran filter and broadcast on independent intervals. The new
`flush` preserves that: a filter can run without a broadcast (if the broadcast
window has not elapsed), and a broadcast can run without a filter (if membership
did not change). Timestamps advance independently.

### 6.4 Multiple subscriptions

`onDataChanged` is O(subscriptions) per tick, identical to the current
`broadcastTick` loop. Actual evaluation only happens for scanners whose interval
has elapsed and whose state is dirty, matching the old timer behavior.

### 6.5 Hibernation

Once this lands, ScannerDO has no timer objects. It can hibernate when:

- there are no active subscriptions (or demand has been idle past the grace), and
- the Upstox outbound feed has been disposed, and
- no alarm is scheduled.

The 30 s alarm stops itself once no valid trade ticks arrive and demand is zero.

Two caveats:

1. An **outbound** WebSocket is not hibernatable, so the feed must be closed
   before the DO can sleep. That is what §5.8 implements; removing timers alone is
   not sufficient.
2. Client sockets may remain open while the DO hibernates, so per-socket
   subscription state must be stored in `serializeAttachment()` and restored on
   wake (§5.8.4). Otherwise the screener freezes silently after the first
   eviction.

### 6.6 Single alarm constraint

No new `setAlarm()` call sites are introduced. The only active alarm remains the
tick-refresh loop, preserving `AGENTS.md` Rule 4 without a queue refactor.

### 6.7 Rollback

Revert the implementation commit. There are no migrations, bindings, storage keys,
or persisted formats to undo.

---

## 7. Verification plan

### 7.1 Automated

```bash
pnpm --filter @terminal/shared test
pnpm --filter @terminal/web test
pnpm --filter @terminal/web typecheck
pnpm --filter @terminal/web exec wrangler deploy --dry-run
```

Targeted runs during development:

```bash
pnpm --filter @terminal/web exec vitest run src/server/scanner/__tests__/scanner.test.ts
pnpm --filter @terminal/web exec vitest run src/server/__tests__/no-do-intervals.test.ts
```

### 7.2 Static check

```bash
grep -rn "setInterval" apps/web/src/server apps/tv-realtime/src
```

Expected: matches only in tests, scripts, comments, and the new guard test regex.

### 7.3 Manual

1. Open the screener with a condition and a column.
   - Initial full `scan_update` arrives immediately.
   - Subsequent diffs arrive at roughly the 2 s cadence while the market is open.
2. Enable `liveFilter`, then change data so membership changes.
   - Membership updates within ~5 s of the first tick after the window.
3. Change the filter or sort.
   - Immediate full update, no duplicate update from a stale timer.
4. Close all screener subscriptions (switch away from the last widget, then close the tab) and watch `wrangler tail`.
   - The 30 s grace elapses, then `[LiveMarketFeed] Upstox WS status: disconnected` appears.
   - No reconnect attempt follows; no 60 s telemetry log; no further alarms.
   - `wrangler tail` shows the DO going idle rather than waking on a schedule.
5. Reopen the screener after the grace.
   - Exactly one REST prefetch and one WebSocket connect occur.
   - No duplicate connections from a stale reconnect timer.
6. During session, confirm `[LiveMarketFeed] REST refresh updated ...` still appears
   at the 30 s alarm cadence and `[ScannerDO:Telemetry]` still appears at most once per minute.
7. Keep a tab open past the market close, then send a message after a long idle period.
   - The socket still works and the screener is not frozen (attachment restore works).

### 7.4 Acceptance criteria

- [ ] No `setInterval` in DO code (guard test green).
- [ ] No Upstox connection or reconnect attempt exists with zero active subscriptions.
- [ ] A cold wake with hibernated sockets restores subscriptions without a client reload.
- [ ] Screener full/diff payload shapes unchanged.
- [ ] 2 s diff and 5 s filter cadence preserved under live ticks.
- [ ] Trailing dirty state flushed within 30 s of feed silence.
- [ ] ScannerDO stops logging telemetry when no ticks arrive and no alarm is scheduled.
- [ ] Existing tests pass with no fake timers.
- [ ] `wrangler deploy --dry-run` succeeds with no binding/migration diff.

---

## 8. Risks and mitigations

| Risk | Impact | Mitigation |
|------|--------|------------|
| Feed stalls with dirty state and no alarm scheduled | Update delayed up to 30 s | Alarm force-flush; alarm remains scheduled while `lastValidTradeTs` is within 60 s |
| Alarm quiet-path returns before flushing | Stale client view | Flush is the first action in the quiet branch |
| `flush` stamps timestamps when nothing ran | Delays the next real update | Timestamps advance only inside the `shouldRun*` branch |
| Telemetry becomes tick-only | Silent feed has no logs | `feedService.logTelemetryIfDue(now)` in `alarm()` |
| Test rewrite masks a behavior change | Regressions | Keep all existing row/membership assertions; only replace time advancement |
| Future code reintroduces a timer | Billing regression | Static guard test in CI |
| `refreshQuotes` removed but used somewhere external | Broken ops call | Repo-wide grep before deletion; keep as debug RPC if uncertain |

---

## 9. Implementation order

1. **Baseline:** run the scanner and DO-related tests; record current timing assertions.
2. **`scanner.ts` + `subscription-manager.ts`:** introduce `flush`, injected clock,
   `onDataChanged`; delete the scheduler import; delete `scanner-scheduler.ts`.
3. **Rewrite `scanner.test.ts`** against the new API; run it.
4. **`live-market-feed.ts`:** remove polling and telemetry intervals; add
   `logTelemetryIfDue`; remove `refreshQuotes` call to `startPolling`.
5. **`ScannerDO.ts`:** wire `onDataChanged`; add force-flush to `alarm()`; remove
   or simplify `refreshQuotes`.
6. **Demand lifecycle (§5.8):** add `onCountChanged`, `acquireFeed`/`releaseFeed`,
   remove eager initialization from the constructor/upgrade/scan paths, and add
   the session + demand gates to `alarm()`.
7. **Socket attachment persistence (§5.8.4):** write per-socket subscriptions on
   every subscribe/unsubscribe, restore scanners on cold wake, and add the wake test.
8. **Regression guard + docs.**
9. **Full verification** (§7).
10. **Deploy off-hours** (weekend or after market close) and watch the first session.

Estimated effort: half a day to one day, plus one market session of observation.

---

## 10. Out of scope / follow-up phase

These are `setTimeout` based and are **not** part of this change, but they can hold
a DO awake indefinitely and should be handled next:

| File | Timer | Issue | Suggested fix |
|------|-------|-------|---------------|
| `scanner/upstox-ws-feed.ts:223` | reconnect backoff, max 60 s | Re-arms forever while `wantsConnection`; §5.8 makes `wantsConnection` go false when demand ends, but there is no attempt cap while demand exists | Add a max-attempt cap and surface the failure in telemetry (separate change) |
| `alerts/chart-connector.ts:152` | reconnect timer | AlertsDO retries ChartDO indefinitely | Bound attempts or schedule via alarm |
| `alerts/scanner-connector.ts:105` | short retry chain | Per-connector | Confirm bounded; document as allowed |
| `alerts/AlertsDO.ts:153` | 750 ms throttle | Bounded, armed per tick | Keep (explicitly allowed) |
| `tv-realtime/src/upstream.ts:170` | reconnect | Proxy DO can retry forever | Same market-session gate |
| `tv-realtime/src/quote-sessions.ts:136` | grace timer | Short-lived by design | Keep |
| `tv-realtime/src/chart-sessions.ts:298` | idle timer | Short-lived by design | Keep |
| `scanner/bootstrap-queue.ts:85,136`, `scanner/tv-ws-downloader.ts:149` | retry / command waits | Bounded `await` delays | Keep |

Recommended follow-up ticket: “Bound DO reconnect loops and gate them on market
session”, with its own guard test for recursive `setTimeout` patterns.

---

## 11. Definition of done

- [ ] `scanner-scheduler.ts` deleted; no imports remain.
- [ ] `Scanner` owns timestamp-gated `flush(now, force)` and no timer objects.
- [ ] `SubscriptionManager` exposes `onDataChanged` and `flush`.
- [ ] `ScannerDO` flushes on tick and in `alarm()` (active and quiet paths).
- [ ] `LiveMarketFeedService` has no `setInterval`, no polling method, and no
      unused token field.
- [ ] The feed is demand-gated: no initialization on constructor, upgrade, or
      one-shot scan; first subscription connects; last release disposes after grace.
- [ ] `alarm()` disposes the feed when demand is zero past the grace or when the
      market session is closed, and does not reschedule.
- [ ] Per-socket subscriptions survive hibernation via `serializeAttachment()`,
      with a cold-wake restore test.
- [ ] `scanner.test.ts` passes without fake timers.
- [ ] `no-do-intervals.test.ts` guard passes.
- [ ] `docs/CLOUDFLARE_QUIRKS_AND_ARCHITECTURAL_GUIDE.md` documents the pattern.
- [ ] Full test suite, typecheck, and `wrangler deploy --dry-run` pass.
- [ ] One live session verified: 2 s diffs, 5 s live filter, 30 s alarm refresh,
      hibernation after close.

---

## Appendix A — Final shape of `Scanner.flush` interactions

```ts
// Scanner.ts (excerpt)

async start(): Promise<void> {
  if (this.disposed) return;

  this.runFilterCycle();
  this.runBroadcastCycle(this.initialId, "full");
  this.state.commitBroadcast();

  const now = this.now();
  this.lastFilterTs = now;
  this.lastBroadcastTs = now;
}

flush(now = this.now(), force = false): void {
  if (this.disposed) return;

  if ((force || now - this.lastFilterTs >= this.filterIntervalMs) && this.state.shouldRunFilter()) {
    this.tickFilter();
    this.lastFilterTs = now;
  }

  if ((force || now - this.lastBroadcastTs >= this.broadcastIntervalMs) && this.state.shouldRunBroadcast()) {
    this.tickBroadcast();
    this.lastBroadcastTs = now;
  }
}

dispose(): void {
  this.disposed = true;
  this.state.reset();
}
```

## Appendix B — Before/after call wiring

```ts
// Before
onTickDirty: (sym, tick) => {
  this.subscriptionManager.broadcastTick(sym); // timer-driven flush happened elsewhere
  if (sym && tick) this.liveTickService.dispatchTick(sym, tick);
},

// After
onTickDirty: (sym, tick) => {
  this.subscriptionManager.onDataChanged(sym); // mark + flush due cycles
  if (sym && tick) this.liveTickService.dispatchTick(sym, tick);
},
```

```ts
// Before: startPolling armed a 30 s interval that called refreshLiveQuotes.
async refreshQuotes(market = "india") {
  const token = await getUpstoxToken(this.env);
  this.feedService.startPolling(token);
  const ver = await this.feedService.refreshLiveQuotes(market, token);
  return { ok: true, version: ver };
}

// After: no interval. Either delete the method (no callers) or keep it as a
// one-shot debug RPC:
async refreshQuotes(market = "india") {
  const token = await getUpstoxToken(this.env);
  const ver = await this.feedService.refreshLiveQuotes(market, token, true);
  return { ok: true, version: ver };
}
```
