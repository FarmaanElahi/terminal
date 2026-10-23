# Atlas architecture

**Audience:** engine, frontend, data, and QA engineers implementing the production chart.
**Purpose:** define the package boundaries, data model, lifecycle, public contracts, and the decisions that must be frozen before P1 code.

---

## 1. Goals and constraints

### Goals

- Faithful recreation of the observed charting workflows while remaining a clean-room implementation.
- One engine that supports all chart types, studies, drawings, pane arrangements, replay, compare, alerts, and themes.
- Framework-agnostic core with a browser shell. The core must run in a Web Worker, a test runner, or a browser without React. The current Meridian reference shell is plain ESM; a production React wrapper is a later host-side concern.
- Smooth interaction on a 50,000-bar window; no per-bar DOM or React updates.
- Deterministic geometry and tests. A screenshot should be reproducible on CI.
- A documented seam for a future scripting runtime, without committing to one now.

### Constraints

- **Canvas 2D first.** The reference engine is Canvas 2D and the observed performance envelope is compatible with it. WebGL is a later backend behind the same painter interface if benchmarks demand it.
- **Main thread orchestrates; workers compute.** Drawing and pointer handling stay on the main thread. Studies, profiles, resampling, and replay calculations move to a worker when the budget requires it.
- **No proprietary reuse.** API shapes may be influenced by public standards and observed behavior; source, minified code, assets, and visual identity are out of bounds.
- **Incremental migration.** The host app must be able to switch engines behind a feature flag and fall back without data loss.
- **Accessibility is a contract,** not a post-processing step. The canvas is a visual surface; parallel semantic summaries and keyboard paths are required.

### Non-goals for the first production cutover

- Collaborative editing, multiplayer cursors, and CRDT conflict resolution.
- A full drawing marketplace or third-party plugin store.
- A WebGL renderer.
- A committed indicator scripting language. The runtime is a separate decision.

---

## 2. Package layout

```text
packages/
  atlas-core/
    src/
      model/         Bar, Series, Symbol, Session, ChartState
      scales/        PriceScale, TimeScale, transforms, ticks
      layout/        pane grid, axis boxes, splitters
      viewport/      visible range, zoom/pan, fit, follow-live
      commands/      command stack, intents, transactions
      events/        typed emitter, change channels
      hit/           region index, geometry predicates
      format/        price, percent, volume, date, timezone
      validation/    invariants, sanitizers
  atlas-render/
    src/
      layers/        layer stack, dirty bits, offscreen caches
      painters/      grid, candles, line, area, columns, volume, studies...
      text/          metrics, truncation, labels, chips
      theme/         tokens, contrast helpers, CSS export
      dpr/           resize, pixel snapping, image smoothing
      scenes/        render-state assembly, culling
  atlas-data/
    src/
      adapters/      HTTP, WebSocket, UDF, CSV, vendor adapters
      normalize/     bar validation, sort, dedupe, precision
      resample/      time-based and tick/volume-based bars
      sessions/      exchange calendars, holidays, DST
      replay/        cursor, hide-future, step, speed
      compare/       normalization, alignment
      cache/         range cache, stale-while-revalidate
  atlas-studies/
    src/
      registry/      study definitions, inputs, plots, styles
      calculations/  41 built-ins, pure functions
      graph/         dependency graph, evaluation order, warm-up
      worker/        worker protocol, transferable series
  atlas-drawings/
    src/
      model/         anchors, styles, constraints, versions
      tools/         create/edit state machines for ~97 tools
      hit/           per-tool hit testing and selection handles
      persist/       schema, migrations, serialization
      alerts/        drawing-level alert definitions
  atlas-chart/
    src/
      chart.ts       public facade and lifecycle
      controller/    input, viewport, selection, replay, alerts
      api/           events, options, imperative methods
      adapters/      host-app compatibility adapter
  atlas-react/
    src/
      provider.tsx
      hooks/         useChart, useSeries, useStudy, useDrawings
      components/    legend, axes labels, popover, dialogs, toolbar
  atlas-worker/
    src/
      protocol.ts
      study-runner.ts
      profile-runner.ts
      replay-runner.ts
apps/
  meridian/          reference app and visual test bed
```

### Current single-package map

The eventual packages above are currently one TypeScript package. The module boundaries already follow that direction:

```text
src/core/
  types.ts             shared data/geometry/theme contracts
  data.ts              feed, store, cache, normalization, streaming
  scale.ts             price/time scales and CoordinateSpace
  chart-types.ts       renderer registry and prepared-series mappings
  indicators.ts        pure SMA/EMA/stdev/Bollinger/RSI math helpers
  study-types.ts       declarative study contracts
  study-math.ts        pure study math primitives
  study-definitions.ts 41 built-in definitions and registry
  study-engine.ts      validation, evaluation, graph, worker protocol
  session.ts           DST-safe session/timezone helpers
  compare.ts           comparison normalization/alignment
  replay.ts            replay cursor/hide-future state
  alerts.ts            alert definitions/evaluation/history
  document.ts          versioned chart document and migration
  plugins.ts           capability-gated plugin registry
  locale.ts            localized number/date/percent formatting
  telemetry.ts         opt-in event hook
  drawings.ts          drawing tools, hit testing, commands, serialization
src/render/
  renderer.ts          layers, grid, data, overlay, layout
  price-series.ts      chart-type painters
  study-renderer.ts    declarative study/profile/level painters
  canvas.ts            Canvas-only helpers
src/chart.ts           facade, controller, input, commands, replay, alerts
```

