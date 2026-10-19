# Cloudflare Quirks & Architectural Reference Guide

This document captures real-world Cloudflare Workers and Durable Objects (DO) runtime quirks, billing traps, quota limits, and architectural constraints discovered during development.

Always review this document before designing, architecting, or refactoring any feature that interacts with Cloudflare Workers, Durable Objects, WebSockets, or Wrangler configuration.

---

## 1. Durable Objects Compute Duration & The 128 MB Memory Floor Trap

### The Quirk
Cloudflare bills Durable Object compute duration with a **mandatory minimum memory floor of 128 MB (0.125 GB)** per active instance, regardless of how little memory the isolate actually consumes.
- Even if an isolate uses only 5 MB of RAM, Cloudflare bills it as 128 MB (0.125 GB).
- Compute duration formula:
  $$\text{GB-seconds} = \text{Active DO Instances} \times \text{Duration (seconds)} \times 0.125\text{ GB}$$

### The Free Tier Quota Trap (13,000 GB-seconds / day)
During a standard Indian stock market trading session (09:15 AM to 03:30 PM IST = 6 hours 15 minutes = 22,500 seconds):

| Architecture | Active DOs | Duration | Calculation | Total GB-seconds | Free Tier Quota Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Monolithic ScannerDO** | **1** | 22,500s | $1 \times 22,500 \times 0.125$ | **2,812.5 GB-s** | **SAFE** (~21.6% of daily quota) |
| **Distributed Scanner2 (1 Gateway + 4 Workers)** | **5** | 22,500s | $5 \times 22,500 \times 0.125$ | **14,062.5 GB-s** | **BLOWN** (>100% of quota $\rightarrow$ DO shut down) |

### Best Practice & Architectural Rule
1. **Never shard DOs prematurely on the Free Tier**:
   - Unless single-instance memory exceeds ~100 MB (Cloudflare hard ceiling is 128 MB per isolate) or CPU execution exceeds per-request limits, keep state and computation inside a **single monolithic DO**.
   - Entire symbol universes (e.g., all 3,185 NSE stocks with 100 historical daily bars each) consume only **~51 MB RAM**, fitting comfortably inside a single DO.
2. **On Paid Tier**:
   - Each active DO runs an independent billing clock. Unnecessary multi-worker topologies multiply compute duration costs linearly ($N \times$).

---

## 2. Durable Objects RPC Invocations & Request Limits

### The Quirk
Cloudflare bills every DO-to-DO or Worker-to-DO RPC call (`stub.methodName()`) as a **billable DO request**.

### The Quirk in Practice
- Cloudflare Free Tier grants **100,000 requests / day** across all Durable Objects.
- If a Gateway DO receives market ticks and fans out to 4 Worker DOs every 50ms:
  $$4 \text{ RPC calls} \times 20 \text{ batches/sec} = 80 \text{ RPC calls/second} = 288,000 \text{ requests/hour}$$
- **Result**: The daily 100k request quota is exhausted in **~20 minutes**, throwing `Exceeded allowed duration in Durable Objects free tier` or request throttling errors.

### The Contrast with Monolithic DO
- Method calls within the **same** Durable Object instance are pure V8 function calls:
  - **0** billable RPC requests.
  - **0** network/IPC serialization and deserialization overhead.
  - Sub-microsecond execution latency.

---

## 3. Hibernation vs. Background Loops (`setInterval` / `setTimeout`)

### The Quirk
When using the Cloudflare WebSocket Hibernation API (`this.ctx.acceptWebSocket(ws)`), a Durable Object can sleep (hibernate) when idle, consuming **0 GB-seconds**.

### The Trap: Background Timer Loops
- If you start a `setInterval` or recursive `setTimeout` inside the DO constructor or an initialization method:
  - The V8 event loop is kept permanently alive.
  - The DO **never hibernates**, even when all client WebSockets are disconnected and no traffic is arriving.
  - The DO billing duration accumulates 24 hours a day ($86,400\text{ s} \times 0.125\text{ GB} = 10,800\text{ GB-s}$ per DO).

### Best Practice
1. **Never use `setInterval` for periodic jobs inside Durable Objects**.
2. If there are no connected clients, the DO should be allowed to hibernate.
3. For scheduled tasks (e.g. premarket matrix rolls, midnight EOD backups), use **Durable Object Alarms** (`this.ctx.storage.setAlarm()`).
4. Bounded, event-armed `setTimeout` calls (throttle windows, retry delays) are acceptable. An unbounded reconnect loop is not: it defeats hibernation just like `setInterval`.

### Pattern: Dirty-Driven Flush (ScannerDO)

Periodic work should be coalesced on the data events that make it necessary,
with an alarm as the safety net — never a timer:

