# Return model

**Status:** Canonical  
**Owner:** Chart platform  
**Last updated:** 2026-10-26

## 1. Purpose

This document defines `StudyOutput`: the engine-independent declarative scene
every engine produces as a `StudyOutputDraft`, the host stamps into
`StudyOutput`, and every renderer, legend, data window, scale, pane, and
inspection consumer reads.

It also defines `StudyRun`: the host record that adds run identity, alerts,
warnings, strategy state, data trace, and engine metadata around one output.

The output is **not** the runtime. It has no methods, source, engine token,
session, cache, or subscription. It is plain, immutable data.

## 2. Top-level shape

The neutral time and bar types are:

```ts
type Millis = number;

interface Bar {
  /** Open time, epoch milliseconds. */
  time: Millis;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}
```

An adapter maps the host's current bar shape onto this canonical shape. No
downstream consumer depends on a provider's field names.

```ts
type SeriesOutput = ValueSeriesOutput | CandleSeriesOutput;

interface StudyOutput {
  contractVersion: "atlas.study-output/1";

  /** Copied from the execution request; host-owned, not authored. */
  instanceId: string;

  revision: OutputRevision;

  meta: StudyOutputMeta;
  barSpace: BarSpace;

  series: SeriesOutput[];       // value series + candle/bar series
  markers: MarkerOutput[];      // bar-aligned marker outputs (distinct family)
  overlays: OverlayOutput[];    // fills, backgrounds, price lines, bands
  drawings: DrawingOutput[];    // lines, boxes, labels, polylines, linefills, tables
  barColors: BarColorOutput[];  // main-chart candle recolors
  trades: TradeOutput[];        // strategy fills
  profiles: ProfileOutput[];    // price-bin distributions
}

/**
 * The engine boundary value: a complete scene except for host-owned identity
 * and bar-window fields. The host stamps those fields to produce StudyOutput.
 */
type StudyOutputDraft = Omit<StudyOutput, "instanceId" | "revision" | "barSpace"> & {
  instanceId?: string;
  revision?: OutputRevision;
  barSpace: Omit<BarSpace, "startIndex" | "endIndex" | "chartBarCount"> & {
    startIndex?: number;
    endIndex?: number;
    chartBarCount?: number;
  };
};

interface OutputRevision {
  runId: string;
  sequence: number;
  dataRevision: string;
}

interface BarSpace {
  /** Chart index of the first bar this run evaluated. Host-stamped. */
  startIndex: number;
  /** Chart index of the last bar this run evaluated (inclusive). */
  endIndex: number;
  /** Open time of the first evaluated bar. */
  startTime: number;
  /** Open time of the last evaluated bar. */
  endTime: number;
  /** Nominal bar interval, for future/offset slots and bar-index validation. */
  intervalMs: number;
  /** Total bars known to the chart at this revision. */
  chartBarCount: number;
  /** Allowed forward slots for offset series/markers and future drawings. Default 500. */
  maxFutureBars?: number;
  /** Whether the run saw complete history or a partial prefix. */
  completeness: "complete" | "partial";
}
```

`instanceId`, `revision`, `startIndex`, `endIndex`, and `chartBarCount` are
host-owned identity/routing data. The engine emits a draft scene; the host
stamps these fields on a deep-cloned copy before validation. An engine may emit
placeholders, but they are overwritten. No consumer uses `startIndex` to
interpret a series array position; every value point carries its own time.

Treat every array in `StudyOutput` as readonly. The host deep-clones the value
at the boundary; no consumer holds a reference into the engine's context.

### 2.1 Why time is canonical

The return is keyed by bar time, not array position:

- history backfill prepends bars and shifts indices;
- secondary series and multiple timeframes align on time;
- a worker can ship a suffix without renumbering every consumer;
- drawings can use `bar_time` without an anchor;
- patches diff by time and id, not by a fragile index offset.

A dense array is still allowed for efficiency, but every element carries
`time`. An array position is never an implicit bar index. This removes the
`anchorTime` drift class from the old model.

`bar_index` coordinates are still supported for drawings. They are run-local
until the host stamps `barSpace.startIndex`; see §9.7.

## 3. Output metadata

```ts
interface StudyOutputMeta {
  title: string;
  shortTitle?: string;
  displayTitle?: string;

  /** Declaration default: render on the price pane. */
  overlay: boolean;

  /** Default precision for legend/data-window values. */
  precision?: number;
  /** `price`, `percent`, `volume`, `number`, or a language-neutral format id. */
  format?: string;

  /** `false` = host-owned chrome; no legend row, no pane listing. Default true. */
  legend?: boolean;

  /**
   * Optional categorical/no-value axis hint for content that is not
   * value-mapped (profiles, bespoke bands). The pane honors it only when this
   * study is the pane's sole content; any real value source takes the axis back.
   */
  paneAxis?: "none" | { bands: Array<{ frac: number; label: string }> };
}
```

`meta` contains no input schema, input values, pane id, scale id, or engine
version. Those are definition, instance, host placement, or run metadata.

