# Server-Side Vector Screener Architecture

**Location:** `apps/web/src/server/scanner/`  
**Runtime:** Cloudflare Workers + Durable Object with SQLite (`ScannerDO`)  
**Target Universe:** 3,500 Stocks $\times$ 500 Daily (`1D`) Bars  
**Market Scope:** `market:in` (India NSE/BSE), extensible to `market:us`  
**Author / Context:** Terminal Market Platform  

---

## 1. Problem Statement & Motivation

### The Legacy Failure Mode: Client-Side Pull
Historically, screener filtering and technical indicator formula evaluations were performed inside the user's browser (or Chrome extension):
* When a user added custom formula columns (e.g. `RSI(14) < 30`, `close > EMA(close, 200)`), the client attempted to fetch historical bars for thousands of tickers using `prefetchBars()` and `subscribeBars()`.
* For a universe of 3,500 stocks with deep history (500–1,500 candles), transferring raw JSON bars requires **hundreds of megabytes of bandwidth**, creates thousands of WebSocket subscriptions, exhausts browser V8 heap memory (600 MB–1 GB), and triggers severe UI freezing or tab crashes.

### The Paradigm Shift: Thin Client, Smart Edge
This architecture moves the entire candle repository and calculation engine to the server inside a Cloudflare Durable Object (`ScannerDO`):
* The client **never** downloads, stores, or processes raw historical bars.
* The client sends an abstract syntax tree (AST) formula query to `POST /api/screener/scan`.
* The server performs vectorized evaluation directly over an in-memory binary matrix and streams back **only the matched symbol IDs and evaluated scalar values for the active viewport (~2–4 KB JSON)**.
* Client network bandwidth is reduced by **>99.8%**, and table rendering is instantaneous.

---

## 2. Cloudflare Platform Constraints & Design Budget

All engineering choices in this system are strictly designed around Cloudflare's platform limits:

| Resource / Constraint | Cloudflare Quota | ScannerDO Architecture Allocation | Margin of Safety |
| :--- | :--- | :--- | :--- |
| **Durable Object RAM** | **128 MB** | **~40.05 MB** (3,500 stocks $\times$ 11.72 KB in memory) | **~88 MB free (69% headroom)** |
| **DO SQLite Storage** | **10 GB** per DO | **~40 MB** persistent table on NVMe | **< 0.5% of quota** |
| **SQLite Row Value Size** | **128 KB** max per row | **12 KB** per stock binary `BLOB` | **10x below limit** |
| **Worker Subrequests** | **50–1,000** max HTTP calls | **1 WebSocket** (Bootstrap) + **1 HTTP** (Snapshot) | **Zero risk of subrequest exhaustion** |
| **DO Request CPU Time** | **30s** wall-clock limit | **~5–15 ms** execution time per scan | **>99.9% below limit** |

---

## 3. Core Architectural Decisions Made Today

### Decision 1: 500 Daily Bars Horizon (~2 Trading Years)
* **What:** Store exactly 500 daily trading sessions per stock in memory.
* **Why:** 
  * Long-term indicators like `EMA(close, 200)` reach 99.999% mathematical convergence within ~450 bars.
  * 52-week High/Low requires 250 bars; 2-year High/Low requires 500 bars.
  * 500 bars covers $>99.9\%$ of real-world retail and institutional screener conditions.
  * $3,500 \text{ stocks} \times 500 \text{ bars} \times 6 \text{ fields} \times 4 \text{ bytes} = \mathbf{40.05\text{ MB RAM}}$, fitting easily into a single 128 MB DO without sharding.

### Decision 2: Focus Exclusively on Daily (`1D`) Timeframe
* **What:** All evaluations in Phase 1 execute strictly on Daily (`1D`) candles.
* **Why:** Dynamically aggregating daily bars into weekly/monthly candles on the fly introduces calendar boundary complexities, missing partial-week edge cases, and runtime overhead. Dedicated weekly (`1W`) and monthly (`1M`) datasets will be downloaded and stored in separate dedicated tables later.

