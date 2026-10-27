# Public API

Package import:

```ts
import {
  AtlasWorkspace,
  WorkspaceManager,
  WorkspacePicker,
  createMemoryStorage,
  registerWidgetAction,
  registerDockPanel,
} from "@terminal/charts/workspace";
```

## Constructor

```ts
const ws = new AtlasWorkspace(host, options);
await ws.whenReady();
```

Construction is synchronous. Storage restoration may be asynchronous. Until `whenReady()` resolves, the workspace renders a loading shell rather than mounting cells.

```ts
interface AtlasWorkspaceOptions {
  workspaceId?: string;
  storage?: AtlasStorage;
  persist?: boolean | string; // true -> default key; string -> custom key
  theme?: "dark" | "light";
  header?: boolean;
  layout?: { rows: number; cols: number } | false;
  symbol?: string;
  timeframe?: Timeframe;
  chartType?: ChartType;
  providers?: Record<string, () => MarketDataProvider>;
  feed?: ChartFeed;
  cells?: readonly WorkspaceCellSeed[];
  autofocus?: boolean;
  scriptResolver?: WorkspaceScriptResolver;
}
```

Defaults:

- `persist`: enabled, localStorage adapter.
- `theme`: `"dark"`.
- `header`: `true`.
- `layout`: `{ rows: 1, cols: 1 }`.
- `chartType`: `"candle"` if omitted.
- `workspaceId`: active workspace from the manager, or a newly created default workspace.

## Lifecycle

```ts
await ws.whenReady();
ws.destroy();
```

`whenReady()` resolves after the workspace state has been restored, the default workspace exists when needed, and the active cells have mounted. It rejects on fatal setup failures. Storage failures that can safely fall back to defaults are emitted as `error` and do not reject.

## State

```ts
ws.getState(): WorkspaceState;
ws.applyState(state: WorkspaceState): void;
```

`getState()` returns a plain, serializable, versioned document. `applyState()` is defensive and never accepts malformed structural data.

## Layout and cells

```ts
ws.getLayout(): WorkspaceLayout;
ws.setLayout(layout: { rows: number; cols: number }): void;
ws.cells(): WorkspaceCell[];
ws.getCell(id: string): WorkspaceCell | null;
ws.activeCell: WorkspaceCell;
ws.setActiveCell(id: string): void;
```

## Active-cell actions

```ts
ws.setSymbol(symbol: string): void;
ws.setTimeframe(timeframe: Timeframe): void;
ws.setChartType(type: ChartType): void;
```

These act on the active cell and follow the configured sync links.

## Workspace selection

```ts
ws.workspaces.list(): WorkspaceMeta[];
ws.workspaces.active(): WorkspaceMeta;
ws.workspaces.create(input?: CreateWorkspaceInput): Promise<WorkspaceMeta>;
ws.workspaces.rename(id: string, name: string): Promise<void>;
ws.workspaces.delete(id: string): Promise<void>;
ws.workspaces.switch(id: string): Promise<void>;
ws.workspaces.openPicker(): void;
```

## Theme

```ts
ws.setTheme(theme: "dark" | "light"): void;
ws.getTheme(): "dark" | "light";
```

Theme is not stored in the workspace document.

## Replay

```ts
ws.replay.start(options?: ReplayStartOptions): Promise<void>;
ws.replay.step(): void;
ws.replay.stepUpdate(): void;
ws.replay.play(intervalMs?: number): void;
ws.replay.pause(): void;
ws.replay.stop(): void;
ws.replay.state(): WorkspaceReplayState;
ws.replay.bounds(): ReplayBounds;
ws.replay.on(event, listener): Unsubscribe;
```

## Keymap

```ts
ws.keymap.register(binding: KeyBinding): Unsubscribe;
ws.keymap.rebind(id: string, keys: string | readonly string[]): void;
ws.keymap.reset(id?: string): void;
ws.keymap.bindings(): readonly ResolvedKeyBinding[];
ws.keymap.openPanel(): void;
```

## Docks

```ts
ws.docks.open(id: string): void;
ws.docks.close(placement: DockPlacement): void;
ws.docks.toggle(id: string): void;
ws.docks.state(): DockState;
```

## Events

```ts
ws.on(event, listener): Unsubscribe;
```

Required events:

- `ready`
- `error`
- `state:changed`
- `cell:active`
- `cell:created`
- `cell:destroyed`
- `layout:changed`
- `theme:changed`
- `workspace:switched`
- `workspace:created`
- `workspace:renamed`
- `workspace:deleted`
- `dock:opened`
- `dock:closed`
- `replay:start`
- `replay:step`
- `replay:tick`
- `replay:pause`
- `replay:stop`

## Global contribution APIs

```ts
registerWidgetAction(descriptor: WidgetActionDescriptor): void;
registerDockPanel(descriptor: DockPanelDescriptor): void;
```

Both registries are global and import-time. A subsequently constructed workspace projects the current registry. Late registrations require `ws.refreshContributions()`.

## Exported types

- `AtlasStorage`
- `WorkspaceMeta`
- `WorkspaceState`
- `WorkspaceLayout`
- `WorkspaceCell`
- `WorkspaceCellSeed`
- `WidgetActionDescriptor`
- `DockPanelDescriptor`
- `KeyBinding`
- `ResolvedKeyBinding`
- `WorkspaceReplayState`
- `WorkspaceScriptResolver`
- `WorkspaceScriptResolution`
