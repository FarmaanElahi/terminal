# Public API reference

This is the handoff API for the standalone engine. The host integration layer is intentionally not included.

## Facade

```ts
import { AtlasChart } from "@terminal/charts";
import { BinanceProvider } from "@terminal/charts/providers/binance";

const chart = new AtlasChart(hostElement, {
  symbol: "BINANCE:BTCUSDT",
  timeframe: "1h",
  chartType: "candle",
  theme: "dark",
  studyInstances: [],
  persistence: { key: "chart:drawings:v1" },
  onLegend: (payload) => {},
  onStatus: (payload) => {},
  onSelection: (payload) => {},
  onAlert: (events) => {},
});

chart.data.registerProvider("binance", new BinanceProvider());
await chart.whenReady();
```

Omitting `feed` creates a chart-owned `MarketDataFeed`. The initial load is
parked until a provider resolves the symbol. Supplying `feed` overrides the
internal feed; provider registration is available only when that feed is a
`MarketDataFeed`. A plain custom `ChartFeed` manages its own routing.

Persistence is opt-in. Omitting `persistence` (or passing `false`) performs no
storage reads or writes. `storageKey` is a deprecated alias for
`persistence: { key }`.

### Host lifecycle and snapshot

| Method | Purpose |
| --- | --- |
| `whenReady()` | Resolves after the first usable frame; rejects with `AtlasChartError` on a fatal initial load or `destroy()`. |
| `on(event, handler)` | Canonical typed subscription; returns an idempotent `Unsubscribe`. The constructor `on<Event>` callbacks remain as a compatibility surface. |
| `getState()` | Synchronous host-chrome snapshot: `version`, `ready`, `readyState`, `loading`, `symbol`, `timeframe`, `chartType`, `theme`, `viewport`, `panes`, `legend`, `status`, `capabilities`, `persistence`. |
| `getCapabilities()` | Read-only feature inventory: chart types, study IDs, drawing tools, timeframes, panes/replay/alerts/custom-study support. |
| `getStudyCatalog()` / `getDrawingTools()` / `getChartTypes()` / `getShortcuts()` | Metadata-only catalogs for host chrome; no calculator or renderer functions. |
| `getBars()` / `getDrawings()` / `getStudies()` | Read-only snapshots; mutating them does not mutate chart state. |
| `editor` | Coalesced drawing-edit sub-API: `begin`, `preview`, `commit`, `cancel`, `bounds`, `pointAt`. |
| `version()` | Returns `ATLAS_CHART_API_VERSION`. |
| `destroy()` | Idempotent; drops in-flight loads, settles `whenReady()`, removes listeners/observers/canvases, restores host ARIA attributes, and stops storage writes. |

### Lifecycle and data

| Method | Purpose |
| --- | --- |
| `loadData({ quiet?, resetViewport?, viewport? })` | Load the current symbol/timeframe through the feed. |
| `resize()` | Recompute layout and DPR backing stores. Idempotent for unchanged integer CSS size + DPR; a real resize repaints synchronously so canvas clears are never presented blank. |
| `destroy()` | Idempotent teardown: drops in-flight loads, settles `whenReady()`, releases listeners, observers, alert subscriptions, and owned canvases, restores host ARIA attributes, and stops storage writes. |
| `setSymbol(symbol)` | Switch symbol; drawings are keyed by symbol/timeframe. |
| `setTimeframe(timeframe)` | Switch to any timeframe the active feed supports, including arbitrary intervals such as `7m`, `3h`, `2D` or `6M`. Throws a clear error when unsupported. |
| `getTimeframeConfig()` | Current normalized `FeedTimeframeConfig` for this chart/symbol. |
| `getAvailableTimeframes()` | Timeframes the feed advertises directly. |
| `validateTimeframe(timeframe)` | Return `{ ok, timeframe, reason? }` without changing the chart. |
| `refreshTimeframeConfig()` | Re-read feed capabilities after a host swaps feeds or symbol routing; falls back to the feed default and reloads when needed. |
| `pushBar(bar)` | Append or update the latest bar and evaluate alerts. |
| `appendBar(bar)` / `updateBar(bar)` | Aliases for streaming adapters. |