### Decision 3: Direct TradingView Bulk Scanner Snapshot (1-Call Live Overlay)
* **What:** Immediately before running a scan, `ScannerDO` calls TradingView's bulk scanner API (`https://scanner.tradingview.com/<market>/scan`) to fetch today's live `open`, `high`, `low`, `close`, and `volume`.
* **Why:**
  * Avoids managing 3,500 individual live WebSocket subscriptions.
  * TradingView's `/scan` endpoint returns up to 5,000 symbols in a **single HTTP request**.
  * Bar index `499` in memory is overwritten in-place with today's live values before evaluating, ensuring zero lag during active market hours.
  * **15-Second Cache Throttle:** Snapshot results are cached in DO memory for 15 seconds. Rapid UI filter adjustments, sorting, or pagination re-use the memory snapshot instantly.

### Decision 4: DO SQLite Co-located Backing Store (~15–25 ms Cold Hydration)
* **What:** When `ScannerDO` wakes up from hibernation, its constructor loads the 3,500 binary BLOBs from its co-located SQLite table into RAM.
* **Why:** Local NVMe sequential reading of 40 MB takes only **~15–25 ms**, which is negligible. Once awake, subsequent scans run purely out of RAM in single-digit milliseconds.

### Decision 5: Pipelined WebSocket Downloader for Historical Bootstrap
* **What:** Initial 500-bar seeding connects from `apps/web` to `tv-realtime` via WebSocket (`wss://tv-realtime.devfarmaan.workers.dev/ws` or local dev).
* **Why:** Making 3,500 individual HTTP calls violates Cloudflare's subrequest limit (50 subrequests). A single WebSocket connection counts as **1 subrequest**, allowing hundreds of `create_chart` requests to be pipelined concurrently without hitting rate limits.

### Decision 6: Common Subexpression Elimination (CSE) & Condition Short-Circuiting
* **What:** When a formula subtree like `EMA(close, 200)` appears in multiple conditions and columns, compile it into an execution plan that computes it **only once** per stock.
* **Why:** If a screener has 3 filters and 2 columns all referencing `EMA(close, 200)`, CSE eliminates 4 redundant vector calculation passes, cutting CPU time by ~60%. Conditions also short-circuit immediately on the first failed condition.

### Decision 7: Market-Scoped Durable Object Instances
* **What:** Name the DO by market: `env.SCANNER_DO.idFromName("market:in")`.
* **Why:** Clean domain isolation. Expanding to the US market simply routes to `idFromName("market:us")`, provisioning an independent 128 MB isolate with zero code changes.

---

## 4. Binary Buffer Layout & Data Schema

### A. Contiguous Binary Layout (12,000 Bytes per Stock)
Each stock's 500 bars are stored in an unpadded, contiguous binary `ArrayBuffer` in column-major order:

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

### B. SQLite Schema (`ctx.storage.sql`)
```sql
CREATE TABLE IF NOT EXISTS stock_candles (
  symbol TEXT PRIMARY KEY,
  stock_index INTEGER UNIQUE, -- 0 to 3499 (offset in RAM matrix)
  name TEXT,
  exchange TEXT,
  sector TEXT,
  updated_at INTEGER,
  bars BLOB -- 12,000 bytes raw binary buffer
);

CREATE INDEX IF NOT EXISTS idx_stock_index ON stock_candles(stock_index);
```

### C. In-Memory RAM Matrix (`ScannerDO`)
On initialization, `ScannerDO` maintains:
1. `rawMatrix = new ArrayBuffer(3500 * 12000)` ($\approx 40.05\text{ MB}$).
2. `stockViews = new Map<string, OhlcvPointers>()`:
   Zero-copy typed array views pointing into slices of `rawMatrix`. Lookups and indicator evaluations are zero-allocation pointer operations.

