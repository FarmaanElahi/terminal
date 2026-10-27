# Market-data feed and provider architecture

**Status:** design contract — phases 1–4
**Scope:** provider-neutral market data for `@terminal/charts`
**Reference model:** provider registry plus a separate feed/adapter layer
**Implementation:** `MarketDataFeed`, `MarketDataProvider`, `ProviderRegistry`, `BinanceProvider`

---

## Terms

| Term | Meaning |
| --- | --- |
| **Data feed** | The chart-facing market-data connection. It owns provider registration, symbol routing, history delivery, live subscriptions, cancellation, and lifecycle. A chart talks to one feed. |
| **Provider** | A pure adapter for one venue. It knows how to fetch bars, optionally enumerate symbols, optionally supply symbol metadata, and optionally open a live bar stream. It owns no chart state and no canonical bar array. |
| **Chart feed port** | The existing `ChartFeed` contract in `core/feed.ts`. It is the narrow seam `AtlasChart` already consumes. |
| **Resolved symbol** | `{ provider, ticker }`: the provider selected for an input symbol and the ticker that provider expects. |
| **Symbol index** | The per-provider list returned by `listSymbols()`, used for bare-symbol routing and search. |

The critical rule:

> A chart never registers providers and never talks to a provider. It talks to a
> data feed. The data feed owns zero or more providers and returns normalized bars.

This preserves the existing chart lifecycle while adding a second layer above it.

---

## Architecture

```text
AtlasChart
    │  ChartFeed contract
    ▼
MarketDataFeed
    ├── ProviderRegistry
    │     ├── binance  → MarketDataProvider
    │     ├── another  → MarketDataProvider
    │     └── ...
    ├── symbol routing          PROVIDER:TICKER / LISTING:TICKER / TICKER
    ├── history delivery        getBars → normalize → BarPage
    ├── live delivery           subscribe or feed poll → normalized Bar
    ├── cancellation            requestId → AbortController
    └── capability aggregation  union of provider timeframes
```

A host may create one feed per chart or share one feed across charts. The feed is
the unit that owns provider registration; the chart remains unaware of which
venue supplied its bars.

---

# Phase 1 — Abstraction

## 1.1 Ownership

| Concern | Owner |
| --- | --- |
| Provider registration and order | Data feed |
| Symbol prefix parsing and bare-symbol routing | Data feed |
| Provider symbol index | Data feed registry |
| Provider-specific network transport | Provider |
| Per-request abort signal | Data feed → provider |
| Bar normalization and deduplication | Data feed (provider must also return valid input) |
| Canonical chart bar array | `AtlasChart` / `DataStore` |
| Chart history, backfill, series preparation | `AtlasChart` |
| Live bar delivery | Provider, or feed polling fallback |
| Quotes, watchlists, trading/execution | Not part of this abstraction |

## 1.2 Public boundaries

Two exported layers:

1. **Provider contract** — `MarketDataProvider`, `SymbolDescriptor`,
   `ProviderSymbolInfo`, `ProviderCapabilities`, `ProviderInfo`, `ProviderBarRange`,
   `ProviderError`.
2. **Feed implementation** — `MarketDataFeed`, with a public `ProviderRegistry`
   for advanced hosts and tests.

The existing `ChartFeed` interface is unchanged. `MarketDataFeed` implements it.
Existing `MockFeed` and `DemoFeed` continue to work.

## 1.3 Symbol grammar

| Input | Resolution |
| --- | --- |
| `BTCUSDT` | First registered provider, in registration order, whose symbol index contains `BTCUSDT`. |
| `BINANCE:BTCUSDT` | Explicit provider. Does not require the index. |
| `NASDAQ:AAPL` | Listing-prefix routing through a descriptor's `prefix` field. Strict match. |
| `BTCUSDT.P` | Bare ticker; the `.P` suffix is opaque and passed to the provider unchanged. |
| `BINANCE:BTCUSDT.P` | Explicit provider; suffix preserved for the provider. |