`meta.overlay` is declaration metadata. The element's `pane` field is
authoritative for painting: an ordinary element follows the declaration
(`price` when overlay is true, else `study`), and an explicit `force_overlay`
element uses `price` without changing the instance's placement.

## 4. Common output element

Every series and marker shares:

```ts
type PaneIntent = "study" | "price";

type DisplaySurface = "pane" | "priceScale" | "legend" | "dataWindow";

interface DisplaySurfaces {
  pane?: boolean;
  priceScale?: boolean;
  legend?: boolean;
  dataWindow?: boolean; // absent = true on every surface
}

type ScaleContribution = "auto" | "none" | "price";

interface OutputElementBase {
  /** Stable, content-addressed, unique across the whole output. */
  id: string;

  /** Engine's logical output key (Pine plot key, callsite key, …). Optional. */
  key?: string;

  /** Human-readable, presentation only. Required, non-empty. */
  title: string;
  displayTitle?: string;

  /** Intent. The host resolves the actual pane; the engine never sets a pane id. */
  pane: PaneIntent;

  /** Per-surface visibility. Absent = all surfaces. */
  display?: DisplaySurfaces;

  /** Declared draw-order intent; the renderer owns final z-order. */
  zOrder?: number;

  /** Legend presentation. `false` removes the element from the legend. */
  legend?: boolean;
  legendLabel?: string;

  /** Optional per-element formatting override; falls back to meta/scale. */
  format?: string;
  precision?: number;
  unit?: string;

  /** How this element contributes to its pane's scale. */
  scale: ScaleContribution;
}
```

Rules:

- `pane: "price"` is the neutral form of `force_overlay`. It does not move the
  study instance; it makes this element paint on the price pane.
- `display.pane: false` hides the element from the pane but may keep it on the
  price scale, legend, or data window.
- A `scale` of `"none"` excludes the element from autoscale. A `"price"` value
  includes it even if its render style would not normally contribute.
- `legend: false` is for host-owned chrome. It does not hide the element.
- `legend: false` and `display.legend: false` both hide the legend entry; the
  explicit `legend` flag wins if a producer sets both. A consumer must not
  invent a legend row for an element that opted out.

## 5. Value series

```ts
type ValueSeriesRender =
  | "line"
  | "step"
  | "area"
  | "histogram"
  | "columns"
  | "circles"
  | "cross"
  | "lineBreaks"
  | "stepBreaks"
  | "stepDiamonds"
  | "areaBreaks";

interface ValuePoint {
  time: number;
  /** null = no value at this bar (a gap). */
  value: number | null;
  /** Per-point color override. */
  color?: string;
  /** Per-point dash override; absent = series style. */
  dash?: readonly number[];
  /** false = keep the value (for fills/legend) but draw nothing at this point. */
  paint?: boolean;
}

interface ValueSeriesStyle {
  color: string;
  width: number;              // CSS px
  lineStyle: "solid" | "dashed" | "dotted";
  opacity?: number;           // 0..1
  fillColor?: string;         // area fill, when different from the stroke
  fillOpacity?: number;       // area/histogram/columns
  pointSize?: number;         // circles/cross/diamonds
  pointShape?: "circle" | "cross" | "diamond";
  /** Use the full bar slot instead of a candle-style gapped body. */
  slotWidth?: boolean;
  /** Fixed pixel gap between slot-width columns. */
  slotGap?: number;
  /** Color columns/histograms by value direction. */
  colorByDirection?: boolean;
}

interface ValueSeriesOutput extends OutputElementBase {
  family: "value";
  render: ValueSeriesRender;
  points: ValuePoint[];
  style: ValueSeriesStyle;
  /** Baseline for histogram/area/columns; absent = 0 for those renders. */
  baseline?: number;
}
```

Rules:

- One point per bar the series is defined for. Points are strictly ascending by
  `time`; duplicate timestamps are invalid.
- A `null` value is a gap. It is not zero.
- `paint: false` is the neutral way to hide a point while keeping its value as a
  fill anchor or legend value. It replaces the old transparent-color hack.
- `render` is explicit. A consumer never infers `area` from a title or a
  single-line style.
- `offset` and `show_last` are engine presentation transforms. The engine
  resolves them to target times before output; the renderer does not shift
  arrays. Offset points may land on forward slots inside `maxFutureBars`; they
  remain time-keyed points, not array-position shifts.

### 5.1 Multiple value plots

`series` is an array. A study may return any number of value series:

```ts
series: [
  { family: "value", id: "ema-fast", title: "EMA 20", render: "line", … },
  { family: "value", id: "ema-slow", title: "EMA 50", render: "line", … },
  { family: "value", id: "hist", title: "MACD Histogram", render: "histogram", … },
]
```

Each has its own legend entry, style, scale contribution, display surfaces, and
persisted overrides.

## 6. Candle and bar series

```ts
interface CandlePoint {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Per-bar body color. */
  color?: string;
  wickColor?: string;
  borderColor?: string;
}

interface CandleStyle {
  up: string;
  down: string;
  wickUp?: string;
  wickDown?: string;
  borderUp?: string;
  borderDown?: string;
}

interface CandleSeriesOutput extends OutputElementBase {
  family: "candle";
  /** `candle` = body + wick; `ohlcBar` = open/high/low/close bar. */
  render: "candle" | "ohlcBar";
  points: CandlePoint[];
  style: CandleStyle;
}
```