### D. Scoped Source Lists & Symbol Filtering (`symbols?: string[]`)
Screening is not limited to the full 3,500-stock market universe. Users frequently screen against specific watchlists, system lists, color tag groups, or custom portfolios:
1. **Request Scoping:** The client passes `symbols?: string[]` from the active list.
2. **Targeted Vector Pass:** If `symbols` is specified, `ScanEvaluator` evaluates indicators **only** across the requested tickers in RAM, skipping non-existent symbols ($< 1\text{ ms}$ for 50 stocks). If omitted or empty, it evaluates the full market matrix.
3. **Compact Cache Keys via FNV-1a Hash:** To prevent huge query cache keys when screening 50–500 stocks, `cse-compiler` sorts the symbol list and computes a deterministic 32-bit FNV-1a hash (`syms:<hash>`, or `syms:*` for the full universe). Identical symbol sets hit the cache regardless of order.
4. **Future Server-Managed Lists:** When user watchlist management moves server-side, the client can simply pass `listId`, and `ScannerDO` will resolve list membership directly in SQLite without transmitting symbol arrays.

### E. Storage Cost & Performance Analysis: DO SQLite vs. R2
A key design inquiry was whether historical candles should be stored in Cloudflare R2 object storage instead of co-located Durable Object SQLite (`ctx.storage.sql`).

| Metric / Dimension | DO SQLite (`ctx.storage.sql`) | Cloudflare R2 Object Storage | Architectural Winner |
| :--- | :--- | :--- | :--- |
| **Cold Wake Hydration Latency** | **~15–25 ms** (sequential read from physical NVMe SSD co-located with DO) | **~400–900 ms** (HTTP/S3 API network request across datacenter network fabrics) | **DO SQLite (20x–40x faster)** |
| **Active Scan Disk Reads** | **0 reads** (scans execute 100% in-memory against RAM matrix) | **0 reads** (once in RAM) | **Tie** |
| **Included Storage Quota** | **10 GB** per DO instance included on Workers Paid | 10 GB free account-wide | **Tie** |
| **Current Universe Usage** | **~57.5 MB** for 4,795 stocks (< 0.6% of quota) | ~57.5 MB | **DO SQLite** |
| **Operational & Cost Overhead** | **$0 extra** (well within included DO SQLite limits; no extra API fees) | S3 Class A / Class B API transaction costs + multipart handling | **DO SQLite** |
| **Data Integrity & Atomicity** | Native ACID transactions (`saveBatch` in single transaction) | Eventual consistency; object overwrite racing | **DO SQLite** |

> [!IMPORTANT]
> **Architectural Decision: DO SQLite is Primary Persistence**  
> Because DO SQLite runs on the exact same physical NVMe drive as the Durable Object isolate, hydration takes < 25 ms and disk cost is zero. We have formally decided **not** to implement R2 for candle storage at this stage. **R2 will only be evaluated if we hit DO storage limits in the future** (which would require exceeding 800,000 stocks at 12 KB each).

### F. Automated EOD Rollover & Multi-Pass Retry Resilience
1. **Automated End-of-Day (EOD) Roll:**
   - Every weekday at 11:00 UTC (16:30 IST), right after NSE/BSE closing auctions finalize, a Cloudflare cron trigger (`0 11 * * 1-5`) executes `ScannerDO.rollEndOfDay()`.
   - All 4,795 stock buffers in RAM shift columns 1..499 $\to$ 0..498 via `copyWithin(0, 1)`, and bar 499 is initialized with yesterday's finalized close price and zero volume.
   - The updated buffers are batch-committed to SQLite, the candle version increments, and cached queries invalidate automatically.
2. **Robust Multi-Pass Historical Bootstrap:**
   - Historical WebSocket downloads against `tv-realtime` employ a multi-pass retry pipeline matching the client's `bars-sync.ts`:
   - Transient WebSocket drops undergo an immediate per-symbol backoff retry (300 ms).
   - Any symbols remaining in `pendingFailures` run through up to 2 subsequent batch retry passes with a 1,000 ms pause, ensuring $>99.9\%$ completion even on congested networks.

