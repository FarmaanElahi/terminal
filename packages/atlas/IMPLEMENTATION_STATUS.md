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
- [x] PineTS engine inside `@terminal/atlas` (no separate addon package)
- [x] Pine output mapped to `NativeIndicatorOutput` and the native renderer
- [x] Atlas script-indicator lifecycle (`indicators.addScript`)
- [x] Pine worker engine and worker protocol
- [x] Manual/log/percent per-pane scale controls
- [x] Own-scale indicator columns
- [x] Axis drag and pane resize gestures
- [x] Indicator drawings: boxes, labels, tables, linefills
- [x] Full Vela InputController parity (fling, long-press, touch axis sheets)

## Known current state

- `CoordinateSystem` is wired for candles, grid, axes, crosshair, pan/zoom/pinch, and study panes.
- Native indicators mount/update/remove and render overlay series, fills, price lines, markers, lines, and polylines.
- Separate-pane indicators get their own auto-scaled pane.
- Volume and VPVR render on the main price pane.
- Gestures update the viewport and pane scale directly; there is no eased viewport animation.
- Candles use our device-pixel candle geometry.
- Each pane supports price, logarithmic, and percent scale modes, manual ranges, right-axis dragging, and study-pane height resizing.
- Touch input includes fling, long-press, and a right-edge axis-sheet gesture; gestures update state directly without a viewport animator.
- PineTS runs in-package through `PineEngine` or `PineWorkerEngine`; scripts use the same scene mount/update/remove path as native indicators.
- Pine output currently covers plots/candles, fills, levels, backgrounds, markers, bar colors, labels/lines/boxes/polylines/linefills/tables, alerts, and strategy context.
- Pine source libraries, import resolution, footprint gateways, secondary-series fetches, and worker execution are exposed from the Atlas package.
