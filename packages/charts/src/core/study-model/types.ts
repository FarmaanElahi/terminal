/**
 * Engine-independent study output contract.
 *
 * This file is the implementation of the canonical model in
 * `docs/features/study-model/03-return-model.md`. It does not import the
 * scripting engine, chart, renderer, or data provider.
 */

export type Millis = number;

export interface StudyBar {
  /** Open time, epoch milliseconds. */
  time: Millis;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export type SeriesOutput = ValueSeriesOutput | CandleSeriesOutput;

export interface StudyOutput {
  contractVersion: "atlas.study-output/1";

  /** Host-owned instance identity. */
  instanceId: string;

  revision: OutputRevision;

  meta: StudyOutputMeta;
  barSpace: BarSpace;

  series: readonly SeriesOutput[];
  markers: readonly MarkerOutput[];
  overlays: readonly OverlayOutput[];
  drawings: readonly DrawingOutput[];
  barColors: readonly BarColorOutput[];
  trades: readonly TradeOutput[];
  profiles: readonly ProfileOutput[];
}

/**
 * The engine boundary value: a complete scene except for host-owned identity
 * and bar-window fields. The host stamps those fields to produce StudyOutput.
 */
export type StudyOutputDraft = Omit<
  StudyOutput,
  "instanceId" | "revision" | "barSpace"
> & {
  instanceId?: string;
  revision?: OutputRevision;
  barSpace: BarSpaceDraft;
};

export interface OutputRevision {
  runId: string;
  sequence: number;
  dataRevision: string;
}

export interface BarSpace {
  /** Chart index of the first bar this run evaluated. Host-stamped. */
  startIndex: number;
  /** Chart index of the last bar this run evaluated (inclusive). Host-stamped. */
  endIndex: number;
  /** Open time of the first evaluated bar. */
  startTime: number;
  /** Open time of the last evaluated bar. */
  endTime: number;
  /** Nominal bar interval for future/offset slots and bar-index validation. */
  intervalMs: number;
  /** Total bars known to the chart at this revision. Host-stamped. */
  chartBarCount: number;
  /** Allowed forward slots for offset/future drawings. Default 500. */
  maxFutureBars?: number;
  /** Whether the run saw complete history or a partial prefix. */
  completeness: "complete" | "partial";
}

export type BarSpaceDraft = Omit<
  BarSpace,
  "startIndex" | "endIndex" | "chartBarCount"
> & {
  startIndex?: number;
  endIndex?: number;
  chartBarCount?: number;
};

export interface StudyOutputMeta {
  title: string;
  shortTitle?: string;
  displayTitle?: string;

  /** Declaration default: render on the price pane. */
  overlay: boolean;

  precision?: number;
  format?: string;
  legend?: boolean;