### Market-data feeds and providers

The chart talks to a `ChartFeed`. For live/provider-backed data, use
`MarketDataFeed`; register venue adapters into it and pass the feed to the chart.
A chart never registers providers or calls a provider directly.

```ts
import { AtlasChart } from "@terminal/charts";
import { MarketDataFeed } from "@terminal/charts/core";
import { BinanceProvider } from "@terminal/charts/providers/binance";

const feed = new MarketDataFeed({
  providers: { binance: new BinanceProvider() },
});

const chart = new AtlasChart(host, {
  feed,
  symbol: "BINANCE:BTCUSDT",
  timeframe: "1h",
});
```

| Feed member | Purpose |
| --- | --- |
| `registerProvider(name, provider)` | Add/replace a venue adapter, preserving registration order. |
| `unregisterProvider(name)` / `hasProvider(name)` / `getProvider(name)` | Provider lifecycle. |
| `providers()` | Capabilities, timeframes, index state, symbol count, and index errors. |
| `symbols(provider?)` | Complete indexed symbols with owning-provider annotations. |
| `searchSymbols(query, options?)` | Ranked feed-level search; `total` reports matches before `limit`. |
| `searchSymbolsNow(query, options?)` | Synchronous search for hosts that already awaited the indexes. |
| `resolve(symbol)` | Resolve `PROVIDER:TICKER`, `LISTING:TICKER`, or a bare indexed ticker to `{ provider, ticker }`. |
| `ready()` | Wait for all symbol indexes to settle. |
| `onProvidersChanged(listener)` | Observe registration/index changes; hosts may refresh timeframe config or reload. |
| `destroy()` | Abort feed-owned history requests and polling. |

Provider contract (`MarketDataProvider`):

- required: `getBars(ticker, timeframe, range)`;
- optional: `listSymbols`, `getSymbolInfo`, `subscribe`, `info`, `getCalendar`,
  `configure`, `capabilitiesFor`, `resolveSymbolIcon`;
- only `subscribe` supplies native live bars; otherwise the feed polls
  `getBars({ limit: 2 })`;
- all live and historical bars are complete OHLCV bars with open-time in UTC ms.

The Binance sample is public-data-only, requires no API key, and supports native
Spot klines and kline WebSocket streams. See
[`20-market-data-providers.md`](./20-market-data-providers.md) for the full
contract, routing rules, limitations, and conformance matrix.

### Provider feed control

`chart.data` is the Vela-style control surface for the chart-owned feed.

| Member | Purpose |
| --- | --- |
| `feed` | The active `ChartFeed` (internal or host-supplied). |
| `ownsFeed` | True when the chart created the feed internally. |
| `canRegisterProviders` | True for a `MarketDataFeed`; false for a plain custom feed. |
| `registerProvider(name, provider)` | Register/replace a provider and resume a parked load. Returns `chart.data`. |
| `unregisterProvider(name)` / `hasProvider(name)` / `getProvider(name)` | Provider lifecycle. |
| `providers()` | Provider capabilities, index state, symbol counts, and errors. |
| `symbols(provider?)` / `symbolsNow(provider?)` | Complete indexed symbols; the async form waits for in-flight indexes. |
| `searchSymbols(query, options?)` / `searchSymbolsNow(query, options?)` | Feed-backed ranked search with type filters, priority, and bounded results. |
| `resolve(symbol)` / `resolveNow(symbol)` | Resolve `PROVIDER:TICKER`, listing prefixes, and bare indexed tickers. |
| `canonicalSymbol(symbol)` / `displayPrefix(symbol)` | Canonical display forms. |
| `ready()` | Wait for provider indexes. |
| `onProvidersChanged(listener)` | Observe registration/index settlement. |

The default `MarketDataFeed` parks unresolved history requests until a provider
registers. Set `parkUnresolved: false` only for fail-fast hosts.

