# Server-Side Vector Screener & Streaming Scanner Architecture

**Location:** `apps/web/src/server/scanner/`  
**Runtime:** Edge Workers + Durable Object (`ScannerDO`) with SQLite & R2  
**Target Universe:** 3,500+ Stocks $\times$ 500 Daily (`1D`) Bars  
**Market Scope:** `market:india` (India NSE/BSE), extensible to `market:us`  
**Persistence:** R2 Storage (`terminal-prod` / `terminal-local`) + Co-located SQLite  
**Streaming Protocol:** Full-duplex WebSocket Hibernation (`/api/screener/ws`)  
**Client Transport:** Singleton `ScannerTransport` (1 persistent connection across tab switches)  
**Author / Context:** Terminal Market Platform  

---

## 1. Problem Statement & Motivation

### The Legacy Failure Mode: Client-Side Pull
Historically, screener filtering and technical indicator formula evaluations were performed inside the user's browser (or Chrome extension):
* When a user added custom formula columns (e.g. `RSI(14) < 30`, `close > EMA(close, 200)`), the client attempted to fetch historical bars for thousands of tickers using `prefetchBars()` and `subscribeBars()`.
* For a universe of 3,500 stocks with deep history (500–1,500 candles), transferring raw JSON bars requires **hundreds of megabytes of bandwidth**, creates thousands of WebSocket subscriptions, exhausts browser V8 heap memory (600 MB–1 GB), and triggers severe UI freezing or tab crashes.

### The Paradigm Shift: Thin Client, Smart Edge, Streaming WebSocket
This architecture moves the entire candle repository, snapshot hydration, and calculation engine to Cloudflare Durable Objects (`ScannerDO`):
* The client **never** downloads, stores, or processes raw historical bars.
* The client connects via a **single, long-lived WebSocket connection** (`/api/screener/ws?market=india`) managed by a client singleton transport (`ScannerTransport`).
* When conditions change, the client sends AST queries over the socket; `ScannerDO` evaluates them directly across an in-memory binary matrix and streams back matching symbol IDs and evaluated scalar values in **~1.2–3 ms**.
* During active trading hours, `ScannerDO` polls quote snapshots every minute and broadcasts push updates to all active subscriptions.
* Switching tabs in the client browser **never tears down or recreates the WebSocket connection**, and returning to the screener tab renders instantly with **0 ms latency** from in-memory cached results.

---

## 2. Cloudflare Platform Constraints & Design Budget

All engineering choices in this system are strictly designed around Cloudflare's platform limits and cost economics:

| Resource / Constraint | Cloudflare Quota | ScannerDO Architecture Allocation | Margin of Safety |
| :--- | :--- | :--- | :--- |
| **Durable Object RAM** | **128 MB** | **~91.5 MB** (8,000 stocks $\times$ 11.72 KB in memory) | **~36.5 MB free (28.5% headroom)** |
| **Cold Wake Read Cost** | D1/SQLite read limits | **1 Class B R2 read** (`scanner/{market}/matrix.bin`) | **$0.00 cold wake cost** |
| **Cold Wake Hydration Time** | 30s wall-clock limit | **~12–15 ms** (direct `ArrayBuffer` pointer binding) | **>99.9% below limit** |
| **Idle WebSocket Cost** | Continuous duration GB-sec | **$0.00** via Cloudflare WebSocket Hibernation API | **Zero idle duration billing** |
| **DO SQLite Storage** | **10 GB** per DO | **~65–95 MB** persistent write ledger on NVMe | **< 1% of quota** |
| **DO CPU Time per Scan** | **30s** wall-clock limit | **~1.2–3 ms** execution time per scan | **>99.9% below limit** |

---

## 3. Storage Hierarchy: R2 Binary Snapshots & SQLite Ledger

### 3.1 The SQLite Cold Wake Dilemma
Initially, `ScannerDO` hydrated its memory matrix by sequentially reading all 3,161 symbol rows from co-located SQLite (`ctx.storage.sql`).
While NVMe read latency was reasonable (~25–35 ms), **each cold wake consumed 9,675 SQLite read units**. With frequent DO evictions during testing or traffic lulls, this risked rapidly burning through Cloudflare's daily read quotas.