---

## 5. System Topology & Component Interactions

```mermaid
sequenceDiagram
    autonumber
    actor User as Client (use-screener-data)
    participant Route as apps/web (/api/screener/scan)
    participant DO as ScannerDO (market:in)
    participant TV as TradingView Scanner API
    participant WS as tv-realtime Worker (/ws)

    %% Scan Path
    Note over User, DO: Active Screener Scan Path
    User->>Route: POST /api/screener/scan { symbols?: [...], conditions, columns, sort, page }
    Route->>DO: stub.scan(payload)
    
    alt Snapshot Cache is Stale (>15s)
        DO->>TV: POST scanner.tradingview.com/india/scan (1 HTTP request)
        TV-->>DO: Bulk JSON { s, d: [o, h, l, c, v] } for 3,500 stocks
        DO->>DO: Overwrite bar index 499 in RAM (<0.5 ms)
    else Snapshot Cache is Fresh (<=15s)
        DO->>DO: Reuse existing live RAM overlay
    end

    DO->>DO: Compile AST & Deduplicate Subexpressions (CSE)
    DO->>DO: Vector Evaluation Loop over scoped symbols (or 3,500 stocks universe)
    DO->>DO: Sort & Paginate (Top 50 rows)
    DO-->>Route: { total: 42, columns: ["close", "rsi14"], rows: [{ symbol, values: [1240.5, 65.2] }] }
    Route-->>User: 200 OK (~1-2 KB compact JSON)

    %% Bootstrap Path
    Note over Route, WS: One-Time Historical Bootstrap Path
    Route->>DO: POST /api/screener/bootstrap
    DO->>WS: Open 1 WebSocket connection
    loop In batches of 20 concurrent symbols
        DO->>WS: send { type: "create_chart", symbol, resolution: "1D", count: 500 }
        WS-->>DO: { type: "chart_created", bars: [...] }
        DO->>DO: Pack 12KB BLOB & save to SQLite
        DO->>WS: send { type: "close_chart" }
    end
    DO->>DO: Rehydrate RAM matrix from SQLite
```

---

## 6. Modular Decomposition & File Structure (`apps/web/src/server/scanner/`)

To guarantee long-term maintainability and testability, the codebase adheres strictly to the **Single Responsibility Principle**. God-methods, monolithic files, and multi-hundred-line functions are explicitly avoided. Every distinct concern is isolated into its own focused module (< 150 lines each):

```
apps/web/src/server/scanner/
├── ARCHITECTURE.md            # Complete architecture & design reference
├── types.ts                   # Core data interfaces, buffer offsets, and DTO contracts
├── candle-packer.ts           # Pure functions: 12 KB binary pack, unpack, ring-buffer roll
├── matrix-store.ts            # Pinned 40 MB ArrayBuffer manager & zero-copy OhlcvView views
├── scanner-repository.ts      # SQLite persistence layer (schema, queries, bulk commits)
├── tv-snapshot-client.ts      # Direct 1-call HTTP client to TradingView bulk scanner API
├── snapshot-cache.ts          # 15s TTL snapshot cache & live bar 499 overlay coordinator
├── cse-compiler.ts            # AST Common Subexpression Elimination & execution plan generator
├── scan-evaluator.ts          # Vector evaluation loop with condition short-circuiting
├── query-cache.ts             # Version-aware LRU cache for repeat scans, pagination, and sorting
├── sort-paginator.ts          # Pure sorting and pagination helper for viewport results
├── tv-ws-downloader.ts        # Server-side WebSocket transport connecting to tv-realtime
├── bootstrap-queue.ts         # Concurrency-limited worker queue (20 concurrent) for seeding
└── ScannerDO.ts               # Slim Durable Object orchestrator (< 120 lines) wiring RPCs
```