### Viewport

| Method | Purpose |
| --- | --- |
| `getViewport()` | Visible indices, spacing, first bar, right offset. |
| `setViewport(patch, silent?)` | Set spacing/first bar/right offset. `silent` suppresses the next `viewport` event for sync targets. |
| `getTimeAt(index)` | Real timestamp for a display index, including the projected past/future margins. |
| `getIndexForTime(time)` / `displayIndexForTime(time)` | Nearest display index for a timestamp, including projected margins; used for drawings and crosshair sync. |
| `setCrosshairAt(index, y?)` / `clearCrosshair()` | Position or clear the crosshair without emitting a `crosshair` event. The index may be in a projected margin. |
| `refreshLegend()` | Force the current legend payload after a shell mounts its DOM legend. |
| `resetView()` / `scrollToRealtime()` | Return to the latest bars. |
| `fitContent()` | Fit all loaded/display bars. |
| `panByBars(bars)` / `panByPixels(pixels)` | Pan the visible window by bars or screen pixels. |
| `zoom(factor)` / `zoomIn()` / `zoomOut()` | Zoom around the plot center. |

### Chart types, themes, and studies

| Method | Purpose |
| --- | --- |
| `setChartType(type)` | Switch chart type. |
| `setChartTypeOptions(patch)` | Per-type options (Renko, Kagi, P&F, baseline, line break); merged into `settings.symbol.chartTypeOptions` and persisted. |
| `setScaleMode(mode)` | Linear/log/percent. Drawdowns force a percent-labelled value scale. |
| `setTheme(name)` | `dark`, `light`, `high-contrast`, `colorblind`. |
| `getSettings()` / `setSettings(patch)` / `resetSettings()` | Symbol/chart-type appearance, status line, scales, canvas, alerts, events, trading placeholders, and wheel mode. |
| `setStudies(instances)` | Replace generic study instances. |
| `addStudy(type, inputs?, config?)` | Add a built-in study; returns the instance id. |
| `updateStudy(id, inputs)` | Merge input values and re-evaluate. |
| `updateStudyConfig(id, patch)` | Set visibility, pane, scale, or per-plot style overrides. |
| `removeStudy(id)` | Remove a study and automatically remove its pane when it was the last indicator. |
| `duplicateStudy(id)` | Duplicate an indicator into the same authoritative pane/scale and return the new id. |
| `getStudyEvaluations()` | Current study results, typed errors, and non-fatal warnings. |
| `getStudyWarnings(id)` | Configuration warnings for one instance. |
| `getStudyPriceLabels()` | Positioned indicator price-axis labels currently painted. |
| `StudyLegendRow.paneId` / `.band` | Authoritative pane ownership and main-band flag for pane-owned indicator rows. |
| `hitTestStudy(point)` | Resolve the topmost study plot/price label at chart-local pixel coordinates. |
| `getPaneLayout()` / `setPaneLayout(layout)` | Read or replace the ordered pane/scale state. Pane ids are internal and never rendered as names. |
| `getPaneScaleControls()` | Per-pane `{ paneId, scaleId, auto, log, canLog }` snapshot for the bottom-right A/L controls. |
| `togglePaneAutoScale(paneId)` | Toggle autoscale/manual range for the pane's primary scale. |
| `togglePaneLogScale(paneId)` | Toggle logarithmic/linear projection for the pane's primary price or percent scale. |
| `moveStudyToPane(id, paneId)` | Move one study into an existing pane; empty non-main panes disappear. |
| `moveStudyToNewPane(id, "above" \| "below", referencePaneId?)` | Create a pane relative to the current/reference pane and move the study. |
| `moveStudyToAdjacentPane(id, "above" \| "below")` | Merge into the existing adjacent pane. |
| `pinStudyScale(id, scaleId \| null)` | Pin to a compatible existing scale, or use No scale (`null`). Incompatible targets are rejected. |
| `createStudyScale(id, "left" \| "right", mode)` | Create and pin a new independent pane scale. |
| `reorderPane(id, "up" \| "down")` / `togglePaneCollapsed(id)` | Pane header actions; the main pane can reorder but not delete. |
| `toggleMaximizePane(id)` | Transient maximize/restore. Escape restores; maximize is not persisted. |
| `deletePane(id)` | Remove a non-main pane and all of its studies immediately. |
| `resizePaneBoundary(index, delta)` / `setPaneScroll(offset)` | Splitter and pane-stack scroll seams used by the shell. |

