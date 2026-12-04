# Terminal

A self-hosted market terminal for Indian equities, built as a pnpm monorepo.

The product is a fullstack web platform — React 19 in the browser, Hono on Cloudflare Workers — that runs standalone in a browser tab or inside a Chrome MV3 sidepanel extension. A separate TradingView proxy Worker supplies historical bars, live quotes, and an MCP endpoint. A shared TypeScript package holds the formula engine, OHLCV primitives, indicators, and screener logic used across the stack.

## Contents

- [What it is](#what-it-is)
- [Capabilities](#capabilities)
- [Architecture](#architecture)
- [Repository layout](#repository-layout)
- [Tech stack](#tech-stack)
- [Prerequisites](#prerequisites)
- [Getting started](#getting-started)
- [Commands](#commands)
- [Workspace reference](#workspace-reference)
- [API surface](#api-surface)
- [Cloudflare resources](#cloudflare-resources)
- [Configuration](#configuration)
- [Testing](#testing)
- [Deployment](#deployment)
- [Troubleshooting](#troubleshooting)
- [Documentation](#documentation)
- [Conventions](#conventions)
- [License](#license)

## What it is

Terminal is a trading workspace, not a broker. It reads market data, computes indicators and screens, and helps you track trades. Orders are placed through your own Zerodha Kite account; the terminal never holds funds or positions.

The system has three runtime pieces:

1. **`terminal-web`** — the platform. Serves the React SPA, the Hono API, the scanner Durable Object, authentication, persistence, and scheduled routines.
2. **`tv-realtime`** — a Cloudflare Worker that multiplexes many clients onto one upstream TradingView WebSocket. Exposes WebSocket, HTTP, and MCP surfaces.
3. **`Terminal` extension** — a Chrome MV3 sidepanel shell that embeds `terminal-web` in an iframe and synchronizes the selected symbol with TradingView and Kite tabs.

All three are versioned together so the contracts between them stay aligned.

## Capabilities

| Area | What it does | Status |
| --- | --- | --- |
| Workspace | Drag-and-drop dashboard, tabs, floating panels, resizable panes, persisted per-user layouts | Implemented |
| Watchlist / Screener | Server-side vectorized scanner over ~3,500 NSE/BSE symbols, live WebSocket updates, formula columns | Implemented |
| Charts | Vela workspace, Upstox V3 candles and ticks, 14 timeframes, named workspaces, Pine editor, screener side panel | Implemented |
| Trading journal | Executions, trades, analytics, capital ledger, annotations, Zerodha EOD sync | Implemented |
| Kite | Account linking, positions, holdings, orders, order placement | Implemented |
| Earnings calendar | Exchange-filed board-meeting dates, R2-backed cache | Implemented |
| Auth | Passkey-only, invite-only registration, admin dashboard, KV session cache | Implemented |
| Alerts | Formula-based evaluator, `AlertsDO`, web push notifications | Present, not mounted |
| Extension | Sidepanel iframe host, environment switcher, symbol sync, indicator injection | Implemented |
| TV proxy | TradingView WebSocket multiplexer, HTTP API, MCP server | Implemented, separate deploy |
| Legacy extension | Monolithic MV3 extension retained during migration | Legacy |

## Architecture

```
                       ┌──────────────────────────────────────────────┐
                       │ Chrome MV3 sidepanel — apps/extension        │
                       │ env switcher · reload · open tab · settings  │
                       │                                              │
                       │  <iframe src="terminal-web">                 │
                       └───────────────────┬──────────────────────────┘
                                           │ postMessage
                                           ▼
┌──────────────────────────────────────────────────────────────────────┐
│ terminal-web — apps/web (Cloudflare Worker + SPA)                    │
│                                                                      │
│  Hono API ── auth · symbols · screener · kite · journal · earnings   │
│  React SPA ─ dashboard widgets · /charts (Vela + Pine editor)        │
│                                                                      │
│  ScannerDO (market:india)   matrix · live ticks · vector scans       │
│  AlertsDO (user:<id>)       present, not mounted                     │
│  ChartDO (chart:<id>)       present, not mounted                     │
│                                                                      │
│  D1 · KV · R2                                                        │
└───────────┬──────────────────────────────────────┬───────────────────┘
            │ Upstox V3 REST + WebSocket           │ TradingView WebSocket
            ▼                                      ▼
     Upstox market data                  tv-realtime — apps/tv-realtime
                                         one upstream socket
                                         /ws · /bars · /quote · /scan · /mcp
```

### Data paths

| Path | Transport | Notes |
| --- | --- | --- |
| Live quotes and scans | Upstox V3 WebSocket → `ScannerDO` → `/api/screener/ws` | Client never downloads raw historical bars |
| Chart candles | Upstox V3 REST and WebSocket → browser native provider | No Worker or Durable Object on the chart data path |
| Historical backfill | `tv-realtime` `/bars` and `/ws` | Used by the scanner downloader and legacy chart widgets |
| Persistence | D1, KV, R2 | D1 for relational data, KV for session cache, R2 for catalogs and matrix snapshots |
| Extension bridge | `postMessage` | Symbol changes, preference export/import, reload |

### Design constraints

The platform is built to fit Cloudflare's free tier. The important rules:

- One monolithic Durable Object per market, not one per feature. Splitting state across DOs multiplies the 128 MB billing floor.
- DO-to-DO RPC is billable. Tick ingestion and formula evaluation stay inside the same object.
- No `setInterval` inside Durable Objects. Use WebSocket hibernation and `storage.setAlarm`.
- A DO has exactly one active alarm. Schedule through a centralized timestamp queue.
- Wrangler migrations are immutable. Decommission classes with a new `deleted_classes` tag.

The full reasoning and cost model live in [AGENTS.md](AGENTS.md), [docs/PLATFORM_BUDGET.md](docs/PLATFORM_BUDGET.md), and [docs/CLOUDFLARE_QUIRKS_AND_ARCHITECTURAL_GUIDE.md](docs/CLOUDFLARE_QUIRKS_AND_ARCHITECTURAL_GUIDE.md).

## Repository layout

| Path | Package | Role |
| --- | --- | --- |
| [apps/web](apps/web) | `@terminal/web` | Fullstack platform: Hono API, React SPA, `ScannerDO`, auth, D1, KV, R2 |
| [apps/extension](apps/extension) | `@terminal/extension` | Chrome MV3 sidepanel iframe host, environment switcher, symbol sync, indicator engine |
| [apps/tv-realtime](apps/tv-realtime) | `@terminal/tv-realtime` | TradingView proxy Worker with WebSocket, HTTP, and MCP surfaces |
| [apps/extension_old](apps/extension_old) | `@terminal/extension-old` | Legacy monolithic extension, retained during migration |
| [packages/shared](packages/shared) | `@terminal/shared` | Pure TypeScript: formula engine, OHLCV buffer, indicators, screener, candle builder, alerts |
| [docs](docs) | — | Architecture, budget, scanner, Pine, and integration documents |
| [patches](patches) | — | pnpm patch for `@luxalgo/vela@0.9.0` |

`pnpm-workspace.yaml` globs `apps/*` and `packages/*`. The root `tsconfig.base.json` is the shared TypeScript baseline; each workspace extends or overrides it.

## Tech stack

| Layer | Choices |
| --- | --- |
| Runtime | Cloudflare Workers, Durable Objects (SQLite), D1, KV, R2, Cron Triggers |
| Server | Hono 4, Better Auth 1.7 (passkey, admin, bearer), Drizzle ORM 0.45, Zod 4 |
| Client | React 19.2, Vite 7, Tailwind 4, React Router 7, Zustand 5, react-dnd, react-resizable-panels, Radix UI, lucide-react |
| Charts | Vela 0.9 (patched), PineTS, CodeMirror 6, lightweight-charts 5 |
| Extension | Chrome MV3, Vite, `@opus-aether-ai/pine-transpiler` |
| Market data | Upstox V3 REST and WebSocket, TradingView WebSocket via `tv-realtime` |
| Testing | Vitest 2, `@cloudflare/vitest-pool-workers` |
| Tooling | pnpm 9.10, TypeScript 5.9, Wrangler 4, Node 20+ |

## Prerequisites

- Node.js 20 or newer
- pnpm 9.10.0 (`corepack enable` is the easiest way to pin it)
- Chrome, for loading the extension
- A Cloudflare account and `wrangler login`, only for deployment
- An Upstox read token, only for live quotes and ticks

## Getting started

### 1. Install

```bash
corepack enable
pnpm install
```

### 2. Configure the web app

```bash
cd apps/web
cp .dev.vars.example .dev.vars
```

Edit `apps/web/.dev.vars`. Generate a secret first:

```bash
openssl rand -base64 32
```

Then set at least:

```ini
BETTER_AUTH_SECRET=paste-the-generated-value-here
BETTER_AUTH_URL=http://localhost:5173
```

`BETTER_AUTH_URL` scopes passkeys and cookies to localhost; without it, local dev inherits the production auth origin from `wrangler.jsonc`. Add `AUTH_CROSS_SITE_COOKIES=true` if you open the app inside the extension iframe. Both can live in `.dev.vars` or in a local Wrangler config.

`BROKER_ENCRYPTION_SECRET` is required if you use broker accounts or the trading journal. The VAPID keys are only needed for push notifications.

Optional local files, all gitignored:

| File | Purpose |
| --- | --- |
| `apps/web/.dev.vars` | Server secrets for local `vite dev` |
| `apps/web/.env.development.local` | Vite client variables, such as `VITE_TV_REALTIME_WS` |
| `apps/web/wrangler.local.jsonc` | Local-only Wrangler config; `vite dev` uses it automatically when present |

### 3. Apply database migrations

```bash
pnpm --filter @terminal/web db:migrate:local
```

This applies the Drizzle migrations in `apps/web/src/server/db/migrations` to the local D1 database.

### 4. Run the web app

```bash
pnpm --filter @terminal/web dev
```

Open `http://localhost:5173`. On a fresh database the auth gate enters bootstrap mode: register the first passkey, which becomes the master administrator. After that, registration is invite-only unless an admin opens it from the dashboard.

### 5. Build the extension (optional)

```bash
pnpm --filter @terminal/extension build
```

Then open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select `apps/extension/dist`.

The extension defaults to production. Switch to **Local Dev** in the sidepanel header to point the iframe at `http://localhost:5173`.

### 6. Run the TradingView proxy (optional)

```bash
pnpm --filter @terminal/tv-realtime dev
```

This starts Wrangler on `http://localhost:8787`. To use it from the web app, set `TV_REALTIME_WS` in `apps/web/.dev.vars`:

```bash
TV_REALTIME_WS=ws://127.0.0.1:8787/ws
```

If you run both Workers locally, give `tv-realtime` a different port to avoid a collision:

```bash
pnpm --filter @terminal/tv-realtime dev -- --port 8788
```

Then set both `TV_REALTIME_WS` and `VITE_TV_REALTIME_WS` to `ws://127.0.0.1:8788/ws`.

## Commands

Run from the repository root.

| Command | What it does |
| --- | --- |
| `pnpm install` | Install all workspace dependencies |
| `pnpm build` | `pnpm -r build` across every workspace |
| `pnpm dev` | `pnpm -r --parallel dev` across every workspace |
| `pnpm test` | Run every workspace test suite |
| `pnpm typecheck` | `tsc` across every workspace |
| `pnpm lint` | Lint where a workspace defines it |
| `pnpm live:ticks` | Watch live ticks with `apps/web/scripts/watch-live-ticks.mjs` |
| `pnpm deploy` | Deploy `@terminal/web` |

Per-workspace shortcuts:

| Workspace | Dev | Build | Test | Deploy |
| --- | --- | --- | --- | --- |
| `@terminal/web` | `pnpm --filter @terminal/web dev` | `pnpm --filter @terminal/web build` | `pnpm --filter @terminal/web test` | `pnpm --filter @terminal/web deploy` |
| `@terminal/extension` | `pnpm --filter @terminal/extension dev` | `pnpm --filter @terminal/extension build` | `pnpm --filter @terminal/extension test` | Load `dist` unpacked |
| `@terminal/tv-realtime` | `pnpm --filter @terminal/tv-realtime dev` | `pnpm --filter @terminal/tv-realtime build` | `pnpm --filter @terminal/tv-realtime test` | `pnpm --filter @terminal/tv-realtime deploy` |
| `@terminal/shared` | — | `pnpm --filter @terminal/shared build` | `pnpm --filter @terminal/shared test` | — |
| `@terminal/extension-old` | `pnpm --filter @terminal/extension-old dev` | `pnpm --filter @terminal/extension-old build` | `pnpm --filter @terminal/extension-old test` | — |

`@terminal/shared` builds with `tsc --noEmit`; it is consumed directly from source through the workspace `exports` map, not from a compiled artifact.

## Workspace reference

### `@terminal/web`

The platform. One Worker serves both the API and the SPA, with Durable Objects for stateful work.

**Server** (`apps/web/src/server/`)

| Area | Files | Responsibility |
| --- | --- | --- |
| Entry | `index.ts` | Hono app, CORS, auth guard, route mounting, SPA fallthrough, cron handler |
| Auth | `auth/` | Better Auth, passkeys, invites, admin roles, KV session cache, iframe cookie support |
| Scanner | `scanner/` | `ScannerDO`, matrix storage, live feed, formula evaluation, symbol sync, holidays |
| Alerts | `alerts/` | `AlertsDO`, evaluator, cooldowns, push notifications (retained, not mounted) |
| Charts | `chart/` | `ChartDO`, candle builder, providers (retained, not mounted) |
| Journal | `journal/` | Broker accounts, Zerodha sync, matching engine, capital ledger |
| Earnings | `earnings/` | Exchange-filed board-meeting calendar sync |
| Database | `db/` | Drizzle schema, D1 client, migrations |
| Routes | `routes/` | REST modules for symbols, screener, kite, broker, journal, earnings, scripts, user data, proxies |

The Hono entry is [apps/web/src/server/index.ts](apps/web/src/server/index.ts). It re-exports the Durable Object classes so Wrangler can find them; production binds only `ScannerDO`.

**Client** (`apps/web/src/client/`)

| Area | Responsibility |
| --- | --- |
| `App.tsx` | Auth gate, routing, iframe bridge, service worker registration, theme |
| `pages/dashboard` | Widget host, drag-and-drop layout engine, tabs, floating panels |
| `pages/charts` | Lazy-loaded Vela workspace |
| `components/widgets` | Watchlist, screener, DOM ladder, earnings, Kite, journal widgets |
| `components/charts` | Vela mount, native Upstox provider, Pine editor, screener side panel, keymap |
| `stores` | Zustand stores for layout, symbols, prefs, alerts, journal, Kite, toasts |
| `lib` | Widget registry, auth client, iframe bridge, chart workspaces, storage helpers |

Registered dashboard widgets:

| Type | Title | Notes |
| --- | --- | --- |
| `watchlist` | Watchlist | Same engine as the screener, scoped to a list |
| `screener` | Screener | Server-side scanner with formula columns |
| `dom` | DOM Ladder | Depth of market |
| `earnings_calendar` | Earnings Calendar | Board-meeting dates |
| `kite` | Kite Position/Hold/Order | Unified positions, holdings, orders |
| `journal-executions` | Journal Executions | Raw execution ledger |
| `journal-trades` | Journal Trades | Trades and analytics |

`positions`, `holdings`, and `orders` remain registered as hidden aliases so older persisted layouts still resolve.

**Charts** (`/charts`)

The chart workspace uses [Vela](https://github.com/LuxAlgo/Vela) with a local-first data provider that talks to Upstox V3 directly from the browser. It supports:

- 14 timeframes: `1, 3, 5, 15, 30, 45, 60, 120, 240, D, W, 2W, M, 3M`
- Historical and intraday candles, plus a live `ltpc` tick stream when an Upstox token is present
- A Pine editor side panel backed by PineTS and account-scoped scripts in D1
- Named chart workspaces, favorite timeframes, and a keyboard shortcut map
- A screener side panel that can switch the chart symbol from a result row
- One provider instance for NSE, BSE, and MCX, with an `upstox:` compatibility alias

The provider details are in [apps/web/src/client/components/charts/providers/native/README.md](apps/web/src/client/components/charts/providers/native/README.md).

**Screener**

`ScannerDO` is a single Durable Object per market (`market:india`). It holds a `Float64Array` matrix of OHLCV history in memory, hydrates it from an R2 binary snapshot on cold wake, and evaluates formula ASTs directly across the matrix. The client holds one persistent WebSocket (`/api/screener/ws`) and sends queries; it never downloads the raw candle set.

The full design, storage hierarchy, and budget analysis are in [apps/web/src/server/scanner/ARCHITECTURE.md](apps/web/src/server/scanner/ARCHITECTURE.md) and [docs/SCANNER_ENGINE.md](docs/SCANNER_ENGINE.md).

**Auth**

Strict passwordless authentication with WebAuthn passkeys. No passwords, no email OTP, no SSO. The first registration bootstraps a master admin; afterwards registration is invite-only, with a live toggle in the admin dashboard. Sessions are cached in KV to keep high-frequency API and WebSocket checks off D1. The same cookies work in a normal tab and in the extension iframe through partitioned `SameSite=None` cookies.

See [apps/web/src/server/auth/ARCHITECTURE.md](apps/web/src/server/auth/ARCHITECTURE.md).

**Trading journal**

Broker accounts, executions, trades, and a capital ledger. Executions can be imported, split, annotated, and reconciled into trades. Zerodha accounts sync EOD trades through the scheduled routine. The journal is user-scoped and stored in D1.

### `@terminal/extension`

A thin Chrome MV3 shell. It does not render the terminal UI itself; it embeds `terminal-web` in an iframe and adds browser-level integration.

- **Environment switcher** — Production, Staging, Local Dev, and Custom URLs, persisted in `chrome.storage.local`.
- **Sidepanel** — header actions for reload, open in a browser tab, and settings.
- **Symbol sync** — forwards `symbolChanged` messages from the iframe to open TradingView and Zerodha Kite tabs through the background service worker.
- **Backup and restore** — bridges preference export/import between the settings dialog and the web app.
- **Indicator engine** — a content script injects Pine-transpiled indicators into supported charting-library tabs (`kite.zerodha.com`, `tv.zerodha.com`, `tv.dhan.co`, `tv-web.dhan.co`).
- **Pine studies** — `apps/extension/pine/*.pine` are transpiled by `scripts/build-pine.mjs` into `src/engine/generated/`; the injector paints label, line, and box events that TradingView's renderer cannot plot.
- **Tab page** — a full-page host at `src/tab/index.html` for using the workspace outside the sidepanel.

Build outputs:

| File | Built from | Purpose |
| --- | --- | --- |
| `dist/src/sidepanel/index.html` | Vite input | Sidepanel UI |
| `dist/src/tab/index.html` | Vite input | Full-page host |
| `dist/background.js` | `src/background/index.ts` | MV3 service worker |
| `dist/indicator-injector.js` | `src/engine/injector.ts` | MAIN-world content script |

`pnpm --filter @terminal/extension dev` runs `vite build --watch`; it rebuilds on change, but Chrome still needs a reload from `chrome://extensions`. The watch does not re-run the Pine transpiler: use `pnpm --filter @terminal/extension build:pine` after editing a `.pine` file, or run the full `build`.

### `@terminal/tv-realtime`

A standalone Cloudflare Worker that proxies TradingView. One Durable Object multiplexes many clients onto a single upstream WebSocket with ref-counted subscriptions.

| Surface | Path | Notes |
| --- | --- | --- |
| WebSocket | `/ws` | `subscribe`, `unsubscribe`, `create_chart`, `load_more_bars`, `close_chart`, `ping` |
| HTTP | `/search`, `/bars`, `/chart*`, `/quote`, `/quotes`, `/scan`, `/widget*`, `/cl/*`, `/health` | One-shot, session, and chart-widget host endpoints |
| MCP | `POST /mcp` | Stateless Streamable HTTP; search, bars, quotes, scan |
| Live doc | `/` | The canonical user-facing reference, including a changelog |

The full protocol, field reference, configuration variables, and MCP setup are in [apps/tv-realtime/README.md](apps/tv-realtime/README.md).

### `@terminal/extension-old`

The previous monolithic extension: a complete trading workspace rendered inside the extension, with its own chart engine, Monaco editor, and Zustand stores. It is retained so existing users and layouts keep working during the migration, but new work belongs in `apps/web` and `apps/extension`. Do not add features here.

### `@terminal/shared`

Pure TypeScript with no DOM and no Chrome APIs. Imported by source from both the web app and the extension.

| Module | Export | Contents |
| --- | --- | --- |
| Formula | `@terminal/shared/formula` | Lexer, parser, AST, evaluator, functions, field registry, lookback |
| Indicators | `@terminal/shared/indicators` | Turnover, smart candles, EMA cross |
| OHLCV | `@terminal/shared/ohlcv` | Ring buffer store |
| Screener | `@terminal/shared/screener` | Client-side screener engine |
| Types | `@terminal/shared/types` | Domain types |
| Root | `@terminal/shared` | Also re-exports alerts, candle builder, and date helpers |

The formula engine is the shared language between the scanner, the screener widget, and alerts. It is intentionally small and side-effect free: no `eval`, no external script runtime.

## API surface

### `terminal-web`

All routes are served by the same Worker. `/api/*` and `/scan` require an authenticated session except for `/api/health` and `/api/auth/*`.

| Prefix | Purpose |
| --- | --- |
| `/api/health` | Health check, optional scanner status and test scan |
| `/api/auth/*` | Better Auth endpoints: passkeys, sessions, registration |
| `/api/admin/*` | Admin dashboard: users, invitations, roles, settings, registration toggle |
| `/api/symbols` | Symbol catalog from R2 with ETag caching; `/sync` refreshes it |
| `/api/screener`, `/api/scan`, `/scan` | Scanner REST plus the `/ws` streaming socket |
| `/api/kite` | Kite login URL, session exchange, and API proxy |
| `/api/broker` | Broker accounts, import, sync, migration |
| `/api/journal` | Accounts, executions, trades, capital ledger, annotations |
| `/api/earnings` | Earnings calendar and sync |
| `/api/scripts` | Pine scripts: manifest (list), get, create, update, delete |
| `/api/user` | Preferences, layouts, export/import |
| `/proxy/tv/*` | TradingView logo and charting-library proxy |

### `tv-realtime`

| Surface | Endpoints |
| --- | --- |
| WebSocket | `wss://<worker>/ws` |
| HTTP | `GET /search`, `GET /bars`, `POST /chart`, `POST /chart/:id/more`, `DELETE /chart/:id`, `GET /quote`, `GET /quotes`, `POST /scan`, `GET /widget`, `GET /widget.js`, `GET /widget-indicators.js`, `GET /cl/*`, `GET /health` |
| MCP | `POST /mcp` |

Bar format everywhere: `[timestamp_seconds, open, high, low, close, volume]`.

## Cloudflare resources

`apps/web/wrangler.jsonc` declares the production bindings.

| Binding | Type | Resource | Used for |
| --- | --- | --- | --- |
| `ASSETS` | Fetcher | `./dist/client` | SPA assets |
| `SCANNER_DO` | Durable Object (SQLite) | `ScannerDO` | Market matrix, live feed, scans |
| `DB` | D1 | `terminal-prod` | Auth, preferences, layouts, journal, broker accounts |
| `CACHE` | KV | KV namespace | Session cache and short-lived state |
| `BUCKET` | R2 | `terminal-prod` | Snapshots and general objects |
| `SYMBOLS_BUCKET` | R2 | `terminal-prod` | `symbols.json` and scanner matrix snapshots |
| `UPSTOX_SECRET` | Secrets Store | `upstock_read_token` | Upstox market data token |
| `VAPID_PUBLIC_KEY` | Secrets Store | `vapid_public_key` | Web push |
| `VAPID_PRIVATE_KEY` | Secrets Store | `vapid_private_key` | Web push |

`AlertsDO` and `ChartDO` remain in the `Env` type and in the local Wrangler config, but production binds only `ScannerDO`. Their route modules are not mounted.

### Cron triggers

| Cron (UTC) | IST | Routine |
| --- | --- | --- |
| `30 2 * * *` | 08:00 | Premarket: holiday check, scanner roll, symbol sync, earnings sync |
| `35 10 * * 1-5` | 16:05 | EOD: symbol sync, scanner snapshot, broker trade sync, earnings sync |
| `0 16 * * 1-5` | 21:30 | Evening earnings sync |

### Migrations

The migration history is append-only: `v1` FeedDO, `v2` ScannerDO, `v3` deleted FeedDO, `v4` AlertsDO, `v5` ChartDO, `v6` ScannerGatewayDO and ScannerWorkerDO, `v7` deleted those two. Never edit a deployed tag. Decommission a class with a new `deleted_classes` migration.

Every binding must be mirrored in both the top-level config and `env.prod`, because the environment block replaces the top-level bindings rather than merging with them.

## Configuration

| Variable | Where | Required | Purpose |
| --- | --- | --- | --- |
| `BETTER_AUTH_SECRET` | Worker secret / `.dev.vars` | Yes | Session and passkey signing |
| `BROKER_ENCRYPTION_SECRET` | Worker secret / `.dev.vars` | For broker features | Encrypts broker tokens |
| `BETTER_AUTH_URL` | Wrangler `vars` | Yes | Public auth origin |
| `TV_REALTIME_WS` | Wrangler `vars` | No | Overrides the `tv-realtime` URL |
| `AUTH_CROSS_SITE_COOKIES` | Wrangler `vars` | Local only | Emits `SameSite=None` cookies for the extension iframe |
| `ALLOW_PASSKEY_RECOVERY` | Wrangler `vars` | No | Lockout escape hatch; leave unset in normal operation |
| `UPSTOX_SECRET` | Secrets Store | For live data | Upstox read token |
| `VAPID_PUBLIC_KEY` | Secrets Store | For push | Web push public key |
| `VAPID_PRIVATE_KEY` | Secrets Store | For push | Web push private key |
| `VAPID_SUBJECT` | Wrangler `vars` | For push | Web push contact |
| `VITE_TV_REALTIME_WS` | `.env.development.local` | No | Browser-side chart transport URL |

Set production secrets with Wrangler:

```bash
pnpm --filter @terminal/web exec wrangler secret put BETTER_AUTH_SECRET
pnpm --filter @terminal/web exec wrangler secret put BROKER_ENCRYPTION_SECRET
```

The Upstox and VAPID values are bound through Cloudflare Secrets Store, not `wrangler secret`.

## Testing

```bash
pnpm test
pnpm typecheck
```

Suites by workspace:

| Workspace | Covers |
| --- | --- |
| `@terminal/shared` | Formula lexer/parser/evaluator, indicators, screener engine, candle builder |
| `@terminal/web` | Scanner, auth, alerts, journal, routes, client components and stores |
| `@terminal/extension` | Manifest invariants, chart host registry |
| `@terminal/tv-realtime` | Worker and Durable Object behavior with the Cloudflare Vitest pool |

`@terminal/web` tests run under Vitest with `cloudflare:workers` aliased to a local mock (`src/test/cloudflare-workers-mock.ts`). `@terminal/tv-realtime` tests use `@cloudflare/vitest-pool-workers` and need no network access.

There is no browser end-to-end suite. Chart and layout behavior is covered by component and unit tests.

## Deployment

### Web platform

```bash
pnpm --filter @terminal/web deploy
```

This builds the SPA and runs `wrangler deploy` against `apps/web/wrangler.jsonc`, producing `terminal-web`.

Before deploying:

```bash
pnpm --filter @terminal/shared test
pnpm --filter @terminal/web test
pnpm --filter @terminal/web exec wrangler deploy --dry-run
```

### TradingView proxy

```bash
pnpm --filter @terminal/tv-realtime deploy
```

The Worker name is `tv-realtime` and must stay that way; the production WebSocket URL depends on it.

### Extension

```bash
pnpm --filter @terminal/extension build
```

Zip the contents of `apps/extension/dist` to publish, or load it unpacked for local use. The extension has no Web Store pipeline yet.

### Deployment checklist

- Tests pass in `@terminal/shared` and `@terminal/web`.
- `wrangler deploy --dry-run` succeeds.
- New bindings are present in both the top-level config and `env.prod`.
- New migrations use a new tag; no existing tag was edited.
- Any user-facing behavior change is reflected in the matching document under `docs/`.

## Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `BETTER_AUTH_SECRET is not configured` | `.dev.vars` is missing or was not loaded | Create `apps/web/.dev.vars` from the example and restart `vite dev` |
| `no such table` from an API route | Local D1 has no schema | Run `pnpm --filter @terminal/web db:migrate:local` |
| Passkey prompt does not appear in the extension | Cross-site iframe cookie or WebAuthn policy | Set `AUTH_CROSS_SITE_COOKIES=true`, use `http://localhost:5173` consistently, and reload the extension |
| `wrangler dev` reports the address is already in use | Both Workers default to port 8787 | Run one with `-- --port 8788` and update `TV_REALTIME_WS` |
| Extension UI is stale after a change | Chrome caches the built extension | Rebuild, then reload the extension from `chrome://extensions` |
| Screener returns no rows | No live data yet, or the scanner has not bootstrapped | Check `/api/health`, the Upstox token, and the market session |

## Documentation

| Document | Purpose |
| --- | --- |
| [docs/README.md](docs/README.md) | Documentation index and rules |
| [docs/SCANNER_MIGRATION.md](docs/SCANNER_MIGRATION.md) | Scanner migration tracker; read this first when resuming work |
| [docs/SCANNER_ENGINE.md](docs/SCANNER_ENGINE.md) | Target scanner engine design: ports, matrix, continuous model |
| [docs/PLATFORM_BUDGET.md](docs/PLATFORM_BUDGET.md) | Cloudflare cost model and free-tier limits |
| [docs/CLOUDFLARE_QUIRKS_AND_ARCHITECTURAL_GUIDE.md](docs/CLOUDFLARE_QUIRKS_AND_ARCHITECTURAL_GUIDE.md) | Platform quirks and disaster scenarios |
| [docs/WORKER_DO.md](docs/WORKER_DO.md) | Planned `TerminalDO` container design |
| [docs/DO_TIMER_REMOVAL_PLAN.md](docs/DO_TIMER_REMOVAL_PLAN.md) | Removing timer-driven routines from Durable Objects |
| [docs/PINE_EDITOR.md](docs/PINE_EDITOR.md) | Pine editor panel, script storage, and API |
| [docs/VELA_HEADER_WORKSPACES.md](docs/VELA_HEADER_WORKSPACES.md) | Chart header, favorites, keymap, and named workspaces |
| [docs/UPSTOX_V3_INTEGRATION_AND_TIMELINE_GUIDE.md](docs/UPSTOX_V3_INTEGRATION_AND_TIMELINE_GUIDE.md) | Upstox V3 data pipeline and timeframe rules |
| [apps/web/src/server/scanner/ARCHITECTURE.md](apps/web/src/server/scanner/ARCHITECTURE.md) | Vector screener and streaming scanner |
| [apps/web/src/server/alerts/ARCHITECTURE.md](apps/web/src/server/alerts/ARCHITECTURE.md) | Alerts subsystem design |
| [apps/web/src/server/auth/ARCHITECTURE.md](apps/web/src/server/auth/ARCHITECTURE.md) | Passkey auth architecture |
| [apps/web/src/client/components/charts/providers/native/README.md](apps/web/src/client/components/charts/providers/native/README.md) | Native Upstox chart provider |
| [apps/tv-realtime/README.md](apps/tv-realtime/README.md) | TV proxy protocol, HTTP API, and MCP |

Documents under `docs/` are contracts. When behavior changes, the matching document changes in the same change set.

## Conventions

- **Package manager:** pnpm 9.10.0. Do not use npm or yarn at the root.
- **Node:** 20 or newer.
- **TypeScript:** strict, ES2022, bundler resolution. Each workspace extends `tsconfig.base.json`.
- **No non-null assertions.** Never use `!`; use narrowing, optional chaining, or defaults.
- **No emojis** in source or documentation unless explicitly requested.
- **No new runtime dependencies in Workers** without a clear reason. The bundles stay small.
- **Zero `setInterval` in Durable Objects.** Use hibernation and alarms.
- **One active alarm per DO.** Route all scheduled work through one timestamp queue.
- **Migrations are immutable.** Add tags; never edit them.
- **Mirror bindings.** Top-level and `env.prod` must agree.
- **Tests are part of the contract.** A behavior change without a test is incomplete.
- **Behavior before implementation.** A feature document defines what the feature owns before it describes files or classes.

Agent-specific rules live in [AGENTS.md](AGENTS.md).

## License

`apps/tv-realtime` is MIT licensed; see [apps/tv-realtime/LICENSE](apps/tv-realtime/LICENSE). No license file is declared for the rest of the monorepo.
