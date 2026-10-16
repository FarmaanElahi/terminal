# Upstox V3 Market Data Integration & Timeline Architecture Guide

## 1. Executive Summary & System Overview

This document provides a comprehensive technical reference for the Upstox V3 Market Data integration within the `@terminal` platform. It documents all architectural decisions, API quirks, date boundary rules, timeframe mappings, live compounding mechanisms, and client-chart integration contracts established on branch `feature/vela-chart`.

### End-to-End Pipeline Architecture

```mermaid
flowchart TD
    subgraph Upstream ["Upstream Market Data (Upstox APIs)"]
        U_HIST["V3 Historical Candles API<br/><code>/v3/historical-candle/{key}/{unit}/{interval}/{to}/{from}</code>"]
        U_INTRA["V3 Intraday Candles API<br/><code>/v3/historical-candle/intraday/{key}/{unit}/{interval}</code>"]
        U_HOLI["Upstox Trading Holidays API<br/><code>/v2/market/holidays</code>"]
    end

    subgraph ServerDO ["Edge Server (Cloudflare Workers & Durable Objects)"]
        UDP["UpstoxDataProvider (upstox-provider.ts)"]
        TFR["resolveV3TimeframePlan()<br/>Resolves 1440->1D, 10080->1W, 43200->1M"]
        AHEAD["Always +1 Day Ahead Query Window<br/>Prevents boundary bar truncation"]
        GUARD["Smart Live Query Decision Guard<br/>(Weekday && Uncovered Today only)"]
        COMP["Candle Compounding Engine<br/>Live daily -> Forming weekly/monthly"]
        CDO["ChartDO (WebSocket High-Throughput DO)<br/>Routes get_bars, subscribe, unsubscribe"]
        REST_CAL["REST /api/chart/calendar<br/>Supplies sessions, timezone, holidays"]
        REST_SYM["REST /api/chart/symbols<br/>Supplies catalog (ticker: INFY, prefix: NSE)"]
        REST_LOGO["Public Reverse Proxy /proxy/tv/logo/*<br/>Serves TradingView CDN SVGs (No Auth)"]
    end

    subgraph ClientLayer ["Client Application (TradingView Charting Engine)"]
        TDP["TerminalDataProvider (terminal-provider.ts)<br/>Shared WebSocket Singleton (/ws/chart)"]
        TDF["TerminalDatafeed (terminal-datafeed.ts)<br/>Implements TV IDatafeedChartApi"]
        CW["ChartWidget.tsx / Standalone /charts Route<br/>TradingView Charting Library with save_load_adapter & PineJS"]
    end

    U_HIST --> UDP
    U_INTRA --> UDP
    U_HOLI --> UDP

    UDP --> TFR
    UDP --> AHEAD
    UDP --> GUARD
    UDP --> COMP

    UDP --> CDO
    UDP --> REST_CAL
    UDP --> REST_SYM

    CDO <-->|WebSocket JSON /ws/chart| TDP
    REST_CAL -->|REST fetch| TDP
    REST_SYM -->|REST fetch| TDP

    TDP --> TDF
    TDF --> CW
```

### Core Architecture Principles
1. **Zero Broker Naming Leaks**: Upstox-specific identifiers (`NSE_EQ|INE002A01018`, Upstox URL paths) are strictly isolated within `UpstoxDataProvider` on the server. The client layer interacts only with the unified `terminal` provider.
2. **Single Common Provider**: Only one provider instance (`terminal: () => provider`) is registered with the charting workspace. Listing venue prefixes (`NSE`, `BSE`) are declared within symbol descriptors.
3. **Deterministic & Stateless Edge Execution**: Candle queries run stateless on Cloudflare Workers with zero in-memory candle caching. Data is derived directly from upstream APIs with strict capacity utilization.
4. **Zero Non-Null Assertions**: All code adheres to strict TypeScript type safety without the use of the non-null assertion operator (`!`).

---

## 2. Upstox V3 API Specifications & Data Contracts

### 2.1 API Endpoints

