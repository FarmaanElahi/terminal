# Scanner Migration — progress tracker

**Last updated:** 2026-10-22
**Owner:** —
**Read this first when resuming work.** It is the single place that says what is done, what is
broken, and what is next.

Legend: `[x]` done · `[~]` in progress · `[ ]` not started · `[!]` blocked

---

## 0. Resume here

| Field | Value |
|---|---|
| **Current phase** | Phase 0 partial (charts + alerts disabled, deployed 2026-10-21 19:55Z) |
| **System state** | Free-tier DO cap exhausted on 2026-10-21 ~18:52 IST; recovers at 00:00 UTC |
| **Next action** | Remove the 25 s client pings, disable charts/alerts, deploy |
| **Blocking question** | None |
| **Do not do** | Do not create a second always-on DO. Do not deploy a matrix-format change without rebuilding the snapshot. |

---

## 1. Current state (measured, 2026-10-22)

### Deployed objects

| Worker | Class | Namespace | Resident? |
|---|---|---|---|
| `terminal-web` | `ScannerDO` | `27e50c…` | Yes, during market hours + pings |
| `terminal-web` | `AlertsDO` | `9b9918…` | Yes, while the app is open |
| `terminal-web` | `ChartDO` | `0fd5ae…` | Yes, while a chart is open |
| `tv-realtime` | `TradingViewProxyDO` | `bbd892…` | Only when charts or EOD use it |

### Last known production facts

- `matrix.bin` = 50,976,000 B = 3,186 × 16,000 (v1, weekly/monthly included).
- Bar 498 has a valid close and volume > 0 for 3,186/3,186 symbols.
- `ScannerDO`: `stockCount 3186`, `ramBytes 50976000`, `source upstox`, ~470 ticks/s.
- `totalSubscribed 3191` vs 3,186 matrix rows — **5 new listings are not in the matrix**.
- 2026-10-21 burn: 13,914 GB-s vs 13,000. Cap crossed ~13:22Z.

### Known defects this migration fixes

| # | Defect | Where |
|---|---|---|
| 1 | 25 s app-level ping defeats hibernation | `scanner-transport.ts:153`, `alert-transport.ts:140`, `tv-realtime-transport.ts:338` |
| 2 | Three always-on objects | `wrangler.jsonc` bindings |
| 3 | No session gate on Chart/Alerts | `ChartDO.ts`, `AlertsDO.ts` |
| 4 | Client presence = feed demand (tab open overnight) | `ScannerDO.refreshFeedDemand` |
| 5 | Errors sent without `id` → 10 s client timeout | `ScannerDO.webSocketMessage` catch |
| 6 | Snapshot copy doubles memory at save | `matrix-store.ts exportSnapshot` |
| 7 | Weekly/monthly unused, 18.2 MiB | `types.ts` |
| 8 | Premarket roll has a failure window | `market-routines.ts` |
| 9 | Empty bar 499 has `V = 0`, `O/H/L = NaN`; filters silently return 0 rows | continuous shift design |

---

## 2. Target state

```
terminal-web
  ├─ Hono routes (stateless)
  ├─ cron 16:05 IST → TerminalDO.eod()
  └─ TerminalDO (market:india)   ← the only resident object
       ├─ Scheduler
       ├─ ScannerEngine
       │    ├─ matrix v2 (31.9 MB, daily only)
       │    ├─ continuous ring (shift on first tick)
       │    └─ provider: Upstox (1 socket)
       └─ hibernatable client sockets

tv-realtime
  └─ TradingViewProxyDO          ← transient, ~15 min/day (Phase 6 removes it)
```

Budget: **~3,500 GB-s/day (27%)**.

---

## 3. Phase table

| Phase | Name | Goal | Status |
|---|---|---|---|
| **0** | Stop the burn | Pings gone, charts/alerts off | `[ ]` |
| **1** | Delete dormant objects | 1 resident namespace | `[ ]` |
| **2** | Matrix v2 | 30.4 MiB, daily only | `[ ]` |
| **3** | Container extraction | Engine is DO-free | `[ ]` |
| **4** | Continuous engine | No premarket roll | `[ ]` |
| **5** | Scheduler v2 | 30 s in-session, dynamic outside | `[ ]` |
| **6** | Convergence | `TerminalDO`, no `tv-realtime` | `[ ]` |
| **7** | Soak + rebuild | 5 clean sessions, then alerts/charts | `[ ]` |

Phases 0–1 are independent of 2–6 and can ship today. Phase 2 changes the on-disk format and needs a
bootstrap. Phases 3–5 are behaviour-preserving refactors. Do them in order.