### Drawings

| Method | Purpose |
| --- | --- |
| `setTool(tool)` | Cursor or one of the 14 drawing tools. |
| `addDrawing(drawing)` | Add a drawing as one undoable command. |
| `updateDrawing(id, patch)` | Update points/style/text/lock/hide/timeframes as one command. Locked drawings reject edits; state-only patches (lock/hide/timeframes) remain allowed. |
| `beginDrawingEdit(id)` | Start a coalesced live-edit session. |
| `previewDrawing(id, patch)` | Preview a patch without adding a history entry. |
| `commitDrawingEdit()` | Commit the active preview as exactly one undo command. |
| `cancelDrawingEdit()` | Discard the active preview. |
| `getSelectionBounds()` | Selected drawing anchor bounds in chart coordinates, used by the floating toolbar. |
| `bringDrawingForward(id)` / `sendDrawingBackward(id)` | Change paint/hit order as one command. |
| `removeDrawing(id)` | Remove by id (locked drawings are protected). |
| `selectDrawing(id)` | Select or clear. |
| `deleteSelected()` | Delete the selection (locked drawings are protected). |
| `undo()` / `redo()` | Command history. |
| `exportDrawings()` / `importDrawings(raw)` | Versioned v2 drawing document; v1 imports are migrated. |

Double-clicking a drawing emits `drawingSettings` / calls `onDrawingSettings`
with the drawing id and type. The reference shell selects it and opens the
applicable settings tabs. Hovered anchors are exposed to the renderer through
`RenderState.hoveredHandle`.

### Replay, alerts, and documents

| Method | Purpose |
| --- | --- |
| `startReplay(cursor?)` | Hide future bars and recompute prepared series/studies. |
| `seekReplay(index)` / `stepReplay(delta)` | Move the replay cursor. |
| `getReplay()` / `stopReplay()` | Snapshot or exit replay. |
| `getAlerts()` | Active chart-scoped provider definitions. A `once` alert that already fired is excluded from chart rendering. |
| `getAlertLineChips()` | Chart-space price-line chips `{ alertId, text, lineY, x, y, width, height, trash }` used for the hover-only centered price/trash UI. |
| `getAlertHistory()` / `getAlertMarkers()` | Provider history and render-ready plot trigger markers. |
| `createAlert(input)` / `updateAlert(id, patch)` / `deleteAlert(id)` / `rearmAlert(id)` | Thin provider proxies; the chart never evaluates alerts. |
| `exportState()` / `exportStateString()` | Versioned chart document. |
| `importState(raw)` | Parse/migrate and apply a chart document. |

### Study placement and scales

`StudyInstance` precedence is instance → definition → theme. Every built-in
exposes inputs and plot schemas; the reference shell generates three tabs —
Inputs, Style, and Visibility — entirely from those definitions. Pane and Scale
controls live under Visibility. Instances also carry internal `paneId` and
`scaleId` fields (`scaleId: null` means No scale).

- `pane: "auto"` follows the definition's placement. Built-ins declare
  `main` for price overlays and the volume band, and `separate` for
  oscillators and profiles.
- A separate pane creates a fresh isolated scale per evaluation. Price,
  percent, bounded (0–100), and volume label modes never mutate the main
  `PriceScale`.
- `pane: "main"` + `scale: "volume"` is the volume band. It shares the main
  pane/time axis/chart width but positions bars from a private 0..max visible
  volume range in the lower band, exactly like the original overlay.
- A visible `main` + `price` study participates in the main price autoscale.
  Hidden, erroring, separate-pane, and non-price studies do not.