### 3.2 The Solution: R2 Storage Binary Snapshots ($0.00 Cold Wake)
Hydration was refactored to use **R2 Storage Object Storage** (`SYMBOLS_BUCKET`):
* **Bucket Configuration**:
  - Production: `terminal-prod`
  - Development / Preview: `terminal-local`
* **Stored Snapshot Artifacts**:
  - `scanner/{market}/matrix.bin`: Contiguous 36 MB binary slice of the `Float64Array` memory matrix.
  - `scanner/{market}/symbols.json`: JSON array mapping symbol strings to matrix row indices.
* **Cold Wake Procedure**:
  ```ts
  // In ScannerDO constructor blockConcurrencyWhile:
  const hydrated = await this.loadSnapshotFromR2(market);
  if (!hydrated) {
    // Fallback: hydrate from SQLite write ledger and seed R2
    await this.hydrateFromSqlite();
    await this.saveSnapshotToR2(market);
  }
  ```
* **Performance & Economic Results**:
  - **Cold Wake Time:** **~12–15 ms** to read and bind the 36 MB buffer.
  - **SQLite Reads on Wake:** **0 read units**.
  - **Cold Wake Cost:** **$0.00** (R2 Storage Class B operations have generous free allowances and zero egress fees).
  - **Authoritative Ledger:** SQLite remains the persistent write ledger for historical candles, while R2 provides lightning-fast zero-cost memory hydration.

### 3.3 Real-Time Live Ingestion Pipeline (Upstox V3 + TradingView Delta Fallback)
To provide true real-time, zero-delay equity quotes during active market hours, `ScannerDO` features a hybrid ingestion pipeline:
* **Primary Source (Upstox Market Quote V3 REST API):**
  - Uses `https://api.upstox.com/v3/market-quote/quotes?instrument_key=...`.
  - Authorized via `getUpstoxToken(env)` using Cloudflare Worker Secrets (`UPSTOX_SECRET` or `UPSTOX_READ_TOKEN`).
  - Fetches ~3,160 stocks in chunks of 450 keys (~7 parallel requests).
  - Rate limit consumption: 7 requests every 15s = **0.47 req/s**, utilizing < 1% of Upstox's 50 req/s quota.
  - Updates Bar 499 in RAM with live LTP (`last_price`), OHLC, volume, and trade timestamp.
  - Telemetry: Sets `source: "upstox"` on status, scan results, and WebSocket updates.
* **Secondary Fallback (TradingView Screener Delta Snapshot):**
  - If the Upstox token is unconfigured, expired, or the API is unreachable, `ScannerDO` automatically falls back to TradingView high-watermark delta polling (`last_bar_update_time > lastWatermarkTs`).
  - Telemetry: Immediately sets `source: "tradingview"`, giving instant visual debugging of data origin.
* **Batch Rejection Protection (Recursive Bisection Error Isolation):**
  - Upstox V3 returns HTTP 400 if any key in a batch is unrecognized or invalid.
  - Pre-flight ISIN regex (`/^[A-Z]{2}[A-Z0-9]{9}\d$/`) runs once during bootstrap.
  - In runtime, if an HTTP 400 ever occurs, the client automatically bisects the batch recursively to isolate and discard the invalid key while successfully returning the valid quotes.

---

## 4. Tick-Driven Alarm Engine with Client-Demand Gating

To keep `ScannerDO` warm during active trading while avoiding idle GB-second billing overnight and on weekends, the feed lifecycle is driven by **client demand** and a **single 30-second safety alarm** — never a timer:

```mermaid
stateDiagram-v2
    [*] --> CheckSessionAndDemand
    CheckSessionAndDemand --> Active: Market open AND (subscribers + tick listeners) > 0
    CheckSessionAndDemand --> IdleGrace: Market open AND demand == 0 within 30s grace
    CheckSessionAndDemand --> DisposeFeed: Market closed OR demand idle past grace

    state Active {
        RefreshQuotes: Upstox V3 bulk quotes (or TV delta fallback)
        UpdateMatrix: Patch bar 499 in RAM & bump version
        BroadcastUpdate: Flush dirty scanners -> scan_update
        LogTelemetry: Periodic telemetry if 60s elapsed
        Reschedule: Alarm +30s (only while ticks keep arriving)

        RefreshQuotes --> UpdateMatrix --> BroadcastUpdate --> LogTelemetry --> Reschedule
    }

    state IdleGrace {
        KeepWarm: Hold feed briefly to absorb tab switches
        Reschedule: Alarm +30s
        KeepWarm --> Reschedule
    }

    state DisposeFeed {
        TearDown: Close Upstox WS, drop in-memory feed
        Hibernate: Do not reschedule -> DO can hibernate
        TearDown --> Hibernate
    }

    Hibernate --> [*]
```