No module in `core/` imports Canvas, DOM, the chart facade, or the reference shell.

### Dependency direction

```text
core ◄── data ◄── studies ◄── chart ──► react
  ▲        ▲          ▲          │
  └────────┴──────────┴── render ┘
                    drawings ◄───┘
```

Rules:

- `core` imports nothing from `render`, `studies`, `drawings`, React, or the DOM except measurement primitives isolated behind interfaces.
- `render` may import core types and pure helpers; it must not mutate chart state.
- `studies` and `drawings` depend on core geometry/model, not on render.
- `chart` is the only package that wires the pieces together and owns lifecycle.
- `react` never reaches into canvas internals. It uses the public chart API and typed events.
- `worker` has its own copy of pure core calculation modules; no DOM imports.

---

## 3. Core data model

### 3.1 Bar

```ts
type UnixMs = number; // UTC epoch milliseconds
type Price = number;

interface Bar {
  time: UnixMs;       // bar open time, UTC
  open: Price;
  high: Price;
  low: Price;
  close: Price;
  volume: number;     // base or quote units, documented per feed
  turnover?: number;  // optional, for VWAP and value-based profiles
  trades?: number;
  extra?: Readonly<Record<string, number | string | null>>;
}
```

Invariants (validated at the boundary, not per frame):

- `time` is strictly increasing within a series.
- `high >= max(open, close, low)`; `low <= min(open, close, high)`.
- Prices and volume are finite; negative volume is normalized to 0 with a warning.
- Bar interval is metadata, not inferred from adjacent `time` values (sessions and holidays create gaps).
- Timestamps are UTC; display timezone and session are separate concerns.

### 3.2 Series and symbols

```ts
interface SymbolInfo {
  id: string;
  ticker: string;
  name?: string;
  exchange?: string;
  currency?: string;
  type?: "stock" | "etf" | "index" | "crypto" | "fx" | "future";
  session?: SessionId;
  pricePrecision?: number;
  volumePrecision?: number;
  minMove?: number;
  logo?: string; // host-provided URL; never a copied asset
}

interface SeriesKey {
  symbol: string;
  timeframe: Timeframe;
  adjustment?: "raw" | "split" | "dividend" | "total-return";
  session?: "regular" | "extended" | "all";
}

type Timeframe =
  | `${number}s` | `${number}m` | `${number}h`
  | `${number}D` | `${number}W` | `${number}M`
  | { type: "tick"; value: number }
  | { type: "volume"; value: number }
  | { type: "range"; value: number };
```

Time intervals are arbitrary positive integer amounts (`7m`, `45m`, `3h`,
`2D`, `2W`, `6M`, `90s`). Legacy spellings (`1D`, `1W`, `1M`) remain
canonical so old documents, drawing buckets and localStorage keys round-trip.
Object-based custom bars serialize as `tick:100`, `volume:100000` and
`range:0.5`; `formatTimeframe`, `parseTimeframe` and `normalizeTimeframe` are
the only conversion points. Chart and workspace documents store the canonical
string, while runtime callers may pass either the canonical string or the
object form.

The **feed** owns the available timeframe set. A `FeedTimeframeConfig`
declares supported timeframes, the default, the base source granularity,
whether arbitrary intervals can be resampled, whether tick/volume/range bars
exist, trade availability, and optional selector groups. The shell never uses
a global timeframe list; it renders the active chart's feed config. A chart
validates every requested timeframe against its config and throws a clear
error when unsupported. Feeds without a config get a conservative legacy
fallback containing only their initial timeframe.

```ts
interface FeedTimeframeConfig {
  supportedTimeframes: readonly Timeframe[];
  defaultTimeframe: Timeframe;
  allowCustomIntervals: boolean;
  baseTimeframe: Timeframe;       // finest source granularity
  supportsTicks: boolean;
  supportsVolumeBars: boolean;
  supportsRangeBars: boolean;
  trades: boolean;
  groups?: readonly { label: string; timeframes: readonly Timeframe[] }[];
}
```

`canResampleTimeframe(base, target)` requires a target at least as coarse as
the base and an integer multiple for fixed units; month targets are calendar
groupings. Custom bars require both the matching capability flag and trades.

Bar storage is a typed, append-only buffer plus a cap. The current engine supports a 50k-bar cap; Atlas stores a **window** with explicit `startIndex` mapping so old data can be evicted without breaking the visible viewport. When prepending older data, indices shift and the viewport is rebased by the number of inserted bars.

### 3.3 ChartState

```ts
interface ChartState {
  symbols: Map<string, SymbolInfo>;
  series: SeriesStore;            // primary + comparison series
  viewport: ViewportState;
  layout: LayoutState;
  studies: StudyInstance[];
  drawings: DrawingInstance[];
  theme: ThemeState;
  interaction: InteractionState;
  replay: ReplayState;
  alerts: AlertState;
  settings: ChartSettings;
  revision: number;               // monotonic; used by renderer caches
  channelRevision: Record<Channel, number>;
}
```

State is mutated only through the controller or commands. Read access is direct (typed selectors) for renderers; React receives a throttled immutable snapshot.

#### Change channels

