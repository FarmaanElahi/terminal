# Scanner Engine

**File (target):** `apps/web/src/server/engine/scanner/ScannerEngine.ts`
**Runs inside:** `TerminalDO` (container) — but imports nothing from it
**Current code:** `apps/web/src/server/scanner/*` (strangled incrementally, see the migration doc)

---

## 1. Principles

1. **Continuous, not scheduled.** The engine has no "start of day". A bar boundary is discovered from
   data, not from a cron. There is no premarket routine, no `lastRolledDate` to get wrong, and no
   window where the matrix is half-rolled.
2. **The matrix is a value.** It is a byte buffer + a symbol index + a `sessionDate`. It can be
   serialised, diffed, and rebuilt. Everything else is derived.
3. **The engine never performs I/O directly.** Snapshots, ticks, and client sends arrive through
   ports. This keeps the hot path synchronous and testable.
4. **Scans are pure reads.** A scan never mutates the matrix, never connects a provider, never
   writes storage. It answers from what is in memory right now.
5. **Clients are observers.** A subscription never changes what the engine computes; it only changes
   what is sent and how often.

---

## 2. Ports

```ts
// engine/scanner/ports.ts — interfaces only, no implementations.

export interface SnapshotPort {
  load(market: string): Promise<LoadedSnapshot | null>;   // R2
  save(market: string, snap: LoadedSnapshot): Promise<void>;
}

export interface ProviderPort {
  connect(instruments: readonly InstrumentRef[]): Promise<void>;
  disconnect(): void;
  health(): ProviderHealth;
  onTick(handler: (tick: RawTick) => void): () => void;
  onStatus(handler: (status: ProviderStatus) => void): () => void;
}

export interface ClientPort {
  send(client: ClientHandle, message: ServerMessage): void;
}

export interface ClockPort {
  now(): number;       // Date.now in production, a fake in tests
}

export interface LogPort {
  info(event: Record<string, unknown>): void;
  warn(event: Record<string, unknown>): void;
  error(event: Record<string, unknown>): void;
}
```

The container supplies the implementations. The engine supplies none.

---

## 3. Matrix v2: the layout

One contiguous `ArrayBuffer`. One block per symbol. **Daily only.**

```
BYTES_PER_BAR   = 5 fields × 4 bytes (Float32) = 20
BARS_1D         = 500
BYTES_PER_STOCK = 500 × 20 = 10,000
```

Within a stock block, fields are **columnar** — one contiguous array per field, so a formula that
reads `close[i]` for a window is cache-friendly:

| Field | Offset | Size |
|---|---:|---:|
| Open | `0` | 2,000 B |
| High | `2,000` | 2,000 B |
| Low | `4,000` | 2,000 B |
| Close | `6,000` | 2,000 B |
| Volume | `8,000` | 2,000 B |

Bar `i`'s close is at `base + 6,000 + i × 4`.

At 3,186 symbols: **31,860,000 bytes = 30.4 MiB**. Capacity grows in 32-slot increments (320 KB).

### Why not a head index?

A true ring (per-symbol head pointer, wrap-aware readers) is O(1) to shift, but every formula read
pays a modulo, and every serialiser needs normalising. The scan hot loop touches ~1.6M values; the
memmove costs 32 MB **once per day**. Physical shift wins.

### Snapshot v2

```jsonc
// scanner/india/symbols.v2.json
{
  "v": 2,
  "market": "india",
  "bytesPerStock": 10000,
  "sessionDate": "2026-10-21",
  "savedAt": "2026-10-21T10:49:56.000Z",
  "count": 3186,
  "symbols": ["NSE:RELIANCE", "..."]
}
```

```ts
// hydrate
if (meta.v !== 2 || meta.symbols.length * 10_000 !== buffer.byteLength) {
  throw new SnapshotFormatError("expected v2 daily-only matrix");
}
```

