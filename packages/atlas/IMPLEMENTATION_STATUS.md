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
- [ ] Per-pane PriceScale and pane layout
- [x] Candle painter on CoordinateSystem
- [x] Grid/axes/crosshair on CoordinateSystem
- [x] Input pan/zoom/pinch direct on viewport and pane scale
- [ ] Indicator model store and mount/update/remove
- [ ] Overlay indicator series/fills/price lines rendered
- [ ] Overlay series included in autoscale
- [ ] Volume layer rendered
- [ ] VPVR layer rendered
- [ ] Separate-pane indicators rendered
- [ ] Current tests updated and passing

## Known current state

- Native indicators execute and emit `indicator:output` / `indicator:data`.
- `Canvas2DBackend` still renders only candles, grid, axes, crosshair.
- `NativeRenderer` still owns the temporary single-pane viewport/projection.
- `CoordinateSystem` is not wired.