  paneAxis?: "none" | { bands: ReadonlyArray<{ frac: number; label: string }> };
}

export type PaneIntent = "study" | "price";

export type DisplaySurface = "pane" | "priceScale" | "legend" | "dataWindow";

export interface DisplaySurfaces {
  pane?: boolean;
  priceScale?: boolean;
  legend?: boolean;
  dataWindow?: boolean;
}

export type ScaleContribution = "auto" | "none" | "price";

export interface OutputElementBase {
  /** Stable, content-addressed, unique across the whole output. */
  id: string;
  /** Engine's logical output key. Optional. */
  key?: string;
  /** Human-readable, presentation only. Required, non-empty. */
  title: string;
  displayTitle?: string;
  /** Intent. The host resolves the actual pane. */
  pane: PaneIntent;
  display?: DisplaySurfaces;
  zOrder?: number;
  legend?: boolean;
  legendLabel?: string;
  format?: string;
  precision?: number;
  unit?: string;
  scale: ScaleContribution;
}

export type ValueSeriesRender =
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

export interface ValuePoint {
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

export interface ValueSeriesStyle {
  color: string;
  width: number;
  lineStyle: "solid" | "dashed" | "dotted";
  opacity?: number;
  fillColor?: string;
  fillOpacity?: number;
  pointSize?: number;
  pointShape?: "circle" | "cross" | "diamond";
  slotWidth?: boolean;
  slotGap?: number;
  colorByDirection?: boolean;
}

export interface ValueSeriesOutput extends OutputElementBase {
  family: "value";
  render: ValueSeriesRender;
  points: readonly ValuePoint[];
  style: ValueSeriesStyle;
  /** Baseline for histogram/area/columns; absent = 0 for those renders. */
  baseline?: number;
}

export interface CandlePoint {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  color?: string;
  wickColor?: string;
  borderColor?: string;
}

export interface CandleStyle {
  up: string;
  down: string;
  wickUp?: string;
  wickDown?: string;
  borderUp?: string;
  borderDown?: string;
}

export interface CandleSeriesOutput extends OutputElementBase {
  family: "candle";
  render: "candle" | "ohlcBar";
  points: readonly CandlePoint[];
  style: CandleStyle;
}

export type MarkerPosition =
  | "aboveBar"
  | "belowBar"
  | "inBar"
  | "absolute"
  | "top"
  | "bottom";

export type MarkerShape =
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

export interface MarkerPoint {
  time: number;
  position: MarkerPosition;
  /** Required when position is "absolute"; the price anchor. */
  price?: number;
  shape?: MarkerShape;
  color?: string;
  text?: string;
  size?: "tiny" | "small" | "normal" | "large" | "huge";
  pixelHeight?: number;
  /** false = no glyph at this point. */
  paint?: boolean;
}

export interface MarkerStyle {
  shape: MarkerShape;
  color: string;
  size?: "tiny" | "small" | "normal" | "large" | "huge";
  textColor?: string;
  backgroundColor?: string;
}

export interface MarkerOutput extends OutputElementBase {
  family: "marker";
  points: readonly MarkerPoint[];
  style: MarkerStyle;
}

export interface OverlayBase {
  id: string;
  key?: string;
  title?: string;
  pane: PaneIntent;
  zOrder?: number;
}

export type OverlayOutput =
  | FillOutput
  | BackgroundOutput
  | PriceLineOutput
  | BandOutput;

export type FillAnchor =
  | { kind: "series"; seriesId: string }
  | { kind: "priceLine"; priceLineId: string }
  | { kind: "price"; price: number };

export interface FillPointStyle {
  time: number;
  color?: string;
  topValue?: number;
  bottomValue?: number;
  topColor?: string;
  bottomColor?: string;
  /** false = no fill at this bar. */
  paint?: boolean;
}

export interface FillOutput extends OverlayBase {
  family: "fill";
  from: FillAnchor;
  to: FillAnchor;
  color?: string;
  opacity?: number;
  /** Per-bar colors or gradients, keyed by time. */
  points?: readonly FillPointStyle[];
}

export interface BackgroundRun {
  /** Inclusive start, epoch ms. */
  from: number;
  /** Exclusive end, epoch ms. */
  to: number;
  color: string;
}

export interface BackgroundOutput extends OverlayBase {
  family: "background";
  /** Non-overlapping, ascending runs. */
  runs: readonly BackgroundRun[];
}

export interface PriceLineOutput extends OverlayBase {
  family: "priceLine";
  price: number;
  color?: string;
  lineStyle?: "solid" | "dashed" | "dotted";
  width?: number;
  /** Draw a value chip on the price axis. */
  axisLabel?: boolean;
}

export interface BandOutput extends OverlayBase {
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

export type DrawingXLoc = "bar_index" | "bar_time";

export interface DrawingBase {
  id: string;
  key?: string;
  pane: PaneIntent;
  zOrder?: number;
  /** Required when the drawing has x coordinates. */
  xloc?: DrawingXLoc;
}

export type DrawingOutput =
  | DrawingLine
  | DrawingBox
  | DrawingLabel
  | DrawingPolyline
  | DrawingLinefill
  | DrawingTable;

export interface DrawingLine extends DrawingBase {
  family: "line";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  extend: "none" | "left" | "right" | "both";
  color?: string;
  /** Exists as a linefill anchor but is not stroked. */
  invisible?: boolean;
  width: number;
  style: "solid" | "dashed" | "dotted";
  arrowLeft?: boolean;
  arrowRight?: boolean;
}

export interface DrawingBox extends DrawingBase {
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

export type LabelStyle =
  | "label_up"
  | "label_down"
  | "label_left"
  | "label_right"
  | "label_center"
  | "label_lower_left"
  | "label_lower_right"
  | "label_upper_left"
  | "label_upper_right"
  | "circle"
  | "square"
  | "diamond"
  | "flag"
  | "arrowup"
  | "arrowdown"
  | "triangleup"
  | "triangledown"
  | "cross"
  | "xcross"
  | "text_outline"
  | "none";

export type LabelYLoc = "price" | "abovebar" | "belowbar" | "top" | "bottom";

export interface DrawingLabel extends DrawingBase {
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
  noFill?: boolean;
}

export interface PolylinePoint {
  xloc: DrawingXLoc;
  x: number;
  price: number;
}

export interface DrawingPolyline extends DrawingBase {
  family: "polyline";
  points: readonly PolylinePoint[];
  curved: boolean;
  closed: boolean;
  lineColor?: string;
  fillColor?: string;
  lineWidth: number;
  lineStyle: "solid" | "dashed" | "dotted";
  arrowLeft?: boolean;
  arrowRight?: boolean;
}

export interface DrawingLinefill extends DrawingBase {
  family: "linefill";
  /** Self-contained line snapshots; no cross-element mutation. */
  line1: DrawingLine;
  line2: DrawingLine;
  color?: string;
}

export type TablePosition =
  | "top_left"
  | "top_center"
  | "top_right"
  | "middle_left"
  | "middle_center"
  | "middle_right"
  | "bottom_left"
  | "bottom_center"
  | "bottom_right";

export interface TableCell {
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
  width?: number;
  height?: number;
}

export interface TableMerge {
  startCol: number;
  startRow: number;
  endCol: number;
  endRow: number;
}

export interface DrawingTable extends DrawingBase {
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
  cells: ReadonlyArray<ReadonlyArray<TableCell | null>>;
  /** Explicit merge regions. An absorbed cell must not render. */
  merges: readonly TableMerge[];
}

export interface BarColorPoint {
  time: number;
  color?: string;
  bodyColor?: string;
  wickColor?: string;
  borderColor?: string;
}

export interface BarColorOutput {
  id: string;
  /** Always the price pane; recolors the main chart's candles. */
  pane: "price";
  zOrder?: number;
  points: readonly BarColorPoint[];
}

export interface TradeOutput {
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

export interface ProfileBin {
  price: number;
  volume: number;
}

interface ProfileBase {
  id: string;
  pane: PaneIntent;
  side: "left" | "right";
  width: number;
  bins: readonly ProfileBin[];
  opacity?: number;
  visible?: boolean;
  zOrder?: number;
}

export type ProfileOutput = ProfileBase &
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

export type RunCause =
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

export interface StudyRun {
  runId: string;
  instanceId: string;
  sequence: number;
  cause: RunCause;
  mode: "static" | "live";
  dataRevision: string;
  definitionVersion?: string;
  sourceHash?: string;

