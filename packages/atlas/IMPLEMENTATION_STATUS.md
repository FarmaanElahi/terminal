# Atlas renderer migration status

Goal: replace the temporary single-pane projection with Vela-style coordinate,
pane, scale, input, and indicator rendering, while keeping Atlas's entry,
engine, data, indicator catalog, and candle painter.

Constraints:

- Do not depend on Vela as a package.
- Keep our candle rendering/geometry.
- Direct gesture updates: no viewport animation between gesture and candles.
- Run `pnpm --filter @terminal/atlas check`.
- Commit after each completed item.

## Checklist

- [x] ViewportState, bar-time, CoordinateSystem ported
- [x] Replace NativeViewport/createProjection with CoordinateSystem
- [x] Per-pane PriceScale and pane layout
- [x] Candle painter on CoordinateSystem
- [x] Grid/axes/crosshair on CoordinateSystem
- [x] Input pan/zoom/pinch direct on viewport and pane scale
- [x] Indicator model store and mount/update/remove
- [x] Overlay indicator series/fills/price lines rendered
- [x] Overlay series included in autoscale
- [x] Volume layer rendered
- [x] VPVR layer rendered
- [x] Separate-pane indicators rendered
- [x] Current tests updated and passing
- [ ] Manual/log/percent per-pane scale controls
- [ ] Own-scale indicator columns
- [ ] Axis drag and pane resize gestures
- [ ] Indicator drawings: boxes, labels, tables, linefills
- [ ] Full Vela InputController parity (fling, long-press, touch axis sheets)

## Known current state

- `CoordinateSystem` is wired for candles, grid, axes, crosshair, pan/zoom/pinch, and study panes.
- Native indicators mount/update/remove and render overlay series, fills, price lines, markers, lines, and polylines.
- Separate-pane indicators get their own auto-scaled pane.
- Volume and VPVR render on the main price pane.
- Gestures update the viewport and pane scale directly; there is no eased viewport animation.
- Candles use our device-pixel candle geometry.
