# Cloudflare Budget Model

**Purpose:** the single source of truth for what costs what, and why the architecture looks the way
it does. Every number here is derived from the Cloudflare documentation (Oct 2026) or measured in
production.

---

## 1. What a Durable Object costs

Three independent meters. Hitting any one of them stops the object.

| Meter | Free plan | What counts |
|---|---|---|
| **Duration** | 13,000 GB-s / day | Wall-clock time the object is **active** or **idle but not hibernation-eligible**. |
| **Requests** | 100,000 / day | HTTP requests, RPC sessions, WebSocket messages, alarm invocations. |
| **SQLite rows** | 5M read, 100k written / day | `get`/`put`/`delete`/`list`, and **every `setAlarm()` is a row write**. |
| Storage | 5 GB / account | Snapshot ledger, schedule, cursors. |

All free-tier limits reset at **00:00 UTC**. They are **account-wide**, not per object and not per
class.

---

## 2. Lifecycle: when the meter runs

| State | Duration charged? | Enters when |
|---|---|---|
| **Active, in-memory** | Yes | Handling a request, message, alarm, or RPC. |
| **Idle, non-hibernateable** | **Yes** | Something prevents hibernation: an outbound socket, a timer, a pending `waitUntil`, or a non-hibernatable WebSocket. Evicted after **70–140 s**. |
| **Idle, hibernateable** | **No** | All hibernation conditions met. The runtime hibernates after **~10 s**. |
| **Hibernated** | No | Removed from memory; hibernatable client WebSockets stay connected. |
| **Inactive** | No | Cold. The constructor runs on the next event. |

### Hibernation requires **all** of:

- no `setTimeout` / `setInterval`,
- no unfinished I/O or `waitUntil` promise,
- **no open outbound connection** (fetch, TCP, WebSocket),
- no request/event still being processed,
- client sockets accepted via `ctx.acceptWebSocket()` (not `ws.accept()`).

### The outbound-connection rule

> Each operation prevents eviction for **up to 15 minutes** from when it starts. Duration charges
> continue while it does.

Consequences:

- A long-lived Upstox socket does not pin the object forever, but it **does** keep it resident for
  the first 15 minutes, and every new connection restarts that window.
- After the window, the object can be evicted even with the socket open — and when the object dies,
  the socket dies with it. **An outbound socket is not durable state.**
- Never use an outbound socket as the reason the object is alive. Use an alarm.

### What actually keeps an object alive

| Mechanism | Keeps it resident? | Billed? | Notes |
|---|---|---|---|
| Incoming request / RPC / WS message | While processing | Yes | A 25 s ping is an incoming message. |
| **Alarm** | **Yes, until it returns** | Yes | The only keepalive you control. |
| Open outbound socket | **Max 15 min per connection** | Yes, while it does | After that: 70–140 s idle → evicted. |
| Hibernatable client WS | **No** | No | Survives hibernation, wakes the object on a message. |
| Pending `waitUntil` | Max 15 min | Yes | |
| `setTimeout` / `setInterval` | Prevents hibernation entirely | **Yes, forever** | Banned in this codebase. |

**A socket is never a keepalive.** It is a data path that happens to postpone eviction for a bounded
time. If the object must be resident, schedule an alarm. If it need not be, let it hibernate — and
make the wake path reconnect the socket.

### The shutdown rule

There is no shutdown hook. Deploys, runtime updates, and host moves kill objects at will. Anything
that matters must be written **as it happens**, not at the end.

---

## 3. The arithmetic

Duration is billed at a flat **128 MB per object**:

```
GB-s per second = 128 MB / 1024 MB = 0.125
GB-s per hour   = 3,600 × 0.125   = 450
GB-s per day    = 86,400 × 0.125  = 10,800
```

Free-tier equivalent:

```
13,000 / 0.125 = 104,000 object-seconds = 28.9 object-hours per day
```

| Shape | GB-s/day | % of 13,000 |
|---|---:|---:|
| 1 object resident 24/7 | 10,800 | 83% |
| 1 object, 7 h 05 m session (09:00–16:05 IST) | 3,188 | 25% |
| 1 object, 6 h 15 m actual trading (09:15–15:30) | 2,813 | 22% |
| 4 objects resident 24/7 (the old system) | 43,200 | 332% |

**The moment you have two always-on objects, the budget is gone.** Two residents = 21,600 GB-s/day
= 166% of the free tier. This is why R1 exists.

---

## 4. The 128 MB fact (correction)

An earlier assumption in this project was that memory is billed in 128 MB **steps**, so crossing
128 MiB would double the bill. That is **wrong**.