Rules:

- Provider names are case-insensitive and normalized to lower case.
- Ticker matching is case-insensitive; the provider receives the canonical
  spelling from its index when one is available, otherwise the caller's spelling.
- A bare symbol is resolved only after the relevant indexes have settled.
- An explicit provider prefix always wins.
- Unknown explicit providers and unresolved bare symbols produce a
  `ProviderError`, not a silent empty result.
- Group rows follow the provider-registry rule: a group row is listable but not
  loadable; selecting the group loads its `default` member, otherwise its first
  member. Expansion applies after the provider index is available. An explicit
  `PROVIDER:GROUP` route before that provider is indexed is literal; pickers
  should commit the member ticker or ensure the index is ready first.

## 1.4 Non-goals

This abstraction is bars-only. It does not define:

- real-time quotes or watchlists;
- trade/tick streams;
- order, position, or execution feeds;
- chart-side tick-to-candle aggregation;
- a persistent market-data cache;
- provider-side UI.

Those are separate layers. In particular, quotes must not be forced through
`subscribeBars`; the chart consumes complete OHLCV bars.

---

# Phase 2 — Data-feed layer

## 2.1 API

The chart owns a feed by default, so a host can register providers without
constructing or passing a feed:

```ts
const chart = new AtlasChart(host, {
  symbol: "BINANCE:BTCUSDT",
  timeframe: "1h",
});

chart.data.registerProvider("binance", new BinanceProvider());
await chart.whenReady();
```

`chart.data` is the provider-registry control surface:

```ts
chart.data.registerProvider(name, provider);
chart.data.unregisterProvider(name);
chart.data.providers();
chart.data.symbols();
chart.data.resolve(symbol);
chart.data.ready();
```

If no feed is supplied, the chart creates an internal `MarketDataFeed` and parks
the initial load until a provider resolves the symbol. A supplied `feed` always
overrides the internal feed. If it is another `MarketDataFeed`, `chart.data`
still exposes registration; if it is a plain custom `ChartFeed`, provider
registration is rejected and the custom feed remains authoritative.

The explicit feed form remains available:

```ts
const feed = new MarketDataFeed();
feed.registerProvider("binance", new BinanceProvider());
const chart = new AtlasChart(host, {
  feed,
  symbol: "BINANCE:BTCUSDT",
  timeframe: "1h",
});
```

`MarketDataFeed` implements `ChartFeed` and adds:

```ts
registerProvider(name: string, provider: MarketDataProvider): this;
unregisterProvider(name: string): boolean;
hasProvider(name: string): boolean;
getProvider(name: string): MarketDataProvider | undefined;
providers(): ProviderSummary[];
symbols(provider?: string): Promise<readonly SymbolDescriptor[]>;
symbolsNow(provider?: string): readonly SymbolDescriptor[];
searchSymbols(query: string, options?: SymbolSearchOptions): Promise<SymbolSearchPage>;
searchSymbolsNow(query: string, options?: SymbolSearchOptions): SymbolSearchPage;
resolve(symbol: string, options?: { defaultProvider?: string }): Promise<ResolvedSymbol | null>;
resolveNow(symbol: string, options?: { defaultProvider?: string }): ResolvedSymbol | null;
canonicalSymbol(symbol: string): string | null;
displayPrefix(symbol: string): string | null;
ready(): Promise<void>;
onProvidersChanged(listener: () => void): () => void;
destroy(): void;
```

The standard `ChartFeed` methods are:

```ts
resolveSymbol(symbol, signal?): Promise<ResolvedSymbolInfo>;
loadBars(request): Promise<BarPage>;
subscribeBars(subscription): () => void;
cancelBars(requestId): void;
timeframeConfig; // union of registered providers
timeframeConfigForSymbol(symbol);
```

## 2.2 Registration and indexing