| Channel | Triggers | Repaints |
| --- | --- | --- |
| `data` | append/update/replace bars | data + legend + axes |
| `viewport` | pan/zoom/fit/scroll-to-latest | grid, data, drawings, overlay |
| `studies` | add/remove/configure, calculation result | data, study panes, legend |
| `drawings` | create/update/delete/select | drawings + overlay |
| `theme` | theme switch, token edit | everything |
| `layout` | resize, pane split, axis width | everything |
| `interaction` | crosshair move, hover, tool preview | overlay only |
| `replay` | cursor move, speed change | data + overlay + UI |
| `alerts` | alert create/trigger/acknowledge | overlay + UI |

The spike implements the same idea with `dirty.grid/data/drawings/overlay` flags and coalesces frames through `requestAnimationFrame`.

---

## 4. Public chart facade

```ts
interface AtlasChartOptions {
  container: HTMLElement;
  datafeed: Datafeed;
  symbol: string;
  timeframe: Timeframe;
  theme?: "dark" | "light" | ThemeOverrides;
  layout?: LayoutOptions;
  studies?: StudyInstance[];
  drawings?: DrawingDocument;
  compare?: CompareOptions[];
  replay?: ReplayOptions;
  locale?: string;
  timezone?: string;
  session?: SessionOptions;
  accessibility?: AccessibilityOptions;
  featureFlags?: FeatureFlags;
}

interface AtlasChart {
  // lifecycle
  ready(): Promise<void>;
  destroy(): void;
  resize(): void;

  // data
  setSymbol(symbol: string): Promise<void>;
  setTimeframe(timeframe: Timeframe): Promise<void>;
  setDatafeed(feed: Datafeed): void;
  updateBar(bar: Bar): void;
  appendBar(bar: Bar): void;
  loadOlder(count: number): Promise<number>;

  // viewport
  getViewport(): ViewportSnapshot;
  setViewport(viewport: ViewportPatch): void;
  scrollToRealtime(): void;
  fitContent(): void;
  zoomIn(): void;
  zoomOut(): void;

  // series and studies
  addStudy(instance: StudyInstance): string;
  updateStudy(id: string, patch: StudyPatch): void;
  removeStudy(id: string): void;
  addCompare(options: CompareOptions): string;
  removeCompare(id: string): void;

  // drawings
  setTool(tool: DrawingTool | null): void;
  addDrawing(drawing: DrawingInstance): string;
  updateDrawing(id: string, patch: DrawingPatch): void;
  beginDrawingEdit(id: string): boolean;
  previewDrawing(id: string, patch: DrawingPatch): boolean;
  commitDrawingEdit(): boolean;
  cancelDrawingEdit(): boolean;
  bringDrawingForward(id: string): boolean;
  sendDrawingBackward(id: string): boolean;
  removeDrawing(id: string): void;
  selectDrawing(id: string | null): void;
  undo(): void;
  redo(): void;

  // product features
  startReplay(options: ReplayOptions): void;
  stopReplay(): void;
  createAlert(request: AlertRequest): string;
  exportState(): ChartDocument;
  importState(document: ChartDocument): void;

  // events
  on<K extends keyof AtlasEvents>(type: K, handler: (event: AtlasEvents[K]) => void): () => void;
  once<K extends keyof AtlasEvents>(type: K, handler: (event: AtlasEvents[K]) => void): () => void;
}
```

### API principles

- **Promises only at boundaries** (network, worker, persistence). Pan, zoom, and hover are synchronous mutations; they schedule a frame.
- **No DOM leakage.** `AtlasChart` may accept a container, but tests can run headless against the core and renderer.
- **Stable IDs.** Studies, drawings, compares, and alerts have opaque IDs; host code never keys on array indices.
- **Serializable intent.** `ChartDocument` contains settings, study instances, drawings, compare configuration, and layout. It never contains computed pixel state or raw cache data.

### Event catalogue

```ts
interface AtlasEvents {
  ready: { chartId: string };
  loading: { loading: boolean; symbol: string; timeframe: Timeframe };
  data: { symbol: string; timeframe: Timeframe; barCount: number; last?: Bar };
  viewport: { from: number; to: number; barSpacing: number; rightOffset: number };
  crosshair: { time?: UnixMs; price?: Price; paneId?: string; x: number; y: number };
  click: { time?: UnixMs; price?: Price; paneId?: string; source: "pointer" | "keyboard" };
  study: { id: string; action: "add" | "update" | "remove"; error?: StudyError };
  drawing: { id: string; action: "create" | "update" | "delete" | "select"; type: DrawingType };
  alert: { id: string; state: "armed" | "triggered" | "snoozed" | "error" };
  error: { code: string; message: string; recoverable: boolean; cause?: unknown };
  theme: { name: string };
  layout: { panes: PaneSnapshot[]; width: number; height: number; dpr: number };
}
```

Events are delivered asynchronously in a microtask to avoid re-entrant render loops during pointer handling, except `crosshair`, which may be synchronous by opt-in. The chart throttles high-frequency events to one per frame.

---

## 5. Lifecycle

```text
create(options)
  ├─ validate options, resolve symbol/timeframe
  ├─ create state, stores, layout, layer stack
  ├─ subscribe to container + window events
  ├─ initial data request
  ├─ build studies from persisted instances
  ├─ restore drawings / compare / replay state
  └─ first paint

ready
  └─ initial series resolved, first frame painted

setSymbol / setTimeframe
  ├─ cancel in-flight request for the old key (or mark stale)
  ├─ show loading overlay after 120ms (avoid a flash for fast loads)
  ├─ fetch via datafeed (cache-first)
  ├─ normalize + resample
  ├─ rebase viewport; preserve drawing anchors by time/price
  ├─ recalculate studies
  └─ paint

appendBar
  ├─ if same bar time: update O/H/L/C/V
  ├─ if newer: append, trim cap, shift index origin
  ├─ autoresize or follow-live if pinned to right
  ├─ recompute tail of studies (incremental)
  └─ paint data + overlay

destroy
  ├─ abort requests, terminate worker, remove listeners
  ├─ cancel animation frames and timers
  ├─ release canvas contexts and image caches
  └─ mark all handles invalid
```