Rules:

- A candle output is a **series**, not four scalar plots. One `plotcandle` or
  `plotbar` call produces one `CandleSeriesOutput`.
- Multiple candle/bar series are first-class. A study may return a candle series
  and a line series, or two independent candle series.
- A bar with no candle is omitted. Do not emit a zero/close-filled point.
- `high >= max(open, close)` and `low <= min(open, close)` are required. An
  invalid point is omitted with a diagnostic; it is never repaired.
- `render` changes only the drawing form. It never changes the data.
- Per-bar colors live on the point, not in a parallel array. This removes the
  alignment bug class between a bars array and a colors array.

## 7. Markers

Markers are a **separate family** from series and drawings. A marker is a
bar-aligned glyph with an anchor policy. A `label.new` is a drawing, not a
marker.

```ts
type MarkerPosition =
  | "aboveBar"
  | "belowBar"
  | "inBar"
  | "absolute"
  | "top"
  | "bottom";

type MarkerShape =
  | "arrowUp"
  | "arrowDown"
  | "triangleUp"
  | "triangleDown"
  | "circle"
  | "square"
  | "diamond"
  | "cross"
  | "xcross"
  | "flag"
  | "labelUp"
  | "labelDown"
  | "none";

interface MarkerPoint {
  time: number;
  position: MarkerPosition;
  /** Required when position is "absolute"; the price anchor. */
  price?: number;
  /** Per-point shape/color override. */
  shape?: MarkerShape;
  color?: string;
  text?: string;
  size?: "tiny" | "small" | "normal" | "large" | "huge";
  /** Pixel height for proportional arrows. */
  pixelHeight?: number;
  /** false = no glyph at this point. */
  paint?: boolean;
}

interface MarkerStyle {
  shape: MarkerShape;
  color: string;
  size?: "tiny" | "small" | "normal" | "large" | "huge";
  textColor?: string;
  backgroundColor?: string;
}

interface MarkerOutput extends OutputElementBase {
  family: "marker";
  points: MarkerPoint[];
  style: MarkerStyle;
}
```

Rules:

- A relative marker (`aboveBar`, `belowBar`, `inBar`, `top`, `bottom`) does not
  contribute to the price scale unless `scale: "price"` is explicitly set.
- An `absolute` marker requires `price` and contributes its price to the scale
  by default.
- `text` renders a character or label glyph. For a text bubble with a
  background, use a `DrawingLabel`.
- An engine that maps `plotshape`/`plotchar`/`plotarrow` chooses marker versus
  drawing explicitly. It must not rely on the renderer to guess.

## 8. Overlays

Overlays are non-series scene elements. They include fills, pane backgrounds,
horizontal price lines, and static bands.

```ts
interface OverlayBase {
  id: string;
  key?: string;
  title?: string;
  pane: PaneIntent;
  zOrder?: number;
}

type OverlayOutput =
  | FillOutput
  | BackgroundOutput
  | PriceLineOutput
  | BandOutput;
```

### 8.1 Fills

```ts
type FillAnchor =
  | { kind: "series"; seriesId: string }
  | { kind: "priceLine"; priceLineId: string }
  | { kind: "price"; price: number };

interface FillPointStyle {
  time: number;
  color?: string;
  /** Gradient stops, when this is a gradient fill at this bar. */
  topValue?: number;
  bottomValue?: number;
  topColor?: string;
  bottomColor?: string;
  /** false = no fill at this bar. */
  paint?: boolean;
}

interface FillOutput extends OverlayBase {
  family: "fill";
  from: FillAnchor;
  to: FillAnchor;
  /** Flat color when no per-point colors exist. */
  color?: string;
  opacity?: number;
  /** Per-bar colors or gradients, keyed by time. */
  points?: FillPointStyle[];
}
```

Rules:

- Anchors are explicit ids or a constant price. No plot-index or array-position
  inference.
- Both anchors must resolve to the same paint pane. Mixing a price-pane anchor
  with a study-pane anchor is invalid.
- A fill never creates a legend row, scale contribution, or alert operand.
- A `null` anchor value at a bar means no fill at that bar unless the engine
  explicitly emits a `paint: false` or a gap policy. There is no implicit
  forward fill.
- `fillgaps` is an engine policy resolved into per-point styles before output.

### 8.2 Backgrounds

```ts
interface BackgroundRun {
  /** Inclusive start, epoch ms. */
  from: number;
  /** Exclusive end, epoch ms. */
  to: number;
  color: string;
}

interface BackgroundOutput extends OverlayBase {
  family: "background";
  /** Non-overlapping, ascending runs. */
  runs: BackgroundRun[];
}
```

A per-bar `bgcolor` is compacted into runs of equal color. A gap is a gap; it is
not filled with the previous color. A background never contributes to scale or
alerts.

### 8.3 Price lines

```ts
interface PriceLineOutput extends OverlayBase {
  family: "priceLine";
  price: number;
  color?: string;
  lineStyle?: "solid" | "dashed" | "dotted";
  width?: number;
  /** Draw a value chip on the price axis. */
  axisLabel?: boolean;
}
```