- `registerProvider` is synchronous and returns the feed for chaining.
- It records registration order. Re-registering the same normalized name replaces
  the provider while preserving its position.
- Symbol enumeration is **eager**: registering a provider starts one
  `listSymbols()` pass and the feed keeps that complete index for local
  routing/search. `symbols()` and `ready()` await the in-flight index.
  Explicit `PROVIDER:TICKER` routing still works while the index is loading.
- A provider without `listSymbols`, or one whose enumeration fails, is still
  reachable by explicit prefix. A sole such provider may be used leniently for a
  bare primary load.
- `MarketDataFeed` parks an unresolved history request by default until a
  provider registers. Set `parkUnresolved: false` for fail-fast behavior.
- The feed exposes provider index errors through `providers()`; it does not
  crash the chart if one venue is down.

The full index is deliberate: Binance's `exchangeInfo` response is fetched once,
stored by the feed, and searched locally by the shell/autocomplete. Bare-symbol
resolution checks indexes in registration order and stops at the first match, so
a huge lower-priority venue does not delay a provider whose index already
resolved the symbol.

Each provider index also owns a pre-normalized symbol search index. Queries use
trigram postings for three-character-or-longer tokens, then apply exact ticker,
prefix, name, keyword, and venue scoring to the candidates. One- and
two-character queries fall back to the pre-normalized records. The raw catalog
is not re-normalized on every keystroke.

```ts
const page = await feed.searchSymbols("reliance", {
  types: ["equity", "future"],
  limit: 50,
});
// page.total is the full match count before the limit
```

`searchSymbolsNow()` is the synchronous form for hosts that already awaited
the provider indexes. Search results default to the feed's deterministic type
order: stocks (equity), ETFs, crypto, indices, futures, forex, commodities.
A host can override that with `typePriority`, restrict with `types`, scope with
`provider`, and bound the returned rows with `limit`.

## 2.3 History pipeline

```text
ChartFeed.loadBars(request)
  → resolve symbol (request.provider is a default, not a prefix override)
  → provider.getBars(ticker, timeframe, {
        from: request.from,
        to: request.to,
        limit: request.countBack,
        session: request.session,
        adjustments: request.adjustments,
        fields: request.fields,
        signal: request.signal,
      })
  → normalizeBars()
  → BarPage { bars, requestId, metadata.noData? }
```

Invariants:

- `from` is inclusive, `to` is exclusive, timestamps are UTC ms.
- `countBack` is delivered to the provider as `limit`.
- The feed normalizes sorting, dedupes by open time, repairs OHLC envelopes, and
  coerces volume to a finite non-negative number.
- The feed never caches or mutates the canonical chart bar array.
- An empty result for a bounded request sets `metadata.noData = true`.
- Abort signals propagate to the provider. `cancelBars(requestId)` aborts only
  an unambiguous feed-owned (signal-less) request. Callers that provide a signal
  own cancellation, and numeric IDs must be unique per feed when signal-less
  requests share one. This prevents a shared feed from aborting another chart's
  colliding ID.
- Cancellation is honored during symbol-index resolution and before the provider
  call.
- Unresolved symbols raise `ProviderError` with code `unknown-symbol`.

## 2.4 Live pipeline

```text
ChartFeed.subscribeBars({ symbol, timeframe, onBar })
  → resolve the current route
  → provider.subscribe(ticker, timeframe, emit, { session })
  → normalize each bar
  → subscription.onBar(bar)
```

If the provider has no `subscribe`, the feed polls `getBars({ limit: 2 })` on a
configurable interval (default 3000 ms), emits the returned bars, and stops on
unsubscribe. This is the same progressive degradation as the reference provider model.

- Live callbacks are complete bars, never field patches.
- The newest bar may be forming; chart merge rules decide replace vs append.
- Repeated identical `{ t,o,h,l,c,v }` payloads are suppressed per subscription,
  so polling does not force a chart/study evaluation when nothing changed.