**The v1 object is 50,976,000 bytes (16,000/stock).** That is not a multiple of 10,000, so the
length check rejects it outright; without the check it would be read as 5,097 rows of garbage. The
loader must refuse it and force a bootstrap — never "best effort".

---

## 4. The continuous ring

### 4.1 State

```ts
interface SessionState {
  readonly date: string;      // "YYYY-MM-DD" in Asia/Kolkata
  readonly epochMs: number;   // 09:00 IST on that date, for diagnostics
}
```

Stored in the snapshot metadata **and** in `ctx.storage` (`session:v2`), so it survives both a
snapshot reload and a bare wake.

### 4.2 Shift rule

```ts
function onTick(raw: RawTick): void {
  const tickDate = dateInTz(raw.ts, "Asia/Kolkata");

  if (tickDate > state.date) {
    matrix.rollAllStocks();              // 5 × copyWithin per symbol, 31.9 MB total
    state = { date: tickDate, epochMs: sessionOpenMs(tickDate) };
    version += 1;
    clients.markAllDirty();              // a full broadcast is required
    telemetry.resetDaily();
    schedulePersist();                   // lazily: next snapshot-save
  } else if (tickDate < state.date) {
    return;                              // late or out-of-order: drop
  }

  patchBar499(raw);
}
```

`rollAllStocks` per symbol:

```ts
for (const field of [0, 2000, 4000, 6000]) {       // O, H, L, C
  const a = new Float32Array(buffer, base + field, 500);
  a.copyWithin(0, 1);                              // bars 1..499 → 0..498
  a[499] = Number.NaN;                             // empty new bar
}
const v = new Float32Array(buffer, base + 8000, 500);
v.copyWithin(0, 1);
v[499] = 0;                                        // volume 0, so filters don't match
```

NaN for OHLC, 0 for volume: a filter like `volume > 100000` must return **zero** rows for an empty
bar, not every row.

### 4.3 Why eager and global

The first tick of a session shifts **all** symbols, not just the one that ticked. That makes the
matrix internally consistent at a single instant: a scan one millisecond later sees 3,186 symbols all
on the new session, not a mix of shifted and unshifted rows.

Cost: ~31.9 MB of `copyWithin` → **~5–10 ms** of CPU, once per day, inside a 30 s budget.

### 4.4 Edge cases

| # | Case | Behaviour |
|---|---|---|
| 1 | **First tick at 09:00 (pre-open)** | Shift. Pre-open is part of the session. |
| 2 | **First tick at 09:15:00.001** | Shift. |
| 3 | **Holiday** | No ticks → no shift. Contract expiry and index rolls still come through as ticks; they are legitimate. |
| 4 | **Weekend → Monday** | `tickDate > state.date`; shift **once**, not three times. |
| 5 | **Long gap (object asleep for a week)** | Shift once. But the snapshot is then stale by a week — the EOD job must have run daily. If `today − state.date > 5 trading days`, refuse to shift and force a bootstrap (`STALE_SNAPSHOT`). |
| 6 | **Restart mid-session** | Snapshot `sessionDate` is from yesterday's EOD → shift once on the next tick → REST prefetch refills bar 499 (day OHLCV). Correct, but the day's ticks are lost until the prefetch. |
| 7 | **Mid-day snapshot save** | Snapshot carries today's `sessionDate` → no shift after a restart. This is why `snapshot-save` runs every 5 minutes. |
| 8 | **Double shift after a crash** | Impossible while `sessionDate` is persisted atomically with the buffer. If they ever diverge, `sessionDate` wins. |
| 9 | **Late tick from yesterday** | `tickDate < state.date` → dropped. |
| 10 | **Clock skew (object clock behind)** | `tickDate < state.date` → dropped; log `CLOCK_SKEW`. Auto-heal on the next valid tick. |
| 11 | **Tick exactly at midnight** | Date flips; if it is before the session open it is pre-open data and still shifts. |
| 12 | **Symbol with no tick all day** | Its bar 499 is empty (NaN/0) with a shifted history. Correct: it did not trade. |
| 13 | **Restored snapshot with a future date** | `state.date > today` → refuse to shift, log, serve reads, force bootstrap. |
| 14 | **REST prefetch is the first write of the day** | It must go through `applyTick` (not `patchBar499` directly) so the shift still happens. |
| 15 | **Shift while a scan is mid-evaluation** | Impossible: the engine is single-threaded and `scan()` is synchronous. |

