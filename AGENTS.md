# AGENTS.md — Developer & AI Agent Guidelines

This document establishes operational directives and architectural rules for all AI agents and contributors working in this repository.

---

## 1. Primary Rule: All Active Work Happens in V2

- **Active Workspace**: All feature development, refactoring, and active coding work **MUST** happen on branch `v2` (checked out at the `./v2` Git worktree).
- **Preserve Existing Baseline**: Do **NOT** modify the legacy/current system at the repository root (`apps/`, `packages/`). The root system remains frozen to prevent regressions while v2 is built.
- **Future Migration**: Once `v2` is complete, verified, and battle-tested, it will be merged back into the current/main system (`git merge v2` or via GitHub PR).

---

## 2. Architectural Directives for V2

### UI / Front-End: Preserve Design Language
- **Keep the design language as is**: Do not initiate unnecessary UI redesigns or rewrite front-end layouts.
- Existing components, design tokens, styling (Tailwind, Radix, shadcn), and panel layouts must remain consistent with the current product.

### Data System & Backend: Complete Overhaul
- **Reliability First**: The primary purpose of `v2` is overhauling the data backend to eliminate brittle, hacky implementations.
- **No More TradingView WS Candle/Quote Streaming**: We will **NOT** stream real-time quotes or candle bars via TradingView's WebSocket in `v2`.
- **TradingView Scope**: TradingView may **only** be used to seed initial static/reference data (such as symbol metadata, exchange lists, or screener universe presets). Live quotes and chart candle data must flow through our dedicated, reliable data backend.

---

## 3. Side-by-Side Extension Operation

To enable testing and running both versions concurrently in Chrome:

| Attribute | Current / Legacy (Root) | V2 (Terminal Next) |
|---|---|---|
| **Directory** | `apps/extension/` | `v2/apps/extension/` |
| **Manifest Name** | `Terminal` | `Terminal Next` |
| **Action Title** | `Open Terminal` | `Open Terminal Next` |
| **Vite Dev Port** | `5173` (HMR: `5174`) | `5183` (HMR: `5184`) |
| **Unpacked Dist** | `apps/extension/dist` | `v2/apps/extension/dist` |

Both extensions can be loaded unpacked into `chrome://extensions` simultaneously without conflict or naming confusion.

---

## 4. Git & Worktree Workflow

- **Branch**: `v2`
- **Worktree Path**: `./v2`
- **Committing**: Always commit work inside the `v2` worktree directory:
  ```bash
  git -C v2 add .
  git -C v2 commit -m "feat: your change"
  ```
- **Pushing to GitHub**: Branch `v2` is a standard Git branch that tracks to `origin`:
  ```bash
  git -C v2 push -u origin v2
  ```
- **Merging to Main**: When ready, merge `v2` into main:
  ```bash
  git checkout main
  git merge v2
  ```
