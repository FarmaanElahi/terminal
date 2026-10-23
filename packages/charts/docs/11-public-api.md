# Public API reference

This is the handoff API for the standalone engine. The host integration layer is intentionally not included.

## Facade

```ts
import { AtlasChart } from "@terminal/charts";

const chart = new AtlasChart(hostElement, {
  symbol: "NVDA",
  timeframe: "1D",
  chartType: "candle",
  theme: "dark",
  volumePane: false,
  studyInstances: [],
  compare: [],
  storageKey: "chart:drawings:v1",
  onLegend: (payload) => {},
  onStatus: (payload) => {},
  onSelection: (payload) => {},
  onAlert: (events) => {},
});
```

### Lifecycle and data

| Method | Purpose |
| --- | --- |
| `loadData({ quiet? })` | Load the current symbol/timeframe through the feed. |
| `resize()` | Recompute layout and DPR backing stores. |
| `destroy()` | Release listeners, observers, storage hooks, and canvases. |
| `setSymbol(symbol)` | Switch symbol; drawings are keyed by symbol/timeframe. |
| `setTimeframe(timeframe)` | Switch `1D` / `1W` / `1M`. |
| `pushBar(bar)` | Append or update the latest bar and evaluate alerts. |
| `appendBar(bar)` / `updateBar(bar)` | Aliases for streaming adapters. |

### Viewport

| Method | Purpose |
| --- | --- |
| `getViewport()` | Visible indices, spacing, first bar, right offset. |
| `setViewport(patch)` | Set spacing/first bar/right offset. |
| `resetView()` / `scrollToRealtime()` | Return to the latest bars. |
| `fitContent()` | Fit all loaded/display bars. |
| `zoom(factor)` / `zoomIn()` / `zoomOut()` | Zoom around the plot center. |

### Chart types, themes, and studies

| Method | Purpose |
| --- | --- |
| `setChartType(type)` | Switch chart type. |
| `setChartTypeOptions(patch)` | Per-type options (Renko, Kagi, P&F, baseline, line break). |
| `setScaleMode(mode)` | Linear/log/percent. Drawdowns force a percent-labelled value scale. |
| `setTheme(name)` | `dark`, `light`, `high-contrast`, `colorblind`. |
| `setVolumePane(enabled)` | Overlay volume or a separate volume pane. |
| `setStudies(instances)` | Replace generic study instances. |
| `addStudy(type, inputs?)` | Add a built-in study; returns the instance id. |
| `updateStudy(id, inputs)` | Merge input values and re-evaluate. |
| `removeStudy(id)` | Remove a study and its pane. |
| `getStudyEvaluations()` | Current study results and errors. |

### Drawings

| Method | Purpose |
| --- | --- |
| `setTool(tool)` | Cursor or one of the 14 drawing tools. |
| `addDrawing(drawing)` | Add a drawing as one undoable command. |
| `updateDrawing(id, patch)` | Update points/style/text as one command. |
| `removeDrawing(id)` | Remove by id. |
| `selectDrawing(id)` | Select or clear. |
| `deleteSelected()` | Delete the selection. |
| `undo()` / `redo()` | Command history. |
| `exportDrawings()` / `importDrawings(raw)` | Versioned drawing document. |

### Compare, replay, alerts, and documents

| Method | Purpose |
| --- | --- |
| `setCompareSeries(series)` | Add aligned compare series with percent/price/difference normalization. |
| `startReplay(cursor?)` | Hide future bars and recompute prepared series/studies. |
| `seekReplay(index)` / `stepReplay(delta)` | Move the replay cursor. |
| `getReplay()` / `stopReplay()` | Snapshot or exit replay. |
| `addAlert(price, comparison, label)` | Add a level/cross alert. |
| `removeAlert(id)` / `getAlerts()` / `getAlertHistory()` | Manage alert state and history. |
| `exportState()` / `exportStateString()` | Versioned chart document. |
| `importState(raw)` | Parse/migrate and apply a chart document. |

## Events

`AtlasChartOptions` accepts `on<Event>` callbacks for:

`symbol` · `chartType` · `studies` · `loading` · `error` · `legend` · `status` · `history` · `selection` · `tool` · `scale` · `alert`

`LegendPayload` carries source OHLC, previous close, change, display-derived value, study values, and active study flags.

## Core contracts

- `Bar { t, o, h, l, c, v }`
- `ChartTypeRenderer { id, closeOnly, prepare, paint }`
- `PreparedSeries { bars, sourceIndex, studySource, ... }`
- `CoordinateSpace { pointFor, chartToScreen, screenToChart, ... }`
- `StudyDefinition { id, name, inputs, plots, fills, pane, scale, warmup, calculate }`
- `StudyRuntime { validate?/execute }` (native adapter is provided)
- `DrawingDocument { version, byKey }`
- `ChartDocumentV1 { version, symbol, timeframe, chartType, theme, studies, drawings, compare }`
- `CompareSeries { id, symbol, bars, normalization, color }`
- `AlertDefinition { id, label, price, comparison, enabled, triggeredAt }`

## Test commands

```bash
pnpm --filter @terminal/charts test:unit
pnpm --filter @terminal/charts test:integration
pnpm --filter @terminal/charts demo:check
pnpm --filter @terminal/charts check
```