### Initial paint

The spike paints synchronously from a cached snapshot before the async feed resolves. Production does the same: if the adapter has a valid cached window for the key, install it immediately, paint, then revalidate. This avoids a blank chart and makes the loading state a thin, delayed overlay rather than the default experience.

### Stale requests

Every data request gets a monotonically increasing token. When a response arrives, the chart checks that the token still matches the active symbol/timeframe before applying. Aborted fetches may still resolve; they are ignored. This prevents the classic race where a slow daily response overwrites a fast weekly switch.

---

## 6. Time model

### 6.1 Index-based viewport

The observed engine behaves like an index-based chart: bar spacing is uniform, weekend/session gaps collapse unless a session-aware mode is requested, and panning moves by bar index. Atlas uses:

```ts
interface ViewportState {
  firstBar: number;        // fractional index at the left plot edge
  barSpacing: number;      // logical CSS px per bar
  rightOffset: number;     // positive = empty bars after the last data bar
  price: PriceViewport;    // per pane
  paneHeights: number[];
}
```

The time scale separates the resting margins from the panning range.
`marginLeft` and `marginRight` (default 5 bars each) position the latest view
and `fitContent`; `limitLeft` and `limitRight` (default 500 bars each) bound
how far the user can pan into empty space. Clamping, zoom, pan, inertia and
`setViewport` use the limits, while `scrollToLatest` uses the resting margin.
A right-pinned chart remains pinned at the configured right margin.
`getViewport().rightOffset` is positive inside the empty future range and
negative once the viewport has been panned into older history.
`isAtLatest()` distinguishes the pinned latest view from a viewport panned
into the 500-bar future range, so data updates and resizes do not snap a
deliberate future-positioned viewport back to the price scale.

`settings.viewport.resetOnSymbolChange` (default on) controls symbol switches:
on resets to the default latest view; off preserves bar spacing and the
relative right offset where the new data permits, then clamps to the new
bounds. Timeframe changes always use the normal latest-view load behavior.

#### Projected timeline

The empty margins are not a fake visual-only area. `createTimelineProjection`
derives deterministic real timestamps for up to `limitLeft`/`limitRight`
logical bars outside the loaded data. The projection advances by the active
timeframe (calendar months for month bars, weekdays for day bars, fixed steps
for seconds/minutes/hours, average spacing for tick/volume/range bars) and uses
the exchange session. It never invents OHLC bars or extends study arrays.

`getTimeAt(index)` and `getIndexForTime(time)` are the conversion seams. The
crosshair can therefore show a real projected date in empty past/future space;
the time axis draws projected calendar ticks there; and a drawing created in
that space stores a real timestamp. On reload, the same timestamp resolves back
to the same projected index, so the drawing does not clamp to the first/last
loaded candle. Fractional crosshair positions remain free; drawing anchors snap
to the nearest projected logical bar.

Benefits:

- O(1) hit-testing and crisp bar geometry.
- Zoom anchors are exact.
- Gaps are a rendering/time-axis concern, not a data-index concern.
- Drawing anchors store `(time, price)`, then resolve to indices on render. If a bar disappears from the store, the anchor remains by time and can be re-resolved when history returns.

For a future “time-proportional” mode, add a `TimeAxisMode` transform. Do not contaminate the default viewport with time/pixel interpolation.

### 6.2 Resampling

`resampleBars(bars, targetTimeframe, { session })` is pure and deterministic. It groups by calendar boundary in the **session timezone**, not the browser timezone:

- Weekly/`NW`: exchange-local Monday week starts, grouped in N-week buckets; open = first bar’s open; high/low = extrema; close = last close; volume = sum; time = first bar’s open.
- Monthly/`NM`: exchange-local calendar month buckets, so `3M` is a calendar quarter and `6M` a half-year.
- Daily/`ND`: exchange-local calendar day buckets.
- Intraday seconds/minutes/hours (`90s`, `7m`, `45m`, `3h`): buckets anchored to the session open (`09:30` by default), not UTC midnight. Timestamps are the bucket start converted DST-safely back to UTC.
- Tick/volume/range bars: consume a trade stream until the threshold; the crossing trade closes the bar, a final partial bar is kept, and a remainder never leaks into the next bar.

Input may be unsorted or contain nulls/gaps; output is sorted by time. The
default session is explicit UTC so callers that omit session metadata never
fall back to the browser timezone. Full exchange holiday and half-day
calendars remain a documented gap; the engine never invents or drops bars to
simulate them.

### 6.2.1 Calendar-aware grid

Vertical grid lines and labels are selected from calendar candidates, not from
arbitrary index steps. Candidate families are:

- intraday: 1/5/15/30 minutes, 1/2/4 hours, day boundaries;
- daily: 1/2/5/7/14/30/90/180/365/730 days, represented as day, week, month and
  year calendar buckets;
- weekly: 1/2/4/13/26/52 weeks, then months and years;
- monthly: 1/2/3/6/12/24/36/60/120 months;
- tick/volume/range: deterministic 1/2/5/10/20/50/100/… bar-count steps.