```ts
// Scanner: plain timestamp arithmetic, no timer objects.
flush(now = Date.now(), force = false): void {
  if ((force || now - this.lastFilterTs >= this.filterIntervalMs) && state.shouldRunFilter()) {
    this.tickFilter();
    this.lastFilterTs = now;
  }
  if ((force || now - this.lastBroadcastTs >= this.broadcastIntervalMs) && state.shouldRunBroadcast()) {
    this.tickBroadcast();
    this.lastBroadcastTs = now;
  }
}

// ScannerDO: run due work when data actually changes.
onTickDirty: (sym, tick) => {
  this.subscriptionManager.onDataChanged(sym); // mark dirty + flush if due
  if (sym && tick) this.liveTickService.dispatchTick(sym, tick);
},

// Alarm: drain any trailing dirty state and stop rescheduling when idle.
override async alarm(): Promise<void> {
  this.subscriptionManager.flush(Date.now(), true);
  // ...refresh, then reschedule only while the market is active...
}
```

Timestamps only advance when a cycle actually ran, so a no-op flush does not
delay the next update. The alarm provides a bounded worst-case flush latency
(30 s in ScannerDO) when the feed goes silent with dirty state pending.

See `docs/DO_TIMER_REMOVAL_PLAN.md` for the full audit and migration plan.

---

## 4. Durable Object Alarm Limits: Exactly One Active Alarm

### The Quirk
A Durable Object instance supports **at most ONE active alarm at a time** (`this.ctx.storage.setAlarm(timestamp)`).

### The Hazard
If multiple independent subsystems inside the same DO call `this.ctx.storage.setAlarm()`:
```ts
// Subsystem A schedules premarket routine:
await this.ctx.storage.setAlarm(tomorrowPremarketMs);

// Later, Subsystem B schedules a heartbeat or alert check:
await this.ctx.storage.setAlarm(now + 60_000); // SILENTLY OVERWRITES Subsystem A!
```
The second call silently overwrites the first alarm. The premarket routine will never run.

### Best Practice: Centralized Alarm Scheduler
Implement a centralized schedule table or priority queue in DO SQLite or state:
```ts
async function scheduleTask(ctx: DurableObjectState, taskName: string, fireAtMs: number) {
  // 1. Store task in sqlite or state map
  await ctx.storage.put(`alarm:${taskName}`, fireAtMs);
  
  // 2. Query all scheduled tasks and find the earliest timestamp
  const allTasks = await ctx.storage.list({ prefix: "alarm:" });
  const earliest = Math.min(...Array.from(allTasks.values()).map(Number));
  
  // 3. Set the single DO alarm to the earliest timestamp
  await ctx.storage.setAlarm(earliest);
}
```

---

## 5. Wrangler Durable Object Migrations Are Immutable

### The Quirk
Once a migration tag (e.g. `"tag": "v6"`) is deployed to Cloudflare, Cloudflare's backend schema permanently records that the tag has been applied to that Worker.

### Common Failure Scenarios
1. **Removing an applied migration tag**:
   If you delete `"tag": "v6"` from `wrangler.jsonc`, `wrangler deploy` fails with:
   ```
   Error 10068: The migration tag 'v6' has already been applied, so it cannot be removed.
   ```
2. **Deleting DO classes without a deletion migration**:
   If you delete a DO class from your TypeScript code but leave it in `new_sqlite_classes: ["MyDO"]`, Cloudflare deployment fails because it validates that all declared classes are exported by the Worker bundle.

### Correct Way to Decommission / Delete Durable Object Classes
Never delete the past migration tags. Instead, declare a new migration tag using `deleted_classes`:
```jsonc
  "migrations": [
    {
      "tag": "v5",
      "new_sqlite_classes": ["ChartDO"]
    },
    {
      "tag": "v6",
      "new_sqlite_classes": ["ScannerGatewayDO", "ScannerWorkerDO"]
    },
    {
      "tag": "v7",
      "deleted_classes": ["ScannerGatewayDO", "ScannerWorkerDO"]
    }
  ]
```
This cleanly drops the classes in Cloudflare's metadata without violating migration immutability.

---

## 6. Environment Overrides in `wrangler.jsonc` (`env.prod` vs Default)

### The Quirk
In `wrangler.jsonc`, defining bindings under an environment block (like `"env": { "prod": { ... } }`) **does not inherit or merge with top-level bindings**. It completely overrides them for that deployment target.