Cloudflare's pricing footnote is explicit:

> Duration billing charges for the **128 MB of memory your Durable Object is allocated, regardless
> of actual usage**.

So:

- Billing is `0.125 GB × seconds`, **always**, whether the object holds 30 MB or 127 MB.
- 128 MiB is the **isolate memory limit**. Exceeding it is an **OOM / reset**, not a larger bill.
- Memory optimisation therefore buys **headroom against crashes**, not money.

### Our memory model (daily-only matrix)

| Component | Size |
|---|---:|
| Matrix, 3,186 × 10,000 B | 30.4 MiB |
| Runtime, symbol maps, instrument maps, evaluator | ~10–12 MiB |
| `exportSnapshot()` copy (save path only) | +30.4 MiB |
| **Peak during save** | **~73 MiB (57% of the limit)** |
| EOD download transient (if run inside the object) | +20 MiB → **~93 MiB** |

With weekly + monthly blocks the same numbers were 48.6 / 109 MiB — 18 MiB from an OOM, which is
what motivated ADR-006.

---

## 5. CPU and wall time

These are separate limits and they are frequently confused.

| Invocation | CPU limit | Wall-clock limit |
|---|---|---|
| DO HTTP / RPC | **30 s** default, configurable to 5 min | **Unlimited** while the caller stays connected |
| DO WebSocket message | 30 s (resets per message) | — |
| DO **alarm** | 30 s | **15 minutes** |
| Worker request (Free) | **10 ms** | unlimited while streaming |
| Worker **cron** (Free) | **10 ms** | **15 minutes** |
| Worker cron (Paid) | 30 s | 15 minutes |
| Queue consumer (Paid) | 30 s | 15 minutes |

Three consequences that shape the design:

1. **The EOD download must run in a DO or a paid Worker.** Parsing ~7M candles is seconds of CPU;
   a free-plan cron (10 ms) is killed instantly.
2. **The EOD must not run as an alarm.** It takes ~15 minutes, which is exactly the alarm wall.
   Run it as an RPC from the cron trigger (wall limit: unlimited).
3. **CPU is only active processing.** Waiting on Upstox or R2 costs wall time, not CPU. A 15-minute
   download uses seconds of CPU, not 15 minutes.

---

## 6. Requests

100,000 per day. What counts:

| Event | Counted as | Notes |
|---|---|---|
| HTTP / RPC call to the object | 1 each | Every `stub.method()` is one RPC session. |
| WebSocket message **received** | 1, billed at **20:1** | 100 messages → 5 billed requests. |
| WebSocket protocol ping | **Free** | RFC 6455 control frame, handled at the edge. |
| Alarm invocation | 1 each | |
| `setWebSocketAutoResponse` reply | **Free** | No wall-clock, no request. |

### The old ping problem, quantified

The client sent `{type:"ping"}` every 25 s on three transports:

```
3,456 messages/day/client ÷ 20 = 173 billed requests/day/client
```

173 requests is nothing. **The cost was duration**: each message woke the object, and the 25 s
interval is shorter than the ~10 s hibernation delay + the wake tail, so the object never hibernated.
Requests were never the problem; residency was.

At a 30 s alarm during a 7 h 05 m session:

```
25,500 s ÷ 30 = 850 alarms/day
```

Well inside 100k. The budget that matters is still duration.

---

## 7. Subrequests and sockets

| Limit | Value | Our usage |
|---|---:|---|
| Subrequests per invocation | **50** | REST refresh = 7 (3,190 keys ÷ 450 per batch). EOD = 0 (WebSocket) + 1 R2 put. |
| Simultaneous outbound connections | **6** | 1 (Upstox). EOD adds 1 (TradingView). |
| WebSocket message size | 32 MiB | Scan payloads are KB-scale. |

Each alarm and each RPC invocation gets a **fresh** 50-subrequest budget. This is why the quote
refresh lives in its own alarm instead of piggybacking on a long request.

---

## 8. Storage

| Store | Free | Our usage | Notes |
|---|---:|---|---|
| R2 | 10 GB, 1M Class A, 10M Class B, no egress | matrix 32 MB + symbols | 1 read on wake, 1 write at EOD |
| D1 | 5 GB, 5M rows read/day | users, sessions, alerts (dormant) | Unchanged |
| KV | 100k reads/day | symbol cache | Unchanged |
| DO SQLite | 5 GB account | schedule + cursors (< 100 KB) | `setAlarm` is a row write |

R2 hydration is the reason cold starts are cheap: one Class B `get` of 32 MB instead of ~3,186
SQLite row reads.

