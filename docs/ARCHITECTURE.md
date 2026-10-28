# Terminal — Target Architecture

**Status:** proposed · 2026-10-22
**Scope:** screener only (charts and alerts disabled until the screener is stable)
**Supersedes:** `apps/web/src/server/scanner/ARCHITECTURE.md` (partially — see §11)

---

## 1. What this system is

A market terminal for Indian equities (NSE), built on Cloudflare Workers:

- **3,186 symbols × 500 daily bars** held as one contiguous binary matrix.
- Real-time ticks from Upstox over a single WebSocket.
- Formula evaluation and filtering in the edge, not the browser.
- History bootstrapped daily from TradingView (the matrix is a pure function of that download).

Charts and alerts are **turned off** for now. They will be rebuilt on the same engine pattern once
the screener has run clean for several sessions.

---

## 2. The failure we are designing out of

On 2026-10-20 and again on 2026-10-21 the account exhausted the free-tier Durable Object budget and
**every** data path died until 00:00 UTC.

| Object | Active on Oct 21 | GB-s |
|---|---:|---:|
| ChartDO | 11 h 26 m | 5,148 |
| AlertsDO | 10 h 37 m | 4,778 |
| ScannerDO | 8 h 51 m | 3,980 |
| TradingViewProxyDO | 66 s | 8 |
| **Total** | | **13,914 / 13,000** |

Five independent causes, all of which this architecture removes:

1. **Three always-on objects** shared one account-level budget. The market session is 6–7 hours;
   each object was resident for 9–11½.
2. **A 25-second application-level heartbeat** on all three client transports. Every message wakes
   the object and it is not evicted again before the next one arrives, so hibernation never happens
   while a tab is open.
3. **Client presence was used as the demand signal.** A tab left open overnight kept upstream
   sockets open after hours.
4. **No market-session gate on Chart/Alerts.** Only `ScannerDO` imported `getMarketSession`.
5. **Memory was 18 MiB from the isolate limit**, because `exportSnapshot()` duplicates the matrix.

The deeper lesson: **duration is a function of residency, and residency is a function of what you
keep open**. Every design decision below is about making residency a deliberate, bounded choice.

---

## 3. The ten rules

These are not guidelines. A change that violates one is rejected.

| # | Rule | Why |
|---|---|---|
| **R1** | **One always-on object.** Exactly one `TerminalDO` instance is permitted to be resident for more than a few minutes at a time. | Duration is account-wide. Two residents halve the budget. |
| **R2** | **The DO is a container, not a domain object.** It owns lifecycle, alarms and sockets. It owns no business logic. | Lets the engine be tested, moved, or run outside Cloudflare. |
| **R3** | **The domain is pure.** No `fetch`, no `Storage`, no `cloudflare:workers` below the engine boundary. I/O enters through ports. | Deterministic tests; no accidental network in a 30 s budget. |
| **R4** | **Wake means cold start.** Nothing in memory survives. Every wake runs the same idempotent resume path. | Cloudflare evicts objects at will, including mid-deploy. |
| **R5** | **Time is data.** The ring buffer shifts when the first tick of a new session arrives — never on a cron. | Removes the premarket job, the "did we roll?" state, and the 08:00 failure window. |
| **R6** | **The scheduler is the only clock.** Modules declare *when* they next need to run. Only the container calls `setAlarm`. No `setInterval` anywhere. | One alarm, one queue, no drifting timers. |
| **R7** | **A client socket must never cost duration.** Use the Hibernation API and `setWebSocketAutoResponse` for keepalives. | A hibernated socket is free; a pinged one is 24/7 billing. |
| **R8** | **Memory is a wall, not a dial.** 128 MiB is the isolate limit. Billing is a flat 128 MB whether you use 30 or 127. | Crossing 128 MiB is an OOM, not a bigger bill. |
| **R9** | **Every external call is budgeted.** 50 subrequests, 6 outbound sockets, 100k DO requests/day. | Hitting a limit mid-session is an outage, not a slowdown. |
| **R10** | **One way to observe.** `/api/health` returns engine state, budget counters, and the next scheduled job. | You cannot debug what you cannot see at 09:15. |

---

## 4. Topology

```mermaid
flowchart LR
  subgraph Client["Browser (single SPA)"]
    UI[Screener UI]
    T[ScannerTransport<br/>hibernatable WS]
  end

  subgraph Worker["terminal-web (stateless)"]
    H[Hono routes]
    C[Cron triggers]
  end

  subgraph DO["TerminalDO — market:india (the only resident object)"]
    S[Scheduler]
    E[ScannerEngine]
    P[UpstoxProvider]
    M[(Matrix<br/>31.9 MB)]
  end

  subgraph External
    U[Upstox WS + REST]
    TV[tv-realtime DO<br/>EOD only, ~15 min/day]
    R[(R2: matrix + symbols)]
    D[(D1: users, sessions)]
  end

  UI --> T
  T <-->|"WS /api/screener/ws"| E
  H -->|"RPC"| E
  C -->|"RPC /eod"| E
  C -->|"cron 16:05 IST"| DO
  E --> M
  E --> P
  P <-->|"1 socket"| U
  E -->|"EOD download"| TV
  TV <-->|"1 socket"| TradingView
  E <-->|"hydrate / persist"| R
  H --> D
```

