# Vela header, favorites, keymap, and named workspaces

Status: Implemented.

## Why the open-source workspace looks like it has no favorite timeframes

Vela 0.9.0 already ships the favorite-timeframe data model and UI. The public
surface is:

- `WorkspaceState.timeframeFavorites` in `getState()` / `applyState()`.
- `TopbarOptions.timeframeFavorites` and `TopbarOptions.onTimeframeFavorite`.
- Star buttons on timeframe dropdown rows.
- Duration-sorted quick-switch chips beside the timeframe caret.

It was added in [LuxAlgo/Vela#44](https://github.com/LuxAlgo/Vela/pull/44). The
feature is host-owned: stars are written by the host, and the set is persisted
with the workspace document.

Three things make it look missing in an embedded workspace:

1. **The constructor option is not read.** `VelaWorkspace` initializes its
   favorite list to `[]` and only restores it from a persisted state document.
   `VelaWorkspaceOptions` does not expose `timeframeFavorites`, and passing the
   topbar option through the workspace constructor has no effect. A host that
   wants default chips must apply a document after construction (or persist one
   first).
2. **The dropdown is painted under the chart.** The workspace appends menus to
   the root inside a transformed `.vela-ui-layer`. The transform creates a
   stacking context at `z-index: auto`, so the chart grid's status line
   (`z-index: 10`) and canvases paint on top of the timeframe menu. Moving the
   pointer from the trigger into the menu lands on the chart; the menu's outside
   handler closes it. The star is unreachable, so the host never receives
   `onTimeframeFavorite`. This is
   [LuxAlgo/Vela#310](https://github.com/LuxAlgo/Vela/issues/310), still open as
   of 0.9.1.
3. **There is only one persisted document.** `persist: true` writes one
   `vela-workspace` key. Layouts inside that document (`'1' | '2h' | '4' | '8'`)
   are chart grids, not separate named workspaces.

The paid Vela product (docs.luxalgo.com/platform/workspaces) adds a Workspaces
dialog around the same `getState()` / `applyState()` document: search, create,
switch, rename, share a copy, and plan-limited counts. It also documents the
behavior we mirror here: the workspace name or Workspaces opens the dialog,
changes autosave into the current workspace, and a switch restores charts and
tabs.

## What the terminal implements

### Favorites

- First run seeds `1m, 5m, 15m, 1h, 1D, 1W` through `applyState`, because the
  workspace ignores the constructor option.
- The star buttons and chips are Vela's own; the CSS layer fix makes them
  reachable. A localStorage flag prevents "unstar everything" from being
  re-seeded on reload.
- The timeframe list is the native provider's supported set
  (`1m, 3m, 5m, 15m, 30m, 45m, 1h, 2h, 4h, 1D, 1W, 1M`).

### Named chart workspaces

`WorkspaceState.chartWorkspaces` (see `types/layout.ts`) is a collection of
named entries. Each entry holds an opaque `VelaWorkspace.getState()` document.
It rides the same local-first sync blob as the dashboard layouts, so
`/api/user/layouts` and D1 already persist it without a schema change.

- `layout-store.ts` owns create / rename / duplicate / delete / switch /
  save-state actions.
- The first load migrates the old `vela-workspace` key into `Workspace 1`.
- A server hydration merges per workspace by `updatedAt`, so a local edit made
  just before closing the tab is not replaced by an older server copy.
- `VelaWorkspaceView` turns Vela's own `persist` off. It applies the active
  document after construction, saves on debounced `state:changed` plus
  `beforeunload`, and applies the next document in place on switch (same-layout
  documents keep live charts and subscriptions).
- `ChartWorkspaceSwitcher` is the dialog: search, create from the typed name,
  rename, duplicate, delete with confirmation, and relative timestamps.

### Header

`AppHeader` is now a shared 40px app bar used by both routes:

- Brand and Dashboard / Charts navigation.
- Page context slot: dashboard layout tabs on `/`, chart workspace switcher on
  `/charts`.
- Sync status, keyboard shortcuts (charts), admin, settings, sign out.
- The dashboard layout tabs use an absolutely positioned menu trigger, so
  hovering no longer widens the tab or shifts the strip.

Vela still owns the chart toolbar underneath: symbol, timeframe chips,
style/layout, indicators, undo/redo, alerts, panels, screenshot.

### Keymap

`ws.keymap` is Vela's public shortcut registry (`register`, `rebind`,
`bindings`). The terminal registers:

| Chord | Action |
| --- | --- |
| `Alt+1`…`Alt+9` | Switch to the Nth favorite timeframe (duration order) |
| `Alt+]` / `Alt+[` | Next / previous timeframe |
| `Alt+Shift+S` | Star/unstar the current timeframe |
| `Alt+J` | Arm the Horizontal Ray tool |
| `Mod+Alt+O` | Open workspaces |
| `Mod+Alt+N` | New workspace |
| `Mod+Alt+]` / `Mod+Alt+[` | Next / previous workspace |
| `Mod+Alt+K` | Customize keyboard shortcuts |

Vela's chart, edit, drawing, and help bindings remain. The dialog lists every
binding, records a new chord, blocks duplicates, and persists overrides under
`terminal:chart:keymap-overrides`; `applyKeymapOverrides` re-applies them after
the descriptors are registered.

## Upstream follow-up

Remove the `.vela-workspace > .vela-ui-layer { z-index: 80 }` rule once the
packaged release fixes the layer host (issue #310). A second upstream fix would
make `VelaWorkspace` read a constructor `timeframeFavorites` option, removing
the post-construction seed.

## Sources

- [Vela - The workspace](https://docs.luxalgo.com/vela/user/workspace)
- [Vela - Workspaces](https://docs.luxalgo.com/platform/workspaces)
- [Vela - Shortcuts](https://docs.luxalgo.com/platform/charts/shortcuts)
- [LuxAlgo/Vela#44 - favorite timeframes](https://github.com/LuxAlgo/Vela/pull/44)
- [LuxAlgo/Vela#310 - timeframe menu closes on pointer move](https://github.com/LuxAlgo/Vela/issues/310)
- [Vela changelog 0.9.1](https://github.com/LuxAlgo/Vela/blob/main/CHANGELOG.md)
