# T14G — Indicator data feed seams

**Status:** primary/secondary bars and order-flow footprints implemented in the
Pine addon; secondary bars refresh their tail when the primary stream advances.
Fundamentals/financials interface defined, upstream PineTS support still
pending.

## 1. Ownership

The chart/feed owns all market data. An indicator never opens a network
connection. The engine receives:

- the primary series from the chart;
- secondary series through `fetchSeries`;
- optional order-flow footprints through a host `FootprintSource`;


This mirrors reference model's `IProvider`/`IFootprintProvider` split: bars are not order
flow, and order flow is not derived by the renderer.

## 2. Implemented

### Secondary bars

`ScriptingEngineHost` supplies `fetchSeries(symbol, timeframe, range)` from the
chart feed. `PineEngine` maps it onto PineTS's virtual `getMarketData`, so
`request.security` stays inside the host data boundary. `ScriptDataBroker`
deduplicates and caches full snapshots, but never serves a cached response for a
tail request (`from` present): it re-fetches and slices the tail. PineTS then
calls the secondary context's `updateTail` on a primary stream tick. This is the
same cache-tail-refresh model as reference model: secondary series are refreshed from the
host feed, not independently subscribed. Reference model-style `closeTime` is attached to
every kline so HTF/same-timeframe index lookup remains valid on appended bars.

### Footprints

`packages/charts-pinets/src/footprints.ts` defines:

```ts
type FootprintSource = (
  symbol: string,
  timeframe: string,
  range: { from?: number; to?: number; limit?: number },
) => Promise<FootprintBar[]>;
```

`PineEngineOptions.footprints` installs `getFootprintData` on the PineTS
provider. Without a source, `request.footprint()` correctly returns `na`.
The `PineFootprints` test verifies the source is called.

### Financial requests

PineTS implements only `security`, `security_lower_tf`, and `footprint` with
data behind them. `request.financial` and related request families currently
return `na`/warnings and expose no provider hook. There is no Atlas data-feed
seam that can inject them. Corporate dividends/splits/earnings markers are a
separate chart-event feature, not an indicator data request.

## 3. Required provider contract

A host feed should be able to provide:

- `getMarketData(symbol, timeframe, range)` — ascending bars, timeframe-separate.
- `getSymbolInfo(symbol)` — ticker, description, exchange, currency, type,
  session, timezone, tick size.
- optional `getFootprintData(symbol, timeframe, range)` — per-bar levels with
  buy/sell volume.
- optional chart-level corporate-event marks (separate from indicator data).

The script never sees an HTTP client or provider secret.

## 4. Pending

- Financial request families are parked. There is no PineTS provider hook to
  wire; this needs an upstream implementation.
- Independent secondary-series subscriptions (current refresh is triggered by
  primary ticks; the host may keep secondary snapshots current).
- Source authorization/entitlement and provider capability negotiation.
- Secondary-series alignment/session policy (owned by the host/broker).