---

## 4. Phase details

### Phase 0 — Stop the burn

**Why:** the cap is a residency problem. Removing pings and the two extra objects is 80% of the win.

Steps:

- [ ] Remove the 25 s ping interval in `apps/web/src/client/components/widgets/screener/scanner-transport.ts` (lines ~153–156).
      Deferred: the scanner is now the only resident object, and the ping is what keeps it available while a tab is open.
- [x] Remove `PING_MS` and the timer in `apps/web/src/client/lib/alert-transport.ts` (line ~140).
      Moot in practice: nothing starts the transport any more (module left in place).
- [ ] Remove the ping in `apps/web/src/client/chart/tv-realtime-transport.ts` (line ~338).
      Moot in practice: chart widgets are unregistered, so nothing constructs the transport.
- [ ] In `ScannerDO.fetch`, register `ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping","pong"))`.
- [x] Guard `/api/chart*`, `/api/alerts*`, `/ws/chart` behind a `FEATURES` constant returning 404.
      Implemented by unmounting the routes and deleting the `/ws/chart` gateway instead of a flag.
- [x] Remove chart/alerts entries from the widget registry and nav.
- [ ] Make WS errors carry `id` (`{type:"error", id, code, retryable}`).

Verification:

1. `pnpm --filter @terminal/web test` and `pnpm --filter @terminal/shared test` pass.
2. `pnpm --filter @terminal/web run deploy` succeeds.
3. Browser: a 10-minute WS capture shows no `{"type":"ping"}` frames.
4. GraphQL: the next full hour of `ScannerDO` `activeTime` is ≤ 3,600 s **and** no other namespace is
   resident outside its window.
5. `/api/health` returns a scan with `volume > 100000` and non-zero rows.

Rollback: revert the commit and redeploy. No migrations involved.

**Acceptance:** 24 h burn < 4,000 GB-s with the app left open.

---

### Phase 1 — Delete dormant objects

Steps:

- [ ] Back up anything needed from `AlertsDO` storage (alert cooldowns, cursors). Alerts themselves
      live in D1 (`alert-store.ts`), so the registry survives.
- [x] Remove `ALERTS_DO` and `CHART_DO` bindings from **both** the top-level and `env.prod` blocks in
      `apps/web/wrangler.jsonc`.
- [ ] Add migration: `{ "tag": "v8", "deleted_classes": ["AlertsDO", "ChartDO"] }`.
      Deliberately skipped for now: unbound classes are inert and reversible; neither object has alarms.
- [x] Keep `export { AlertsDO }` / `export { ChartDO }` in `index.ts` **during** the migration deploy,
      then remove them in a follow-up.
- [x] Delete `routes/alerts.ts` and `routes/chart.ts` registrations.
- [x] Remove the client transports and widgets.

Verification:

- `wrangler deployments list` shows the new version.
- GraphQL: `Chart` and `Alerts` namespaces disappear from `durableObjectsPeriodicGroups`.
- `curl /api/alerts/ws` → 404; `/api/chart/ws` → 404.

Rollback: **irreversible** (class deletion). The code can be restored, the storage cannot.

**Acceptance:** exactly one resident namespace.

---

### Phase 2 — Matrix v2 (daily only)

Steps:

- [ ] `types.ts`: `BYTES_PER_STOCK = 10_000`; delete `BAR_COUNT_1W/1M`, weekly/monthly offsets, `getTimeframeByteOffset` for W/M.
- [ ] `candle-packer.ts`: delete `rollWeeklyBuffer`, `rollMonthlyBuffer`, `patchLiveMultiTimeframeBar`'s higher-timeframe branches.
- [ ] `matrix-store.ts`: delete `rollAllStocksWeekly/Monthly`.
- [ ] `matrix-storage.ts`: write `matrix.v2.bin` + `symbols.v2.json` with the v2 header.
- [ ] Loader: reject `v !== 2` or `count × 10_000 !== byteLength`; never read v1.
- [ ] `getBarCountForTimeframe("1W" | "1M")` → throw `TIMEFRAME_UNAVAILABLE`.
- [ ] Run a full bootstrap to produce the first v2 snapshot.
- [ ] Keep v1 objects for 7 days, then delete `scanner/india/matrix.bin` and `symbols.json`.

Verification:

- `/api/health` → `ramBytes === 31860000`, `stockCount === 3186`.
- 1,000 random symbols: bar 498 close equals the v1 value (the shift history is preserved).
- A weekly formula returns `TIMEFRAME_UNAVAILABLE`, not null.