- An unsubscribe releases the provider subscription, polling timer, and any
  in-flight poll.
- A provider live-stream failure may fall back to polling inside the feed. An
  explicit `ProviderError("unsupported")` from `subscribe` propagates instead of
  being mistaken for a working stream.
- `destroy()` and `unregisterProvider()` stop feed-owned live subscriptions and
  polling for that provider.
- There is no automatic `onResetCacheNeeded` from providers in this phase; the
  chart's existing reset seam remains available for hosts that need it.

## 2.5 Timeframe capabilities

`timeframeConfig` exposes the union of registered providers' capabilities for
global pickers. `timeframeConfigForSymbol` uses the resolved provider. Before a
bare symbol is indexed it returns the **intersection** of registered provider
timeframes when more than one provider is present; this avoids advertising
crypto intervals for an unresolved equity symbol. A configured
`defaultProvider` narrows the fallback immediately.

- If any unresolved provider omits `supportedTimeframes`, the feed cannot know
  its interval set and falls back to `1D` rather than advertising another
  provider's richer list.
- `registerProvider` after chart construction does not mutate the chart's cached
  config; the host calls `chart.refreshTimeframeConfig()` and reloads.
- Providers announce native timeframes. Aggregation is a provider implementation
  detail and must be reflected in `supportedTimeframes`.

## 2.6 Lifecycle and errors

- `destroy()` aborts in-flight requests, stops feed-owned polling, and closes
  tracked provider live subscriptions.
- Re-registering a provider name stops that provider's old live subscriptions
  before the replacement is installed.
- Provider index failures are non-fatal and retryable: the failed promise is
  discarded, and the next `symbols()`/`ready()`/bare resolution attempts a fresh
  enumeration. A successful retry clears the previous diagnostic.
- History/provider failures surface as `ProviderError` and reach the chart's
  normal error path.
- `providers()` reports name, display name, capabilities, timeframe list, index
  state, symbol count, and any index error.
- No global singleton is required. A host may share one `MarketDataFeed` across
  multiple charts; provider registration remains centralized in that feed.
- The feed does not learn a global "current" provider from whichever chart loaded
  last. Bare routing is registration order plus `defaultProvider`; per-request
  `provider` hints are request-local.

## 2.7 Feed conformance tests

- register, replace, unregister, and registration order;
- explicit provider routing without an index;
- bare-symbol routing after an index;
- listing-prefix routing;
- ambiguous bare symbol → first registered provider wins;
- symbol enumeration aggregation with provider annotation;
- eager index behavior, retry after index failure, and malformed descriptors;
- colliding chart-local request IDs in one shared feed;
- `countBack → limit`, range forwarding, request ID, `noData`;
- normalization of unsorted/duplicate/malformed bars and non-array payloads;
- abort on host signal, `cancelBars`, and cancellation during index resolution;
- provider `subscribe` mapping, deduplication, destroy/unregister/replacement cleanup,
  and unsupported-stream propagation;
- feed polling fallback when `subscribe` is absent;
- timeframe union, per-symbol narrowing, and pre-index intersection;
- unresolved symbol error.

## 2.8 Chart metadata boundary

`MarketDataFeed.resolveSymbol()` returns normalized metadata (name, exchange,
currency, type, timezone, session, price format, data status). The core provider
and feed layers are complete. Wiring that result into every `AtlasChart` metadata
consumer — scripts, study context, status line, and time-axis session — is a
separate chart-integration task. Until that task lands, hosts that display a
non-synthetic venue should supply symbol metadata through the host shell and
must not assume the demo's synthetic `SYMBOL_INFO` table is Venue truth.

---

# Phase 3 — Provider layer

## 3.1 Contract

