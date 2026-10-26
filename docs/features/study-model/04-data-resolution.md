# Data resolution

**Status:** Canonical  
**Owner:** Chart platform  
**Last updated:** 2026-10-26

## 1. Purpose

This document defines how a study gets data without owning the network, the
cache, or a second chart data path. It covers:

- the primary bars;
- secondary symbols and timeframes;
- lower-timeframe arrays;
- footprints and other non-OHLCV data classes;
- host-owned cache, deduplication, cancellation, and revisioning;
- engine-initiated requests;
- prefetch versus lazy requests;
- alignment policy as an explicit object, not a single enum;
- missing-data policy, with no zero/close/first-four fallback.

The return model never contains a data cache or a resolved secondary series. It
contains only values already aligned to the primary timeline.

```ts
type SeriesField = "open" | "high" | "low" | "close" | "volume";
```

## 2. The data inversion

```text
Chart / host                         Engine
─────────────                        ──────
primary bars ───────────────────────▶ execute(request.bars)
                                         │
secondary cache ◀── fetchSeries ────────┤
lower-timeframe cache ◀── fetchLowerTimeframe ──┤
footprint cache ◀── fetchFootprint ─────┤
                                         │
                                      align / compute
                                         │
◀──────────────── StudyOutput (values only)
```

The engine never opens a connection, reads a provider, or subscribes. The host
never computes language semantics or injects a study result.

## 3. Data classes

| Class | Shape | Consumer | Cache unit |
| --- | --- | --- | --- |
| **Primary bars** | `Bar[]` | Every bar-aligned study | The chart's canonical series; never refetched per study |
| **Secondary OHLCV** | `Bar[]`, timeframe-separate | Secondary symbol/timeframe requests, Compare | `(provider, symbol, timeframe, range, session, adjustments)` |
| **Lower-timeframe arrays** | `Bar[]` plus optional primary-bucket map | Intrabar aggregation, footprints, volume profile | Same as OHLCV, plus the LTF timeframe |
| **Footprints** | Per-bar price levels with bid/ask/volume | Order-flow studies | `(provider, symbol, timeframe, range)` |
| **Fundamentals / snapshots** | Sparse observations or point-in-time snapshots | Out of scope for v1; no gateway or trace kind is assumed | Not modeled |

The neutral return model does not expose a "fundamental" family directly. An
engine consumes footprint inputs and produces ordinary series, markers,
drawings, or profiles.

## 4. Gateway contract

The host supplies a gateway on the execution request. The existing positional
OHLCV function is kept:

```ts
interface BarRange {
  /** Oldest bar open time to fetch, inclusive. */
  from?: number;
  /** Newest bar open time to fetch, exclusive. */
  to?: number;
  /** Maximum bars. */
  limit?: number;
  /** Trading session, e.g. "regular" or "extended". */
  session?: string;
  /** Corporate-action policy; absent = engine/provider default. */
  adjustments?: "raw" | "split" | "dividend";
}

type FetchSeries = (
  symbol: string,
  timeframe: string,
  range: BarRange,
) => Promise<readonly Bar[]>;
```

Optional richer data classes:

```ts
interface LowerTimeframeSeries {
  symbol: string;
  timeframe: string;
  bars: readonly Bar[];
  /**
   * Optional convenience buckets: which LTF bars overlap each primary bar.
   * The engine may ignore this and bucket by time itself.
   */
  buckets?: ReadonlyArray<{
    primaryTime: number;
    from: number;
    to: number;
  }>;
}

type FetchLowerTimeframe = (
  symbol: string,
  timeframe: string,
  range: BarRange,
) => Promise<LowerTimeframeSeries>;

interface FootprintLevel {
  price: number;
  bid?: number;
  ask?: number;
  volume?: number;
}

interface FootprintBar {
  time: number;
  levels: readonly FootprintLevel[];
  totalVolume?: number;
}

type FetchFootprint = (
  symbol: string,
  timeframe: string,
  range: BarRange,
) => Promise<readonly FootprintBar[]>;
```

Rules:

- `timeframe` is explicit. The host does not aggregate a higher timeframe from a
  lower one, and does not split a lower timeframe from a higher one. Timeframes
  stay separate.