### The Bug Pattern
```jsonc
// Top-level bindings:
"durable_objects": {
  "bindings": [
    { "name": "SCANNER_DO", "class_name": "ScannerDO" },
    { "name": "ALERTS_DO", "class_name": "AlertsDO" },
    { "name": "CHART_DO", "class_name": "ChartDO" }
  ]
},
"env": {
  "prod": {
    "durable_objects": {
      "bindings": [
        { "name": "SCANNER_DO", "class_name": "ScannerDO" },
        { "name": "ALERTS_DO", "class_name": "AlertsDO" }
        // BUG: CHART_DO was omitted here!
      ]
    }
  }
}
```
**Consequence**: When deploying to production (`wrangler deploy`), `env.prod` is used. `c.env.CHART_DO` will be `undefined` at runtime, causing silent 500 errors in production while working fine locally.

### Rule
Whenever adding or updating bindings (`durable_objects`, `r2_buckets`, `kv_namespaces`, `d1_databases`, `vars`), **always synchronize both the top-level section and every environment block in `wrangler.jsonc`**.

---

## 7. Cloudflare Subrequest Quota (50 Subrequests per Request on Free Tier)

### The Quirk
A Worker handling an incoming HTTP request on the Free Tier can initiate at most **50 simultaneous subrequests** (`fetch()`, Cache API, or R2 operations).

### The Hazard
If a worker attempts to fetch 100 historical symbols or make 50+ DO RPC calls in a `Promise.all()` loop within one user request:
```ts
// Fails with "Too many subrequests" on Free Tier
await Promise.all(symbols.map(s => fetch(`https://api.example.com/quote/${s}`)));
```

### Best Practice
1. Batch multiple symbols into a single request or read bulk binary data from R2 instead of individual HTTP requests.
2. If multiple subrequests are necessary, chunk them sequentially with concurrency limits $\le 10$.

---

## 8. WebSocket Backpressure and Slow Client Buffering

### The Quirk
In Cloudflare Workers, `ws.send()` is non-blocking. It writes outgoing bytes into an internal isolate network buffer.
- If a client has a poor mobile connection or high latency, outgoing messages buffer in memory.
- If the DO sends high-frequency updates (e.g. unthrottled 50ms tick updates to 100 clients), the isolate memory will quickly spike towards the 128 MB ceiling, causing isolate OOM.

### Best Practice
1. **Value Diffs over Full Payloads**: Emit full row sets only on membership changes or initial load; send compact column value diffs (`[symbolIndex, colIndex, value]`) on live ticks.
2. **Debounce Updates**: Coalesce live ticks into periodic client flushes (e.g. 500ms - 1000ms for UI tables, rather than raw feed tick frequency).
3. **Drop Intermediate Ticks**: For screener tables, intermediate prices are superseded by the latest tick. Only the latest snapshot needs to be transmitted.

---

## 9. Formula Engine Multiline Lexer & Operator Line Continuations

### The Quirk
Formulas entered across multiple lines (e.g., in alerts or screener conditions) often break if the lexer treats raw `\n` as an end-of-statement or `NEWLINE` token:
```
C / C.1 > 1.03 AND
V / EMAV20 > 1.5 AND
C > 10
```

### Fix Preserved in `packages/shared/src/formula/lexer.ts`
The lexer tracks `LINE_CONTINUATION_TYPES`:
- When encountering `\n`, if the preceding token is an operator or continuation (`AND`, `OR`, `NOT`, `+`, `-`, `*`, `/`, `>`, `<`, `>=`, `<=`, `==`, `!=`, `,`, `?`, `:`, `(`, `[`), the `\n` is treated as whitespace and **no `NEWLINE` token is emitted**.
- This enables human-readable multi-line formula formatting without parser syntax errors.

---

## Quick Reference Checklist Before Any Cloudflare Change

- [ ] **DO Count Check**: Does this architecture require multiple DOs? If on Free Tier, will total active instances $\times$ time exceed 13,000 GB-seconds?
- [ ] **RPC Rate Check**: Will this feature make DO-to-DO RPC calls in a high-frequency loop (>10/sec)? If so, consolidate to a single DO or debounce heavily.
- [ ] **No `setInterval` in DO**: Are all intervals and polling loops removed from Durable Objects to allow sleep/hibernation? (`apps/web/src/server/__tests__/no-do-intervals.test.ts` enforces this.)
- [ ] **Bounded timeouts only**: Does every remaining `setTimeout` arm once per event and avoid re-arming itself indefinitely?
- [ ] **Alarm Overwrite Guard**: If setting a DO alarm, does it preserve other scheduled routines?
- [ ] **Wrangler Bindings Parity**: Did you update both top-level and `env.prod` bindings in `wrangler.jsonc`?
- [ ] **Wrangler Migration Immutability**: If removing a DO class, did you write a new migration with `deleted_classes` instead of modifying/deleting existing migration tags?
- [ ] **Dry Run Validation**: Did you run `pnpm --filter @terminal/web exec wrangler deploy --dry-run` to inspect bindings and upload sizes before deploying?