### 4.1 Indian Market Trading Window
* **Active Trading Hours:** `09:00:00` to `16:05:00 IST`
* **Extended Post-Close Buffer:** Indian markets halt regular trading at `15:30 IST`. We explicitly extend the active window by **+35 minutes (to 16:05 IST)** to ingest post-market closing auctions, block deal settlements, and official weighted closing prices.

### 4.2 Dynamic Alarm Cycle
1. **Market Open (`session.isOpen === true`)**:
   - A valid trade tick arms a single **30-second safety alarm** (`ensureAlarmScheduled()`), coalescing many ticks into one timer.
   - On alarm:
     - Refreshes quotes via Upstox V3 (or TradingView delta fallback) and flushes any dirty scanners.
     - Reschedules only while the market is active; if ticks stop for 60s the alarm loop terminates so the DO can hibernate.
2. **Demand Gating (`feed-demand.ts`)**:
   - Demand = active screener subscriptions **plus** live tick subscriptions.
   - When demand drops to zero, `releaseFeed()` records `idleSince` and arms the alarm to enforce a **30-second grace period**.
   - If demand does not return within the grace window, the feed is disposed and the DO is left free to hibernate.
3. **Market Closed (`session.isOpen === false`)**:
   - The alarm disposes the live feed immediately.
   - It checks if the EOD routine has run today (`lastEodDate !== todayDateStr`).
   - If not yet run on a trading day: syncs symbols to R2, bootstraps full 500-day history from TradingView, prunes delisted stocks, saves the binary snapshot (`matrix.bin`, `symbols.json`) to R2, and records `lastEodDate`.
   - Computes `session.nextOpenMs` (skipping evenings, Saturday, Sunday) and sets the alarm for the opening bell.
   - The DO unloads from memory, incurring **zero duration billing** until the next session.

---

## 5. Full-Duplex WebSocket Streaming Protocol (`/api/screener/ws`)

### 5.1 Cloudflare WebSocket Hibernation API
`ScannerDO` implements the Cloudflare Hibernation API:
* HTTP requests with `Upgrade: websocket` are accepted via `ctx.acceptWebSocket(ws)`. The socket handshake alone does **not** start the feed.
* When idle, the DO unloads from memory while the edge maintains open TCP/TLS connections with the client.
* Per-socket subscriptions are mirrored into the socket attachment (`socket-attachment.ts`):
  ```ts
  // { subs: Record<subId, ScanRequest>, tickSymbols: string[] }
  writeAttachment(ws, upsertSubscription(readAttachment(ws), subId, req));
  ```
  This ensures query and tick state survive hibernation cycles without any disk storage writes.
* On cold wake the constructor re-hydrates the matrix from R2 and calls
  `restoreSocketSubscriptions()`, rebuilding scanners and tick subscriptions from
  `deserializeAttachment()`. Restoration is **silent** (`deferInitialEvaluation`):
  the client keeps its cached view until the first genuine data flush emits a
  `full` update, so a ping wake does not trigger a redundant universe evaluation.
* The feed itself only starts on the first `subscribe`/`subscribe_tick` (demand),
  so a hibernated DO with no listeners never reopens the Upstox WebSocket.

### 5.2 Multi-Query Subscription Multiplexing (`subId`)

In trading workspaces, users frequently place multiple independent screeners side-by-side (e.g. Watchlist in Pane 1 and RSI Screener in Pane 2). Rather than opening multiple WebSockets or allowing queries to overwrite each other, `ScannerDO` and `ScannerTransport` multiplex queries over **1 persistent socket connection** using a subscription identifier (`subId`):