- `symbol` is a provider-qualified or normalized symbol; the host resolves the
  provider. An empty symbol or `"chart"` means the primary symbol where the
  language has that convention.
- `range` is in bar open time, epoch milliseconds. `to` is exclusive.
- A secondary response is ascending, deduplicated, and revision-stable.
- An error rejects the promise with a typed error. It never returns zeros or
  closes.
- A missing optional gateway means the data class is unavailable. The engine
  must treat that as `na`/empty, not as an error it can paper over.
- `fetchLowerTimeframe` may return raw LTF bars only; the `buckets` field is a
  convenience and is not required.
- `fetchFootprint` is never synthesized from OHLCV. If the host has no source,
  the request rejects or returns empty according to the engine's policy, and the
  script sees `na`.

### 4.1 Why the gateway stays at the bar level

The gateway returns **raw, timeframe-separate bars**, not already-aligned
values. Alignment is language semantics:

- Pine `request.security` has `gaps` and `lookahead` controls;
- a reference-platform-style engine may use a different merge;
- an external engine may use its own `as-of` primitive;
- a native engine may aggregate explicitly.

If the host returned one universal aligned series, every engine would lose its
own semantics. The engine aligns raw bars and emits values on the primary
timeline. The host may provide a shared **alignment helper** for engines that
want a common policy, but the helper is optional and is not part of the output
model.

## 5. Alignment policy is an object

Do not encode alignment as one `asof | exact` enum. At minimum, these dimensions
are independent:

```ts
interface AlignmentPolicy {
  /** How a secondary observation is selected for a primary bar. */
  merge: "asof" | "exact" | "bucket";

  /** Which secondary time is compared to the primary time. */
  time: "open" | "close";

  /** Exclude a secondary bar whose close is after the primary bar's close. */
  completedOnly: boolean;

  /** Allow the current, still-forming secondary bar. */
  allowPartial: boolean;

  /** Carry the last resolved value across a gap, or leave null. */
  gap: "none" | "forward";

  /**
   * Language lookahead policy. `off` is the safe default. `on` is only valid
   * when the engine's semantics explicitly permit it and the output is marked
   * with the policy in the data trace.
   */
  lookahead: "off" | "on";

  /** Warm history from the first primary bar or from the latest secondary boundary. */
  historyAnchor: "first" | "latest";

  /** Extra calendar/bars slack for sparse markets. */
  historySlackBars?: number;
}
```

### 5.1 Higher timeframes

For a 1-minute chart and a daily secondary:

- `merge: "asof"`, `time: "close"`, `completedOnly: true` selects the last
  completed daily bar at or before the primary bar's close.
- The current daily bar is not used unless `allowPartial: true`.
- `gap: "forward"` carries the last completed value across intraday bars.
- A daily bar that opens during the primary session is not complete until its
  close time; the engine must use the secondary bar's close, not its open.
- `lookahead: "on"` may use a higher-timeframe bar before it closes on
  historical bars. It is an explicit engine policy, not a host default, and it
  must be tested for future leaks.

### 5.2 Lower timeframes

For a daily chart and a 1-minute secondary:

- The engine must decide whether it is aggregating (open = first, high = max,
  low = min, close = last, volume = sum) or returning arrays for the script.
- `request.security_lower_tf`-style arrays are per-primary-bar arrays of the LTF
  values that overlap the primary bar. The bucket boundary is
  `[primaryOpen, primaryClose)`, not the whole calendar day.
- The current partial bucket policy is explicit. A still-forming LTF bar is not
  silently included as if it were closed.
- No future sub-bars are visible.
- Volume and price adjustments follow the referenced symbol.

### 5.3 Equal timeframes

- `merge: "exact"` requires the selected times to match.
- `merge: "asof"` selects the latest completed bar at or before the primary
  time.
- Two symbols with the same nominal timeframe may have different session
  calendars. Do not assume timestamps align.

### 5.4 Cross-symbol secondary data

A secondary symbol may have:

- a different exchange calendar;
- a different currency;
- a different tick size;
- a different session (regular/extended);
- a different adjustment policy.

The request records symbol, timeframe, session, and adjustments. The engine
records the policy it used in the run's data trace. The output values are raw in
the secondary symbol's unit unless the engine explicitly converts currency; a
currency conversion is an engine/data feature, not an implicit host transform.

### 5.5 Calculation timeframe