### 4.5 What disappears

- The `30 2 * * *` premarket cron.
- `lastRolledDate`, `lastRolledWeek`, `lastRolledMonth`.
- `runPremarketRoutine`, `rollAllStocksWeekly`, `rollAllStocksMonthly`.
- The "matrix was rolled but the snapshot wasn't saved" failure window.
- The weekly-roll bug where weekly bar 199 aliased daily bar 498.

---

## 5. Provider engine

### 5.1 Interface

```ts
export interface MarketDataProvider {
  readonly id: "upstox" | "tradingview" | "replay";
  connect(instruments: readonly InstrumentRef[]): Promise<void>;
  disconnect(): void;
  subscribe(instruments: readonly InstrumentRef[]): void;
  health(): ProviderHealth;
  onTick(cb: (t: RawTick) => void): Unsubscribe;
  onStatus(cb: (s: ProviderStatus) => void): Unsubscribe;
}

interface ProviderHealth {
  readonly state: "disconnected" | "connecting" | "live" | "degraded";
  readonly lastTickAgeMs: number | null;
  readonly reconnects: number;
  readonly subscribed: number;
}
```

The scanner engine does not know Upstox exists. It subscribes to `onTick`.

### 5.2 Upstox (primary)

- **One** WebSocket, `ltpc` mode, 3,191 instrument keys.
- WS carries LTP + last traded quantity + last trade time. It does **not** carry day OHLC or volume.
- Therefore a **REST reconciliation every 30 s** (7 batches × 450 keys) is mandatory, not optional.
  It is what keeps `O/H/L/V` correct — the source of the "volume is zero" class of bugs.
- The REST call runs in its own alarm invocation, so it gets a fresh 50-subrequest budget.

### 5.3 Lifecycle

| Event | Action |
|---|---|
| Session open (09:00) | `connect()`, REST prefetch, subscribe |
| Tick silence > 60 s in-session | `disconnect()` + `connect()` (one retry), then backoff |
| Session close (16:05) | `disconnect()` — **required** for hibernation |
| Wake in-session, not connected | `connect()` immediately |
| Wake out-of-session | Do nothing |

### 5.4 Reconnect

- Exponential backoff: 500 ms → 10 s, ±20% jitter.
- On reconnect: resubscribe **all** instruments, then REST prefetch to fill the gap.
- Max 5 attempts, then `state = "degraded"` and the REST refresh becomes the only source (it still
  updates bar 499 every 30 s).
- Never reconnect outside the session window.

### 5.5 Edge cases

| # | Case | Behaviour |
|---|---|---|
| 1 | Socket closes mid-session | Reconnect; prefetch; broadcast a full update (gap). |
| 2 | Duplicate tick (`ltt` identical) | Drop. |
| 3 | Out-of-order tick | Drop if `ltt < lastLtt[symbol]`. |
| 4 | Token expired | Refresh from the Secrets Store; if it fails, `degraded`, keep REST fallback. |
| 5 | Upstox 429 | Circuit breaker 5 min; REST pauses; WS continues. |
| 6 | Instrument not in the mapping | Drop + count `unmappedTicks` (visible in health). |
| 7 | 5 new IPOs in `instruments.json` but not in the matrix | They have no row; skip. The next bootstrap adds them. |
| 8 | Market data arrives after close | Drop if outside the session window + 5 min grace. |

---

## 6. Tick pipeline

