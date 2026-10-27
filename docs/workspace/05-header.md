# Header

The workspace owns exactly one shared header. `AtlasChart` remains headerless.

## Presence

```ts
header?: boolean; // default true
```

- The header is present by default.
- `header: false` removes the entire header; the workspace remains controllable through the imperative API and host-provided chrome.
- The header is not a per-cell component.
- The header is not a separate chart widget.
- `layout: false` uses the same header with one cell.

## Layout

Left-to-right desktop composition:

1. Symbol search trigger and current symbol
2. Timeframe favorites and timeframe control
3. Chart type control
4. Contributed actions slot
5. Layout control on the right
6. Indicators
7. Replay
8. Undo and redo

Exact spacing and visual tokens follow the shared workspace theme. The header's state is always the active cell's state.

## Symbol

- Opens the workspace symbol search.
- Selecting a symbol changes the active cell.
- Sync links may propagate the symbol to follower cells.
- Bare, listing-prefixed, and provider-prefixed symbols follow the feed contract.

## Timeframe

- Shows favorite timeframe chips and a dropdown for the full feed-supported list.
- Users can favorite/unfavorite timeframes.
- Custom intervals are accepted through the same grammar as the workspace interval entry.
- Invalid or unsupported intervals are rejected with an inline error or toast.
- Favorites are stored per workspace.
- Timeframe selection changes the active cell; interval sync may propagate it.

## Chart type

- Per-cell chart type selector.
- Chart type is not synchronized by the Style link.
- If chart type is omitted during construction, it defaults to `candle`.
- The current chart type is always explicit in state.

## Indicators

- Opens the indicator picker.
- Native indicators and custom scripts appear in separate sections.
- Custom script source is not part of workspace state.
- Adding/removing indicators goes through the workspace undo/redo timeline.
- The active cell receives the change.

## Layout

- Located on the right side of the header.
- Opens the 4x4 layout picker.
- Contains the sync switches:
  - Symbol
  - Interval
  - Crosshair
  - Style
  - Time
- No raw viewport switch.
- In `layout: false`, layout controls and sync switches are hidden.

## Replay

- A header replay control is present.
- It drives the workspace-wide replay controller.
- Replay state is not persisted.
- The control reflects the active cell's replay cursor while the clock is workspace-wide.

## Undo/redo

- Operates on the active cell's edit history.
- Adding/removing indicators through the header enters that history.
- Undo/redo buttons disable when the active cell has no matching history.
- Switching active cell updates the buttons immediately.

## Omitted from the header

- Alerts.
- Host or brand slot.
- Chart settings.
- Side-panel toggles.
- Theme switcher.

Panel toggles live on their respective dock rails.

## Contributed actions

Topbar actions are data descriptors supplied through `registerWidgetAction`.

- They do not receive DOM ownership of the header.
- They render in the contributed-actions area.
- Ordering and alignment follow the action descriptor.
- Built-in header slots cannot be replaced in this phase.

## Accessibility and focus

- Controls are keyboard reachable.
- The active cell identity is announced.
- Opening a header popover does not activate a different cell.
- Closing a popover restores focus to its trigger.
- The header does not steal focus from the active chart unless the user invokes a header control.
