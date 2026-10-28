# Native chart provider

Local-first Vela data provider. It talks to Upstox V3 directly from the browser
for historical/intraday candles and ticks; no Worker, ChartDO, scanner or
Durable Object is on the chart data path.

## Files

- `provider.ts` — Vela `DataProvider`: symbols, bars, subscribe, token/config.
- `catalog-source.ts` — `/api/symbols` loader + app-catalog mapping to Upstox keys.
- `candle-engine.ts` — merge + live forming-bar stream.
- `timeframe.ts` — timeframe plans, bucketing, aggregation.
- `catalog-cache.ts` — persistent IndexedDB catalog cache.
- `token.ts` — temporary local token source.
- `upstox/adapter.ts` — Upstox V3 REST + tick adapter.
- `upstox/upstox-ws-feed.ts` — Upstox V3 market-data WebSocket.
- `upstox/feed-decoder.ts`, `upstox/proto-reader.ts` — LTPC protobuf decoder.
- `alias-provider.ts` — explicit `upstox:SYMBOL` compatibility alias.
- `__tests__/` — 35 unit tests, no network.

## Temporary token

For local testing, set the access token and reload:

```js
localStorage.setItem("terminal:upstox:access-token", "<access-token>");
```

The token is read when the provider is constructed. Historical/intraday REST
works without it in the current setup; the WebSocket tick stream needs it.
Replace `token.ts` with the Worker token hand-off when that flow is designed.

## Symbol catalog

The symbol universe is the terminal's own `/api/symbols` catalog, not the
Upstox instrument master.

For each catalog row:

- `providers.upstox` is used when present.
- Otherwise an Indian equity key is derived from the ISIN:
  `NSE_EQ|<ISIN>` or `BSE_EQ|<ISIN>`.
- Curated index keys are used as a bootstrap fallback for NIFTY, BANKNIFTY,
  SENSEX, FINNIFTY, MIDCPNIFTY, CNXIT and BANKEX.
- Symbols with no Upstox key (for example US equities) are omitted from the
  Upstox provider.

The symbol sync (`harvestAllSymbols`) now writes `providers.upstox` into the
authenticated client catalog as well, so the explicit mapping wins after the
next sync. The client derivation makes the current catalog usable immediately.

The resolved app-catalog subset is cached in IndexedDB:

- store: `symbols`
- key: `native-upstox-catalog-v2`
- TTL: 24 hours

First load fetches `/api/symbols` and writes the mapped universe. Later loads
use the cache immediately; if the catalog request fails and the cache is stale,
the stale cache is used.

The provider is one Vela instance for NSE/BSE/MCX. Vela drops the listing prefix
before `getBars`, so the native ticker map is unique. When the same ticker exists
on multiple exchanges, NSE wins and the duplicate is omitted rather than silently
loading the wrong exchange. The catalog currently contains BSE-only listings and
BSE indices; a BSE twin of an NSE-only stock is not invented.

## Timeframes

`1m, 2m, 3m, 5m, 10m, 15m, 30m, 45m, 1h, 2h, 3h, 4h, 5h, 1D, 1W, 2W, 1M, 3M`.

- `< 1D`: historical intraday + today's intraday + ticks/live intraday snapshots.
- `1D`: historical daily + today's daily + ticks/live daily snapshots.
- `> 1D`: historical daily + today's daily, aggregated to the target
  week/month. The current period updates when today's daily bar updates. No
  broker weekly/monthly endpoint is used.

Weekly/monthly are derived locally. `2W` groups ISO weeks with a fixed Monday
epoch; `3M` groups calendar quarters. Intraday aggregation is anchored to the
session open (09:15 IST for NSE/BSE, 09:00 IST for MCX), not UTC midnight.

## Live behaviour

- With a token, the provider opens one Upstox `ltpc` WebSocket for active
  symbols and applies ticks to the forming bar.
- Every 15 seconds it also refreshes the current source bar via the intraday
  endpoint. This reconciles OHLC/volume and keeps the chart alive if the
  WebSocket is unavailable.
- Without a token, the provider is poll-only; historical/intraday bars still
  work.
- Closed source bars are immutable in the live stream. A later `getBars` or
  reload can correct history.

## Vela registration

`config.ts` registers one `native` provider and uses `NSE:RELIANCE`. It also
registers a lightweight `upstox:` alias so persisted `upstox:RELIANCE`
workspaces keep working. The alias has no symbol index; it delegates to native,
so the catalog is not duplicated.

The old direct provider is still in the codebase. To replace the alias with the
real direct provider for comparison:

```js
localStorage.setItem("terminal:chart:legacy-upstox", "1");
```

Reload afterwards. Explicit `upstox:RELIANCE` then resolves to the direct
provider; `NSE:RELIANCE` stays native.
