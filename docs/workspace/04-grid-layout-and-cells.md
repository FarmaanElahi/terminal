# Grid, layout, and cells

## Layout model

```ts
interface WorkspaceLayout {
  rows: number; // 1..4
  cols: number; // 1..4
}
```

- Maximum 16 cells.
- Any rectangular layout is valid: 1x1, 1x2, 2x1, 2x3, 3x3, 4x4, etc.
- There are no named layout presets.
- The layout picker is the 4x4 rectangle picker in the shared header.
- The rectangle is filled from the top-left.
- Changing layout never silently drops cell state.

## Cell identity

- Cell ids are durable: `cell-1` through `cell-16`.
- Declaration/order determines slot positions, not identity.
- A cell keeps its symbol, timeframe, chart type, settings, studies, drawings, pane layout, and viewport when the layout changes.
- Cells outside the visible rectangle are dormant.
- Dormant cells keep state but do not keep a live `AtlasChart` instance.
- Expanding the layout restores matching dormant cells; it only seeds cells that have never existed.

## Active cell

- The header, undo/redo, and keyboard focus use the active cell.
- The active cell is visually indicated by the cell ribbon.
- If a layout shrink removes the active cell's slot, move active state to the last surviving visible cell.
- Activating any cell updates the header before the next paint.
- In `layout: false`, the single cell is always active.

## New-cell seed

When a layout adds a cell that has no saved state:

1. Use the active cell as the seed when one exists.
2. Otherwise use `cell-1`.
3. Copy symbol, timeframe, chart type, settings, pane layout, and indicator instances.
4. Do not copy drawings automatically.
5. Apply sync links only after the cell is created.

The seed is a snapshot. The new cell does not remain coupled to the seed cell unless the corresponding sync link is enabled.

## Synchronization

Supported links:

```ts
interface WorkspaceSync {
  symbol: boolean;
  interval: boolean;
  crosshair: boolean;
  style: boolean;
  time: boolean;
}
```

- Only the active cell originates a synchronized change.
- Applying a change to follower cells must not re-emit the origin event.
- Async loads initiated by sync are ignored for fan-out.
- Changes applied while a target is loading are applied after the target is ready.

### Symbol

Copies the active cell's symbol to linked cells.

### Interval

Copies the active cell's timeframe to linked cells. Different cells may still have different intervals when this link is off.

### Crosshair

Maps the active cell's hovered time to follower charts and renders a ghost crosshair on their matching bar. The ghost is clear when the pointer leaves the origin chart.

### Style

Copies presentation settings:

- symbol colors and bar/line/area styles;
- canvas colors, grid, pane separators, margins;
- scale-mode presentation;
- status-line segments;
- session shading colors.

Style does **not** copy chart type. Chart type stays per cell.

### Time

The visible time window is shared across cells, even when their intervals differ.

- Sync by timestamps, not by bar index.
- Align follower windows to the same from/to time range.
- Preserve each cell's own bar spacing.
- A finer-timeframe cell clamps to its minimum zoom.
- Panning and zooming the active cell updates the linked time window.
- Time sync is the canonical viewport link; no separate raw-index viewport flag is exposed.

No drawing sync is provided in this phase.

## Layout picker

The header's right-side layout control opens a 4x4 grid picker.

- Hover previews the rectangle.
- Selecting a rectangle sets rows and columns.
- The active rectangle is highlighted.
- The layout popover also contains the five sync switches.
- There is no separate sync panel.

## Lifecycle and performance

- Mount only visible cells.
- Create/destroy chart instances as layout slots enter and leave visibility.
- Keep dormant state in memory and in the workspace document.
- A 4x4 layout may mount up to 16 charts; all must remain usable within the desktop performance budget.
- Avoid redundant chart loads when a cell is merely re-slotted without changing symbol/timeframe.

## Persistence

The state document stores:

- layout;
- active cell id;
- all live and dormant cell states;
- sync flags.

Restoring a document with a smaller layout keeps the additional cell states dormant instead of discarding them.

## Acceptance

- 1x1 -> 4x4 -> 1x1 -> 4x4 restores all 16 cells and their content.
- Active cell moves correctly when its slot is removed.
- New cells inherit the active-cell snapshot.
- Symbol, interval, crosshair, style, and time sync behave independently.
- Style sync does not copy chart type.
- Time sync aligns timestamps across different intervals.
- Dormant cells never keep a live chart instance.
