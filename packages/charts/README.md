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

`core` has no DOM dependency. `browser` and `render` require Canvas 2D.
The package currently exports TypeScript source, following the
`@terminal/shared` convention, and is consumed by the workspace bundler.

## Current status

The migrated reference slice covers:

- Deterministic synthetic daily bars for four symbols, with weekly and monthly
  resampling.
- Nineteen chart types: candles, CandleVolume, hollow candles, OHLC bars, HLC
  bars, classic HLC, high-low, line, line with markers, step line, area, HLC
  area, columns, baseline, Renko, line break, Kagi, point & figure, and Heikin
  Ashi, with volume, SMA 20, SMA 50, Bollinger Bands, and RSI 14.
- A shared `ChartTypeRenderer` registry with a prepared-series contract:
  bar-aligned types use an identity source mapping, sequence-based types can
  supply display-to-source indices, and close-only scaling covers line, line
  with markers, step, area, and baseline. Heikin Ashi uses the transformed-series
  path; Renko, line break, Kagi, and point & figure use derived display
  sequences and opt studies into display values (`studySource: "display"`).
  The legend keeps reporting raw OHLC for all types.
- Per-chart-type options through `chartTypeOptions` / `setChartTypeOptions`:
  `renkoBrickSize`, `baselinePrice`, `lineBreakLines`, `kagiReversal`,
  `pointFigureBoxSize`, and `pointFigureReversal`, with deterministic defaults.
- Linear, logarithmic, and percent price scales.
- Pan, wheel zoom, crosshair, light OHLC-value magnet, keyboard navigation,
  and reset-to-latest.
- Trend line, horizontal line, and rectangle drawings with hit testing,
  selection, preview, undo, redo, and delete.
- Dark and light themes, DPR-aware four-layer rendering, dirty-channel frame
  coalescing, and a responsive reference shell.

This is the first package slice, not the full parity target. The spike currently
covers 19 of 20 chart types; only Drawdowns remains, and it depends on the
percent-scale/pane contract. The complete target remains 20 chart types,
41 studies, ~97 drawings, and 45 plugin classes. See
`docs/08-capability-matrix.md` for the inventory and current coverage.
Scripting/indicator execution is still an open decision; PineTS is a leading
candidate but has not been selected.

## Layout

```
packages/charts/
  src/core/       DOM-free models, data, scales, indicators, drawings, utils
  src/render/     Canvas layers, layout, painters, themes
  src/chart.ts    AtlasChart controller, input, commands, events
  src/browser.ts  Browser-only public exports
  src/index.ts    Convenience export of core + browser
  demo/           Meridian reference shell (plain ESM JS, not product code)
  tests/          Vitest unit suites
  scripts/        Self-contained demo build + Playwright verification
  docs/           Architecture, rendering, phases, testing, UI, risks, runtime
```

The demo is deliberately outside `src/` and outside the package exports. It is
a consumer of the engine, not part of the public library surface. It stays in
plain ESM JavaScript so the shell does not blur the package's typed source.

## Develop

From the repository root:

```bash
pnpm install
pnpm --filter @terminal/charts typecheck
pnpm --filter @terminal/charts test
pnpm --filter @terminal/charts demo:build
pnpm --filter @terminal/charts demo:verify
```

`demo:build` writes `packages/charts/dist/atlas-chart.html`, a self-contained
artifact with the bundled engine, shell, and CSS. It opens directly from
`file://`; no development server is required.

`demo:verify` drives the built artifact with Playwright and checks the initial
paint, pan, zoom, crosshair, drawing creation, undo/redo, study toggles,
chart-type switching, timeframe loading, theme switching, and responsive
layouts. It fails on console or page errors. Set `CHROMIUM_PATH` if Chromium is
not discoverable.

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

## Next split (when needed)

The intended later split is along the existing entry points:

1. `@terminal/charts-core` for headless data/scales/studies/drawings.
2. `@terminal/charts-browser` for `AtlasChart` and Canvas rendering.
3. A React shell package once host integration begins.

Do not add DOM imports to `core` in the meantime.
