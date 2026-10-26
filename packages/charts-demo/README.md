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

The palette ranks ticker, name, venue, and keyword matches, renders only the
categories present in the catalog, and applies a selection through the active
workspace cell's `chart.setSymbol(...)` path. `ui/symbol-catalog.js` is
DOM-free; `symbolItemsFromDescriptors()` maps provider/feed symbol descriptors
into the same index for a future live catalog. Curated crypto/ETF rows are
catalog examples only; their bars still come from the synthetic demo feed and
the catalog carries no prices.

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