```ts
interface MarketDataProvider {
  getBars(ticker, timeframe, range): Promise<readonly Bar[]>;

  listSymbols?(): Promise<readonly SymbolDescriptor[]>;
  getSymbolInfo?(ticker, signal?): Promise<ProviderSymbolInfo | undefined>;
  subscribe?(ticker, timeframe, onBar, options?): () => void;
  info?(): ProviderInfo;
  getCalendar?(ticker, range): Promise<readonly [number, number][]>;
  configure?(config: unknown): void;
  capabilitiesFor?(ticker): ProviderCapabilities;
  resolveSymbolIcon?(symbol): string | undefined;
}
```

Only `getBars` is required. Everything else is progressive.

## 3.2 Bar rules

Every bar returned by history or live delivery:

- uses `{ t, o, h, l, c, v }` where `t` is the bar **open** time in UTC ms;
- is sorted ascending by `t` and de-duplicated;
- has a finite, non-negative volume (use `0` when the venue omits volume);
- respects OHLC invariants (`h >= max(o,c)`, `l <= min(o,c)`);
- may treat the newest bar as forming;
- rolls to a new bar by emitting a larger open time, with no separate close event.

The provider returns request windows as-is, including overlaps. The feed and
chart own deduplication/caching policy.

## 3.3 Provider rules

- Read ticker and timeframe from arguments; never stash "current symbol" state.
- Do not touch the chart, renderer, studies, or DOM.
- Do not own the canonical bar array.
- Do not infer chart behavior from a provider-specific transport.
- Respect the abort signal where the transport supports it.
- Return provider-neutral symbols; venue-specific fields go in `ProviderSymbolInfo`.
- Omit `listSymbols` to require explicit provider prefixes.
- Omit `subscribe` if the feed should poll.
- Omit `getCalendar` for continuous markets such as crypto.

## 3.4 Capabilities and metadata

`info()` reports:

```ts
{
  name,
  displayName?,
  requiresApiKey?,
  supportedTimeframes?,
  defaultTimeframe?,
  timeframeConfig?,
  dataStatus?,
  capabilities: { enumerate, stream, symbolInfo }
}
```

If `info()` is absent, the registry synthesizes capabilities from the methods
present.

`getSymbolInfo()` supplies optional fields used by the feed to build
`ResolvedSymbolInfo`: description/name, exchange, currency, base currency,
timezone, session, price scale, minimum tick, data status, and empty-bar hints.

## 3.5 Error model

`ProviderError` codes:

| Code | Meaning |
| --- | --- |
| `unsupported` | Timeframe or operation is not supported. |
| `network` | Transport failure before an HTTP response. |
| `http` | Non-success HTTP response. |
| `rate-limit` | Provider rate limit (HTTP 429/418). |
| `parse` | Malformed response. |
| `aborted` | Host cancellation. |
| `unknown-provider` | Explicit provider is not registered. |
| `unknown-symbol` | No provider serves the symbol. |

Providers may throw their own errors; the feed must preserve enough context for
the chart error surface.

## 3.6 Provider conformance tests

- required-method-only provider;
- listSymbols and symbol metadata;
- subscribe mapping and unsubscribe;
- provider error propagation;
- abort behavior;
- optional calendar/icon/config methods;
- no chart or DOM imports in the contract.

---

# Phase 4 — Binance implementation

## 4.1 API verification

Verified against the live public API on 2026-10-27:

| Check | Result |
| --- | --- |
| `GET https://api.binance.com/api/v3/exchangeInfo?symbol=BTCUSDT` | 200, public, no key |
| `GET /api/v3/klines?symbol=BTCUSDT&interval=1h&limit=3` | 200, OHLCV rows |
| `GET /api/v3/ticker/24hr?symbol=BTCUSDT` | 200, quote/snapshot data |
| `wss://stream.binance.com:443/ws/btcusdt@kline_1m` | connected, received `kline` event |
| `1s`, `1m`, `3d`, `1w`, `1M` intervals | accepted |
| `45m` | rejected by Binance as invalid |
| kline `limit` maximum | 1000 |

