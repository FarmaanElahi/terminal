# Terminal

Chrome sidepanel trading workspace — watchlist, screener, alerts, mini-charts. Offline-first storage via File System Access API. Live market data via [trading-ws-proxy](https://github.com/devfarmaan/trading-ws-proxy).

## Layout

```
apps/
  extension/      Chrome MV3 extension (crxjs + Vite + React 19 + Tailwind 4 + shadcn)

packages/
  shared/         Pure TypeScript: formula engine, OHLCV ring buffer, screener, domain types
  charts/         Atlas chart engine: headless core, Canvas renderer, reference shell
```

## Documentation

- [Documentation index](docs/README.md)
- [Scale feature specification](docs/features/scale/README.md)

## Develop

```bash
pnpm install
pnpm test               # run all workspace test suites
pnpm --filter @terminal/extension dev
pnpm --filter @terminal/charts check   # chart engine typecheck, unit tests, demo build + browser verify
```

Then load `apps/extension/dist` as an unpacked extension in Chrome.

## Data source

The extension connects to a reference platform WebSocket proxy:

- Production (default): `wss://tv-realtime.devfarmaan.workers.dev/ws`
- Local dev: `ws://localhost:8787/ws` (override in Settings)

See [the build plan](/Users/farmaan/.claude/plans/building-a-chrome-extenion-mellow-scroll.md) for full architecture.
