# @terminal/charts-demo

Meridian chart reference demo and visual harness — one demo package for the
Atlas chart engine and the separate PineTS addon.

```bash
pnpm --filter @terminal/charts-demo demo:build
pnpm --filter @terminal/charts-demo serve
# open http://localhost:8125/atlas-chart.html (legacy reference page)
# open http://localhost:8125/atlas-workspace.html (package workspace page)
```

## Package workspace page

`atlas-workspace.html` is the migration target for
`@terminal/charts/workspace`. It mounts the package-owned workspace header,
grid, cells, docks, keymap, replay, indicators, theme propagation, and
workspace persistence through the public package API. `ui/legacy-workspace.js`
is retained only for the older `atlas-chart.html` reference page and its
baselines; new workspace behavior should not be added there.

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

## Symbol search

Typing any printable letter or number while focus is outside a form field,
editable region, or open dialog opens the symbol palette and seeds it with that
character. This is deliberately automatic: the first character is consumed by
search instead of selecting a single-letter drawing/chart shortcut (`V`, `T`,
`H`, `F`, …). Modifier chords (`Cmd`/`Ctrl`/`Alt`), Escape, arrows, Enter, Tab,
and typing inside existing forms or dialogs keep their normal behavior. A
top-bar search icon is intentionally not wired yet; call
`openSymbolSearch(seed?)` in `ui/ui.js` (also exposed as
`window.__openSymbolSearch`) when that control lands.

The normal reference page uses one shared `MarketDataFeed` with the Binance
Spot provider. The palette hydrates from the feed's complete Binance symbol
index and searches locally, so every Binance Spot symbol is available without a
per-symbol request. Selection applies through the active workspace cell's
`chart.setSymbol("BINANCE:TICKER")` path, which loads real Binance klines and
live kline updates. Provider-resolved crypto logos render in the result avatars
with initials as the fallback; only visible rows request icons. Playwright/`?static` keep the deterministic MockFeed and a
curated catalog so screenshots stay stable; those catalog examples carry no
prices and are not used by the normal provider-backed page.

## Checks

```bash
pnpm --filter @terminal/charts-demo typecheck
pnpm --filter @terminal/charts-demo test
pnpm --filter @terminal/charts-demo demo:check
pnpm --filter @terminal/charts-demo test:visual:smoke
pnpm --filter @terminal/charts-demo test:visual:wiring
```

The demo is intentionally outside `packages/charts`; it depends on
`@terminal/charts`, `@terminal/charts-pinets`, and `@terminal/alerts-core`.
Only this package bundles the AGPL PineTS addon.
