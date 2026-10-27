# Workspace picker

The workspace picker is owned and rendered by `@terminal/charts/workspace`, not by the host.

## Behavior

- Lists every saved workspace from the workspace index.
- Shows the active workspace.
- Creates a workspace.
- Renames a workspace.
- Deletes a workspace with confirmation.
- Switches the active workspace.
- Restores the active workspace automatically on reload.
- Creates a default workspace when the list is empty.

## API

```ts
ws.workspaces.list(): WorkspaceMeta[];
ws.workspaces.active(): WorkspaceMeta;
ws.workspaces.create(input?: {
  name?: string;
  layout?: { rows: number; cols: number };
  symbol?: string;
  timeframe?: Timeframe;
  chartType?: ChartType;
}): Promise<WorkspaceMeta>;
ws.workspaces.rename(id: string, name: string): Promise<void>;
ws.workspaces.delete(id: string): Promise<void>;
ws.workspaces.switch(id: string): Promise<void>;
ws.workspaces.openPicker(): void;
```

`openPicker()` opens the package-owned picker surface. The workspace does not add a picker button to the header because the approved header has no such slot. Hosts may invoke `openPicker()` from their own action or keybinding.

## Creation rules

- If a new workspace request omits values, use the workspace construction defaults.
- The package mints the workspace id.
- `createdAt`, `updatedAt`, and `lastOpenedAt` are package-managed.
- A new workspace is persisted immediately.
- A new workspace does not copy another workspace's cells unless the caller explicitly provides seeds.

## Deletion rules

- Deleting the active workspace switches to the most recently opened remaining workspace.
- If no workspaces remain, create a new default workspace.
- Deleting a workspace removes its state document and any package-owned panel state for that workspace.
- Host-owned extension state outside the workspace document is not deleted.

## Switch behavior

Switching workspaces:

1. Flushes the current workspace state.
2. Updates the index active id.
3. Tears down the current cells and docks.
4. Restores the target workspace document.
5. Mounts the target layout.
6. Emits `workspace:switched`.
7. Emits `state:changed`.

The target workspace uses the same AtlasStorage adapter. The theme is not changed by workspace switching.

## Picker UI requirements

- Uses the workspace theme.
- Keyboard accessible.
- Search or filter is optional; the list can be short.
- Shows workspace name, last-opened time, and active state.
- Create, rename, and delete actions are available without leaving the picker.
- Destructive delete requires confirmation.
- No host-specific branding or navigation.

## Failure behavior

- If the workspace index cannot be loaded, create a memory-backed default workspace and emit `error`.
- If an individual workspace document fails to parse, keep the list entry but open it with a valid default layout and emit `error`.
- Do not silently delete a corrupted workspace until the user explicitly deletes it.