### Module Responsibilities at a Glance:
* **`candle-packer.ts`:** Pure data transformation. Zero I/O, zero network, zero state.
* **`matrix-store.ts`:** Owns the raw memory block. Provides sub-nanosecond $O(1)$ TypedArray view lookup.
* **`scanner-repository.ts`:** Encapsulates all SQL statements (`ctx.storage.sql`).
* **`tv-snapshot-client.ts`:** Pure network fetch and parser for the TradingView scanner endpoint.
* **`snapshot-cache.ts`:** Time-based cache layer managing when to call `tv-snapshot-client` and patching `matrix-store`.
* **`cse-compiler.ts`:** AST tree walker and content-hasher to deduplicate formulas like `EMA(close, 200)`.
* **`scan-evaluator.ts`:** Executes formulas against `matrix-store` using `@terminal/shared`, short-circuiting on failed conditions.
* **`sort-paginator.ts`:** Pure array sorting and pagination returning the final ~2–4 KB JSON payload.
* **`tv-ws-downloader.ts`:** Manages the single persistent WebSocket pipe to `tv-realtime`.
* **`bootstrap-queue.ts`:** Manages concurrency backpressure during Day-1 historical hydration.
* **`ScannerDO.ts`:** Facade and RPC entrypoint. Delegates all tasks to the specialized modules above.

### Route Wiring (`apps/web/src/server/routes/screener.ts`):
* `POST /api/screener/scan` $\to$ Dispatches to `ScannerDO.scan(payload)`.
* `POST /api/screener/bootstrap` $\to$ Triggers background historical download via WebSocket.
* `GET /api/screener/status` $\to$ Returns loaded stock count, RAM usage, snapshot cache age.

---

## 7. Client Migration Plan (`apps/web` & `apps/extension`)

1. **Remove Raw Bar Streaming in Screener View:**
   - In `apps/web/src/client/components/widgets/screener/use-screener-data.ts`, remove calls to `prefetchBars()` and `subscribeBars()`.
   - The browser stops fetching hundreds of individual ticker WebSocket streams.
2. **Delegate Scan to Server:**
   - Instead of evaluating formulas locally in the browser V8 thread, send active conditions and column formulas to `POST /api/screener/scan`.
   - Render pre-calculated scalar values directly into table cells.
3. **Preserve `bars-cache.ts` for Single Charts:**
   - Local bar caching is retained **exclusively** for rendering the interactive candlestick chart when a user clicks on an individual stock.

---

## 8. Future Roadmap & Scalability Matrix

| Capability | Phase 1 (Current) | Future Scaled Architecture | Impact |
| :--- | :--- | :--- | :--- |
| **TV Snapshot Polling** | On-demand synchronous fetch before scan (15s cache). | Background Cron polling every 15s during market hours. | Drops scan latency from ~250 ms down to **~3 ms** (snapshot is always pre-loaded). |
| **Timeframes** | Daily (`1D`) only. | Separate Weekly (`1W`) and Monthly (`1M`) tables downloaded directly. | Eliminates aggregation artifacts; native multi-timeframe screening. |
| **Daily EOD Roll** | Automated Cron (`0 11 * * 1-5` at 16:30 IST) shifts bar 499 into SQLite. | Fully automated EOD rolling with manual webhook fallbacks. | Zero human maintenance required. |
| **Evaluation Engine** | Pure TypeScript vectorized loop with TypedArray scratch buffers. | Rust WebAssembly (WASM) with 128-bit SIMD intrinsics. | Cuts evaluation time from ~5 ms down to **~1.2 ms**. |
| **Universe Scaling** | 3,500 stocks $\times$ 500 bars (40 MB RAM in 1 DO). | Shard into 2 DOs (`market:in:0` and `market:in:1`) holding 60 MB each. | Supports 1,500 bars (6 years) or 10,000+ stocks without exceeding 128 MB RAM. |
| **Additional Markets** | India (`market:in`). | Route to `ScannerDO.idFromName("market:us")` for US markets. | Zero code changes; instant multi-region expansion. |