`timeTicks` walks the candidates from smallest to largest and chooses the first
whose actual rendered gaps clear the target label gap (96 px). Bucket keys are
computed in the exchange/session timezone (month starts, year starts, Monday
week starts, session/day starts), and labels match the chosen granularity:
times for intraday, dates for days/weeks, month-year for month buckets and
years for year buckets. A partial first bucket at the left edge is skipped
rather than forcing the whole grid coarser. Index-only stepping remains only
as a fallback for callers without bars/timeframe metadata.

### 6.3 Sessions

```ts
interface SessionDefinition {
  id: string;
  timezone: string;                 // IANA, e.g. America/New_York
  regular: Array<{ start: string; end: string }>;
  extended?: Array<{ start: string; end: string }>;
  holidays: string[];               // ISO dates in exchange timezone
  halfDays?: Array<{ date: string; close: string }>;
  weekMask?: number;                // bitmask, default Mon–Fri
}
```

Session rules affect:

- bar grouping and missing-bar policy;
- axis label placement and session separators;
- VWAP/AVWAP resets;
- opening-range and pivot calculations;
- replay step boundaries;
- “last price” freshness.

Never use `Date#getDay()` on a UTC timestamp to decide a trading day. Convert to the exchange timezone with a tested calendar library or an explicit, documented implementation.

---

## 7. Price model

### 7.1 Modes

- **Linear:** default.
- **Logarithmic:** positive prices only; reject/handle non-positive values explicitly.
- **Percent:** normalize to a base price (first visible bar, session open, or user anchor). Used for compare overlays and percent-scale charts.
- **Inverted:** optional; a transformed linear scale, not a second renderer.

### 7.2 Autoscale

Per pane, collect:

- data high/low for visible bars, including study overlays that opt into the scale;
- asymmetric top/bottom margins from settings (default 20% each; the main chart uses `settings.margins`);
- study-specific ranges (RSI fixed 0–100, volume 0–max, profiles, etc.);
- projection lines, alerts, and drawings only if the user enables “include drawings.”

Padding is a percentage of the visible price range on each side. The production scale must support:

- manual price range (drag the axis, type values);
- lock scale while panning;
- per-study overlay/independent scale;
- multiple axes and axis assignment;
- tick density based on axis height and label width;
- precision derived from symbol metadata and visible price span;
- log-scale zero/negative protection;
- smooth transitions when autoscale changes (optional animation, disabled for tests).

### 7.3 Tick and label algorithms

- Nice steps: 1, 2, 2.5, 5 × 10ⁿ (extend only if the spec requires 1/2/5).
- Avoid duplicate labels after formatting.
- Abbreviate volume (K/M/B/T) and large prices based on locale.
- Axis labels must never overlap: measure text, drop labels from the inside out, and reserve a gutter for the last-price chip.
- Time labels measure width, choose a calendar-aware step (minute/hour/day/week/month/year), and align labels to boundaries rather than arbitrary indices.
- Crosshair chips clamp inside the plot and avoid covering the price axis.

---

## 8. Layout and panes

```ts
interface LayoutState {
  width: number;
  height: number;
  dpr: number;
  priceAxis: { width: number; side: "right" | "left" };
  timeAxis: { height: number };
  panes: PaneLayout[];
  splitterSize: number;
  legend: Rectangle;
}

interface PaneLayout {
  id: string;
  kind: "price" | "study" | "volume-profile" | "custom";
  top: number;
  height: number;        // content height, excluding separators
  priceScale: PriceScaleState;
  studyIds: string[];
  collapsed?: boolean;
  resizable?: boolean;
}
```

- The main pane is always first; study panes follow in user order.
- RSI and other bounded oscillators get independent 0–100 scales by default.
- Volume can be an overlay (bottom 14–20% of the main pane) or its own pane.
- Splitters are pointer targets with a minimum pane height and keyboard equivalents.
- The chart computes a **plot rectangle** once per resize; all painters receive it. No painter recomputes axis widths independently.
- Axis width is dynamic: measure the widest visible price label plus the last-price chip, clamped to a sensible range.
- At narrow widths, reduce axis width, hide non-essential labels, and move legends into collapsible rows. Never shrink the plot below a usable minimum without switching to a mobile layout.

---

## 9. Interaction architecture

### 9.1 Controller state machine

```text
idle
 ├─ pointer down on plot → panning | drawing-create | selecting
 ├─ pointer down on axis → price-scale drag
 ├─ pointer down on splitter → pane-resize
 ├─ wheel → zoom (or scroll)
 ├─ key → shortcut action
 └─ pointer move → crosshair update

panning: pointer move → viewport delta; pointer up → idle
drawing-create: pointer move → preview; click/enter → next anchor; escape → cancel
selecting: pointer move → move handle/anchor; pointer up → commit command
pane-resize: pointer move → update pane height; pointer up → persist layout
price-scale drag: pointer move → manual range; double-click → autoscale
```

The Phase 3 slice now implements pan, wheel/pinch zoom, crosshair, all 14 Wave-1 drawing tools, selection/handle edits, magnet, undo/redo, axis drag, and keyboard placement. Pane resizing and the Wave 2–4 tools expand this without changing the coordinate contract.

### 9.2 Coordinate transforms