| Resource | Method | URL Pattern | Description |
| :--- | :--- | :--- | :--- |
| **Historical Candles** | `GET` | `https://api.upstox.com/v3/historical-candle/{instrument_key}/{unit}/{interval}/{to_date}/{from_date}` | Returns historical archived candles within date range |
| **Intraday Candles** | `GET` | `https://api.upstox.com/v3/historical-candle/intraday/{instrument_key}/{unit}/{interval}` | Returns today's active forming session candles |
| **Trading Holidays** | `GET` | `https://api.upstox.com/v2/market/holidays` | Returns exchange holiday calendar and descriptions |

### 2.2 Instrument Key URL Encoding
Upstox instrument keys contain pipe characters (`|`) that must be percent-encoded:
- Equities: `NSE_EQ|INE002A01018` $\to$ `NSE_EQ%7CINE002A01018`
- Indices: `NSE_INDEX|Nifty 50` $\to$ `NSE_INDEX%7CNifty%2050`
- BSE Equities: `BSE_EQ|INE002A01018` $\to$ `BSE_EQ%7CINE002A01018`

### 2.3 Raw Upstox Candle Tuple Format
Upstox returns candles as 7-element arrays:
```json
[
  "2026-10-15T00:00:00+05:30", // [0] Timestamp (ISO 8601 with timezone)
  2500.0,                      // [1] Open
  2525.5,                      // [2] High
  2490.0,                      // [3] Low
  2510.0,                      // [4] Close
  1254300,                     // [5] Volume
  0                            // [6] Open Interest (OI)
]
```

### 2.4 Chronological Sort Invariant
- **Upstox Ordering**: Upstox V3 APIs return candles in **descending** order (newest candle first at index `0`).
- **Engine Requirement**: Vela and TradingView engines require bars strictly in **ascending** order (oldest bar first).
- **Transformation**: All Upstox responses are normalized to epoch milliseconds and sorted ascending by open time (`a.time - b.time`).

---

## 3. The "+1 Day Ahead" Rule & Timeline Boundary Handling

### 3.1 The Boundary Drop Problem
When requesting daily historical data from Upstox V3 with `to_date = today` (e.g. `2026-10-15`), the Upstox historical endpoint frequently omits the candle for `2026-10-15`:
1. Upstox's historical backend treats `to_date` as exclusive or executes date comparisons before post-market settlement files are indexed.
2. If queried shortly after midnight IST (e.g. at 1:00 AM IST on Oct 16 for Oct 15 trading session), timezone mismatches between UTC worker environments and IST exchange boundaries cause the completed session candle to be dropped.

### 3.2 The Concrete Solution
**Always request historical data with `toDate` calculated as at least one day ahead (`today + 1 day`):**

```ts
// Calculate query boundary with +1 day ahead buffer
const baseToDate = rangeTo != null ? new Date(rangeTo) : new Date();
const toDateAhead = new Date(baseToDate.getTime() + 86_400_000);
const toDate = this.formatDate(toDateAhead); // e.g. 2026-10-17 when looking for 2026-10-16
```

### 3.3 Safe Downstream Truncation
Requesting a day ahead never leaks unwanted future candles into the chart because:
1. Upstox returns data up to the latest completed trading session.
2. The platform's downstream filter strictly enforces the requested range:
   ```ts
   if (rangeTo != null) {
     result = result.filter((b) => b.time <= rangeTo);
   }
   if (limit != null && result.length > limit) {
     result = result.slice(-limit);
   }
   ```

---

## 4. Multi-Timeframe Architecture & Canonical Resolution

### 4.1 Native vs Compounded Timeframes
Upstox V3 supports native multi-timeframe queries for historical data:

| Timeframe | Upstox Unit | Upstox Interval | Execution Strategy |
| :--- | :--- | :--- | :--- |
| **1m to 60m** | `minutes` | `1`, `2`, `3`, `5`, `10`, `15`, `30`, `60` | Native V3 API query |
| **1D / Daily** | `days` | `1` | Native V3 historical + live compounding |
| **1W / Weekly** | `weeks` | `1` | Native V3 historical + live daily compounding |
| **1M / Monthly** | `months` | `1` | Native V3 historical + live daily compounding |
| **Arbitrary N-min** | `minutes` | Greatest common divisor | Bucket aggregation |

