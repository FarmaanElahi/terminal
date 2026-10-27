# Docks

## Placements

Three independent dock placements exist:

- left
- right
- bottom

Each placement may have one active panel. All three placements may be open simultaneously.

A placement with no registered panels has no rail and no panel area.

## Registration

Dock panels are contributed as global, import-time data descriptors:

```ts
registerDockPanel({
  id: "account.journal",
  placement: "right",
  title: "Journal",
  icon: "journal",
  order: 30,
  size: 360,
  minSize: 260,
  maxSize: 720,
  resizable: true,
  overlay: false,
  pinnable: true,
  maximizable: true,
  mount(ctx, body, header) {
    // mount panel content
    return {
      onActiveCell(cell) {},
      onOpen() {},
      destroy() {},
    };
  },
});
```

Rules:

- Registration is not persisted.
- Re-registering an id replaces its descriptor.
- Late registration requires `ws.refreshContributions()`.
- `mount` must not reach into workspace internals; it receives a themed host, body, and header.
- A panel that throws while mounting logs the failure and renders an empty panel.
- Panel ids are stable across sessions because width/height/open state key off them.

## Panel API

```ts
interface DockPanelDescriptor {
  id: string;
  placement: "left" | "right" | "bottom";
  title: string;
  icon: string;
  order?: number;
  size?: number;
  minSize?: number;
  maxSize?: number;
  resizable?: boolean;
  overlay?: boolean;
  pinnable?: boolean;
  maximizable?: boolean;
  mount(ctx: DockContext, body: HTMLElement, header: DockHeader): DockPanelLifecycle;
}
```

`DockHeader` provides:

- title
- optional slot between the title and controls
- close
- pin/unpin
- maximize/restore

`DockContext` provides:

- workspace
- active cell
- active chart
- theme
- toast
- `requestSave()`
- `openPanel(id)`
- `closePlacement(placement)`

## One panel per placement

- Opening a panel closes the currently open panel in the same placement.
- Opening a left panel never closes a right or bottom panel.
- The bottom panel has one active widget at a time.
- There is no tab strip.

## Bottom rail

- Each registered bottom widget gets one button in the bottom rail.
- Selecting a button opens that widget and closes the previous bottom widget.
- With no registered bottom widgets, the rail and pane are hidden.
- Registrations are not persisted.
- The open/closed state and height are persisted.
- Maximize is transient.

## Geometry and state

Persist per placement:

```ts
interface DockPlacementState {
  openId: string | null;
  size: number | null;
  pinned: boolean;
}
```

- left/right `size` is width.
- bottom `size` is height.
- double-clicking the resize handle resets the size to the descriptor default.
- Sizes clamp to min/max.
- Resizing never blocks chart painting.
- Geometry is stored in the workspace document.

Not persisted:

- panel content;
- panel internal state;
- registered panels;
- maximize state.

Panel modules that need persistence use AtlasStorage and a namespaced key, or workspace extension state.

## Placement behavior

- Docked left/right panels shrink the grid horizontally.
- Docked bottom panels shrink the grid vertically.
- `overlay: true` panels float over the grid and do not resize it.
- Pinnable overlay panels can be pinned into a docked column.
- Maximized panels cover the workspace and do not permanently alter layout geometry.
- Closing a panel restores the prior grid size.

## Lifecycle

- `mount` runs when the panel first opens or when a workspace with an open panel is restored.
- `onOpen` runs after it becomes visible.
- `onActiveCell` runs whenever the active cell changes.
- `destroy` runs when the panel id is unregistered, the workspace is destroyed, or the panel implementation is replaced.

## Acceptance

- Left, right, and bottom panels can be open at once.
- Opening a second left panel closes the first left panel only.
- Bottom rail appears only when bottom widgets are registered.
- One bottom widget is open at a time.
- Geometry persists; content, registrations, and maximize do not.
- Overlay/pin behavior is stable across cell switches.
