# CLAUDE.md

Guidance for Claude Code and AI agents working in this repository.

> [!IMPORTANT]
> **Active Work Happens in `./v2` (Branch `v2`)**
> - All active feature work, data backend overhauls, and bug fixes must occur inside the `./v2` Git worktree (on branch `v2`).
> - The root repository (`apps/`, `packages/`) is frozen as the working baseline to prevent regressions.
> - See [AGENTS.md](AGENTS.md) for full agent directives.

## What this is

`terminal` is a pnpm monorepo containing both halves of a market terminal:

- A Chrome MV3 sidepanel extension (the user-facing trading workspace).
- A Cloudflare Worker + Durable Object that proxies market data and serves quotes, bars, screener scans, and an MCP endpoint to the extension.

## V2 Architectural Focus & Directives

1. **UI & Design Language**: Kept as-is. Do not rewrite or restructure existing UI views or design systems.
2. **Data System Overhaul**: Transition away from hacky TradingView WebSocket streaming for candles and quotes. Build a dedicated, reliable data backend.
3. **TradingView Role**: TradingView is strictly limited to seeding initial/reference data (symbol universe, screener lists). No live candle or quote streams from TradingView.
4. **Side-by-Side Extension Support**:
   - V1 Manifest: `"Terminal"` (loaded from `apps/extension/dist`)
   - V2 Manifest: `"Terminal Next"` (loaded from `v2/apps/extension/dist`)
   - Both extensions can run simultaneously in Chrome for live comparison.
5. **Git Worktree Workflow**:
   - Worktree path: `./v2` on branch `v2`.
   - Pushes go to GitHub: `git -C v2 push -u origin v2`.
   - When v2 is finalized, it merges into main: `git merge v2`.

## Workspace map

| Path | Package | Role |
|---|---|---|
| [apps/extension](apps/extension) | `@terminal/extension` | Chrome MV3 sidepanel — Vite + CRXJS + React 19 + Tailwind 4 + shadcn/ui. |
| [apps/tv-realtime](apps/tv-realtime) | `@terminal/tv-realtime` | Cloudflare Worker (`tv-realtime`). Durable Object multiplexes market data, HTTP & MCP endpoints. |
| [packages/shared](packages/shared) | `@terminal/shared` | Pure TypeScript core — formula engine, OHLCV ring buffer, screener logic, domain types. |

## Common commands

### V2 Worktree Commands (Active Development)

Run from repo root targeting the `v2` worktree:

```bash
pnpm -C v2 install              # install deps in v2
pnpm -C v2 build                # build v2 extension & worker
pnpm -C v2 dev                  # run dev servers in v2 (Vite on :5183/:5184)
pnpm -C v2 test                 # vitest in v2
pnpm -C v2 typecheck            # tsc in v2

# Git commands for v2
git -C v2 status
git -C v2 add .
git -C v2 commit -m "feat: ..."
git -C v2 push origin v2
```

### Root Baseline Commands (V1 Reference)

```bash
pnpm install                    # install root workspace deps
pnpm -r build                   # build root extension & worker
pnpm -r --parallel dev          # run dev servers (Vite on :5173/:5174)
pnpm -r typecheck               # tsc across root
pnpm -r test                    # vitest across root
```

## Side-by-Side Local End-to-End Loop

1. **Current (V1)**: Load unpacked from `apps/extension/dist/` in Chrome → appears as **"Terminal"**.
2. **V2**: Build with `pnpm -C v2 build` and load unpacked from `v2/apps/extension/dist/` in Chrome → appears as **"Terminal Next"**.
3. Both extensions can run in parallel in Chrome side by side.

## Conventions

- **Package manager:** pnpm 9.10.0.
- **Node:** >= 20.
- **TypeScript:** strict, ES2022, bundler module resolution.
- **No emojis** in source/docs unless requested.
- **Worker name:** `tv-realtime`.