**Two objects exist in the account; one is resident.**

| Object | Lifetime | Cost |
|---|---|---|
| `TerminalDO` | 09:00–16:05 IST + on-demand wakes | ~3,200 GB-s/session |
| `TradingViewProxyDO` (tv-realtime) | ~15 min during the EOD download | ~112 GB-s/day |

This is the one deliberate exception to R1, and it is budgeted. Phase 6 folds the TradingView
client into the provider engine so `tv-realtime` can be deleted entirely; until then it is a
transient adapter that must be provably evicted after each run.

---

## 5. Layers and the dependency rule

```
┌──────────────────────────────────────────────────────────────┐
│  workers/        Hono routes, cron triggers, auth. Stateless.│
├──────────────────────────────────────────────────────────────┤
│  container/      TerminalDO, scheduler, sockets, RPC.        │
│                  The ONLY place that imports cloudflare:workers│
├──────────────────────────────────────────────────────────────┤
│  engine/         ScannerEngine, ProviderEngine. Stateful,     │
│                  DO-free. Talks through ports.               │
├──────────────────────────────────────────────────────────────┤
│  domain/         Bars, ring, formulas, calendar. Pure.        │
├──────────────────────────────────────────────────────────────┤
│  adapters/       R2, D1, Upstox, TradingView. I/O only.       │
└──────────────────────────────────────────────────────────────┘
```

The arrow of dependency points **down**. A lower layer never imports an upper one.

**Enforced by lint**, not by convention:

```jsonc
// eslint no-restricted-imports
"engine/**":        { "patterns": ["cloudflare:workers", "../container/*"] },
"domain/**":        { "patterns": ["cloudflare:workers", "../container/*", "../engine/*", "../adapters/*"] }
```

Target layout (the current `server/scanner/*` files move incrementally — see the migration doc):

```
src/server/
  container/
    TerminalDO.ts        # ~200 lines: lifecycle + routing only
    scheduler.ts         # work registry, alarm planning
    sockets.ts           # hibernatable client handles, attachments
    rpc.ts               # the RPC surface
  engine/
    scanner/
      ScannerEngine.ts
      matrix/            # MatrixStore, ring, patch
      providers/         # MarketDataProvider implementations
      eval/              # CSE compiler, evaluator, sort
      protocol/          # WS + REST message types
      ports.ts           # interfaces only
  domain/
    market-calendar.ts
    bars.ts
    formulas/
  adapters/
    r2-snapshots.ts
    upstox.ts
    tradingview.ts
  workers/
    http.ts
    cron.ts
```

---

## 6. Three clocks

Most bugs in the current system come from conflating these. They are separate.

| Clock | Source | Used for | Never used for |
|---|---|---|---|
| **Market time** | IANA `Asia/Kolkata` | Session open/close, session date, holidays | Scheduling alarms |
| **Alarm time** | `Date.now()` (UTC ms) | When the scheduler runs due work | Deciding whether the market is open |
| **Tick time** | Provider timestamp (ms) | Bar boundaries, late-tick rejection | Deciding when to shift the ring |

The rule: **market time decides *what* is true; alarm time decides *when* we look; tick time decides
*where data goes*.** A shift is triggered by tick time crossing a market-time boundary; an alarm only
decides when the object is awake to notice.

---

## 7. Data flow

### 7.1 Cold start (any wake)

```
constructor()
  └─ blockConcurrencyWhile:
       1. load snapshot from R2 (32 MB, 1 Class B op)
       2. restore hibernated client sockets + their subscriptions
       3. rebuild the work registry from code + persisted due times
       4. if sessionDate < today AND market is open: arm provider, do not shift yet
       5. plan the next alarm
```

Nothing is trusted from the previous life. There is no shutdown hook, so state is written
incrementally, never "on exit".

### 7.2 Session open (09:00 IST)

The scheduler's `session-tick` job becomes due every 30 s. The provider connects (1 socket, 3,191
instruments), runs one REST prefetch to seed bar 499 for every symbol, and starts patching ticks.
**No roll happens here.**

### 7.3 First tick of a new session

```
tick.ts → dateInTz(Asia/Kolkata)
  if date > snapshot.sessionDate:
      matrix.rollAllStocks()      # 31.9 MB memmove, ~5–10 ms
      snapshot.sessionDate = date
      bump version, mark all scanners dirty, reset telemetry
  if date < snapshot.sessionDate:
      drop tick (late/out-of-order)
  patch bar 499
```

The shift is eager and global: one memmove on the first tick of the day, then a persisted
`sessionDate` guard prevents a second shift after a restart.

### 7.4 Tick → broadcast

Tick → normalize → dedupe by `(symbol, ltt)` → patch bar 499 → mark symbol dirty →
`Scanner.flush(now)` (5 s filter / 2 s broadcast, timestamp-gated, no timers).

### 7.5 Session close (16:05 IST)

