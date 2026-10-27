# T14H — Indicator edge-case audit

**Status:** active follow-up list. Scale is parked separately in
`T14-scale-parking.md`.

## Output mapping

| Area | Status | Notes |
|---|---|---|
| line/step/area/histogram/columns/circles/cross | done | display/pane gating applied |
| candle/OHLC | done | body/wick/border colors |
| relative markers/chars | done | no price-scale contribution |
| absolute markers/chars | done | explicit price scale contribution |
| plotarrow | done | directional markers scale proportionally through `minheight`/`maxheight` |
| bgcolor/barcolor | done | barcolor recolors the body only; explicit wick/border colors remain; non-price output |
| fills | done | plot fills, per-bar colors, vertical gradients, `fillgaps`, and `show_last` |
| hlines/bands | done | levels/bands contribute scale |
| labels | done | reference platform text metrics, size table, bubble/arrow/shape styles, yloc, text formatting, outline/no-fill, hover tooltips |
| lines/boxes | done | core drawing + renderer; line arrow styles, box extend, text metrics, alignment, wrap, clipping |
| polylines | done | points, straight/curved segments, closed fills, and arrow line styles |
| linefills | done | core drawing + renderer + scale anchors |
| tables | done | reference platform cell metrics, font sizes, nine positions, alignment, merged spans, cell tooltips |
| alerts | done | emitted through engine alerts |
| strategy trades | done | entry/exit markers, PnL labels, main-pane pixel headroom; open trades show entry only |

## Data and requests

- `request.security`: done through host `fetchSeries`; tail requests refresh on
  each primary stream tick, with reference model-style close-time alignment. Secondary
  series are not independently subscribed.
- `request.security_lower_tf`: done through the host gateway; explicit
  aggregate-on-chart-timeline parity fixture added.
- `request.footprint`: host `FootprintSource` done in-process and worker.
- `request.financial`/dividends/splits/earnings/economic/currency: parked as a
  later feature. PineTS currently returns `na`/warning and has no provider hook;
  see `T14-indicator-data-feed.md`.
- `request.param`: delegated to PineTS.
- `request.seed`: Parked with the other unsupported PineTS request families.
- Source libraries/imports: done through the host `importResolver`; transitive
  libraries resolve before input scanning, and the worker round-trips them.
  Imported enum inputs are exposed in the settings schema.

## Runtime and worker

- Inputs/props: schema, defaults, overrides, persistence done.
- Source references: persisted; source library/provider host-owned.
- Hide/show suspension and backfill `complete`: done.
- Workers: `PineWorkerEngine` holds one persistent streaming session inside the
  worker, receives live bar tails, and round-trips plots/context/security/
  footprints. The demo registers it and also passes the native
  `study-worker` bundle through `AtlasChartOptions.studyWorker`. The reference
  page drives both with `DemoFeed`; `?static` and Playwright use `MockFeed`.
- Streaming routing: streaming engines open their persistent session from the
  initial load onward; no tick is required to produce the first model.
  Viewport-dependent scripts restart their stream when the viewport changes.
- Real-time bars: `pushBar`/`appendBar`/`updateBar` feed the persistent Pine
  stream. The in-process and worker `PineChart` tests cover a replaced forming
  bar and an appended bar.
- Backfill: a session over partial history waits; `notifyBars("complete")`
  restarts the stream over the full history. `"backfill"` pokes are ignored.
- Pine sessions always use the persistent stream; viewport-dependent scripts
  restart it on viewport changes. Non-streaming script engines, if any, remain
  the only static path.
- Force overlay: plot, fill, drawing, and table outputs route to the main pane;
  main-pane scale contribution and plot hit-testing are included.
- Trade markers: main-pane entry/exit markers are clamped for pixel headroom;
  labels are separate paint items so arrow/cross geometry stays visible.

## Strategy fills

Pine strategy fills remain neutral `ScriptTrade` records on `ScriptModel` and
are copied to `StudyEvaluation.trades` by the chart host. The study renderer
draws them only on the main price pane:

- long entry: upward arrow, green, `Long` label
- short entry: downward arrow, red, `Short` label
- exit: `xcross`, green/red by PnL, signed PnL label
- open trades: entry marker only
- markers clamp to the pane edge with label headroom; trade execution
  time/price stays the anchor when there is space.

## Reference platform-backed follow-up audit

Verified and now implemented: `force_overlay`, curved polylines and arrow line
styles, variable-height `plotarrow`, fill color series/gradients/`fillgaps`,
box extension in the renderer, and source imports. Still active: label/table
hover tooltips, lower-timeframe `request.security_lower_tf` fixtures, and
future drawing coordinate policy. Tables have no crosshair-reactive mode in
Pine; that is not a parity item. `show_last`/`offset` applies to plot and fill
functions, not drawing objects.

## Reference platform text metrics

Indicator text uses the chart/application font stack, shared with the Meridian UI:

```text
"Avenir Next", Avenir, "Helvetica Neue", Helvetica, Arial, sans-serif
```

Label sizes are font sizes, not shape sizes:

| Pine size | Label font |
|---|---:|
| auto | bar spacing × 0.24 |
| tiny | 7.2 |
| small | 9.6 |
| normal | 12 |
| large | 18 |
| huge | 24 |

Label text uses `round(font / 6)` line spacing, `+1` measured width, and
`floor(font / 6)` vertical text padding. Bubble padding is
`round(font / 1.5)` horizontally and `round(font / 2) - 1` vertically. Bubble
corners are 2 px with a 1 px border. Shape labels use `0.6 × font` width and
`0.5 × font` height. Table and box presets are separate: 8/10/14/20/36 px, with
normal = 14 px. Table cells use font-size line height and `font / 3` padding.
Tables use 10 px pane insets and all nine positions. Box text can auto-fit,
wrap, align vertically, and clip.

The implementation lives in `packages/charts/src/render/study-text.ts`; the
shared stack lives in `packages/charts/src/render/fonts.ts`, and the renderer
consumes the metrics for labels, markers, boxes, tables, and text outlines. `packages/charts-pinets/src/pine/scene.ts` preserves label size/yloc/
formatting/font family and box/table text properties. Table merges are read
from the Pine `table.merges` payload; the origin cell carries
`colSpan`/`rowSpan` and covered cells are suppressed during layout.

## Barcolor semantics

reference model's canvas renderer documents the reference platform behavior: `barcolor()` recolors the
bar body (up/down color); the wick keeps its configured or direction color, and the
border keeps its configured color. If a border color is unconfigured, reference model lets it
inherit the body tint instead of forcing a direction-colored outline. Atlas now
resolves `barcolor` into `bodyColor` only; `wickColor`/`borderColor` are left to the
chart theme. Pine `plotcandle` component colors remain independent.

## Drawing semantics to revisit

- Pine `linefill` with invisible anchor lines (fill already renders).
- Box `extend` interaction with text clipping is rendered; PineTS box extend
  propagation still needs an upstream/fixture check.
- Plot `offset`/`show_last` is mapped; fill `show_last`/`fillgaps` is mapped.
  Pine drawings themselves do not expose `show_last`/`offset`.
- Future drawing coordinates: bar-index projection is supported; the time
  scale still needs a future-range policy for off-screen points.

## Data/engine parity

- Native studies remain native; no wholesale Pine port is required.
- 13 overlap parity tests pass.
- Add edge-case fixtures for absolute/relative markers, display masks,
  data-window-only plots, linefill, footprints, and worker transport.