A language may compute the **whole study** on a timeframe other than the chart's
and project the result back. That is a different execution mode, not another
secondary ref.

If an engine supports it:

- it receives or requests calculation bars;
- it computes on that timeframe;
- it emits points on the **primary chart times** (repeating or holding the
  calculation value according to its explicit `waitForClose` policy);
- it records `computationTimeframe` and `waitForClose` in the data trace.

The return model does not change: every bar-aligned point is still on the chart
timeline. The initial implementation may support only chart-timeframe compute;
the model does not preclude the mode.

### 5.6 Alignment status

Every resolved secondary series has a status:

| Status | Meaning |
| --- | --- |
| `ready` | All requested values are available. |
| `partial` | Some values are available; at least one gap is caused by resolution. |
| `pending` | The request is in flight; no current value may be used. |
| `error` | The request failed; no value may be fabricated. |

The engine applies the requirement's missing policy:

- `strict`: a missing required value makes the study pending or failed; do not
  present a partial output as current.
- `na`: the aligned value is `null`; the output omits the point or emits a gap.
- `hold`: the last resolved value is carried forward only where the policy
  explicitly allows it. It never crosses a session boundary implicitly.

No policy produces `0`, the previous close, the first four values, or a
synthetic candle.

## 6. Prefetch versus lazy requests

### 6.1 Prefetch

`PreparedStudy.requirements` may declare data that can be resolved before
execution:

```ts
interface StudyRequirement {
  key: string;
  symbol: string;
  timeframe: string;
  fields?: Array<"open" | "high" | "low" | "close" | "volume">;
  lookback?: number;
  session?: string;
  adjustments?: "raw" | "split" | "dividend";
  missing?: "strict" | "na" | "hold";
  alignment?: Partial<AlignmentPolicy>;
}
```

The host may:

- resolve these before calling `execute`;
- seed the gateway cache;
- show a pending state for the study while requirements load;
- cancel prefetch when inputs, symbol, timeframe, or instance change.

Prefetch is an optimization and a UI affordance. It is never a guarantee. The
engine must still handle a cache miss, a lazy request, or an unavailable
gateway.

### 6.2 Lazy requests

An engine may call `fetchSeries` / `fetchLowerTimeframe` / `fetchFootprint`
during execution for:

- dynamic symbols/timeframes derived from inputs;
- per-bar or scoped requests;
- `request.security` inside a loop or conditional;
- libraries that request data.

Lazy requests carry a budget. Exceeding it is an error/diagnostic, not a silent
empty result.

### 6.3 The engine's request lifecycle

1. Normalize the language-level request.
2. Ask the gateway.
3. Receive raw bars or a typed error.
4. Align using the language's policy.
5. Record a `DataRequestRecord` in the run.
6. Compute and emit output.
7. On a later tick, reuse the host cache or request a tail.

The engine never caches **aligned** values across runs unless it owns that cache
as part of its session state. The host cache is raw data.

## 7. Host cache and deduplication

The host owns one data gateway per chart.

### 7.1 Canonical request key

```text
(provider, normalized symbol, timeframe, range, session, adjustments, fields)
```

Two studies asking for the same SPY/1D/close/regular share one load, one
in-flight promise, and one subscription where applicable. Reference counting
releases data when no study needs it.

### 7.2 Cache rules

- Raw bars only. No study-specific result cache.
- In-flight dedupe by canonical key.
- A tail request (one with a lower bound) is not served from a snapshot cache;
  the forming bar may change while the key is identical.
- A forming bar is never cached as closed history. A host snapshot is cacheable
  only when the host supplies an explicit `closedThrough` boundary, the request
  has an explicit exclusive `to`, and every raw bar interval ends at or before
  that boundary. Open-ended and limit-only requests are treated as live and are
  never served from a closed snapshot. A feed without a host closure signal is
  not treated as closed merely because it lacks a live subscription.
- `revision` increments when the data changes in a way that can affect output
  (append, replace, correction, adjustment, session change).
- Invalidate on:
  - symbol/timeframe/session change;
  - provider reset or `onResetCacheNeeded`;
  - corporate action/adjustment change;
  - replay/reset;
  - explicit host clear.
- Bounded LRU by entry count and bytes.
- The cache does not align, aggregate, or inject.