```
raw tick
  → decode (protobuf / REST quote)
  → normalise { symbol, ltp, ltq, ltt, o, h, l, v }
  → dedupe (symbol, ltt)
  → session guard (shift if new date)
  → patch bar 499
  → mark symbol dirty
  → flush (2 s broadcast gate)
```

### Bar 499 semantics

| Field | Source | Rule |
|---|---|---|
| `open` | REST quote | Set once for the day; never overwritten by a tick. |
| `high` | REST + tick | `max(high, ltp)` |
| `low` | REST + tick | `min(low, ltp)` |
| `close` | tick | `ltp` |
| `volume` | REST quote | **Monotonic max**, never sum. Ticks carry quantity, not cumulative volume. |

The current `patchLiveMultiTimeframeBar` already applies a delta-volume reconciliation; with daily
only it collapses to a single block and the weekly/monthly delta logic disappears.

---

## 7. Evaluation

Unchanged in behaviour; only the matrix stride changes.

```
compileExecutionPlan(conditions, columns, logic, symbols)
  → CSE: one expression tree, shared subexpressions
  → evaluatePlan(plan, matrix, logic, candidates)
  → sortAndPaginate(rows, sort, page)
```

Rules:

- Every read is bounds-checked against `sessionDate`; a bar beyond the head is `null`, never `0`.
- `NaN` propagates to `null` in results. A formula on an empty bar must not produce `0`.
- Timeframes other than `1D` return a typed error (`TIMEFRAME_UNAVAILABLE`), not `null`, so the
  client can show "weekly is disabled" instead of a blank column.
- The evaluator never allocates per-symbol objects in the hot loop.

---

## 8. Subscriptions

Three layers, unchanged in spirit:

| Layer | Responsibility |
|---|---|
| `ScannerState` | Membership set, dirty symbols, full-vs-diff decision |
| `Scanner` | Per-subscription cadence: 5 s filter, 2 s broadcast, timestamp-gated |
| `ScannerEngine` | Registry of scanners keyed by `subId`, fan-out from ticks |

Rules:

- `flush(now)` runs only when something is dirty **and** the interval elapsed. Calling it every 2 s
  is free.
- A full broadcast is required after a shift, a reconnect, or a request change.
- A diff broadcast sends only dirty symbols that are already members.
- `dispose()` removes the scanner from the registry; the socket close path must call it.

### Pressure valve

With N scanners and 3,186 symbols, a full broadcast is `N × 3,186` rows. Cap `N` at 8 concurrent
subscriptions per socket; beyond that, return `TOO_MANY_SUBSCRIPTIONS`.

---

## 9. Protocols

### 9.1 WebSocket `/api/screener/ws?market=india`

Client → server:

```ts
| { v: 2; type: "scan";      id: string; req: ScanRequest }
| { v: 2; type: "subscribe"; id: string; subId: string; req: ScanRequest }
| { v: 2; type: "unsubscribe"; id: string; subId: string }
| { v: 2; type: "ping" }                        // answered by auto-response, never wakes the DO
```

Server → client:

```ts
| { v: 2; type: "scan_result"; id: string; data: ScanResponse }
| { v: 2; type: "scan_update"; subId: string; data: ScanResponse }
| { v: 2; type: "subscribed"; id: string; subId: string }
| { v: 2; type: "error"; id: string; code: ErrorCode; message: string; retryable: boolean }
| { v: 2; type: "pong"; ts: number }             // only if auto-response is unavailable
```

Rules:

- **Every** server message carries the `id` of the request that caused it. No exceptions.
- `scan` is answered once. `subscribe` is answered with `subscribed` then `scan_update`s.
- No message is sent to a socket that is not `OPEN`; `send` must never throw.
- The client reconnects with backoff + jitter and re-sends its subscriptions from local state.