Rollback: redeploy the previous version (v1 objects still exist during the 7-day window).

**Acceptance:** resident matrix ≤ 31.9 MB; peak at save ≤ 80 MiB.

---

### Phase 3 — Container extraction

Steps:

- [ ] Create `container/TerminalDO.ts`, `container/scheduler.ts`, `container/sockets.ts`, `container/rpc.ts`.
- [ ] Move `ScannerDO`'s hydration, WS routing, and alarm into the container; move everything else into `engine/scanner/`.
- [ ] Introduce `ports.ts`; make every engine dependency injected.
- [ ] Add the ESLint boundary rule.
- [ ] Delete `ScannerDO.ts`'s business logic; it becomes a thin `TerminalDO` (keep the old class until Phase 6).

Verification:

- `grep -r "cloudflare:workers" src/server/engine src/server/domain` → empty.
- Engine unit tests run without Miniflare.
- Scan results are byte-identical for a fixed snapshot.

Rollback: revert; no format change.

**Acceptance:** container ≤ 250 lines; engine has zero CF imports.

---

### Phase 4 — Continuous engine

Steps:

- [ ] Add `sessionDate` to snapshot meta and `ctx.storage` (`session:v2`).
- [ ] `onTick`: date compare → shift once → persist lazily.
- [ ] Stale guard: `today − sessionDate > 5 trading days` → force bootstrap.
- [ ] Remove the `30 2 * * *` cron from `wrangler.jsonc`.
- [ ] Delete `runPremarketRoutine`, `MarketScheduleService`, `lastRolled*` keys.
- [ ] REST prefetch must call `applyTick`, not `patchBar499` directly.

Verification:

- Replay a day of ticks into a test matrix: exactly one shift at the first tick, none after.
- Restart mid-session: no second shift (`sessionDate` matches).
- Holiday: no shift; next trading day shifts once.

Rollback: revert + re-add the cron. The `sessionDate` key is harmless.

**Acceptance:** no cron between 16:05 and 09:00 except the EOD.

---

### Phase 5 — Scheduler v2

Steps:

- [ ] `Scheduler` with `define` / `schedule` / `plan` / `tick`.
- [ ] Persist due times under `schedule:v1`; rebuild on wake.
- [ ] `session-tick` registered only when `isOpen`; 30 s.
- [ ] Outside the session, `plan()` uses the earliest due job only.
- [ ] Per-job deadline, backoff, catch-up-once.
- [ ] Remove `isAlarmScheduled` and every direct `setAlarm` outside the scheduler.

Verification:

- Alarm count on a trading day: 850 ± 10.
- Alarm count on a Sunday: 0.
- `activeTime` for the day ≈ 25,500 s (not 86,400).
- A throwing job logs and does not stop the loop.

Rollback: revert to the 30 s alarm in `ScannerDO`.

**Acceptance:** daily burn ≤ 3,600 GB-s with the app open all day.

---

### Phase 6 — Convergence

Steps:

- [ ] Add `TerminalDO` as a new class (migration `v9`, `new_sqlite_classes`).
- [ ] Point `TERMINAL_DO` at it; drain `ScannerDO` (migration `v10`, `deleted_classes`).
- [ ] Fold the TradingView client into `adapters/tradingview.ts`; EOD no longer needs `tv-realtime`.
- [ ] Remove the `tv-realtime` worker (or leave it undeployed).
- [ ] Stream the snapshot instead of `exportSnapshot()`.

Verification:

- One namespace in the account.
- EOD succeeds with `tv-realtime` undeployed.
- Peak memory at save < +5 MiB over resident.

Rollback: `TerminalDO` keeps the same protocol version; the client is unaffected.

---

### Phase 7 — Soak, then rebuild

- [ ] 5 consecutive trading days: burn ≤ 3,600 GB-s/day, zero cap errors, zero scan timeouts.
- [ ] Then rebuild alerts on `AlertEngine` (reuse `alert-evaluator.ts`).
- [ ] Then rebuild charts on the same ports (or a stateless read path).

Do not start the rebuild before the soak passes. The rebuild is what caused the last outage.

---

## 5. Progress log

Append-only. Newest first.