### 7.3 Range planning

The host loads enough history for:

- the primary bars being evaluated;
- the study's warmup;
- the maximum requirement lookback;
- the visible range when the study is viewport-dependent;
- one extra foreign bar where `completedOnly` needs a prior close;
- an update margin so an append does not immediately starve the tail.

A study may receive more history than it emits. It must not emit points outside
the supplied primary range.

### 7.4 No primary refetch

The primary chart series is not refetched for each study. The host passes the
canonical bars. A requirement with `timeframe: "chart"` and the chart symbol is
served from the primary snapshot.

## 8. Request budgets

Defaults are host-configurable. Exceeding a budget is a diagnostic/error, never
a silent truncation.

| Budget | Default |
| --- | --- |
| Unique secondary requests per run | 64 (per execution-run identity) |
| Concurrent secondary requests per chart | 4 |
| Lower-timeframe bars per run | 200,000 |
| Footprint bars per run | 50,000 |
| Request timeout | 10 s |
| Cache entries per chart | 128 |

A request that exceeds a budget returns a typed error. The engine applies its
missing policy. A chart must remain interactive while a slow request is pending.

## 9. Worker data requests

When the engine runs in a worker, the gateway is a request/response protocol:

```text
worker ── dataRequest { reqId, kindOf, symbol, timeframe, range, fields, session, adjustments } ──▶ main
main   ── dataResult  { reqId, bars | lowerTimeframe | footprint | error, revision? } ───────────▶ worker
```

Rules:

- The worker never fetches.
- The main thread owns the cache, the provider, and cancellation.
- Every request has a correlation id.
- A response for a cancelled/superseded generation is discarded.
- The worker must not block the execution loop forever on a missing response;
  the host imposes a timeout.
- The response bars are structured-cloneable plain data.

## 10. Invariants

1. The engine never fetches the primary series.
2. Every secondary request goes through a host gateway.
3. Timeframes are never aggregated or split by the host.
4. The gateway returns raw bars, not aligned study values.
5. The engine aligns and emits values on the primary timeline.
6. A missing value is `null`, an omission, or an error; it is never zero or a
   close fallback.
7. A `pending` or `error` series does not produce a fabricated value.
8. Prefetch is optional; lazy requests are always supported.
9. Cache keys include symbol, timeframe, session, adjustments, and range.
10. A forming bar is never cached as closed history.
11. Budgets are enforced, not silently truncated.
12. The output contains no data cache and no secondary bars.
13. The data trace records what was requested and its status, without carrying
    bars.
14. A worker data request is a serializable request/response pair.

## 11. Acceptance cases

- [ ] A study requests a daily secondary on a 1-minute chart; the host returns
      daily bars; the engine aligns completed-only and emits `null` before the
      first completed daily bar.
- [ ] A study requests a 1-minute LTF on a daily chart; the engine receives LTF
      bars and emits one value per primary bucket, without future sub-bars.
- [ ] A footprint request returns per-bar levels; no OHLCV fallback is created.
- [ ] Two studies request the same SPY/1D series; the host performs one load and
      one in-flight dedupe.
- [ ] A tail request is not served from the snapshot cache.
- [ ] A request error becomes a diagnostic and the study status is `pending` or
      `error`; no zero line appears.
- [ ] A prefetch miss falls back to a lazy request; the result is identical.
- [ ] The budget is exceeded; the run is rejected or marked with a diagnostic,
      not silently truncated.
- [ ] A worker request round-trips and is rejected if its generation is stale.
- [ ] The primary series is never refetched for a study.

## 12. Open questions

| Question | Why it matters | Current position |
| --- | --- | --- |
| Does v1 need a shared alignment helper, or is every engine on its own? | A helper improves consistency but cannot replace Pine semantics. | Offer an optional helper; do not force it. |
| Should the data trace include the full alignment policy object? | Reproducibility vs payload size. | Include a compact policy summary, not every internal flag. |
| Are fundamentals in scope? | They are a different data class with sparse observations. | Model the gateway as extensible; implement later. |
| Is calculation-timeframe compute v1? | It changes request shape and testing. | Not required for the boundary; keep the mode representable. |
| Should the host cache aligned values per policy? | It could save CPU but risks a second result path. | No study-specific cache; a generic raw cache is sufficient. |