  output: StudyOutput;

  alerts: readonly AlertEvent[];
  warnings: readonly StudyWarning[];
  diagnostics: readonly StudyDiagnostic[];
  logs?: readonly StudyLogEntry[];

  strategy?: StrategyState;
  roundedTrades?: readonly StrategyTrade[];

  dataTrace?: readonly DataRequestRecord[];
  engine?: EngineRunInfo;

  startedAt: number;
  durationMs?: number;
}

export interface AlertEvent {
  id: string;
  declarationId?: string;
  title?: string;
  message: string;
  time: number;
  barIndex?: number;
  value?: number;
  cause?: "live" | "replay";
  seriesId?: string;
  freq?: string;
}

export interface StudyWarning {
  code?: string;
  message: string;
  method?: string;
  time?: number;
  barIndex?: number;
}

export interface StudyDiagnostic {
  scope:
    | "study"
    | "series"
    | "marker"
    | "overlay"
    | "drawing"
    | "trade"
    | "profile"
    | "data"
    | "worker";
  elementId?: string;
  severity: "info" | "warning" | "error";
  code: string;
  message: string;
}

export interface StudyLogEntry {
  level: "info" | "warning" | "error";
  message: string;
  code?: string;
  time?: number;
  barIndex?: number;
}

export interface StrategyState {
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

export interface StrategyFill {
  id: string;
  time: number;
  price: number;
  comment?: string;
}

export interface StrategyTrade {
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

export interface DataRequestRecord {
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
  fields?: readonly string[];
  purpose?: string;
  mode: "prefetch" | "lazy";
  status: "ready" | "partial" | "error" | "pending";
  revision?: string;
  barCount?: number;
  error?: string;
}

export interface EngineRunInfo {
  language: string;
  engineVersion?: string;
  runtimeVersion?: string;
  computeMs?: number;
  peakMemoryBytes?: number;
}

export interface StudyLimits {
  maxValueSeries?: number;
  maxCandleSeries?: number;
  maxMarkerOutputs?: number;
  maxMarkerPoints?: number;
  maxFills?: number;
  maxBands?: number;
  maxBackgroundRuns?: number;
  maxPriceLines?: number;
  maxDrawings?: number;
  maxLines?: number;
  maxBoxes?: number;
  maxLabels?: number;
  maxLinefills?: number;
  maxPolylines?: number;
  maxTables?: number;
  maxTableCells?: number;
  maxTrades?: number;
  maxProfiles?: number;
  maxAlertsPerRun?: number;
  maxDataRequestsPerRun?: number;
  maxOutputBytes?: number;
  maxComputeMs?: number;
}