A dynamic `plot(trackprice=true)` produces one price line at the last value. A
static `hline` produces one at its declared price. A price line has no per-bar
points and no legend row by default. It may contribute to the price scale only
when `axisLabel` or an explicit scale policy requests it.

### 8.4 Bands

```ts
interface BandOutput extends OverlayBase {
  family: "band";
  upper: number;
  lower: number;
  fillColor?: string;
  lineColor?: string;
  width?: number;
  opacity?: number;
  label?: string;
  /** Optional clipping condition series. */
  sourceSeriesId?: string;
  fillWhen?: "above" | "below";
  /** Draw a value chip/axis label and allow price-scale contribution. */
  axisLabel?: boolean;
  /** Explicit scale opt-in; default `none`. */
  scaleContribution?: "none" | "price";
}
```

A band is a static two-price overlay. A dynamic band is a pair of value series
plus a fill. A band never creates an alert operand. It contributes to the price
scale only when `scaleContribution: "price"` (or `axisLabel: true` requests the
price-axis label); otherwise it is structural.

## 9. Drawings

Drawings are a family distinct from markers. They carry coordinates and are
recomputed every evaluation; they are not persisted user drawings.

```ts
type DrawingXLoc = "bar_index" | "bar_time";

interface DrawingBase {
  id: string;
  key?: string;
  pane: PaneIntent;
  zOrder?: number;
  /** Required when the drawing has x coordinates. */
  xloc?: DrawingXLoc;
}

type DrawingOutput =
  | DrawingLine
  | DrawingBox
  | DrawingLabel
  | DrawingPolyline
  | DrawingLinefill
  | DrawingTable;
```

### 9.1 Line

```ts
interface DrawingLine extends DrawingBase {
  family: "line";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  extend: "none" | "left" | "right" | "both";
  color?: string;             // absent = renderer foreground
  invisible?: boolean;        // exists as a linefill anchor but is not stroked
  width: number;
  style: "solid" | "dashed" | "dotted";
  arrowLeft?: boolean;
  arrowRight?: boolean;
}
```

### 9.2 Box

```ts
interface DrawingBox extends DrawingBase {
  family: "box";
  left: number;
  top: number;
  right: number;
  bottom: number;
  extend: "none" | "left" | "right" | "both";
  bgColor?: string;
  borderColor?: string;
  borderWidth: number;
  borderStyle: "solid" | "dashed" | "dotted";
  text?: string;
  textColor?: string;
  textSize: "auto" | "tiny" | "small" | "normal" | "large" | "huge";
  hAlign: "left" | "center" | "right";
  vAlign: "top" | "center" | "bottom";
  wrap?: boolean;
  fontFamily?: "default" | "monospace";
  bold?: boolean;
  italic?: boolean;
}
```

### 9.3 Label

```ts
type LabelStyle =
  | "label_up" | "label_down" | "label_left" | "label_right" | "label_center"
  | "label_lower_left" | "label_lower_right" | "label_upper_left" | "label_upper_right"
  | "circle" | "square" | "diamond" | "flag"
  | "arrowup" | "arrowdown" | "triangleup" | "triangledown"
  | "cross" | "xcross" | "text_outline" | "none";

type LabelYLoc = "price" | "abovebar" | "belowbar" | "top" | "bottom";

interface DrawingLabel extends DrawingBase {
  family: "label";
  x: number;
  y: number;
  yloc: LabelYLoc;
  text?: string;
  style: LabelStyle;
  color?: string;
  textColor?: string;
  size: "auto" | "tiny" | "small" | "normal" | "large" | "huge";
  textAlign: "left" | "center" | "right";
  tooltip?: string;
  fontFamily?: "default" | "monospace";
  bold?: boolean;
  italic?: boolean;
  /** `color = na` → text only, no bubble/shape fill. */
  noFill?: boolean;
}
```

### 9.4 Polyline

```ts
interface PolylinePoint {
  xloc: DrawingXLoc;
  x: number;
  price: number;
}

interface DrawingPolyline extends DrawingBase {
  family: "polyline";
  points: PolylinePoint[];
  curved: boolean;
  closed: boolean;
  lineColor?: string;
  fillColor?: string;
  lineWidth: number;
  lineStyle: "solid" | "dashed" | "dotted";
  arrowLeft?: boolean;
  arrowRight?: boolean;
}
```

### 9.5 Linefill

```ts
interface DrawingLinefill extends DrawingBase {
  family: "linefill";
  /** Self-contained line snapshots; no cross-element mutation. */
  line1: DrawingLine;
  line2: DrawingLine;
  color?: string;
}
```

The embedded lines are not independent top-level elements. Their ids are local
to the linefill; a host must not patch them separately, and they do not count
toward the top-level drawing-id uniqueness set. If a line is also a top-level
drawing, emit it separately with its own top-level id. Both embedded lines must
resolve to the linefill's pane; a cross-pane linefill is invalid.

### 9.6 Table

