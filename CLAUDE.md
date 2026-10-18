# CLAUDE.md

Guidance for Claude Code working in this repository.

## What this is

`terminal` is a pnpm monorepo containing both halves of a TradingView-backed market terminal:

- A Chrome MV3 sidepanel extension (the user-facing trading workspace).
- A Cloudflare Worker + Durable Object that proxies TradingView's WebSocket and serves quotes, bars, screener scans, and an MCP endpoint to the extension.

Both halves are versioned and developed together so the wire protocol between them stays in sync.

## Workspace map

| Path | Package | Role |
|---|---|---|
| [apps/extension](apps/extension) | `@terminal/extension` | Lightweight Chrome MV3 sidepanel iframe host with staging/prod environment selector, standard Settings (Backup & Restore), and TradingView symbol sync. |
| [apps/extension_old](apps/extension_old) | `@terminal/extension-old` | Legacy monolithic Chrome MV3 sidepanel extension (retained during migration until fully decommissioned). |
| [apps/web](apps/web) | `@terminal/web` | Fullstack web platform (Hono + React + Vite + Cloudflare Workers) embeddable inside the extension iframe. |
| [apps/tv-realtime](apps/tv-realtime) | `@terminal/tv-realtime` | Cloudflare Worker, deployed as worker name **`tv-realtime`**. One Durable Object multiplexes many extension clients onto a single upstream TradingView socket. Also exposes HTTP (`/bars`, `/chart`, `/quote`, `/quotes`, `/scan`, `/health`) and MCP (`POST /mcp`). See [apps/tv-realtime/CLAUDE.md](apps/tv-realtime/CLAUDE.md) for in-app conventions. |
| [packages/shared](packages/shared) | `@terminal/shared` | Pure TypeScript core — formula engine, OHLCV ring buffer, screener logic, domain types. No DOM, no Chrome APIs. Consumed by the extension. |

`pnpm-workspace.yaml` globs `apps/*` and `packages/*`. Root `tsconfig.base.json` is the shared TS baseline; each workspace extends or overrides it as needed.

## Architecture

```
Extension (Chrome SW)  ── WebSocket ──►  tv-realtime Worker  ── WebSocket ──►  TradingView
        ▲                                       │
        │                                       └── Durable Object (TradingViewProxyDO)
        │                                              fans one upstream WS out to many clients
        │                                              with ref-counted subscriptions
        │
        └── @terminal/shared (formula engine, OHLCV buffer, screener) used UI-side
```