```
Client                                                         ScannerDO
  |                                                                |
  |--- {"type":"subscribe","subId":"pane-1","id":"1","req":{...}} ->|
  |    (Stores attachment.subs['pane-1'] & runs instant scan)      |
  |<-- {"type":"scan_update","subId":"pane-1","id":"1", rows: [...]} |
  |                                                                |
  |--- {"type":"subscribe","subId":"pane-2","id":"2","req":{...}} ->|
  |    (Stores attachment.subs['pane-2'] & runs instant scan)      |
  |<-- {"type":"scan_update","subId":"pane-2","id":"2", rows: [...]} |
  |                                                                |
  |    [Trade tick -> dirty flush / 30s safety alarm]               |
  |<-- {"type":"scan_update","subId":"pane-1", rows: [...]} (push)-|
  |<-- {"type":"scan_update","subId":"pane-2", rows: [...]} (push)-|
  |                                                                |
  |    [User closes Pane 1]                                        |
  |--- {"type":"unsubscribe","subId":"pane-1"} -------------------->|
  |    (Removes 'pane-1'; 'pane-2' remains active & streaming)     |
  |<-- {"type":"unsubscribed","subId":"pane-1"} -------------------|
```

* **`subscribe`**: Attaches a named query `[subId]: ScanRequest` to the socket attachment, evaluates immediately, and subscribes the `subId` stream to tick-driven broadcasts.
* **`unsubscribe`**: Removes the specific `subId` from `attachment.subs`. Other open widgets remain active. When demand drops to zero, the feed is released after a 30-second grace period.
* **`scan`**: One-shot AST scan evaluating query and returning `scan_result` with matching `id` and `subId`.
* **`ping` / `pong`**: Heartbeat every 25 seconds keeping intermediary NAT/proxies alive.
* **`error`**: Structured error payload (`{ type: "error", message, id? }`).

---

## 6. Client-Side Persistent Singleton Transport (`ScannerTransport`)

### 6.1 The Tab-Switching & Multi-Widget Dilemma
In multi-tab trading terminals, users constantly navigate between **Screener**, **Charts**, **DOM Order Book**, and **Positions**, often with multiple screener widgets configured in a split layout.
1. Without a singleton transport, switching tabs unmounted widgets, triggering reconnect loops.
2. Without subscription multiplexing, opening two screeners simultaneously caused the second query to overwrite the first.

### 6.2 The Solution: Multiplexed `ScannerTransport` Singleton
Connection and subscription management is centralized in `ScannerTransport`:

```mermaid
flowchart TD
    subgraph Browser["Browser Window"]
        Tab1["Pane 1: Watchlist Widget<br/>(subId: 'pane-1')"]
        Tab2["Pane 2: Technical Screener<br/>(subId: 'pane-2')"]
        ST["ScannerTransport.getInstance('india')<br/>(Strict Singleton)"]
        SubMap["Subscriptions Map<br/>'pane-1' ➔ Callback 1<br/>'pane-2' ➔ Callback 2"]
        CacheMap["Per-Widget Cache Map<br/>'pane-1' ➔ Result 1<br/>'pane-2' ➔ Result 2"]

        Tab1 -- subscribe / unsub --> ST
        Tab2 -- subscribe / unsub --> ST
        ST <--> SubMap
        ST <--> CacheMap
    end

    subgraph Edge["Edge Workers & DO"]
        WS["GET /api/screener/ws?market=india"]
    end

    ST <== "1 Multiplexed WebSocket Connection" ==> WS
```

* **Strict 1 Connection per Market:** `ScannerTransport.getInstance(market)` maintains a single persistent socket across all widgets and tabs.
* **Query Isolation by `subId`:** Each widget registers with its `subId` (derived from widget `instanceId`). Data responses and push updates are routed strictly to the corresponding widget listener.
* **Per-Widget In-Memory Caching:** `ScannerTransport` caches the latest `ScanResponse` per `subId`. When switching between tabs, each screener widget re-hydrates instantly with **0 ms visual latency**.
* **Independent Unsubscribe:** Closing or switching away from one pane only unregisters that pane's `subId`. Other visible panes continue streaming without interruption.
* **Automated Resilience:**
  - Pings every 25s.
  - Automatically reconnects with linear backoff (2.5s) if connection drops.
  - Automatically re-subscribes all active `subId` queries upon reconnection.
  - Gracefully falls back to HTTP `POST /api/screener/scan` if WebSockets are offline.

---

## 7. Binary Buffer Layout & Data Schema

### 7.1 Contiguous Binary Layout (12,000 Bytes per Stock)
Each stock's 500 daily bars are stored in an unpadded binary `ArrayBuffer` in column-major order:

```
+-----------------------------------------------------------------------------------------+
| Byte Offset     | Field      | Type         | Count | Total Size                        |
+-----------------------------------------------------------------------------------------+
| 0x0000 - 0x07CF | Timestamp  | Uint32Array  | 500   | 2,000 bytes                       |
| 0x07D0 - 0x0F9F | Open       | Float32Array | 500   | 2,000 bytes                       |
| 0x0FA0 - 0x176F | High       | Float32Array | 500   | 2,000 bytes                       |
| 0x1770 - 0x1F3F | Low        | Float32Array | 500   | 2,000 bytes                       |
| 0x1F40 - 0x270F | Close      | Float32Array | 500   | 2,000 bytes                       |
| 0x2710 - 0x2EDF | Volume     | Float32Array | 500   | 2,000 bytes                       |
+-----------------------------------------------------------------------------------------+
Total per stock: 12,000 bytes (11.72 KB)
```

### 7.2 R2 Storage Binary Snapshot Layout (`terminal-prod` / `terminal-local`)
To eliminate the 9,675 SQLite read units previously consumed on every cold wake, `ScannerDO` persists and hydrates its full universe state using R2 Storage (`env.SYMBOLS_BUCKET`):

1. **`scanner/{market}/matrix.bin`**:
   - Raw binary slice of the entire contiguous `ArrayBuffer` (`MatrixStore.exportSnapshot().buffer`).
   - Sized at $N \times 12,000\text{ bytes}$ (e.g. 3,161 stocks $\times$ 12,000 bytes = ~37.9 MB).
   - Zero-copy pointer binding: On cold wake, `hydrateFromSnapshot(buffer, symbols)` binds this `ArrayBuffer` directly into memory in $O(1)$ time (< 15 ms), bypassing all iterative row deserialization.
2. **`scanner/{market}/symbols.json`**:
   - Compact JSON array of indexed symbol strings: `["NSE:RELIANCE", "NSE:TCS", ...]`.
   - The array index directly corresponds to `stock_index` and the row offset `index * 12,000` in `matrix.bin`.
3. **`scanner/{market}/instruments.json`**:
   - Mapping file storing Upstox instrument keys (`symbol -> <EXCH>_EQ|<ISIN>` and curated indices).
   - Maintained separately to keep `symbols.json` completely decoupled and untouched.
   - Populated once during 1-time bootstrap with 100% pre-flight ISIN regex verification (`/^[A-Z]{2}[A-Z0-9]{9}\d$/`), then hydrated into memory (~150 KB footprint).

### 7.3 SQLite Ledger Schema (`ctx.storage.sql`)
SQLite co-located with `ScannerDO` serves as the authoritative historical write ledger and cold fallback if R2 is unseeded:

```sql
CREATE TABLE IF NOT EXISTS stock_candles (
  symbol TEXT PRIMARY KEY,
  stock_index INTEGER UNIQUE, -- Row offset in RAM matrix (0 to N-1)
  updated_at INTEGER,         -- Unix epoch timestamp of last update
  bars BLOB                   -- 12,000 bytes raw binary buffer (500 bars * 24 bytes)
);

CREATE INDEX IF NOT EXISTS idx_stock_index ON stock_candles(stock_index);
```

* **Write Path:** When new historical bars are ingested or synced from the pipelined WebSocket downloader, `saveBatch()` writes 12 KB BLOBs into `stock_candles` inside an atomic SQLite transaction.
* **R2 Snapshot Export:** Once a full batch is committed to SQLite, `ScannerDO` exports the contiguous in-memory buffer and commits the snapshot to R2 Storage (`saveSnapshotToR2`), ensuring subsequent cold wakes bypass SQLite completely.
* **Zero Read-Unit Cold Wake:** By routing cold wake hydration through R2 Class B operations, D1/SQLite read units are **0**, preventing quota exhaustion regardless of how many times the Durable Object evicts and wakes.

### 7.4 In-Memory RAM Matrix & TypedArray Pointers (`ScannerDO`)
In RAM, `MatrixStore` maintains:
1. `rawMatrix = new ArrayBuffer(symbols.length * 12000)` (~38–45 MB for 3,161–3,800 stocks).
2. `stockViews = new Map<string, OhlcvPointers>()`:
   - `timestamps: Uint32Array` (offset: `base + 0`, length: 500)
   - `opens: Float32Array` (offset: `base + 2000`, length: 500)
   - `highs: Float32Array` (offset: `base + 4000`, length: 500)
   - `lows: Float32Array` (offset: `base + 6000`, length: 500)
   - `closes: Float32Array` (offset: `base + 8000`, length: 500)
   - `volumes: Float32Array` (offset: `base + 10000`, length: 500)
