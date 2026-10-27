# Keymap

## Principle

Host and plugin shortcuts belong to one workspace-owned keymap. The workspace ships with no default bindings while the command surface is rebuilt; shortcuts are added one at a time through the API.

The chart engine keeps its own keyboard controller for chart-local navigation. It is not mirrored into or changed by the workspace keymap.

## API

```ts
const off = ws.keymap.register({
  id: "host.open-symbol-search",
  keys: "mod+k",
  label: "Open symbol search",
  category: "Workspace",
  scope: "workspace",
  when: (ctx) => ctx.workspace.ready,
  run: (ctx) => ctx.openSymbolSearch(),
});

ws.keymap.unregister("host.open-symbol-search");
ws.keymap.rebind("host.open-symbol-search", "mod+shift+k");
ws.keymap.reset("host.open-symbol-search");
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

Defaults are intentionally empty for now.

The workspace registers no defaults for:

- workspace-level shortcuts;
- chart shortcuts;
- dock controls;
- symbol or interval palettes;
- the shortcuts panel.

That includes `mod+k`, `?`, and every other chord. Hosts and plugins add shortcuts one by one with `ws.keymap.register()` as the command surface is rebuilt. `bindings()` returns only those host/plugin registrations.

Chart-level keyboard behavior remains in the chart engine's existing keyboard controller and is outside this keymap until it is migrated deliberately.

## Remapping and conflicts

- Users may remap any binding whose descriptor allows it.
- Overrides are stored per workspace in the workspace state document.
- A remap that conflicts with another binding in the same or higher-priority scope is rejected with feedback; the old binding remains.
- `priority` resolves otherwise-valid overlaps deterministically; higher priority wins.
- Duplicate ids replace; duplicate chords are reported.
- Reset restores the registered default chord.

## Shortcuts panel

Open the workspace shortcuts panel with `ws.keymap.openPanel()`. There is no default keyboard chord for it. The playground shell exposes it through its Shortcuts button.

Contents:

- all registered bindings, grouped by category;
- label, description, current chords, scope;
- remap controls;
- reset per binding and reset all;
- current conflicts.

When no bindings are registered, the panel shows a clear empty state explaining that hosts and plugins can register a shortcut with `ws.keymap.register()`. The panel is the shortcut reference for registered host/plugin bindings.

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
- The registered descriptor supplies the reset chord.
- Unknown override ids are retained but ignored until the binding is registered again.

## Acceptance

- `bindings()` is empty until a host or plugin registers a binding.
- No default chord, including `mod+k` or `?`, opens the panel or triggers another workspace action.
- `openPanel()` shows registered bindings, or a clear empty state when there are none.
- Remapping persists per workspace and survives reload.
- Conflicts are rejected and visible.
- Focused inputs do not trigger global shortcuts except explicitly allowed ones.
- Destroying a workspace removes all listeners.