### 4.2 Numeric Timeframe Translation (Pine / Vela / TradingView)
Vela workspace cells and Pine Script engines serialize standard timeframes using minute integers:

```ts
export function resolveV3TimeframePlan(tf: string): V3TimeframePlan {
  const norm = tf.trim().toUpperCase();

  // 1. Daily: "1D", "D", or "1440" minutes
  if (norm === "D" || norm === "1D" || norm === "1440") {
    return { kind: "daily", unit: "days", interval: 1, baseUnit: "days", baseInterval: 1 };
  }

  // 2. Weekly: "1W", "W", or "10080" minutes (7 * 1440)
  if (norm === "W" || norm === "1W" || norm === "10080") {
    return { kind: "weekly", unit: "weeks", interval: 1, baseUnit: "weeks", baseInterval: 1 };
  }

  // 3. Monthly: "1M", "M", or "43200" minutes (30 * 1440)
  if (norm === "M" || norm === "1M" || norm === "43200") {
    return { kind: "monthly", unit: "months", interval: 1, baseUnit: "months", baseInterval: 1 };
  }

  // 4. Intraday minutes (e.g. "1", "5", "15", "60", "5m", "1h")
  const minutes = parseMinutes(norm);
  return { kind: "intraday", unit: "minutes", interval: minutes, baseUnit: "minutes", baseInterval: minutes };
}
```

### 4.3 Canonical UTC Timestamp Anchors
To prevent candle alignment flickering across timezones:
- **Daily Candles**: Anchored to `00:00:00.000 UTC` of the trading day.
- **Weekly Candles**: Anchored to **Monday 00:00:00.000 UTC** of that calendar week:
  ```ts
  const d = new Date(tradingDate);
  const day = d.getUTCDay(); // 0 is Sunday, 1 is Monday...
  const diff = d.getUTCDate() - day + (day === 0 ? -6 : 1);
  const mondayMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), diff, 0, 0, 0, 0);
  ```
- **Monthly Candles**: Anchored to **1st of the month 00:00:00.000 UTC**:
  ```ts
  const firstOfMonthMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1, 0, 0, 0, 0);
  ```

---

## 5. Live Intraday Compounding & Current Session Merging

Upstox Historical V3 stores settled sessions. Today's active trading session only exists in the Intraday endpoint. Furthermore, Upstox Intraday API **only supports minute and daily candles**, not weekly or monthly.

### 5.1 Weekly Compounding Algorithm
When a weekly chart (`1W`) is requested with live updates:
1. Fetch historical weekly candles (`weeks/1`) from Upstox Historical V3.
2. Fetch today's live daily bar (`days/1` intraday, or synthesized from `minutes/1`).
3. Compute the current week's Monday anchor timestamp (`currentWeekMondayMs`).
4. Find if the historical weekly candles already include `currentWeekMondayMs`:
   - **If found**: Update the existing weekly bar:
     ```ts
     existing.high = Math.max(existing.high, liveDaily.high);
     existing.low = Math.min(existing.low, liveDaily.low);
     existing.close = liveDaily.close;
     existing.volume = (existing.volume || 0) + (liveDaily.volume || 0);
     ```
   - **If not found**: Append a new forming weekly candle starting at `currentWeekMondayMs`:
     ```ts
     result.push({
       time: currentWeekMondayMs,
       open: liveDaily.open,
       high: liveDaily.high,
       low: liveDaily.low,
       close: liveDaily.close,
       volume: liveDaily.volume || 0,
     });
     ```

### 5.2 Monthly Compounding Algorithm
Same compounding logic applied using the `currentMonthFirstMs` anchor (1st of month 00:00:00.000 UTC).

---

## 6. Smart Live Decision Guard (Zero Redundant Upstox Hits)

Firing live intraday requests unconditionally on every chart load wastes API quota and fails outside market hours. The provider executes a 3-stage guard:

```mermaid
flowchart TD
    START["Chart Request Received"] --> COND1{"isLiveQuery == true?<br/>(rangeTo extends to 'now')"}
    COND1 -- No --> SKIP["Skip Intraday API Call<br/>(Historical Only)"]
    COND1 -- Yes --> COND2{"Is Today a Weekend?<br/>(Sat / Sun)"}
    COND2 -- Yes --> SKIP
    COND2 -- No --> FETCH_HIST["Fetch V3 Historical Candles"]
    FETCH_HIST --> COND3{"Historical candles already<br/>cover today's date?"}
    COND3 -- Yes --> SKIP
    COND3 -- No --> FETCH_LIVE["Fetch Today's Intraday Candle<br/>& Compound into Timeline"]
```

```ts
const isLiveQuery = rangeTo == null || rangeTo >= Date.now() - 300_000;
const todayDay = new Date().getDay();
const isWeekend = todayDay === 0 || todayDay === 6;

// Determine if historical data already covers today's trading day
const historicalCoversToday = histResult.length > 0 &&
  this.formatDate(new Date(histResult[histResult.length - 1].time)) === todayDateStr;

const shouldFetchLive = isLiveQuery && !isWeekend && !historicalCoversToday;
```

---

## 7. Capacity Limits, Chunking & Rate Limiting Resilience

### 7.1 Single-Request Capacity Limits

| Timeframe | Maximum Single Request Range | Rationale |
| :--- | :--- | :--- |
| **1-Minute** | **30 Days (1 Month)** | Upstox historical limits 1-min queries to ~30 days. Queries beyond 30 days return HTTP 400 or empty data. |
| **Daily (`1D`)** | **3,650 Days (10 Years)** | A single request serves up to 10 years of daily candles (~2,500 trading bars). |
| **Weekly (`1W`)** | **3,650 Days (10 Years)** | A single request serves up to 520 weekly candles. |
| **Monthly (`1M`)** | **7,300 Days (20 Years)** | A single request covers the entire listing history. |

### 7.2 Automatic Multi-Month Chunking (1-Minute Data)
When requesting 60 days of 1-minute data:
1. Query is split into 30-day slices: `[to_date, to_date - 30d]` and `[to_date - 30d, to_date - 60d]`.
2. Slices are retrieved sequentially.
3. Slices are merged, deduplicated by open timestamp, and sorted ascending.

### 7.3 Rate Limit (HTTP 429) Handling
- Upstox historical endpoints enforce rate limits (~10 req/sec per app).
- When HTTP 429 is received:
  - An internal cooldown period of 15 seconds is applied to avoid hammering the endpoint.
  - The provider logs a warning and returns whatever data has been confirmed so far.
  - **Critical Invariant**: HTTP 429 errors do **NOT** set `genesisReached = true`. Marking genesis reached on rate limits would permanently block the chart from backfilling earlier history when the user scrolls back.

---

## 8. Market Timing, Calendar & Sessions (Zero Client-Side Hardcoding)

### 8.1 Vela Market Status Engine Contract
Vela's `MarketStatusTracker` checks:
```js
const si = await data.symbolInfo(symbol).catch(() => void 0);
const hasSessions = typeof si?.session === "string" && si.session !== "" && si.session !== "24x7";
if (!provider?.getCalendar || !hasSessions || !resolved) {
  this.onStatus("open"); // Continuous market fallback
  return;
}
```

If `symbolInfo` or `session` is missing, the market status bubble defaults to "Open".

### 8.2 Provider-Defined Session Timings
Session parameters are defined on the server by `UpstoxDataProvider` and exposed via `GET /api/chart/calendar`:
- Exchange: `NSE`, `BSE`
- Timezone: `Asia/Kolkata`
- Regular Session: `09:15` to `15:30` (`session: "0915-1530"`)
- Extended Session: `09:00` to `15:30` (`session_extended: "0900-1530"`, representing 09:00–09:15 pre-market)
- Holidays: Dynamically fetched from Upstox Holidays API.

### 8.3 Client Trading Window Computation (`getCalendar`)
`TerminalDataProvider.getCalendar(ticker, range)` computes open intervals `[openMs, closeMs]` dynamically without hardcoded hours:

```ts
// Evaluated in Asia/Kolkata (+05:30)
const openMs = new Date(`${dateStr}T${openHourStr}:${openMinuteStr}:00+05:30`).getTime();
const closeMs = new Date(`${dateStr}T${closeHourStr}:${closeMinuteStr}:00+05:30`).getTime();
if (!isWeekend && !holidaySet.has(dateStr)) {
  windows.push([openMs, closeMs]);
}
```