```ts
interface CoordinateSpace {
  screenToChart(x: number, y: number): { x: number; y: number };
  chartToScreen(x: number, y: number): { x: number; y: number };
  xToIndex(x: number): number;        // fractional
  indexToX(index: number): number;
  yToPrice(y: number, paneId: string): number;
  priceToY(price: number, paneId: string): number;
}
```

Use the same functions in rendering, hit-testing, crosshair labels, drawing previews, and tests. Round only at paint time, never in the model.

### 9.3 Gesture details

- **Wheel:** trackpad two-finger scroll pans; ctrl/cmd+wheel zooms. Mouse wheel zooms by default (match the observed product; make it configurable). Normalize `deltaMode` and clamp per-event zoom to avoid jumps.
- **Pinch:** pointer events with two active pointers; preserve the midpoint anchor; disable pan while pinching.
- **Drag:** pointer capture; a small movement threshold distinguishes click from pan; suppress click after a drag.
- **Touch:** long-press opens a context menu; one finger pans; two fingers pinch/pan; tap selects.
- **Keyboard:** arrows pan, +/- zoom, Home/End jump, Escape cancels, Delete removes, Cmd/Ctrl+Z undo, Shift+Cmd/Ctrl+Z redo. Do not steal shortcuts from inputs.
- **Magnet:** candidates from OHLC and nearby study points; snap within a screen-space radius (e.g. 12px); show a snap indicator; hold Alt/Option to disable.
- **Crosshair:** lock to the nearest bar; vertical line extends through all panes; horizontal line only within the hovered pane; labels reflect pane scale and symbol precision.

### 9.4 Hit-testing

Maintain a per-frame spatial index of drawable anchors and handles. Hit-test in screen space with a minimum target size (e.g. 8px) independent of line width. Test order: selection handles → drawings (topmost first) → studies with interactive points → pane splitters → axes. This avoids O(drawings) scans on every pointer move for large documents; the index is bucketed by pane and x-range.

---

## 10. Datafeed contract

```ts
interface Datafeed {
  getBars(request: HistoryRequest): Promise<HistoryResponse>;
  subscribe?(request: RealtimeRequest, handlers: RealtimeHandlers): () => void;
  searchSymbols?(query: string, signal?: AbortSignal): Promise<SymbolInfo[]>;
  resolveSymbol?(symbol: string): Promise<SymbolInfo>;
  getServerTime?(): Promise<number>;
}

interface HistoryRequest {
  symbol: string;
  timeframe: Timeframe;
  from: UnixMs;
  to: UnixMs;
  countBack?: number;
  session: SessionMode;
  signal: AbortSignal;
}

interface HistoryResponse {
  bars: Bar[];
  noData?: boolean;
  nextTime?: UnixMs | null;
  metadata?: { precision?: number; timezone?: string; session?: SessionId };
}
```

Adapters normalize vendor payloads into `Bar` and report warnings through the chart event bus. They do **not** mutate chart state directly.

### Caching and streaming

- Range cache keyed by `(symbol, timeframe, adjustment, session, start, end)`.
- Cache-first reads paint immediately; revalidation updates quietly.
- Deduplicate in-flight requests for the same range.
- Streaming updates are coalesced to at most one frame; out-of-order updates are ignored or merged with a warning.
- When the last bar’s timestamp changes, finalize the previous bar and start a new one only if the feed’s interval says so.
- Reconnect/resubscribe with backoff; mark stale data in the status bar rather than freezing silently.

### Compare

Comparison series are separate stores with their own symbol metadata and alignment. Normalize to percent from the first visible bar by default; support price-difference and raw modes. The axis and legend identify the base and the normalization method. Missing bars are skipped, not zero-filled.

### Import/export

- CSV: header detection, locale decimal separators, timezone policy, duplicate handling, validation report.
- JSON: versioned `ChartDocument`; schema validation with migrations.
- Vendor/UDF adapters: map into the datafeed contract; never let vendor quirks leak into the renderer.
- Exports include data provenance and a version, not only pixels.

---

## 11. Study architecture

```ts
interface StudyDefinition {
  id: string;
  name: string;
  category: "trend" | "momentum" | "volatility" | "volume" | "profile" | "session" | "custom";
  inputs: StudyInputSchema[];
  plots: StudyPlotSchema[];
  fills?: StudyFillSchema[];
  pane: "main" | "separate" | "auto";
  scale?: "price" | "percent" | "bounded" | "volume";
  calculate(ctx: StudyContext, inputs: StudyInputs): StudyResult;
}
```

- Calculations are pure functions over bar arrays and input values.
- Warm-up is explicit; series use `Float64Array` plus a `NaN` mask, or nullable arrays at the boundary. Internally prefer typed arrays for 50k bars.
- The study graph resolves dependencies (e.g. BB uses SMA and stdev; StochRSI uses RSI and stochastic).
- Incremental updates: append/update affects only the tail. Structural changes (settings, symbol, timeframe, session) invalidate the whole study.
- Plots are declarative: line, histogram, band/fill, markers, shapes, steps, area, columns, text. The renderer maps them to painters.
- Study errors are isolated: one bad study cannot blank the chart. Show a legend badge and an event with a typed error.
- Input schemas drive UI generation (number, source, color, boolean, enum, symbol, timeframe). No bespoke controls per study.

### Built-in inventory

The complete 41-study list is in `docs/08-capability-matrix.md`. Representative edge cases:

- Moving averages: warm-up length, gap handling, `NaN` propagation, precision.
- VWAP/AVWAP: session reset, anchor resolution, volume/turnover source.
- Supertrend/SAR: trend-flip state, initialization, high/low ordering.
- Ichimoku: displacement and future projection beyond the last bar.
- Pivots/ORB: session boundaries, holidays, timezone.
- Volume profile (VPVR/VPFR/SVP): binning, value area, POC, row placement, performance.
- Relative strength/CRSI/TSI: composite warm-up and zero-division behavior.

The runtime seam is intentionally here: a future scripting engine implements `calculate` or a parallel `ScriptRuntime` that produces the same `StudyResult`. The chart does not care which.

---

## 12. Drawings architecture

```ts
interface DrawingAnchor {
  time: UnixMs | null;      // null for screen-relative anchors
  price: number | null;
  paneId: string;
  offset?: { x: number; y: number }; // only for tools that permit it
}

interface DrawingInstance {
  id: string;
  type: DrawingType;
  anchors: DrawingAnchor[];
  style: DrawingStyle;
  locked?: boolean;
  visible?: boolean;
  zIndex?: number;
  createdAt: number;
  updatedAt: number;
  schemaVersion: number;
  meta?: Record<string, unknown>;
}
```

- Anchors are data-space `(time, price)`, not raw pixels. This makes zoom/pan stable and persistence portable.
- Tools are state machines with `start`, `move`, `commit`, `cancel`, and `edit`. Multi-click tools (waves, patterns) have a defined anchor count and completion rule.
- Every create/update/delete is a command. Moving a drawing during a drag updates a preview model; the command is committed on pointer-up. Escape restores.
- Hit-testing lives with the tool definition, not in the renderer.
- Serialization is versioned; migrations are pure and tested. Unsupported types survive round trips as opaque records rather than being dropped.
- Alerts attach to drawing anchors or a price/time condition through a separate `AlertDefinition`, not inside the drawing style.

### Drawing parity strategy

The ~97 observed tools are delivered in waves:

1. **Core geometry:** trend line, ray, horizontal, vertical, cross, parallel channel, rectangle, ellipse, triangle, arc, polyline, arrow, text, callout.
2. **Fibonacci/Gann:** retracement, extension, fan, arcs, time zones, Gann fan/box/square.
3. **Pitchforks:** standard, Schiff, modified Schiff, inside, plus variants.
4. **Patterns:** Elliott waves, XABCD, head & shoulders, triangles, three drives, harmonic patterns.
5. **Position/measurement:** long/short position, forecast, projection, date/price range, risk/reward.
6. **Brushes/markers/alerts:** highlighter, brush, arrows, markers, notes, alert lines.
7. **Long tail:** every remaining observed tool; parity matrix updated with a test per tool.

Each wave ships with create/edit/hit-test/persist tests and a visual snapshot. No “toolbar exists but tool is stubbed” shipping.

---

## 13. Command, undo/redo, and persistence

```ts
interface Command<T = unknown> {
  id: string;
  label: string;
  timestamp: number;
  do(): void;
  undo(): void;
  coalesceWith?(other: Command): boolean;
  serialize?(): T;
}

class CommandStack {
  run(command: Command): void;
  undo(): boolean;
  redo(): boolean;
  transaction(label: string, fn: () => void): void;
  clear(): void;
}
```

- One stack per chart document, with optional grouping by symbol/timeframe if the product wants per-tab history.
- Continuous drags coalesce into one command (`coalesceWith`), so one undo restores the pre-drag state.
- Commands must be idempotent under replay and safe to serialize for future collaboration.
- Persist a `ChartDocument` (not commands) with a schema version. On load, validate, migrate, then apply as a transaction so a failed restore can roll back.
- Undo/redo never refetch data; it restores viewport/study/drawing state. Data changes are not undoable (but replay stepping is).

---

## 14. Replay

Replay is a view over immutable history plus a cursor:

```ts
interface ReplayState {
  active: boolean;
  cursor: number;            // last visible bar index
  speed: 1 | 2 | 5 | 10 | 30 | 60;
  mode: "bar" | "tick" | "timer";
  startedAt: number;
  hideFuture: boolean;
}
```

Rules:

- The engine renders `[0, cursor]`; future bars are hidden from the chart, studies, and legend. The data store still holds them.
- Studies must recompute or reveal incrementally as the cursor moves; warm-up values before the cursor are valid.
- Replay must not mutate the source series. Export saves the cursor, speed, and visibility, not a duplicate series.
- Timer replay uses a monotonic clock, not `setInterval` drift; pause/resume is exact.
- Alerts use the replay clock, not wall time.
- Drawing anchors beyond the cursor are hidden/clipped, and alerts on future bars stay armed.

---

## 15. Alerts

- Alert definitions reference a condition (price crosses, indicator crosses, drawing touch, time) plus delivery preferences.
- Evaluation runs on the same bar/study snapshots that the chart uses; no screen scraping.
- The worker evaluates alert rules at bar close or on every update, according to the rule.
- Idempotency: each alert has a key per bar/condition; duplicate triggers are suppressed.
- The UI shows armed/triggered/error states, supports snooze, and logs a history. Delivery (email/push/webhook) is a host concern behind an `AlertSink`.
- Security: never evaluate untrusted scripts in the main thread; scripting runtime alerts use the isolated worker and a capability allowlist.

---

## 16. Worker architecture

Start with a thin worker boundary; do not prematurely move everything.

