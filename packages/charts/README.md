# @terminal/charts

Atlas is the clean-room chart engine for Terminal. This package is the single
home for the engine, its renderer, the reference shell, tests, and design docs.
It is intentionally **one package for now**. The public subpaths already keep
browser and non-browser code separable so the modules can be split into
packages later without changing the data or drawing contracts.

The implementation is based on observed chart behavior, not proprietary source.
Atlas does not bundle third-party chart code, fonts, or assets.

## Package boundaries

| Entry point | Runtime | Contents |
| --- | --- | --- |
| `@terminal/charts` | browser + headless | Everything below |
| `@terminal/charts/core` | headless | Bars, synthetic feed, resampling, data store, scales, indicators, drawings, commands, formatting |
| `@terminal/charts/browser` | browser | `AtlasChart`, layered Canvas 2D renderer, themes, layout |
| `@terminal/charts/render` | browser | Low-level painter and layer primitives for custom shells |
| `@terminal/charts/providers/binance` | browser + headless | Binance Spot `MarketDataProvider` sample |
| `@terminal/charts/study-worker` | worker | Optional study-evaluation worker entry for `AtlasChartOptions.studyWorker` |

`core` has no DOM dependency. `browser` and `render` require Canvas 2D.
`study-worker` is the optional native-study worker entry; pass it through
`AtlasChartOptions.studyWorker`. Streaming-capable script engines open their
persistent session before the first tick; there is no static chart mode.
The package currently exports TypeScript source, following the
`@terminal/shared` convention, and is consumed by the workspace bundler.

## Current status

The migrated reference slice covers:

- Deterministic synthetic daily bars for four symbols, with weekly and monthly
  resampling, a bounded range cache, coalesced range requests, 50k-bar fixtures,
  and a streaming-tick helper.
- A provider-neutral `MarketDataFeed` with an eagerly indexed provider registry,
  provider-qualified `PROVIDER:TICKER` / listing-prefix / bare-symbol routing, history
  forwarding, cancellation, live subscriptions, and polling fallback. The chart
  owns this feed by default, so `chart.data.registerProvider(...)` works without
  passing a feed; a supplied feed overrides it. A Binance Spot sample provider
  adds public klines, symbol metadata, pagination, and a kline WebSocket.
- All twenty chart types: candles, CandleVolume, hollow candles, OHLC bars, HLC
  bars, classic HLC, high-low, line, line with markers, step line, area, HLC
  area, columns, baseline, Drawdowns, Renko, line break, Kagi, point & figure,
  and Heikin Ashi. The reference workspace seeds volume only; SMA, BB, RSI and
  other indicators are added as generic study instances from the library. There
  is no separate legacy indicator path.
- A shared `ChartTypeRenderer` registry with a prepared-series contract:
  bar-aligned types use an identity source mapping, sequence-based types can
  supply display-to-source indices, and close-only scaling covers line, line
  with markers, step, area, baseline, and Drawdowns. Heikin Ashi uses the
  transformed-series path; Renko, line break, Kagi, and point & figure use
  derived display sequences and opt studies into display values
  (`studySource: "display"`). Drawdowns uses a percent-valued display series and
  a percent-labelled axis while the legend keeps raw OHLC.
- Per-chart-type options through `chartTypeOptions` / `setChartTypeOptions`:
  `renkoBrickSize`, `baselinePrice`, `lineBreakLines`, `kagiReversal`,
  `pointFigureBoxSize`, and `pointFigureReversal`, with deterministic defaults.
- Linear, logarithmic, and percent price scales, manual range from axis drag,
  metric-aware last-price chip collision avoidance, and a shared
  `CoordinateSpace`.
- Pan, thresholded swipe/momentum, horizontal and vertical pan, wheel classifier,
  pinch midpoint translate, crosshair, keyboard navigation/zoom, fit-content,
  reset-to-latest, and price-axis drag.
- The fourteen-tool Phase 3 drawing set with body movement, larger canvas
  anchor handles with hover feedback, a stationary draggable per-tool toolbar,
  a capability-filtered settings dialog (style, text, coordinates, visibility),
  double-click-to-settings, coalesced preview/commit editing, z-order, lock/hide
  enforcement, undo/redo, v2 persistence with v1 migration, and import/export.
- A chart settings modal organized by active chart type, with Symbol, Status
  line, Scales and lines, Canvas, Trading, Alerts, and Events sections;
  chart-type presets, staged apply/cancel, reset, a template menu, document
  persistence, and autosave. Controls whose painter or data source is not
  implemented are disabled and documented instead of simulated.
- Dark, light, high-contrast, and color-blind-safe themes, DPR-aware four-layer
  rendering, dirty-channel frame coalescing, a generic main-pane volume band,
  arbitrary
  study panes, and a responsive reference shell.
- A declarative study framework with 41 native calculators, registry, runtime
  seam, error isolation, graph ordering, generic line/area/histogram/band
  painters, profiles, levels, per-instance visibility/pane/scale/plot styles,
  a schema-generated settings dialog, and debounced autosave. An optional
  browser worker evaluates studies while the main series, scales, and paint stay
  synchronous; native evaluation remains the default. Chart-local JavaScript
  study registration can add host-authored source through the same study/result
  and render-item pipeline. Volume is a
  generic, removable study instance (main-pane lower band, dedicated 0..max
  volume normalization) in the reference shell. The legacy `StudiesFlags`,
  `computeStudies`, `setStudy`, `setVolumePane`, built-in RSI pane, and
  SMA/BB/RSI overlay painters have been removed.