```ts
type TablePosition =
  | "top_left" | "top_center" | "top_right"
  | "middle_left" | "middle_center" | "middle_right"
  | "bottom_left" | "bottom_center" | "bottom_right";

interface TableCell {
  text?: string;
  textColor?: string;
  bgColor?: string;
  hAlign: "left" | "center" | "right";
  vAlign: "top" | "center" | "bottom";
  textSize: "auto" | "tiny" | "small" | "normal" | "large" | "huge" | number;
  fontFamily?: "default" | "monospace";
  bold?: boolean;
  italic?: boolean;
  tooltip?: string;
  /** Percent of pane width; absent = size to content. */
  width?: number;
  /** Percent of pane height; absent = size to content. */
  height?: number;
}

interface TableMerge {
  startCol: number;
  startRow: number;
  endCol: number;
  endRow: number;
}

interface DrawingTable extends DrawingBase {
  family: "table";
  position: TablePosition;
  columns: number;
  rows: number;
  bgColor?: string;
  frameColor?: string;
  frameWidth: number;
  borderColor?: string;
  borderWidth: number;
  /** Row-major: cells[row][col]; null = empty cell. */
  cells: Array<Array<TableCell | null>>;
  /** Explicit merge regions. An absorbed cell must not render. */
  merges: TableMerge[];
}
```

### 9.7 Drawing coordinate rules

- `xloc: "bar_time"` means `x` is epoch milliseconds. It is absolute and needs
  no offset.
- `xloc: "bar_index"` means `x` is a **run-local** bar index: `0` is the first
  bar of this run. The host resolves `chartIndex = barSpace.startIndex + x`.
  Negative values refer to bars before the run; positive values beyond
  `endIndex - startIndex` refer to future slots. Consumers use the resolved
  chart index only. Negative resolved indices are clipped by the renderer
  rather than rejected, so a suffix run can retain drawings anchored before its
  first evaluated bar.
- An engine that knows absolute chart indices may emit them only if it also
  emits a `barSpace.startIndex` of `0` and a full-chart run. Otherwise it emits
  run-local indices.
- A table has no `xloc`; it is pane-anchored.
- Missing required coordinates are a validation error. Optional style fields may
  be absent and use the documented renderer default.
- Drawings do not contribute to scale or alerts. They are not persisted as user
  drawings.

## 10. Main-chart bar colors

```ts
interface BarColorPoint {
  time: number;
  /** Body color shorthand. */
  color?: string;
  bodyColor?: string;
  wickColor?: string;
  borderColor?: string;
}

interface BarColorOutput {
  id: string;
  /** Always the price pane; this recolors the main chart's candles. */
  pane: "price";
  /** Layer order when several bar-color outputs overlap. */
  zOrder?: number;
  points: BarColorPoint[];
}
```

A `barcolor` call produces one `BarColorOutput`. It is not a series and does not
create a legend row or scale contribution. Multiple bar-color layers are applied
in declared `zOrder`, then array order. A candle series' own per-bar colors live
on its points and never recolor the main chart.

## 11. Trades

```ts
interface TradeOutput {
  id: string;
  /** Fill bar open time. */
  time: number;
  /** Exact fill price. */
  price: number;
  side: "buy" | "sell";
  kind: "entry" | "exit";
  label?: string;
  qty?: number;
  /** Shared by the fills of one round trip. */
  tradeId?: string;
}
```

Trades always paint on the **price pane**, whatever pane the study uses. They do
not create a series, legend row, scale contribution, or alert operand.

## 12. Profiles

```ts
interface ProfileBin {
  price: number;
  volume: number;
}

interface ProfileBase {
  id: string;
  pane: PaneIntent;
  side: "left" | "right";
  width: number;              // percentage of pane width
  bins: ProfileBin[];         // ascending price
  opacity?: number;
  visible?: boolean;
  zOrder?: number;
}

type ProfileOutput = ProfileBase &
  (
    | {
        pointOfControl: number;
        valueAreaHigh: number;
        valueAreaLow: number;
      }
    | {
        pointOfControl: null;
        valueAreaHigh: null;
        valueAreaLow: null;
      }
  );
```

Profiles are a distinct family. A profile is not a synthetic OHLC series and
does not use a scalar channel. Its bins contribute price extent to the pane's
scale. A study may return multiple profiles.

`pointOfControl`, `valueAreaHigh`, and `valueAreaLow` are all `null` for an
unscoped/empty profile, or all finite and equal to bin prices. A finite POC
must lie within `[valueAreaLow, valueAreaHigh]`. The validator checks those
invariants; the engine owns how POC is selected.

## 13. Run record

`StudyRun` is the **complete return of one execution**. The engine may hand the
host its scene and events separately through `onOutput` / `onAlert` /
`onWarning`; the host assembles them into the run record. Keeping events out of
`StudyOutput` preserves the scene as declarative data, while still making
alerts, warnings, strategy state, and the data trace part of the return
contract.

`StudyRun` is assembled by the host from the engine's output and handlers.

