# @terminal/charts-demo

Meridian chart reference demo and visual harness — one demo package for the
Atlas chart engine and the separate PineTS addon.

```bash
pnpm --filter @terminal/charts-demo demo:build
pnpm --filter @terminal/charts-demo serve
# open http://localhost:8125/atlas-chart.html
```

## Pine scripts

Open **Indicators → Register Pine script…**, paste Pine source, and choose
**Register & add**. The demo keeps source in its own local source library;
the chart/workspace persists only the script reference, inputs, and explicit
props. The demo registers `PineWorkerEngine`, not the in-process engine.
Strategy fills render as entry/exit markers on the price pane with PnL labels.

## Streaming demo feed

The reference page wraps `MockFeed` with `DemoFeed`, which keeps live state per
symbol/timeframe: it updates each forming bar every 1.5 seconds and appends a
new bar every fourth tick. Secondary `request.security` symbols advance from
the same synthetic feed. Pine and native studies therefore run against a
continuously changing host feed. Add `?static` to the URL, or run Playwright, to
keep the deterministic `MockFeed` used by the visual baselines.

## Checks

```bash
pnpm --filter @terminal/charts-demo typecheck
pnpm --filter @terminal/charts-demo test
pnpm --filter @terminal/charts-demo demo:check
pnpm --filter @terminal/charts-demo test:visual:smoke
```

The demo is intentionally outside `packages/charts`; it depends on
`@terminal/charts`, `@terminal/charts-pinets`, and `@terminal/alerts-core`.
Only this package bundles the AGPL PineTS addon.
