# Scope and ownership

## Goals

The workspace is the product surface for one or more synchronized chart cells. It owns layout, shared chrome, active-cell state, persistence, replay, keyboard behavior, and extension points.

The chart remains the per-cell rendering and data surface.

## Package ownership

| Area | Owner |
| --- | --- |
| Chart rendering, scales, studies, drawings, viewport | `@terminal/charts` |
| Market feed and provider contracts | `@terminal/charts` |
| Workspace grid, header, docks, keymap, replay, state | `@terminal/charts/workspace` |
| Workspace manager and picker UI | `@terminal/charts/workspace` |
| Theme choice and theme preference persistence | Host |
| Script/indicator source library | Host |
| Application navigation around the workspace | Host |
| Demo integration | `packages/charts-demo` |

## Terminology

- **Workspace**: one persisted workspace document and its mounted UI.
- **Cell**: one chart slot with a durable identity.
- **Active cell**: the cell whose state drives the shared header and undo/redo.
- **Layout**: the visible rows x columns rectangle, maximum 4x4.
- **Dormant cell**: a cell whose state is retained but whose chart instance is not mounted.
- **Dock**: a left, right, or bottom panel placement.
- **Panel**: a registered dock contribution.
- **Widget action**: a registered topbar button.
- **Keymap**: the single workspace-owned shortcut registry.
- **Workspace replay**: the shared replay clock across cells.

## Structural rules

- A workspace uses one shared `MarketDataFeed` instance for all cells.
- Providers are registered once at workspace level.
- Each cell owns its own `AtlasChart`, viewport, studies, drawings, and per-cell configuration.
- The header is shared and always reflects the active cell.
- A chart outside the current layout becomes dormant: its chart instance is destroyed, but its cell state remains in the workspace document.
- Standalone chart persistence is not used inside a workspace. The workspace document is the persistence authority.
- Theme is a workspace-level visual input, but it is not part of the persisted workspace document.
- Replay is transient and is not persisted.

## Single-chart mode

`layout: false` means:

- one cell;
- the same shared header;
- no layout picker;
- no sync switches;
- no separate chart widget or alternate header.

## Shared feed

- The workspace creates or accepts one `MarketDataFeed`.
- Every cell receives the same feed.
- `providers` factories are instantiated once at workspace creation.
- A host-supplied feed is used as-is.
- Feed lifecycle is owned by the workspace unless the host supplied the feed.

## Non-goals

- No object tree or data window.
- No drawing-model work in this phase.
- No mobile chrome.
- No migration of existing demo storage.

## Invariants

1. The header only reflects the active cell.
2. No two cells share a chart instance.
3. Dormant state is not discarded when a layout shrinks.
4. Theme never appears in the workspace state document.
5. Replay never appears in the workspace state document.
6. A workspace document contains all cell state needed to restore the workspace.
7. The workspace package does not own script source code.