```ts
type RunCause =
  | "initial"
  | "backfill"
  | "append"
  | "tick"
  | "barClose"
  | "correction"
  | "inputs"
  | "props"
  | "viewport"
  | "market"
  | "replay"
  | "resume";

interface StudyRun {
  runId: string;
  instanceId: string;
  sequence: number;
  cause: RunCause;
  mode: "static" | "live";
  dataRevision: string;
  definitionVersion?: string;
  sourceHash?: string;

  output: StudyOutput;

  alerts: AlertEvent[];
  warnings: StudyWarning[];
  diagnostics: StudyDiagnostic[];
  logs?: StudyLogEntry[];

  strategy?: StrategyState;
  roundedTrades?: StrategyTrade[];

  dataTrace?: DataRequestRecord[];
  engine?: EngineRunInfo;

  startedAt: number;
  durationMs?: number;
}
```

### 13.1 Alerts

```ts
interface AlertEvent {
  /** Deterministic within the run. */
  id: string;
  declarationId?: string;
  title?: string;
  message: string;
  /** Bar open time. Required; never 0 as a fallback. */
  time: number;
  barIndex?: number;
  value?: number;
  /** Why this alert fired. Mirrors the run cause for replay suppression. */
  cause?: "live" | "replay";
  /** Series that triggered the event, when applicable. */
  seriesId?: string;
  freq?: string;
}
```

Alerts are events, not scene elements. They live on the run so the scene stays
declarative. An alert may reference a series id; it may not reference a drawing,
table, colorer, fill, background, profile, or trade.

### 13.2 Warnings and diagnostics

```ts
interface StudyWarning {
  code?: string;
  message: string;
  method?: string;
  time?: number;
  barIndex?: number;
}

interface StudyDiagnostic {
  scope:
    | "study" | "series" | "marker" | "overlay"
    | "drawing" | "trade" | "profile" | "data" | "worker";
  elementId?: string;
  severity: "info" | "warning" | "error";
  code: string;
  message: string;
}

interface StudyLogEntry {
  level: "info" | "warning" | "error";
  message: string;
  code?: string;
  time?: number;
  barIndex?: number;
}
```

Warnings are user-visible runtime notes. Diagnostics are structured validation,
resolution, or limit findings. Neither is a drawing.

### 13.3 Strategy state

```ts
interface StrategyState {
  /** Signed contracts; positive = long, negative = short, 0 = flat. */
  position: number;
  avgPrice: number;
  equity: number;
  openPnl: number;
  netPnl: number;
  grossProfit: number;
  grossLoss: number;
  wins: number;
  losses: number;
  even: number;
  maxDrawdown: number;
  maxRunup: number;
  initialCapital: number;
}

interface StrategyFill {
  id: string;
  time: number;
  price: number;
  comment?: string;
}

interface StrategyTrade {
  id: string;
  side: "long" | "short";
  qty: number;
  entry: StrategyFill;
  exit?: StrategyFill;
  open: boolean;
  pnl?: number;
  commission?: number;
  maxDrawdown?: number;
  maxRunup?: number;
}
```

`StudyRun.strategy` is the account state at the last computed bar.
`StudyOutput.trades` are the individual fills the renderer paints.
`StudyRun.roundedTrades` is the round-trip ledger a host tabulates or exports.
They are three different consumers of the same broker state.

### 13.4 Data trace

```ts
interface DataRequestRecord {
  id: string;
  kind: "series" | "lowerTimeframe" | "footprint";
  symbol?: string;
  timeframe?: string;
  session?: string;
  adjustments?: "raw" | "split" | "dividend";
  alignment?: string;
  computationTimeframe?: string;
  waitForClose?: boolean;
  range?: { from?: number; to?: number; limit?: number };
  fields?: string[];
  purpose?: string;
  mode: "prefetch" | "lazy";
  status: "ready" | "partial" | "error" | "pending";
  revision?: string;
  barCount?: number;
  error?: string;
}
```

The trace is diagnostic. It is not persisted and does not carry bars. It makes
engine-initiated requests representable and reproducible without turning the
return into a data cache. The request itself is answered by the gateway; the
trace records what the engine asked for, how it was resolved, and whether the
run saw `ready`, `partial`, `pending`, or `error` data.

### 13.5 Engine metadata

```ts
interface EngineRunInfo {
  language: string;
  engineVersion?: string;
  runtimeVersion?: string;
  computeMs?: number;
  peakMemoryBytes?: number;
}
```

This is the only engine-specific data on the return path. It never affects
drawing.

## 14. A complete example

