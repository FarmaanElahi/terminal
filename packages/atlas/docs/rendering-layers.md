# Atlas native rendering layers

This document defines what each paint layer owns. The renderer repaints from the
requested layer upward, so a change that belongs in a lower layer must also
repaint the layers above it.

The current Canvas backend uses one full-size canvas per layer. A layer is a
semantic boundary, not necessarily a separate visual rectangle on screen.

## Bottom-to-top

| Layer | Owns | Does not own |
| --- | --- | --- |
| `GRID` | Background, pane separators, grid lines, axes, tick labels, axis labels and axis chips, axis hover/controls | Candles, indicator series, crosshair lines |
| `DATA` | Candles, volume, VPVR, indicator series/fills/backgrounds, indicator price lines and drawings, the last-price line | Chart drawing-tool geometry, crosshair chrome |
| `DRAWINGS` | Chart drawing-tool geometry, selection handles, drawing previews | Indicator output, axes, crosshair |
| `OVERLAY` | Crosshair lines, crosshair price/time chips, pointer and interaction chrome | Last-price chip, indicator value chips, axis ticks |

## Axis labels and chips

Axis chips are a first-class axis-label concept, not plot data. They belong in
the axis gutter and are painted by the `GRID` layer's axis pass.

- **Last-price chip** — filled axis chip at the latest main-series close.
- **Indicator value chips** — outlined axis chips at the last finite value of
  each visible value/candle series; the chip color comes from the series color.
- **Crosshair chip** — belongs to the `OVERLAY` layer because pointer movement
  is high-frequency and must not repaint the axes.

The **last-price line** is separate from the last-price chip. It is plot
content and belongs to `DATA`, not the axis area.

The `PriceLine` indicator output is also plot content: it is a horizontal line
and does not imply an axis chip.

If the axis is later split into its own physical canvas, the axis chips move
with the axis content; their layer ownership does not change.

## Repaint guidance

- Viewport, scale, mode, pane-height, or axis change → `GRID`
- Bar, candle, volume, indicator, or last-price-line change → `DATA`
- Chart drawing-tool change → `DRAWINGS`
- Crosshair or pointer-only change → `OVERLAY`
- A data or indicator change that changes autoscale must repaint from `GRID`
  so the axis chips and tick labels stay aligned.

## Current implementation notes

- `NativeRenderer.LAYERS` is the authoritative bottom-to-top order.
- `Canvas2DBackend.paintAxes` paints the axis gutter during `GRID`.
- Indicator series and price lines are painted during `DATA`.
- Crosshair lines and the crosshair chip are painted during `OVERLAY`.
- Chart drawing tools are reserved for `DRAWINGS`; indicator drawings currently
  render through the indicator scene in `DATA`.