3. Zero allocation: indicator formulas read directly from typed array views without allocating intermediate objects.
4. Bar `499` in-place live overlay: updated every 15 seconds via Upstox Full Market Quote V3 REST API (`source: "upstox"`), with automatic fallback to TradingView delta snapshots (`source: "tradingview"`).

---

## 8. Modular Decomposition & File Structure

Every module in `apps/web/src/server/scanner/` and its client counterpart follows the Single Responsibility Principle:

```
apps/web/src/
├── client/components/widgets/screener/
│   ├── scanner-transport.ts       # Singleton persistent WebSocket client transport & cache
│   ├── use-screener-data.ts       # React hook binding UI to ScannerTransport
│   ├── screener-widget.tsx        # Widget container and table virtualizer
│   └── __tests__/
│       └── scanner-transport.test.ts # Unit tests for singleton, cache, and HTTP fallback
│
└── server/
    ├── routes/
    │   └── screener.ts            # Hono routes (/api/screener/scan, /ws, /bootstrap, /status)
    └── scanner/
        ├── ARCHITECTURE.md        # This canonical architecture reference
        ├── market-session.ts      # Trading hours calculator (09:00–16:05 IST, nextOpenMs)
        ├── ScannerDO.ts           # Durable Object orchestrator with R2, WebSocket, & tick-driven alarms
        ├── matrix-store.ts        # Contiguous ArrayBuffer manager, R2 export & hydration
        ├── upstox-instrument-mapper.ts # ISIN validation, prefix extraction, and R2 instruments.json
        ├── upstox-quote-client.ts # Upstox V3 Market Quote client with bisection error isolation
        ├── tv-snapshot-client.ts  # TradingView bulk scanner API fetch client with sinceTs delta filter
        ├── snapshot-cache.ts      # High-watermark delta cache throttle & bar 499 in-place patcher
        ├── cse-compiler.ts        # AST Common Subexpression Elimination & query plan generator
        ├── scan-evaluator.ts      # Vector evaluation loop with condition short-circuiting
        ├── sort-paginator.ts      # Sorting and viewport pagination
        ├── tv-ws-downloader.ts    # Pipelined WebSocket bootstrap downloader
        └── bootstrap-queue.ts     # Concurrency-limited historical seeding queue
```

---

## 9. Performance & Resource Economics Matrix

| Metric | Before Optimizations | Current Production System | Architecture Advantage |
| :--- | :--- | :--- | :--- |
| **Data Delay** | 15-minute delayed (TradingView) | **0-second real-time (Upstox V3)** | Live exchange quotes |
| **Alarm Update Frequency** | Manual / 60-second periodic | **7-second active market heartbeat** | ~8.5x faster refresh |
| **Upstox Rate Limit Usage** | 0% (unused) | **~56 req/min (1,680 / 30 min)** | Strict compliance (< 2,000 quota) |
| **Cold Wake Read Mechanism** | 3,161 SQLite row reads (9,675 units) | 1 R2 Storage binary snapshot read | **100% quota protection** ($0.00 cost) |
| **Cold Wake Hydration Time** | 100–350 ms | 12–15 ms | **~10x–25x faster** |
| **Live Screener Polling Bandwidth** | ~1 MB per request (3,500 symbols) | ~15–30 KB delta (or Upstox bulk) | **~98% bandwidth reduction** |
| **Zero-Update Query Evaluation** | Evaluates all queries every minute | Skipped completely when delta is empty | **Zero wasted DO CPU cycles off-hours** |
| **Tab Switch WebSocket Churn** | New connection on every tab switch | Strictly 1 persistent singleton connection | **Zero connection churn** |
| **Tab Switch Render Latency** | 200–600 ms (blank loader) | 0 ms (instant in-memory cache) | **Instant UI hydration** |
| **Scan Execution Latency** | ~5 ms | ~1.2–3 ms vectorized CSE evaluation | Sub-5ms response budget |
| **Active Market Updates** | Manual HTTP poll | 7-second server push via WebSocket | **Real-time push delivery** |
| **Off-Hours Cloudflare Cost** | Manual sleep / continuous polling | Session-aware cron hibernation | **Zero billing outside market hours** |