```ts
const output: StudyOutput = {
  contractVersion: "atlas.study-output/1",
  instanceId: "ind_7",
  revision: { runId: "run_42", sequence: 42, dataRevision: "bars:8842" },
  meta: { title: "Trend Composite", overlay: false, precision: 2, format: "price" },
  barSpace: {
    startIndex: 0, endIndex: 399,
    startTime: 1_700_000_000_000, endTime: 1_702_000_000_000,
    intervalMs: 86_400_000, chartBarCount: 400, completeness: "complete",
  },

  series: [
    {
      family: "value", id: "ind_7:value:ema-20#0", key: "ema20", title: "EMA 20",
      pane: "price", scale: "auto", render: "line",
      points: [{ time: 1_700_000_000_000, value: 101.2 }, { time: 1_700_086_400_000, value: 101.8 }],
      style: { color: "#2962ff", width: 2, lineStyle: "solid" },
    },
    {
      family: "value", id: "ind_7:value:signal#0", key: "signal", title: "Signal",
      pane: "price", scale: "none", render: "circles", legend: true,
      points: [{ time: 1_700_086_400_000, value: 101.8, paint: true }],
      style: { color: "#089981", width: 1, lineStyle: "solid", pointSize: 4 },
    },
    {
      family: "candle", id: "ind_7:candle:spread#0", key: "spread", title: "Spread",
      pane: "study", scale: "auto", render: "candle",
      points: [{
        time: 1_700_086_400_000, open: 1.1, high: 1.4, low: 1.0, close: 1.3,
        color: "#089981",
      }],
      style: { up: "#089981", down: "#f23645" },
    },
    {
      family: "candle", id: "ind_7:candle:spread-hedge#0", key: "hedge", title: "Hedge",
      pane: "study", scale: "auto", render: "ohlcBar",
      points: [{
        time: 1_700_086_400_000, open: 1.0, high: 1.2, low: 0.9, close: 1.1,
      }],
      style: { up: "#2196f3", down: "#e040fb" },
    },
  ],

  markers: [{
    family: "marker", id: "ind_7:marker:cross#0", key: "cross", title: "Cross",
    pane: "price", scale: "none", style: { shape: "triangleUp", color: "#089981" },
    points: [{ time: 1_700_086_400_000, position: "belowBar", text: "B" }],
  }],

  overlays: [
    {
      family: "fill", id: "ind_7:fill:band#0", title: "Band", pane: "price",
      from: { kind: "series", seriesId: "ind_7:value:ema-20#0" },
      to: { kind: "price", price: 100 },
      points: [{ time: 1_700_086_400_000, color: "rgba(41,98,255,0.15)" }],
    },
    {
      family: "background", id: "ind_7:background:session#0", pane: "price",
      runs: [{ from: 1_700_000_000_000, to: 1_700_086_400_000, color: "rgba(8,153,129,0.08)" }],
    },
    {
      family: "priceLine", id: "ind_7:priceLine:level#0", title: "Level",
      pane: "price", price: 100, lineStyle: "dashed", axisLabel: true,
    },
  ],

  drawings: [
    {
      family: "line", id: "ind_7:line:trend#0", pane: "price", xloc: "bar_time",
      x1: 1_700_000_000_000, y1: 99, x2: 1_700_086_400_000, y2: 102,
      extend: "none", width: 1, style: "solid",
    },
    {
      family: "label", id: "ind_7:label:note#0", pane: "price", xloc: "bar_time",
      x: 1_700_086_400_000, y: 102, yloc: "price", text: "Breakout",
      style: "label_up", size: "small", textAlign: "center",
    },
    {
      family: "table", id: "ind_7:table:stats#0", pane: "study",
      position: "top_right", columns: 2, rows: 1,
      frameWidth: 1, borderWidth: 0,
      cells: [[
        { text: "RSI", hAlign: "left", vAlign: "center", textSize: "small" },
        { text: "62.4", hAlign: "right", vAlign: "center", textSize: "small" },
      ]],
      merges: [],
    },
  ],

  barColors: [{
    id: "ind_7:barColors:trend#0", pane: "price",
    points: [{ time: 1_700_086_400_000, bodyColor: "#089981" }],
  }],

  trades: [{
    id: "fill_1", time: 1_700_086_400_000, price: 101.8,
    side: "buy", kind: "entry", label: "Long", qty: 10, tradeId: "trade_1",
  }],

  profiles: [],
};
```

The example intentionally contains two value series, two candle series, a
marker, a fill, a background, a price line, a line, a label, a table, a bar
color, and a trade. Wrap it in a `StudyRun` with an alert event, a
`StrategyState`, and a round-trip ledger to see the complete return:

```ts
const run: StudyRun = {
  runId: "run_42", instanceId: "ind_7", sequence: 42,
  cause: "barClose", mode: "live", dataRevision: "bars:8842",
  output,
  alerts: [{
    id: "ind_7:alert:cross:1700086400000:0",
    declarationId: "cross",
    message: "EMA cross up",
    time: 1_700_086_400_000,
    value: 101.8,
    seriesId: "ind_7:value:ema-20#0",
  }],
  warnings: [],
  diagnostics: [],
  strategy: {
    position: 10, avgPrice: 101.8, equity: 10_018,
    openPnl: 0, netPnl: 18, grossProfit: 18, grossLoss: 0,
    wins: 1, losses: 0, even: 0, maxDrawdown: 0, maxRunup: 18,
    initialCapital: 10_000,
  },
  roundedTrades: [{
    id: "trade_1", side: "long", qty: 10, open: false,
    entry: { id: "Long", time: 1_700_086_400_000, price: 101.8 },
    exit: { id: "Close", time: 1_700_172_800_000, price: 103.6 },
    pnl: 18,
  }],
  startedAt: 1_700_172_800_000,
  durationMs: 12,
};
```

No consumer needs to know which engine produced it.

## 15. What is not in the return