```ts
type WorkerRequest =
  | { type: "calculate-studies"; revision: number; request: StudyBatchRequest }
  | { type: "resample"; revision: number; bars: Bar[]; timeframe: Timeframe }
  | { type: "profile"; revision: number; request: ProfileRequest }
  | { type: "replay"; revision: number; request: ReplayRequest }
  | { type: "cancel"; revision: number };

type WorkerResponse =
  | { type: "result"; revision: number; payload: StudyBatchResult }
  | { type: "progress"; revision: number; phase: string; pct: number }
  | { type: "error"; revision: number; error: SerializedError };
```

- Transfer typed arrays and bar buffers with `Transferable` where possible; otherwise use structured clone.
- Revisions prevent stale results from overwriting newer state.
- The main thread keeps a small synchronous path for the visible tail so panning remains smooth even if the worker is busy.
- Tests run the same pure functions in-process and compare worker output bit-for-bit (within documented floating tolerance).
- Fallback: if workers are unavailable (old browser/test), compute synchronously.

Decision threshold: move a calculation to the worker when it exceeds ~2ms on a p95 50k-bar fixture or blocks a frame during normal use. Volume profiles and replay study rebuilds are likely first.

---

## 17. Theme and styling architecture

- Design tokens live in `atlas-render/theme` as typed objects; CSS custom properties are generated for the shell.
- The renderer never reads CSS custom properties for canvas paint; it receives a resolved theme snapshot. This avoids layout reads and keeps pixel tests deterministic.
- Theme switching invalidates all layers and updates CSS variables in one transaction.
- Contrast helpers validate text/line colors; theme authors can override tokens, but semantic roles (up/down, grid, axis, alert) remain stable.
- Fonts: use a local/system stack with metrics measured once per theme/size; do not load remote fonts in tests. Production can inject a licensed brand font through the host.
- Icons: independent SVG set, not copied from the reference product.

---

## 18. Accessibility

- The chart host is focusable (`role="application"`) and has a descriptive `aria-label`; canvas layers stay `aria-hidden`. A visually hidden live region announces symbol, timeframe, chart type, OHLC, change, and derived values.
- A parallel, visually hidden table or list exposes the visible OHLC bars and study values (virtualized; updated at a throttled rate). The current slice exposes the live crosshair value; the full table remains production work.
- All toolbar/popover/status controls are real buttons/inputs with labels.
- Keyboard: focus enters the chart, `Shift`+arrows move the crosshair, `Enter` reads the current bar via the live region, `Space` places drawing anchors, and shortcuts match the documented list.
- Color is never the only signal: rising/falling also uses hollow/filled bodies in the appropriate chart type; alerts have icons/text; focus rings are visible.
- Reduced motion: disable animated autoscale, fades, and replay easing.
- Test with axe-core and a manual screen-reader pass (VoiceOver on macOS, NVDA on Windows).

---

## 19. API compatibility and host integration

The host app likely talks to the current chart through a wrapper. Atlas ships an **adapter** that mirrors the useful subset of the old API, translating calls into Atlas commands:

```ts
class LegacyChartAdapter {
  constructor(container: HTMLElement, legacyOptions: LegacyOptions);
  setSymbol(symbol: string): void;
  setResolution(resolution: string): void;
  setStudies(studies: LegacyStudy[]): void;
  setDrawings(drawings: LegacyDrawing[]): void;
  subscribe(event: string, handler: (payload: unknown) => void): void;
  destroy(): void;
}
```

Rules:

- The adapter is not the public API; it is a migration tool with a deprecation date.
- Translate unknown study IDs/tools into explicit “unsupported” errors, not silent drops.
- Map old persistence payloads into `ChartDocument` with a versioned migration and a dry-run report.
- Instrument usage of every legacy method to drive cutover readiness.
- The host should move directly to the Atlas API for new work.

---

## 20. Failure modes and defenses

| Failure | Defense |
| --- | --- |
| Race between symbol/timeframe requests | Request tokens; ignore stale responses. |
| Out-of-order or duplicate bars | Normalize, sort, dedupe, log a data warning. |
| NaN/Infinity in prices | Boundary validation; skip invalid bars; never poison the scale. |
| Zero/negative prices on log scale | Reject log mode or clamp with a visible warning; tests. |
| Study throws | Isolate, mark study errored, keep chart alive. |
| Worker unavailable/busy | Synchronous fallback for visible window; revision-based cancellation. |
| Canvas DPR change (monitor move) | ResizeObserver + `matchMedia`/DPR check; rebuild layers once, reset transforms. |
| Container zero size | Defer paint; render on first non-zero resize; avoid divide-by-zero. |
| Lost pointer capture | Listen for `pointercancel`/blur; cancel previews and drags. |
| Dataset larger than cap | Windowed store; explicit eviction; rebase viewport; surface “older data not loaded.” |
| Theme contrast failure | Automated contrast checks; semantic role validation. |
| Persistence schema drift | Versioned documents + pure migrations + dry-run import. |
| Malicious/expensive plugin | Worker isolation, timeouts, capability allowlist, output size limits. |

---

## 21. Definition of architectural done

P1/P2 are complete when:

- The core can render a deterministic candlestick chart headlessly from a fixture.
- A pointer event maps to the exact bar/price under it with property tests.
- Resizing, DPR changes, and theme changes do not leak state or duplicate listeners.
- The public API is frozen enough that the React shell and adapter can be built against it.
- Every state mutation has a documented channel and command path.
- Unknowns are tracked as specs/tests, not TODOs buried in code.

The phase plan in `docs/03-phases.md` turns this architecture into an ordered delivery sequence.