### 9.2 REST

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/screener/scan` | One-shot scan (no socket) |
| `GET` | `/api/screener/status` | Engine status |
| `POST` | `/api/screener/snapshot/save` | Manual persist |
| `POST` | `/api/screener/bootstrap` | Manual rebuild |

REST scans are the correct path outside market hours: they read the matrix and return in
milliseconds without keeping a socket open.

---

## 10. Persistence

| Object | Key | Written | Read |
|---|---|---|---|
| Matrix | `scanner/india/matrix.v2.bin` | EOD, every 5 min in-session | Every wake |
| Symbols + meta | `scanner/india/symbols.v2.json` | same | same |
| Instruments | `scanner/india/instruments.json` | EOD / weekly | Wake (cached) |
| Session state | DO storage `session:v2` | On shift | Wake |
| Schedule | DO storage `schedule:v1` | On change | Wake |

Write policy:

- **EOD**: full save after the download (authoritative).
- **In-session every 5 min**: cheap safety save so a mid-day eviction does not lose the day's bars.
- **Never on close**: there is no close hook.

R2 cost: 32 MB × ~80 writes/day = 2.5 GB of Class A traffic/day, well inside the free tier.

---

## 11. EOD

```
cron 16:05 IST (terminal-web)
  → stub.eod()                      // RPC: unlimited wall, 30 s CPU per event
      → provider.disconnect()
      → syncSymbolsToR2()
      → download 3,186 × 2,200 bars via tv-realtime (one socket)
      → pack → 500 daily bars per symbol
      → prune delisted, append new listings
      → save matrix.v2.bin + symbols.v2.json  (sessionDate = today)
      → lastEodDate = today