| Date | Phase | Change | Evidence |
|---|---|---|---|
| 2026-10-21 | 0 | Charts + alerts disabled and deployed (`80e6062d`): routes unmounted, `/ws/chart` gateway removed, `ALERTS_DO`/`CHART_DO` bindings removed from both config blocks, chart/mini-chart/alert widgets unregistered, `/charts` route removed, alert notifier + dialogs + settings tab removed. Default layout is now `watchlist`; unregistered widgets render a "Widget disabled" placeholder. Classes stay exported, no `deleted_classes` migration — reversible. Client bundle 3.4 MB → 965 kB. | `pnpm --filter @terminal/web test` 559/559; typecheck clean; dry-run shows only `SCANNER_DO`; deploy OK |
| 2026-10-21 | 0 | Free-tier DO duration cap already exhausted for the UTC day; DO calls return `Exceeded allowed duration in Durable Objects free tier.` Scanner returns at 00:00Z (05:30 IST). No alarms exist in `AlertsDO`/`ChartDO`, so removing bindings stops their billing. | `/api/health` at 19:59Z |
| 2026-10-22 | — | Architecture docs written; no code changed | `docs/ARCHITECTURE.md`, `WORKER_DO.md`, `SCANNER_ENGINE.md` |
| 2026-10-21 | — | Root cause identified: cap hit at 13:22Z; 3 objects + 25 s pings | GraphQL: 13,914 GB-s |
| 2026-10-20 | — | Socket-release fix deployed (`45c9623`) | Tests 559/183/23 pass |

---

## 6. Cutover runbook

### Pre-flight

```bash
pnpm --filter @terminal/shared test
pnpm --filter @terminal/web test
pnpm --filter @terminal/web build
cd apps/web && pnpm exec wrangler deploy --dry-run
```

### Deploy order

1. **Client** (pings removed) — safe on its own.
2. **Worker** (routes guarded, auto-response) — safe on its own.
3. **Migration** (Phase 1 deletions) — irreversible; only after 1 and 2 are live.
4. **Bootstrap** (Phase 2) — produces v2; run at EOD, not mid-session.

### Migration tags (never edit an existing tag)

```jsonc
{ "tag": "v8",  "deleted_classes": ["AlertsDO", "ChartDO"] }
{ "tag": "v9",  "new_sqlite_classes": ["TerminalDO"] }
{ "tag": "v10", "deleted_classes": ["ScannerDO"] }
```

Every class named in a migration must be exported from the entrypoint **at that deploy**.

### Bindings parity

`env.prod` overrides top-level. Every binding change must be applied in both blocks. Verify with:

```bash
grep -n "durable_objects" -A 20 apps/web/wrangler.jsonc
```

### Post-deploy checks

```bash
curl -s https://terminal-web.devfarmaan.workers.dev/api/health | jq
```

Expect: `stockCount 3186`, `ramBytes 31860000`, `sessionDate` = today, `lastTickAgeMs` < 5000.

Then watch the hourly GraphQL query for one hour. If any namespace reports 3,600 s outside its
window, stop and find the socket.

---

## 7. Rollback

| Phase | Reversible? | How |
|---|---|---|
| 0 | Yes | Revert commit |
| 1 | **No** (class deletion) | Code restore only; storage lost |
| 2 | Yes (7-day window) | Redeploy previous; v1 objects still present |
| 3 | Yes | Revert; no format change |
| 4 | Yes | Re-add the premarket cron; `sessionDate` is inert |
| 5 | Yes | Revert the alarm change |
| 6 | Partially | `TerminalDO` protocol is v2-compatible |

Rule: **never delete a DO class in the same deploy that first writes a new format.** Wait one full
session.

---

## 8. Verification queries

### Daily burn by namespace

See `PLATFORM_BUDGET.md` §12. `activeTime` is microseconds; GB-s = `activeTime / 1e6 × 0.125`.

### Residency check

For each hour, a resident object shows `activeTime ≈ 3,600,000,000` µs. Anything above 3,600 s in an
hour is impossible (the meter caps at wall time); a flat 3,600 for a namespace outside its window is
the signal.

### R2 sanity

```bash
cd apps/web
pnpm exec wrangler r2 object get terminal-prod/scanner/india/symbols.v2.json --remote
pnpm exec wrangler r2 object get terminal-prod/scanner/india/matrix.v2.bin --remote
```

`--remote` is mandatory; without it wrangler reads local storage and every key looks missing.

### Matrix sanity

```ts
// expected invariants
bytes     === count * 10_000
bar 498   → close > 0 and volume > 0 for every symbol that traded
bar 499   → after a shift: NaN / NaN / NaN / NaN / 0 until the first tick
```

---

## 9. Open decisions (do not block Phase 0)

1. Multi-market in one object (see `ARCHITECTURE.md` §12).
2. Multi-user auth at the WS handshake.
3. Intraday timeframes — after the save path stops copying.
4. Whether to keep the `apps/extension` app.