### 8.4 Derived Market States
| Local Time (IST) | Derived Market Status | Bubble Appearance |
| :--- | :--- | :--- |
| **01:30 AM** | `closed` | Gray indicator ("Closed") |
| **09:05 AM** | `pre` | Yellow indicator ("Pre-market") |
| **11:00 AM** | `open` | Green indicator ("Open") |
| **04:00 PM** | `closed` | Gray indicator ("Closed") |
| **Trading Holiday** | `holiday` | Orange indicator ("Holiday") |
| **Weekend (Sat/Sun)** | `closed` | Gray indicator ("Closed") |

---

## 9. Symbol Naming, Venue Prefixing & Asset Logos

### 9.1 Symbol Descriptors & Listing Prefixes
- In Vela's `SymbolDescriptor`, `ticker` represents the bare symbol, while `prefix` represents the listing venue:
  ```ts
  {
    ticker: "INFY",       // Bare symbol
    name: "INFY",
    description: "INFY",
    exchange: "NSE",
    prefix: "NSE",        // Listing venue prefix
  }
  ```
- **Vela Routing Rule**:
  - `prefix: "NSE"` registers with `prefixIndex`.
  - Both `NSE:INFY` and bare `INFY` resolve cleanly to provider `terminal`.
  - Vela renders `INFY` in the chart title and `NSE` in the venue chip badge.

### 9.2 The "Double-Prefix" Trap (`NSE:NSE:INFY`)
If `ticker` was returned as `"NSE:INFY"` while `prefix` was `"NSE"`:
- Vela's `canonicalSymbol()` and `SymbolPicker.select()` computed `${prefix}:${ticker}` $\to$ `NSE:NSE:INFY`.
- Persisting that corrupted string to `localStorage` caused `No registered provider serves "NSE:NSE:INFY"` on subsequent reloads.
- **Rule**: Never prefix `ticker` when `prefix` is declared. `ticker` must always be bare (`INFY`).

### 9.3 Asset Logos via Public Reverse Proxy
- Statusline and Symbol Picker avatars call `resolveSymbolIcon(symbol)`:
  ```ts
  resolveSymbolIcon(symbol: SymbolDescriptor): string | undefined {
    const logoid = symbol.logoid ?? useSymbolStore.getState().getSymbol(symbol.ticker)?.logoid;
    return logoid ? `/proxy/tv/logo/${logoid}.svg` : undefined;
  }
  ```
- Reverse proxy route `GET /proxy/tv/logo/*` fetches from `https://s3-symbol-logo.tradingview.com/${slug}.svg` with CORS headers (`Access-Control-Allow-Origin: *`).
- Public proxy route bypasses authentication middleware so browser `<img>` tags load SVGs directly.

---

## 10. Summary Verification Matrix

| Component | Test Suite | Pass Count | Status |
| :--- | :--- | :--- | :--- |
| **Client Datafeed** | `apps/web/src/client/chart/__tests__/terminal-datafeed.test.ts` | 7/7 | Verified |
| **Client Provider** | `apps/web/src/client/chart/__tests__/terminal-provider.test.ts` | 8/8 | Verified |
| **Server Provider** | `apps/web/src/server/chart/providers/__tests__/upstox-provider.test.ts` | 36/36 | Verified |
| **Contract & Holidays** | `apps/web/src/server/chart/providers/__tests__/upstox-contract-holidays.test.ts` | 10/10 | Verified |
| **Capacity & Limits** | `apps/web/src/server/chart/providers/__tests__/upstox-capacity-limits.test.ts` | 6/6 | Verified |
| **Provider Registry** | `apps/web/src/server/chart/providers/__tests__/registry.test.ts` | 9/9 | Verified |
| **App Routing** | `apps/web/src/client/__tests__/App-routing.test.tsx` | 4/4 | Verified |
| **Full Monorepo** | `pnpm test` | 425/425 | Verified |
| **Type Check** | `pnpm typecheck` | 0 errors | Verified |