- `main` + `percent|bounded` is incompatible. `updateStudyConfig` returns
  warning text, normalizes the instance to an isolated pane, and the renderer
  would separately isolate any uncorrected imported config. Main + volume is
  the supported band placement.
- Duplicate instances of one study type receive sequence-safe ids and distinct
  legend labels.
- The legacy indicator surface (`StudiesFlags`, `computeStudies`, legacy study
  arrays, `setStudy`, `setVolumePane`, built-in RSI pane, and hard-coded
  SMA/BB/RSI overlays) is removed. Add/remove/configure generic studies instead.

### Plot/output render contract

> **Output-model notice:** This section documents the current compatibility
> surface. The canonical target is
> [`docs/features/indicator/00-first-principles.md`](../../../docs/features/indicator/00-first-principles.md).
> In the target model, plots are scalar channels, OHLC is an explicit product
> with four channel IDs, and optional per-plot OHLC arrays/shape inference are
> removed. There is no compatibility reader or writer.

`StudyPlotSchema.type` and the per-instance `StudyPlotStyleOverride.type`
support the complete indicator output surface:

- series: `line`, `stepline`, `histogram`, `columns`, `area`;
- synthetic OHLC: `ohlc`, `candle` (painted beneath the source series);
- glyphs/text: `marker` (with `arrow_up`, `arrow_down`, `triangle_up`,
  `triangle_down`, `circle`, `cross`, `xcross`, `square`, `diamond`, `flag`,
  `label_up`, `label_down`) and `chars`;
- source styling: `bgcolor` and `barcolor`;
- Atlas break/glyph extensions: `line-breaks`, `step-breaks`,
  `step-diamonds`, `area-breaks`, `cross`, `circles`.

Legacy `band`, `steps`, and `markers` normalize to `area`, `stepline`, and
`circles`. A plot may declare `valueShape: "scalar" | "ohlc"`; otherwise the
result channels (`open`/`high`/`low`/`close`) determine the shape. The
settings UI only offers renderer switches compatible with that shape, and a
definition can narrow them with `switchable`.

`StudyPlotResult` carries `values`, per-bar `colors`/`dashes`/`texts`,
synthetic OHLC arrays, and component-specific `bodyColors`, `wickColors`, and
`borderColors`. `barcolor` recolors source candles: the whole-bar color is
portable, while component fields apply where body/wick/border geometry exists;
a component field wins over the whole color.

Static overlays remain declarative: `levels` for `hline`, `bands` for fixed
upper/lower bands, `fills` for fill outputs, and `markers` for legacy marker
events. Indicator-issued drawings use
`StudyResult.drawings` with `line`, `label`, `box`, and `table` events.
Drawings are read-only and transient: they are recomputed with the study,
clipped to the pane, and never persisted or mixed with user drawings.

Indicator-level output settings live on `StudyInstance` and
`EffectiveStudyConfig`, not on individual plot overrides:

- `precision`: null (scale-aware) or 0–4;
- `labelsOnPriceScale`: colored main-axis labels for visible main-pane plots;
- `valuesInStatusLine`: all plot values in legend/status;
- `inputsInStatusLine`: the indicator input summary in legend/status.

Per-plot overrides are limited to render type, color, width, dash, opacity,
visibility, marker shape/location/size, text/background colors, rendering
offset, and fill color/opacity where applicable.

Alerts accept only numeric scalar plot outputs. Synthetic candle/OHLC series,
markers/chars, bgcolor/barcolor, and drawings are excluded from alert
descriptors and rejected by the alert resolver.

Forward-compatibility fields accepted by the schema but not yet painted by the
native renderer: `priceLine`, `connectSparse`, `fillToIntersection`, band
`source`/`fillWhen`, table `tooltip`/`crosshairReactive`, and
`StudyLevel.priceAxisLabel`. They are reserved for the scripting/runtime
phase and are deliberately no-ops today.

## Events

`AtlasChartOptions` accepts `on<Event>` callbacks for compatibility. The v0
subscription path is `chart.on(event, handler)`, which returns an idempotent
disposer and is typed by `AtlasChartEventMap`. Events after `destroy()` are not
delivered.

