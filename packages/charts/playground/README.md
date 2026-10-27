# Atlas workspace playground

A workspace-first playground for `@terminal/charts/workspace`. It demonstrates
the product surface owned by the workspace package rather than the older
chart-reference shell:

- shared workspace header;
- 2x2 grid and four mounted chart cells;
- registered right dock panel;
- registered widget action;
- central keymap and shortcuts panel;
- package-owned workspace picker;
- workspace replay controls;
- host-owned theme toggle;
- workspace persistence.

Host-owned controls live in the playground shell. Theme is never written into
the workspace document; replay is transient.

## Live data by default

A normal load uses one shared `MarketDataFeed` with Binance and Upstox
providers. Binance Spot data requires no API key. Upstox public candles work
without a token; for authenticated usage, set the optional token expected by
the existing demo:

```js
localStorage.setItem("meridian:upstox:token", "<token>");
```

The default 2x2 workspace uses:

- `BTCUSDT`
- `ETHUSDT`
- `BNBUSDT`
- `SOLUSDT`

on the `1h` timeframe with candle charts. There is intentionally no symbol
search control in this playground.

The shell status shows `LIVE · Binance/Upstox` in normal mode. Live failures are
reported in the workspace/error status; the playground does not silently fall
back to simulated data.

## Static / deterministic mode

Add `?static` (or run under a WebDriver such as Playwright) to use `MockFeed`.
The shell status shows `SIM · MockFeed`, and the workspace uses the same default
symbols and layout.

```bash
pnpm --filter @terminal/charts playground:serve
# live:      http://localhost:8126/
# deterministic: http://localhost:8126/?static
```

## Build

```bash
pnpm --filter @terminal/charts playground:build
```

The build writes a self-contained static page to
`packages/charts/playground/dist/index.html`.

## Verify

```bash
pnpm --filter @terminal/charts playground:verify
```

Verification loads the built page with `?static`, launches Chromium through
`playwright-core`, mounts the workspace, checks the header/cells/docks/action/
picker/shortcuts/theme/replay behavior, confirms theme and replay stay out of
`getState()`, verifies the `sim` feed mode and default symbols, audits the token
layer for raw colors and `--atlas-*` overrides, checks dark/light palette parity
across workspace chrome, overlays, cells, and chart themes, asserts 2px radii and
1440/1024 fit, and writes dark/light screenshots to `playground/screenshots/`.