Production WS URL: `wss://tv-realtime.devfarmaan.workers.dev/ws` (hardcoded as `DEFAULT_WS_URL` in [apps/extension/src/lib/protocol.ts:95](apps/extension/src/lib/protocol.ts:95); user can override via `chrome.storage.local["terminal:ws-url"]` from the extension's Settings dialog, used for pointing at a local `wrangler dev` instance on `ws://localhost:8787/ws`).

Manifest host permissions in [apps/extension/src/manifest.ts](apps/extension/src/manifest.ts) cover both prod (`*.devfarmaan.workers.dev`) and local dev (`localhost:8787`).

The wire protocol is defined twice today — in [apps/tv-realtime/src/protocol.ts](apps/tv-realtime/src/protocol.ts) (server-side truth) and in [apps/extension/src/lib/protocol.ts](apps/extension/src/lib/protocol.ts) + [apps/extension/src/background/ws-client.ts](apps/extension/src/background/ws-client.ts) (client-side mirror). Keep them aligned. Extracting to a shared `packages/protocol` is a known follow-up, not done yet.

## Common commands

Run from the repo root:

```bash
pnpm install                # install workspace deps
pnpm -r build               # build everything (extension Vite build, worker dry-run, shared tsc)
pnpm -r --parallel dev      # run all dev servers in parallel
pnpm -r typecheck           # tsc across all workspaces
pnpm -r test                # vitest across all workspaces
pnpm -r lint                # lint where defined
```

Per-workspace shortcuts:

```bash
pnpm --filter @terminal/extension dev          # Vite dev server (extension HMR on :5173/:5174)
pnpm --filter @terminal/extension build        # bundle into apps/extension/dist (load unpacked in Chrome)
pnpm --filter @terminal/tv-realtime dev        # wrangler dev → http://localhost:8787
pnpm --filter @terminal/tv-realtime deploy     # wrangler deploy (requires Cloudflare auth)
pnpm --filter @terminal/tv-realtime test       # vitest (Cloudflare workers pool)
```

## Local end-to-end loop

1. `pnpm --filter @terminal/tv-realtime dev` — starts wrangler dev on :8787.
2. `pnpm --filter @terminal/extension dev` — starts the Vite/CRXJS build with HMR.
3. Load `apps/extension/dist/` in Chrome via `chrome://extensions` → Load unpacked.
4. In the extension's Settings, set the WS URL to `ws://localhost:8787/ws`.
5. Quotes, bars, and screener scans now flow through the locally-running Worker.

## Conventions

- **Package manager:** pnpm 9.10.0 (declared in root `package.json`). Do not use npm/yarn at the root.
- **Node:** >= 20.
- **TypeScript:** strict, ES2022, bundler module resolution. Each workspace's `tsconfig.json` extends `tsconfig.base.json` (the worker overrides `lib`/`types`/`jsx` because Workers needs `@cloudflare/workers-types` and no DOM).
- **No new runtime deps in the worker** without a clear reason — the Worker bundle stays small.
- **No emojis** in source/docs unless the user asks.
- **Worker name:** the Cloudflare Worker name is `tv-realtime` and must stay that way — the extension's hardcoded production URL depends on it.
- **Cloudflare Quirks & Architecture**: Review [docs/CLOUDFLARE_QUIRKS_AND_ARCHITECTURAL_GUIDE.md](docs/CLOUDFLARE_QUIRKS_AND_ARCHITECTURAL_GUIDE.md) and [AGENTS.md](AGENTS.md) before designing or modifying Workers, Durable Objects, or Wrangler configurations. Zero non-null assertions (`!`) allowed.

## Adding a new capability that crosses the boundary

When you change the protocol between the extension and the worker:

1. Update [apps/tv-realtime/src/protocol.ts](apps/tv-realtime/src/protocol.ts) (server side).
2. Mirror the change in [apps/extension/src/lib/protocol.ts](apps/extension/src/lib/protocol.ts) and [apps/extension/src/background/ws-client.ts](apps/extension/src/background/ws-client.ts).
3. Update the worker's homepage live doc — the `indexHtml()` in [apps/tv-realtime/src/http.ts](apps/tv-realtime/src/http.ts) — and append a dated changelog entry. (See [apps/tv-realtime/CLAUDE.md](apps/tv-realtime/CLAUDE.md) for the rule.)
4. If the new capability is a stateless, read-only HTTP endpoint, ask the user whether to also expose it as an MCP tool in [apps/tv-realtime/src/mcp.ts](apps/tv-realtime/src/mcp.ts).

## Deployment

The user is wiring up the Cloudflare deploy pipeline against `apps/tv-realtime/` as a separate task. The extension is loaded unpacked from `apps/extension/dist/` for now (no published Web Store flow yet).

## Known follow-ups (not blocking, flagged for later)

- Extract the duplicated wire-protocol types into a new `packages/protocol` consumed by both the extension and the worker. Today the types are kept in sync by hand across [apps/tv-realtime/src/protocol.ts](apps/tv-realtime/src/protocol.ts) and [apps/extension/src/lib/protocol.ts](apps/extension/src/lib/protocol.ts) / [apps/extension/src/background/ws-client.ts](apps/extension/src/background/ws-client.ts).
- The worker's `tsconfig.json` currently sets `verbatimModuleSyntax: false` to avoid mass-rewriting imports during the monorepo move. Flipping it on (matching the base) is a small cleanup.