Events: `symbol` · `chartType` · `loading` · `error` · `legend` · `status` ·
`history` · `selection` · `tool` · `scale` · `alert` · `alerts` · `settings` ·
`crosshair` · `viewport` · `drawings` · `drawingSettings` · `studySettings` ·
`timeframeConfig` · `paneLayout`

`paneLayout` carries `{ paneLayout, layout, maximizedPaneId, scaleControls }` for pane-chrome and host overlays. The chart also dispatches an `atlas:pane-layout` DOM event on its host with the same detail.

`LegendPayload` carries source OHLC, previous close, change, display-derived value, and generic study rows. Generic rows expose `precision`, `labelsOnPriceScale`, `valuesInStatusLine`, `inputsInStatusLine`, and per-plot render types for shell/status consumers. There is no legacy study-flag payload.

`onStudySettings`/`studySettings` fires when a double-click resolves to a study
plot or indicator price label, carrying the exact instance id, study type,
target plot id, renderer type, and hit kind. Drawing settings take precedence
when a drawing is under the pointer.
`DrawingSettingsPayload` carries `{ id, type }` and fires when a double-click requests the expanded drawing settings UI.

`CrosshairPayload` carries the hovered display index, timestamp, price, pixel
position and main-pane `yRatio`. `ViewportPayload` adds symbol, timeframe and
the first/last visible timestamps. `DrawingsPayload` identifies the changed
`symbol|timeframe` bucket.

## Workspace contracts

`src/core/workspace.ts` is DOM-free and can back a host-level multi-chart
workspace:

| Symbol | Purpose |
| --- | --- |
| `WORKSPACE_LAYOUTS` / `workspaceLayout(id)` | `1x1`, `1x2`, `1x3`, `2x2`, `2x3`, `1x4`, `2x4`, and flexible `3x3` with 5–9 cells. |
| `createWorkspaceState()` / `resizeWorkspace()` | Create a valid workspace; preserve existing cells and create/remove only the minimum tail when switching layouts. |
| `WorkspaceCellState` | Per-cell symbol, timeframe, chart type, theme, scale mode, options, studies, settings and viewport. New cells seed only the generic main-pane volume instance; other indicators are added from the library. |
| `WorkspaceTracks` / `workspaceGridShape()` | Normalized splitter weights per axis and the visual row/column shape for the current layout and cell count. |
| `normalizeTrackSizes()` / `reconcileTrackSizes()` | Clamp/normalize track weights and preserve leading ratios across layouts. |
| `moveTrackBoundary()` / `equalizeTrackBoundary()` / `setWorkspaceTrackSizes()` / `resetWorkspaceTrackSizes()` | Pure splitter drag, pair reset, persisted update and full-axis reset helpers. |
| `DEFAULT_WORKSPACE_SYNC` / `setWorkspaceSyncFlag()` | Independent symbol, interval, chartType, crosshair, time, viewport and drawings flags. |
| `planWorkspaceSync()` | Pure directional sync plan. Returns no actions unless the origin is the active cell; drawings only match the same `symbol / timeframe` key. |
| `WorkspaceSyncRouter` | Synchronous re-entrancy guard for loop-free application. |
| `parseWorkspaceState()` / `serializeWorkspaceState()` | Versioned, defensive localStorage document. |

The reference controller lives in `demo/ui/workspace.js` and stores the
workspace under `meridian:workspace:v1`. The shell renders a flush grid with
pointer/keyboard/double-click splitters, a subtle active-cell outline and no
per-chart title bar. See
[`13-workspace.md`](13-workspace.md) for the sync matrix and persistence
details.

## Core contracts

