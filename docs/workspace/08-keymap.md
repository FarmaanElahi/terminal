# Keymap

## Principle

Every shortcut belongs to one workspace-owned keymap. There is no second shortcut list in chart code, the header, or a panel.

## API

```ts
const off = ws.keymap.register({
  id: "workspace.open-symbol-search",
  keys: "mod+k",
  label: "Open symbol search",
  category: "Workspace",
  scope: "workspace",
  when: (ctx) => ctx.workspace.ready,
  run: (ctx) => ctx.openSymbolSearch(),
});

ws.keymap.unregister("workspace.open-symbol-search");
ws.keymap.rebind("workspace.open-symbol-search", "mod+shift+k");
ws.keymap.reset("workspace.open-symbol-search");
ws.keymap.resetAll();
ws.keymap.bindings();
ws.keymap.openPanel();
```

## Binding model

```ts
interface KeyBinding {
  id: string;
  keys: string | readonly string[];
  label: string;
  category: string;
  description?: string;
  scope?: "global" | "workspace" | "chart" | "dialog" | "text";
  priority?: number;
  when?: (ctx: KeymapContext) => boolean;
  run: (ctx: KeymapContext, event: KeyboardEvent) => void;
}
```

- `mod` resolves to Command on macOS and Ctrl elsewhere.
- Multiple chords per binding are allowed.
- Keys are normalized to a canonical chord string.
- Registration is per workspace instance.
- Re-registering an id replaces the binding.

## Scopes

- `global`: fires regardless of focus inside the workspace.
- `workspace`: fires when focus is in the workspace chrome or active chart.
- `chart`: fires when the active chart owns focus and no dialog is open.
- `dialog`: active while a workspace dialog/popover is open.
- `text`: used only when explicitly needed inside editable fields; normal text entry suppresses all non-global bindings.

The top scope wins. Dialog scopes suppress workspace/chart scopes. Typing in an input suppresses bindings except `global` bindings explicitly marked otherwise.

## Default bindings

The workspace registers defaults for:

- workspace shortcuts;
- chart shortcuts currently exposed by `@terminal/charts`;
- dock open/close controls where defined;
- symbol and interval palettes;
- shortcuts panel.

Chart-level shortcut handlers must be routed through the workspace keymap. Charts must not attach independent document-level keyboard listeners while mounted in a workspace.

## Remapping and conflicts

- Users may remap any binding whose descriptor allows it.
- Overrides are stored per workspace in the workspace state document.
- A remap that conflicts with another binding in the same or higher-priority scope is rejected with feedback; the old binding remains.
- `priority` resolves otherwise-valid overlaps deterministically; higher priority wins.
- Duplicate ids replace; duplicate chords are reported.
- Reset restores the registered default chord.

## Shortcuts panel

`?` opens the workspace shortcuts panel.

Contents:

- all registered bindings, grouped by category;
- label, description, current chords, scope;
- remap controls;
- reset per binding and reset all;
- current conflicts.

The panel is the only shortcut reference surface. There is no separate shortcut list in a settings dialog.

## Host and plugin registration

- Hosts and plugins register through `ws.keymap.register`.
- Registration is tied to the workspace instance; a workspace destruction unregisters its listeners.
- Widget actions do not implicitly register shortcuts. An action that needs one registers it explicitly.
- Dock panels may register shortcuts while mounted and must dispose them on destroy.

## Context

```ts
interface KeymapContext {
  workspace: AtlasWorkspace;
  activeCell: WorkspaceCell;
  chart: AtlasChart;
  event: KeyboardEvent;
  replay: WorkspaceReplayController;
  openSymbolSearch(query?: string): void;
  openIntervalPalette(seed?: string): void;
  openDock(id: string): void;
  closeDock(placement: "left" | "right" | "bottom"): void;
  openWorkspacePicker(): void;
}
```

## Persistence

- Keymap overrides live in `workspace.keymap.overrides`.
- Registered binding descriptors are not persisted.
- Default bindings are reconstructed by the package.
- Unknown override ids are retained but ignored until the binding is registered again.

## Acceptance

- Every shortcut is listed in one panel.
- Remapping persists per workspace and survives reload.
- Conflicts are rejected and visible.
- Focused inputs do not trigger global shortcuts except explicitly allowed ones.
- Chart keyboard behavior works through the workspace keymap.
- Destroying a workspace removes all listeners.
