# Terminal

Chrome sidepanel trading workspace — watchlist, screener, alerts, mini-charts. Offline-first storage via File System Access API. Live market data via [trading-ws-proxy](https://github.com/devfarmaan/trading-ws-proxy).

## Layout

```
apps/
  extension/      Chrome MV3 extension (crxjs + Vite + React 19 + Tailwind 4 + shadcn)

packages/
  shared/         Pure TypeScript: formula engine, OHLCV ring buffer, screener, domain types
```

## Develop

```bash
pnpm install
pnpm test               # run the shared formula-engine vitest suite
pnpm --filter @terminal/extension dev
```

Then load `apps/extension/dist` as an unpacked extension in Chrome.

## Data source

The extension connects to a TradingView WebSocket proxy:

- Production (default): `wss://tv-realtime.devfarmaan.workers.dev/ws`
- Local dev: `ws://localhost:8787/ws` (override in Settings)

See [the build plan](/Users/farmaan/.claude/plans/building-a-chrome-extenion-mellow-scroll.md) for full architecture.