Public market data requires no API key. The REST weight limit is 6000 requests
per minute; kline requests are weight 2. Binance can geo-restrict endpoints, so
the provider exposes configurable REST and WebSocket base URLs.

## 4.2 Scope

The sample provider serves **Binance Spot**:

- public REST klines and `exchangeInfo`;
- native kline WebSocket;
- symbol listing and price metadata;
- pagination past the 1000-row cap;
- polling fallback when WebSocket is unavailable or silent.

Perpetual futures (`.P`) are deliberately out of scope for this sample. The
`ticker` suffix is preserved by the feed, so a future implementation can add the
futures endpoints without changing the contract.

## 4.3 Timeframes

| Atlas | Binance |
| --- | --- |
| `1s` | `1s` |
| `1m` | `1m` |
| `3m` | `3m` |
| `5m` | `5m` |
| `15m` | `15m` |
| `30m` | `30m` |
| `1h` | `1h` |
| `2h` | `2h` |
| `4h` | `4h` |
| `6h` | `6h` |
| `8h` | `8h` |
| `12h` | `12h` |
| `1D` | `1d` |
| `3D` | `3d` |
| `1W` | `1w` |
| `1M` | `1M` |

No aggregation in the sample. An unsupported timeframe raises
`ProviderError("unsupported")`.

## 4.4 History behavior

- `from` inclusive, `to` exclusive (translated to Binance `endTime = to - 1`).
- `limit` defaults to 1000 and is capped at 1000 per request.
- Requests above 1000 are assembled by backward pagination when no `from` is
  supplied, or forward pagination when `from` is supplied.
- The newest bar is returned as the forming candle.
- REST errors map to `ProviderError`; 429/418 map to `rate-limit`.
- `listSymbols` uses `exchangeInfo`, filters `TRADING` spot symbols, and maps
  base/quote assets, tick size, price scale, and UTC timezone.
- `getSymbolInfo` uses the cached index when present, otherwise a single-symbol
  `exchangeInfo` request.
- `resolveSymbolIcon` maps the descriptor's base asset to the CORS-clean Ledger
  crypto icon CDN; the shell falls back to initials when an asset has no icon.
- Symbol enumeration is cached; failed enumeration is retryable.

## 4.5 Live behavior

- Native interval: `wss://stream.binance.com:9443/ws/<symbol>@kline_<interval>`.
- Every `kline` event maps to a complete Atlas bar.
- Reconnect after unexpected close with exponential backoff, capped by
  `maxReconnectDelayMs`.
- After `maxReconnectAttempts` consecutive failures, fall back to polling
  `getBars({ limit: 2 })`.
- If the socket opens but delivers no data within 15 s, fall back to polling.
- If WebSocket is unavailable, poll from the start.
- Unsubscribe closes the socket and clears reconnects, stalls, and polls.

## 4.6 Tests

- timeframe mapping and unsupported timeframe;
- REST URL construction for `from`, `to`, `limit`;
- kline row parsing and normalization;
- pagination over 1000 rows, forward and backward;
- HTTP and rate-limit errors;
- abort;
- exchangeInfo filtering and metadata;
- symbol info cache;
- WebSocket message → bar;
- unsupported live timeframe raises `unsupported`;
- unsubscribe closes the socket;
- reconnect/backoff and eventual fallback to polling;
- feed-level Binance registration and explicit routing without enumeration.

---

# Acceptance and review gate

Implementation is accepted only when:

1. The abstraction document and public types agree.
2. A mock provider passes the full feed conformance matrix.
3. `MarketDataFeed` implements the existing `ChartFeed` without changes to
   `AtlasChart`'s bar contract.
4. `BinanceProvider` passes deterministic mocked REST/WebSocket tests; no live
   network is required in CI.
5. `pnpm --filter @terminal/charts typecheck` and the full chart test suite pass.
6. A fresh-context reviewer checks the design, API, routing, edge cases, and
   test evidence before sign-off.