---

## 9. The incident, measured

Hourly DO active time on 2026-10-21 (seconds), from the GraphQL analytics API:

| Hour (UTC) | Chart | Alerts | Scanner | GB-s |
|---|---:|---:|---:|---:|
| 00 | 1,440 | 1,278 | 5 | 340 |
| 01 | 3,605 | 3,120 | 5 | 841 |
| 02 | 3,600 | 3,374 | 9 | 873 |
| 03 | 1,376 | — | 720 | 262 |
| 04 | 1,510 | 1,510 | 2,400 | 678 |
| 05 | 3,600 | 3,600 | 2,148 | 1,169 |
| 06–12 | 3,600/h | 3,600/h | 3,600/h | ~1,350/h |
| 13 | 332 | 149 | 1,364 | 231 |

Totals: **Chart 5,148 · Alerts 4,778 · Scanner 3,980 · TVProxy 8 = 13,914 GB-s**.

The shape tells the story: from 06:00Z every object is at exactly 3,600 s/hour — fully resident,
not idle. That is the signature of a wake loop (alarms + pings), not of demand.

---

## 10. Target budget

| Line item | GB-s/day |
|---|---:|
| Session residency, 25,500 s × 0.125 | 3,188 |
| EOD download, ~15 min | 112 |
| Off-session wakes (scans, health, reconnects): ~50 × 14 s | ~90 |
| `tv-realtime` EOD adapter | 112 |
| **Total** | **~3,500 (27%)** |
| **Headroom** | **~9,500 (21 object-hours)** |

If the object is genuinely resident 24/7 by mistake, the burn is 10,800 GB-s — still under the cap,
which is the safety property we want: **a bug that pins the object cannot, by itself, cause an
outage.** (A bug that pins *two* objects can.)

---

## 11. Guardrails

Hard rules, checkable in review:

1. **No `setInterval` / `setTimeout`** in the container or any engine. ESLint rule: `no-restricted-globals`.
2. **No application-level WS ping.** Use `ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"))`.
3. **No `ws.accept()`** — only `ctx.acceptWebSocket()`.
4. **One alarm owner.** Only `scheduler.ts` calls `setAlarm`/`deleteAlarm`.
5. **Alarms never faster than 30 s.**
6. **One always-on object.** A second binding that can be resident is a design error, not a config detail.
7. **No outbound socket outside the session window.** The provider disconnects at close.
8. **No snapshot copy at save time** — write in place or stream (Phase 5).
9. **Memory ceiling:** refuse to grow the matrix beyond 3,900 symbols without an explicit capacity
   review (3,900 × 10,000 = 37 MiB resident, ~86 MiB peak with a copy).
10. **Every new cron job is a stateless Worker.** A cron never calls a DO except to hand off a
    bounded task.

---

## 12. How to verify

### Duration per namespace, today

```graphql
query ($a: String!, $s: Time!, $e: Time!) {
  viewer {
    accounts(filter: { accountTag: $a }) {
      durableObjectsPeriodicGroups(
        limit: 5000
        filter: { datetime_geq: $s, datetime_leq: $e }
        orderBy: [datetimeHour_ASC]
      ) {
        dimensions { datetimeHour namespaceId }
        sum { activeTime }
      }
    }
  }
}
```

`activeTime` is in **microseconds**; GB-s = `activeTime / 1e6 × 0.125`. Sum the day and compare to
13,000. If any hour shows a flat 3,600 s for a single namespace, that object is resident — find out
why.

Namespaces:

| Namespace | Class | After migration |
|---|---|---|
| `27e50cdbb8524f178946b0c795902b0f` | ScannerDO | → TerminalDO (new namespace) |
| `9b9918edd0f04fbc8b9fe53b17365d73` | AlertsDO | deleted |
| `0fd5ae8dbe2145c680950501e5817c63` | ChartDO | deleted |
| `bbd892d0859a4a3f929aa9f3386969c8` | TradingViewProxyDO | EOD only |

### Live status

```
GET /api/health
```

Must return, per engine: `stockCount`, `ramBytes`, `sessionDate`, `source`, `lastTickAgeMs`,
`nextJobAt`, `alarmsToday`, and `budget` (a running GB-s estimate). If `ramBytes` is not
`stockCount × 10,000`, the matrix format is wrong.

### The 60-second smoke test

1. Confirm `sessionDate` equals today after the first tick.
2. Scan returns non-zero for `volume > 100000`.
3. Burn an hour and re-run the GraphQL query: the namespace should show **≤ 3,600 s**, never more.