- `Bar { t, o, h, l, c, v }`
- `ChartTypeRenderer { id, closeOnly, prepare, paint }`
- `PreparedSeries { bars, sourceIndex, studySource, ... }`
- `CoordinateSpace { pointFor, chartToScreen, screenToChart, ... }`
- `ChartSettings { appearance, interaction, symbol, statusLine, scales, margins, viewport, trading, alerts, events }`
  - `symbol` carries chart-type-specific colors, body/border/wick visibility,
    hollow flags, line/bar geometry, presets, and the persisted `ChartTypeOptions`.
  - `appearance` carries canvas, grid, axis, crosshair, watermark, and
    last-price overrides. Volume colors/opacity are owned by the generic
    volume indicator, not chart settings.
  - `margins` carries asymmetric top/bottom price percentages, the resting
    left/right bar space, and the maximum past/future bars the viewport can
    pan into. Defaults are 20%/20%, 5/5 resting bars, and 500/500 panning
    bars.
  - `statusLine` carries visibility, logo, title, `titleMode` (`symbol` or
    `description`), market/exchange, OHLC, change, volume,
    buy/sell placeholder, and indicator title/input/value/background toggles.
    The legacy `description` and `lastDayChange` booleans remain in persisted
    documents; the header chooses its title text through `titleMode`, and no
    last-day row is rendered. `resolveChartTheme()` is the single
    resolver.
  - `trading` and `events` are persisted placeholders. Their shell controls are
    disabled because the engine has no order, position, execution, or corporate
    event model. Alert lines are rendered from `chart.getAlerts()`.
- `ChartTypeOptions { renkoBrickSize, baselinePrice, lineBreakLines, kagiReversal, pointFigureBoxSize, pointFigureReversal }`
  (persisted inside `ChartSettings.symbol.chartTypeOptions`)

`setChartTypeOptions()` merges a partial map. Passing
`setSettings({ symbol: { chartTypeOptions } })` replaces the map, which is what
the settings dialog uses when a field is cleared. `resetSettings()` clears
chart-type inputs, returns the scale mode to linear, and restores every group.
- `StudyDefinition { id, name, inputs, plots, fills, pane, scale, band?, precision?, labelsOnPriceScale?, valuesInStatusLine?, inputsInStatusLine?, warmup, calculate }`
- `PaneLayoutState { version: 1, panes: PaneState[] }`
- `PaneState { id, height, collapsed, main, studyIds, scales: PaneScaleState[] }`
- `PaneScaleState { id, side: "left" | "right", mode: "price" | "percent" | "bounded" | "volume", min, max }`
- `StudyInstance { id, type, inputs, visible?, pane?, scale?, paneId?, scaleId?: string | null, noScale?, precision?, labelsOnPriceScale?, valuesInStatusLine?, inputsInStatusLine?, plots? }`
- `StudyPlotStyleOverride { type?, color?, width?, dash?, visible?, opacity?, fillColor?, fillOpacity? }`
- `StudyRuntime { validate?/execute }` (native adapter is provided)
- `DrawingDocument { version: 2, byKey }` (v1 documents are migrated on parse)
- `DrawingStyle { color, width, dash, fillColor, fillOpacity, text*, arrowSize, extend*, endpoint*, stats* }`
- `DrawingEditSession` coalesces previews into one before/after snapshot
- `ChartDocumentV1 { version, symbol, timeframe, chartType, theme, studies, drawings, settings, paneLayout }`
- `WorkspaceState { version, layout, cells, activeCellId, sync, tracks }`
- `WorkspaceCellState` persists its own `paneLayout` per cell; pane layout is not synchronized across cells.
- `AlertDefinition` from `@terminal/alerts-core`: explicit operands, `crossesAbove|Below|crosses`, trigger mode, display, state, and history metadata.
- `AlertLineChip { text, lineY, x, y, width, height, trash }` — shared renderer/hit-test geometry.
- `shouldRevealChartToolbar(point, bounds, options)` / `normalizeLegendCollapsed(value)` — pure per-cell chrome helpers in `core/chart-chrome`.

## Test commands

```bash
pnpm --filter @terminal/charts test:unit
pnpm --filter @terminal/charts test:integration
pnpm --filter @terminal/charts demo:check
pnpm --filter @terminal/charts check
```