This table covers the Vela reference model **and** the Atlas legacy model. The
Atlas-specific deletion map is in
[08 — Implementation plan](./08-implementation-plan.md#7-deletion-map).

| Legacy field | Disposition |
| --- | --- |
| `id` as instance id | Move to `instanceId`; `id` remains element identity. |
| `title` / `shorttitle` / `displayTitle` | Move to `meta`. |
| `overlay` / `paneHint` | Move to `meta.overlay`; per-element `pane` intent. |
| `native: { type, channel }` | Remove. Native is an adapter/instance kind; a bespoke renderer layer is not study output. |
| `legend` | `meta.legend` (host chrome) and per-element `legend`. |
| `paneAxis` | Move to `meta.paneAxis` as a presentation hint; it is not a scale object. |
| `paneId` / `ownScale` | Host placement. Never authored by the engine. |
| `anchorTime` | Replaced by `barSpace.startIndex` plus time-keyed points. |
| `series` (including markers) | Split into `series` and `markers`. |
| `fills` / `backgrounds` / `priceLines` | `overlays`. |
| `lines` / `boxes` / `labels` / `polylines` / `linefills` / `tables` | `drawings`. |
| `barColors` | `barColors` (main-chart recolor only). |
| `trades` | `trades`. |
| `inputs` / `inputValues` / `props` / `propValues` | Definition and instance, never the return. |
| Per-plot `open/high/low/close` | Removed; a candle series carries its own points. |
| `StudyResult.markers` | `markers`. |
| `StudyResult.profile` | `profiles[]`. |
| `StudyResult.levels` / `.bands` / `.drawings` | `overlays` / `drawings` families. |
| `StudyResult.plots` record with optional OHLC | `series[]`. |
| `StudyPlotResult.colors` / `.texts` / `.dashes` | Element/point fields, not a parallel array bag. |
| `StudyPlotResult.bodyColors` / `.wickColors` / `.borderColors` | Candle point style. |

No compatibility reader is provided for these fields. A persisted document that
contains them is rejected with a typed `schema-unsupported` error. See
[07 — Consumers](./07-consumers.md#10-persistence).

## 16. Invariants

1. Every output has one `instanceId`, one `revision`, and one `barSpace`.
2. Every series/marker/overlay/drawing id is unique across the whole output,
   except the embedded line ids inside one `DrawingLinefill`, which are local
   to that linefill.
3. Every value point has a unique, strictly ascending `time`.
4. Every candle point has finite OHLC and valid high/low ordering.
5. Every bar-aligned output is on the primary timeline.
6. Multiple value series and multiple candle series are always representable.
7. Markers are not drawings; drawings are not markers.
8. A fill anchor resolves to an existing series, price line, or constant.
9. A table's cells are row-major and its merges are explicit.
10. Background runs are ascending, non-overlapping, and half-open.
11. Trades always target the price pane.
12. A profile's bins are ascending and its POC/VAH/VAL are consistent.
13. The output contains no engine token, input schema, input value, pane object,
    scale object, or function.
14. `meta.overlay` is a default; each element's `pane` is explicit.
15. `display` flags are independent; hiding from the pane does not imply hiding
    from the legend or data window.
16. No consumer infers a family, data shape, or style from a value pattern.

## 17. Acceptance cases

- [ ] One study returns ten value plots; each has a distinct id, legend entry,
      style, and scale contribution.
- [ ] One study returns two candle series; both render independently and each
      contributes high/low to the scale.
- [ ] A marker on the same bar as a label renders as two different families and
      can be inspected separately.
- [ ] A fill between a value series and a constant price is valid; a fill
      between a study-pane series and a price-pane series is rejected.
- [ ] A background with a gap leaves the gap unpainted.
- [ ] A band paints without scale contribution by default; `scaleContribution: "price"` makes it contribute upper/lower.
- [ ] A table with a merged region does not paint the absorbed cell.
- [ ] A trade paints on the price pane even when the study is on a study pane.
- [ ] An alert event references a series id; an alert referencing a drawing is
      rejected.
- [ ] A candle point with `high < close` is omitted with a diagnostic, not
      repaired.
- [ ] A value point with `NaN` is rejected; a `null` value is a gap.
- [ ] A bar-index drawing resolves through `barSpace.startIndex`; a bar-time
      drawing is independent of the run window.
- [ ] Removing `inputs` and `inputValues` from the return changes no renderer
      output.

## 18. Open questions

| Question | Why it matters | Current position |
| --- | --- | --- |
| Should `key` be required on all elements? | Alerts/fills need a logical reference; ids are enough after a run. | Optional; required only when a declaration must resolve before the first run. |
| Should `bar_index` be removed entirely in favor of `bar_time`? | Index is a native Pine coordinate; time is more robust. | Keep both, with explicit resolution rules. |
| Should profiles be part of v1? | Volume/VPVR need them; they add renderer/validator work. | Model now, implement in a later phase. |
| Should bands be a distinct family or a fill with constant anchors? | Bands are a common authored output. | Keep a distinct `band` overlay; it validates upper/lower and can carry labels. |
| Should logs be in the output? | Logs are user-visible but not drawable. | Put logs in `StudyRun` sidecars, not the scene. |