- Explicit per-plot renderer types (line, line/step/area with breaks, step with
  diamonds, histogram, columns, cross, circles) with per-instance type
  overrides, indicator-level price-axis labels, status-line value/input flags,
  precision, and double-click-to-settings from any plot or price label.
- Explicit study scale policy: separate panes own isolated price/percent/
  bounded/percent scales, volume bands use their own normalization, visible
  main-pane price studies join the main autoscale, and incompatible same-pane
  scale requests are isolated with a surfaced warning. Chart settings do not
  own volume configuration.
- Compare overlays, DST-safe session helpers, replay cursor/hide-future,
  price alerts and history, versioned chart templates, plugin capability gates,
  localized formatters, and an opt-in telemetry hook.
- A multi-chart workspace with 1–9 cells: fixed presets plus a flexible 3×3
  grid, a flush zero-gap layout with resizable pointer/keyboard splitter
  tracks, a subtle active-cell outline, independent `AtlasChart` per
  cell, active-cell toolbar routing, directional
  symbol/interval/type/crosshair/time/pan-zoom/drawings sync,
  symbol+interval-scoped drawing copy, safe localStorage restore, reset, and a
  responsive Workspace panel.
- Per-cell chart chrome: a flat inline status line with a monogram badge,
  symbol · timeframe · exchange, O/H/L/C, change and volume on one line,
  study rows, per-cell collapse state, status-line settings, and a hidden
  bottom-center hover/focus toolbar for zoom, fit, pan and scroll-to-latest.
- A focusable chart with `aria-live` values, keyboard-only drawing placement,
  10k-operation undo/redo fuzzing, 500-drawing stress verification, and CI.

The standalone Phase 0–5 slice is implemented in this package, with Phase 6
hardening/verification partially complete. Remaining work is explicitly the
long tail: Waves 2–4 of the drawing inventory, full exchange calendars, host worker
lifecycle/demo wiring, host-app integration, pixel-diff/cross-browser sign-off,
plugin execution sandbox, and production/legal sign-off. See
`docs/03-phases.md`, `docs/08-capability-matrix.md`, and
`docs/09-requirement-implementation-map.md`. Scripting/indicator execution is
still an open decision; no external runtime is bundled.

## Layout

```
packages/charts/
  src/core/       DOM-free models, data, scales, pure study math, studies, drawings, documents
  src/render/     Canvas layers, layout, painters, themes, study renderer
  src/chart.ts    AtlasChart controller, input, commands, events
  src/browser.ts  Browser-only public exports
  src/index.ts    Convenience export of core + browser
  (Meridian demo lives in packages/charts-demo)
  tests/unit/     DOM-free deterministic unit suites
  tests/integration/ Cross-module pipeline and stress suites
  scripts/        Parity tooling
  docs/           Architecture, rendering, phases, testing, UI, risks, runtime
```

The Meridian demo is a separate consumer package, `@terminal/charts-demo`.
It is not part of `@terminal/charts` exports or source, and it is the only
place that bundles the PineTS addon and AGPL runtime.

## Develop

From the repository root:

```bash
pnpm install
pnpm --filter @terminal/charts check
```

Or run the pieces:

```bash
pnpm --filter @terminal/charts typecheck
pnpm --filter @terminal/charts test
pnpm --filter @terminal/charts-demo demo:check
```

`demo:build` writes `packages/charts-demo/dist/atlas-chart.html`, a
self-contained, minified artifact with the bundled engine, Meridian shell,
Pine engine, and CSS. The demo package is separate so the chart core stays
engine-only and PineTS/AGPL never enters `@terminal/charts`.

`demo:verify` drives the built artifact with Playwright and checks the initial
paint, pan, zoom, crosshair, all fourteen drawing tools, keyboard-only drawing,
undo/redo, study toggles, all twenty chart types, axis drag-to-scale, theme
switching, the main-pane volume band, per-cell inline status lines and bottom hover
toolbars, 2×2 alignment, splitter drag/keyboard/reset/reload, per-frame canvas
sampling during resize, persistence across reload, the 500-drawing stress case,
multi-chart layouts and sync, and responsive layouts including a 2×2 grid at
320/390/768/1440. It fails on console or page errors. Set
`CHROMIUM_PATH` if Chromium is not discoverable.

The full local gate is:

```bash
pnpm --filter @terminal/charts check
```

## Reference shell

The demo is the current visual reference and design language source. It is
named **Meridian** in the UI; the engine is **Atlas**. The shell is responsive
down to a 320px viewport and preserves the layered canvas contract used by the
engine.

## Design documents

- [Architecture](docs/01-architecture.md)
- [Rendering](docs/02-rendering.md)
- [Phase plan](docs/03-phases.md)
- [Testing](docs/04-testing.md)
- [Reference UI](docs/05-ui.md)
- [Clean-room and migration risks](docs/06-migration-cleanroom-risks.md)
- [Study runtime decision](docs/07-study-runtime.md)
- [Capability matrix](docs/08-capability-matrix.md)
- [Multi-chart workspace](docs/13-workspace.md)
- [Market-data feeds and providers](docs/20-market-data-providers.md)

## Next split (when needed)

The intended later split is along the existing entry points:

1. `@terminal/charts-core` for headless data/scales/studies/drawings.
2. `@terminal/charts-browser` for `AtlasChart` and Canvas rendering.
3. A React shell package once host integration begins.

Do not add DOM imports to `core` in the meantime.