```

Why RPC and not an alarm: the alarm wall is **15 minutes** and the download takes ~15. An RPC has no
wall limit while the caller stays connected.

Why `tv-realtime` and not an inline client: reusing a working downloader. It is a transient object,
budgeted at ~112 GB-s/day (see `ARCHITECTURE.md` ADR-003). Phase 6 folds it into `adapters/tradingview.ts`.

Failure policy:

- If the download fails, **keep the previous snapshot** and log `EOD_FAILED`. Never write a partial
  matrix.
- Retry once after 10 minutes, in-session only.
- If EOD has not succeeded for 2 sessions, the next bootstrap is forced on wake.

---

## 12. Intraday, later

The ring generalises; it is deliberately not enabled yet.

| Timeframe | Bars | Bytes/stock | Notes |
|---|---:|---:|---|
| 1D | 500 | 10,000 | current |
| 5 m | 96 | 1,920 | one session |
| 15 m | 32 | 640 | one session |

Total at 3,186: **40.0 MiB** — still inside the 128 MiB isolate, but the EOD copy pushes the peak to
~92 MiB. Enable only after the save path stops copying.

Same mechanism: a bucket boundary (`floor(ts / 300_000)`) triggers a shift when it changes. The
continuous engine already supports it; only the layout and the bucket function change.

---

## 13. Pending work

Ordered by dependency. Each item has an acceptance criterion.

### P0 — Immediate (stability)

- [ ] **Remove the 25 s ping** from `scanner-transport.ts`, `alert-transport.ts`, `tv-realtime-transport.ts`.
      *Accept:* zero `{type:"ping"}` messages in a 10-minute capture; reconnect still works.
- [ ] **Add `setWebSocketAutoResponse("ping","pong")`** in the DO.
      *Accept:* client ping gets a pong without a DO wake (check `activeTime`).
- [ ] **Disable charts and alerts** (routes 404, nav removed, transports deleted).
      *Accept:* no `/api/chart`, `/api/alerts` routes; UI has no entry points.
- [ ] **Correlated errors**: every WS error carries `id`.
      *Accept:* an induced failure produces an `error` with the request `id`, not a 10 s timeout.

### P1 — Budget

- [ ] Delete `ChartDO` and `AlertsDO` (migration `v8`, `deleted_classes`).
      *Accept:* namespace table shows only TerminalDO + tv-realtime; 24 h burn < 4,000 GB-s.
- [ ] Confirm `tv-realtime` is evicted after EOD (no lingering outbound socket).
      *Accept:* its `activeTime` is < 20 min on a trading day.

### P2 — Memory

- [ ] Matrix v2: `BYTES_PER_STOCK = 10,000`, remove weekly/monthly offsets.
      *Accept:* `ramBytes === stockCount × 10_000`; `>= 31.8 MB` at 3,186.
- [ ] Snapshot v2 keys + metadata + strict loader.
      *Accept:* a v1 object is rejected with `SNAPSHOT_FORMAT`, and a bootstrap rebuilds.
- [ ] Timeframe guard: `1W`/`1M` return `TIMEFRAME_UNAVAILABLE`.
      *Accept:* a saved weekly column shows an explicit message, not a blank cell.

### P3 — Container extraction

- [ ] `container/TerminalDO.ts`, `Scheduler`, `ClientSockets`, `ports.ts`.
      *Accept:* `ScannerEngine` compiles with `cloudflare:workers` banned by lint.
- [ ] Move hydration/restore into the engine; the container only orchestrates.
      *Accept:* unit tests run the engine with fake ports (no Miniflare).
- [ ] Single alarm owner; remove every `setAlarm` outside `scheduler.ts`.
      *Accept:* `grep setAlarm` returns one file.

### P4 — Continuous engine

- [ ] `sessionDate` in snapshot meta + DO storage.
      *Accept:* a simulated tick at 09:15 shifts once; a restart does not shift twice.
- [ ] Remove the premarket cron, `runPremarketRoutine`, `rollAllStocksWeekly/Monthly`.
      *Accept:* no `30 2 * * *` trigger in `wrangler.jsonc`.
- [ ] Shift-on-first-tick with the stale-snapshot guard.
      *Accept:* a 6-day-old snapshot forces a bootstrap instead of shifting.

### P5 — Scheduler v2

- [ ] Work registry with `everyMs` / `atMs` / cron, persisted due times.
      *Accept:* 850 ± 10 alarms on a trading day; zero alarms on a Sunday.
- [ ] Session tick only in-session; dynamic outside.
      *Accept:* `activeTime` ≈ 25,500 s/day, not 86,400.
- [ ] Per-job deadline + backoff + catch-up-once.
      *Accept:* a throwing job does not stop the tick; a 3-hour sleep produces one catch-up run.

### P6 — Convergence

- [ ] Rename `ScannerDO` → `TerminalDO` (new class + migration, drain the old namespace).
      *Accept:* one DO namespace in the account.
- [ ] Fold the TradingView client into `adapters/tradingview.ts`; delete `tv-realtime`.
      *Accept:* EOD works with the `tv-realtime` worker undeployed.
- [ ] Write snapshots in place / streamed (no `exportSnapshot()` copy).
      *Accept:* peak memory during save is < +5 MiB.

### P7 — Rebuild

- [ ] Alerts engine on the same ports (`AlertEngine`, evaluator kept).
- [ ] Charts on the same ports, or a stateless read path.

---

## 14. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| **Single object = single core** | A 50 ms scan delays ticks; a slow EOD blocks everything | EOD is off the tick path; scans are <3 ms; measure p99 in health. |
| **30 s CPU per invocation** | A pathological formula or a 3,186-symbol EOD pass can exceed it | Per-scan symbol cap; EOD is chunked; measure `evalDurationMs`. |
| **R2 hydration on every wake** | 32 MB read per cold start | Class B reads are free-tier generous; measure wake time (<100 ms target). |
| **Free-tier cap is account-wide** | One stray object kills the screener | One always-on object; namespace audit in health. |
| **`sessionDate` divergence** | Double shift (data loss) or no shift (zeros) | Persist atomically with the buffer; refuse to hydrate a mismatched pair. |
| **Upstox token expiry** | Feed dies silently | Health exposes `lastTickAgeMs`; REST fallback keeps bars correct. |
| **Provider socket pinned after close** | 15 min × 450 GB-s | `session-close` disconnects; health alerts if `provider.state !== "disconnected"` after 16:10. |