Provider disconnects. The last alarm is scheduled for the EOD job. With no outbound socket and no
imminent alarm the object hibernates — client sockets stay connected and cost nothing.

### 7.6 EOD (16:05 IST, cron → RPC)

Cron invokes `TerminalDO.eod()`. That is an RPC invocation with **no wall-clock limit**, which
matters because the download takes ~15 minutes and an *alarm* is capped at 15. The download goes
through `tv-realtime`, the matrix is re-packed, pruned, and written to R2 as v2. `lastEodDate` is
persisted. `tv-realtime` becomes idle and is evicted.

---

## 8. Decision records

| ID | Decision | Rationale |
|---|---|---|
| **ADR-001** | Charts and alerts are disabled: UI, routes, and DO classes removed. Engine code stays in the repo. | Removes 3 of 4 namespaces. Biggest single win. |
| **ADR-002** | One container DO (`TerminalDO`), always *available*, resident only when there is work. | "24/7" means no manual start, not 24/7 billing. 26% vs 83% of budget. |
| **ADR-003** | `tv-realtime` is kept as a transient EOD adapter (~15 min/day, ~112 GB-s). | Reuses a working downloader; budgeted. Folded into the provider engine in Phase 6. |
| **ADR-004** | Fixed 30 s tick **inside** the session; dynamic min-due alarm **outside**. | Predictable during trading; free overnight. |
| **ADR-005** | Eager global ring shift on the first tick of a new session. | One 32 MB memmove is cheaper than modulo arithmetic in every formula read. |
| **ADR-006** | Daily timeframe only. Weekly/monthly removed; snapshot format v2. | −18.2 MiB resident, −18.2 MiB at save. |
| **ADR-007** | No application-level WebSocket ping. Auto-response at the edge. | A ping is a wake-up; a wake-up is duration. |
| **ADR-008** | EOD runs as an RPC, not an alarm. | Alarm wall limit is 15 min; the download is ~15 min. |
| **ADR-009** | Free plan is the design target; paid is an escape hatch, not a dependency. | The free-tier numbers are the hard constraint the architecture is built around. |

---

## 9. Feature state

| Feature | State | Notes |
|---|---|---|
| Screener (scan + live updates) | **On** | The only data path. |
| Charts | **Off** | UI removed, routes 404, client transport deleted, `ChartDO` deleted. |
| Alerts | **Off** | UI removed, routes 404, `AlertsDO` deleted. Evaluator kept for the rebuild. |
| Earnings calendar | On (cron, no DO) | Unchanged. |
| Journal / broker sync | On (cron, no DO) | Unchanged. |
| Auth | On (D1) | Unchanged. |
| AI chat | Does not exist | No chat feature in this repository. |

---

## 10. Budget summary

| Line item | GB-s/day | % of 13,000 |
|---|---:|---:|
| Session residency (7 h 05 m × 450 GB-s/h) | 3,188 | 24.5% |
| EOD download (~15 min) | 112 | 0.9% |
| Off-session wakes (scans, health, reconnects) | ~100 | 0.8% |
| `tv-realtime` (EOD only) | 112 | 0.9% |
| **Total** | **~3,500** | **~27%** |

Headroom: **~9,500 GB-s/day**, equivalent to 21 resident object-hours. The system can survive a
half-day of a bug pinning the object and still not hit the cap.

Full derivation and all platform limits: [`PLATFORM_BUDGET.md`](./PLATFORM_BUDGET.md).

---

## 11. Document map

| Doc | Answers |
|---|---|
| [`PLATFORM_BUDGET.md`](./PLATFORM_BUDGET.md) | How Cloudflare bills and evicts; the exact arithmetic; the guardrails. |
| [`WORKER_DO.md`](./WORKER_DO.md) | What the container is, its lifecycle, scheduler, edge cases, and its contract with the engine. |
| [`SCANNER_ENGINE.md`](./SCANNER_ENGINE.md) | The engine itself: ports, matrix, continuous ring, providers, evaluation, protocols, **pending work**. |
| [`SCANNER_MIGRATION.md`](./SCANNER_MIGRATION.md) | Phases, checklists, progress log, cutover runbook, rollback. |

`apps/web/src/server/scanner/ARCHITECTURE.md` remains as historical context for the original
design. Where it conflicts with this document (16,000-byte blocks, premarket roll, 91.5 MB memory
model), **this document wins**.

---

## 12. Open questions

These are deliberately unresolved and do not block Phase 0–2:

1. **Multi-market.** One object holding `india` and `us` in separate matrices, or one object per
   market? One object per market would cost 2 × 450 GB-s/h and break the budget during US hours.
   Recommendation: one object, market-keyed matrices, sessions that do not overlap.
2. **Multi-user.** The screener is currently one shared object with per-socket subscriptions. If
   this becomes multi-tenant, per-user rate limits and auth at the WS handshake are required.
3. **Intraday timeframes.** The continuous ring is designed to support them (5 m/15 m/1 h), but the
   memory budget must be re-computed before enabling.
4. **Paid plan.** `$5/mo` removes the daily cap (400k GB-s/month) and gives crons 30 s CPU. It is
   not required by this design, but it is the escape hatch if a future feature needs residency.
