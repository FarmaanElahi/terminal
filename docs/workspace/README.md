# Workspace implementation plan

Status: planning baseline for implementation.

This directory is the contract for the workspace work. No production implementation should start until these documents are merged into `main` and the orchestrator handoff is approved.

## Authority

- `00-scope-and-ownership.md` defines boundaries and terminology.
- `01-public-api.md` defines the public package surface.
- Each feature document defines one implementation area.
- `12-testing-and-acceptance.md` defines the quality gates.
- `13-orchestration-handoff.md` defines how implementation is delegated.
- If implementation and documentation disagree, implementation stops and the discrepancy is escalated.

## Document map

| Document | Purpose |
| --- | --- |
| `00-scope-and-ownership.md` | Goals, non-goals, package ownership, shared terminology |
| `01-public-api.md` | Package exports, constructor, methods, events, options |
| `02-state-storage-and-workspace-manager.md` | AtlasStorage, state document, workspace list, persistence |
| `03-workspace-picker.md` | Package-owned workspace selector and CRUD UI |
| `04-grid-layout-and-cells.md` | 4x4 layout, durable cells, inheritance, synchronization |
| `05-header.md` | Shared active-cell header and its controls |
| `06-docks.md` | Left, right, and bottom dock placements |
| `07-widget-actions.md` | Topbar action contribution registry |
| `08-keymap.md` | Central workspace keymap, remapping, shortcuts panel |
| `09-indicator-persistence.md` | Indicator instance persistence and script references |
| `10-theme.md` | Dark/light theme contract and engine cleanup |
| `11-replay.md` | Workspace-wide replay |
| `12-testing-and-acceptance.md` | Unit, integration, visual, performance, and packaging gates |
| `13-orchestration-handoff.md` | Implementer/reviewer orchestration and merge policy |

## Baseline decisions

- Package: `@terminal/charts/workspace`.
- Workspace-owned shared header. `layout: false` is one cell using the same header.
- No separate chart-specific widget.
- Chart type is optional and defaults to `candle`.
- One versioned state document per workspace.
- `AtlasStorage` is injectable and defaults to localStorage.
- The workspace package owns workspace-list CRUD and the workspace picker UI.
- A default workspace is created when none exists; the active workspace is restored on reload.
- The layout is an arbitrary rectangle up to 4x4, with durable cells and dormant state.
- Sync links: symbol, interval, crosshair, style, and visible time range.
- Header controls: symbol, timeframe, chart type, layout on the right, indicators, replay, undo/redo.
- Left, right, and bottom docks are supported; one active panel per placement.
- Only dark and light themes exist in the engine. Theme is external to workspace state.
- Replay is workspace-wide and transient.
- Indicators store script ID, version, inputs, and instance state; source code is external.
- The keymap is workspace-owned and is the single source for every shortcut.
- Desktop only for this phase.
- Existing storage is not migrated.

## Non-goals for this phase

- Object tree and data window.
- Drawing-model changes, drawing synchronization, or symbol-only drawing buckets.
- Mobile chrome.
- Host application integration beyond the package API.

## Implementation sequence

1. Core prerequisites and package skeleton
2. Storage and workspace manager
3. Workspace picker
4. Grid, cells, layout, synchronization
5. Header
6. Docks
7. Widget actions and keymap
8. Indicator persistence
9. Theme cleanup
10. Replay
11. Demo migration and acceptance

The orchestrator may split or combine phases only when the dependency order and acceptance gates remain intact.
