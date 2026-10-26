/** Shared, DOM-free data and geometry contracts for the Atlas chart engine. */

export type UnixMs = number;
export type TimeframeUnit = "s" | "m" | "h" | "D" | "W" | "M";
/** Arbitrary time interval ID, e.g. 7m, 45m, 3h, 2D, 2W, 6M or 90s. */
export type TimeframeIntervalId = `${number}${TimeframeUnit}`;
/** Kept as an alias for callers that used the previous built-in string type. */
export type TimeframeString = TimeframeIntervalId;
export type TimeframeKind = "tick" | "volume" | "range";
export interface TimeframeDefinition {
  type: TimeframeKind;
  /** Bar size: trade count, volume threshold or price range. */
  value: number;
}
/** Canonical string form, including custom definitions such as `tick:100`. */
export type TimeframeId = TimeframeIntervalId | `${TimeframeKind}:${number}`;
/** Built-in IDs, canonical custom IDs, or object definitions. */
export type Timeframe = TimeframeId | TimeframeDefinition;
export type PriceScaleMode = "linear" | "log" | "percent";
export type ChartTool =
  | "cursor"
  | "trendline"
  | "ray"
  | "hline"
  | "vline"
  | "cross"
  | "channel"
  | "rect"
  | "ellipse"
  | "triangle"
  | "arc"
  | "polyline"
  | "arrow"
  | "text"
  | "callout";
export type DrawingType = Exclude<ChartTool, "cursor">;
export type ChartType =
  | "candle"
  | "candle-volume"
  | "hollow"
  | "ohlc"
  | "hlc"
  | "classic-hlc"
  | "high-low"
  | "line"
  | "line-markers"
  | "step"
  | "area"
  | "hlc-area"
  | "columns"
  | "baseline"
  | "drawdown"
  | "renko"
  | "heikin-ashi"
  | "line-break"
  | "kagi"
  | "point-figure";

export interface Bar {
  /** Bar open time, UTC epoch milliseconds. */
  t: UnixMs;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export interface SymbolInfo {
  symbol: string;
  name: string;
  exchange: string;
  /** Compact exchange label for chrome when the full venue name is long. */
  exchangeShort?: string;
  currency: string;
  type: "equity" | "etf";
  /** Exchange timezone used for session-aware resampling and labels. */
  timezone?: string;
  /** Session used for intraday buckets and session-aware studies. */
  session?: SessionInfo;
}

export interface SessionInfo {
  timezone: string;
  open: string;
  close: string;
  weekdays: number[];
}

export interface DrawingAnchor {
  t: UnixMs;
  price: number;
  /** Pane identity for future multi-pane drawings; omitted in the single-pane slice. */
  paneId?: string;
}

export interface DataPoint extends DrawingAnchor {
  index: number;
}

export type DrawingDash = "solid" | "dashed" | "dotted";
export type DrawingTextAlign = "left" | "center" | "right";
export type DrawingEndpoint = "none" | "arrow" | "circle" | "square";
export type DrawingOwner = "user" | "indicator" | "study";

export interface DrawingStyle {
  color: string | null;
  width: number;
  dash: DrawingDash;
  fillColor: string | null;
  fillOpacity: number;
  textColor: string | null;
  textSize: number;
  arrowSize: number;
  bold: boolean;
  italic: boolean;
  textAlign: DrawingTextAlign;
  textBackground: string | null;
  extendLeft: boolean;
  extendRight: boolean;
  endpointStart: DrawingEndpoint;
  endpointEnd: DrawingEndpoint;
  showMiddlePoint: boolean;
  showPriceLabels: boolean;
  showPriceRange: boolean;
  showPercentChange: boolean;
}

export interface Drawing {
  id: string;
  type: DrawingType;
  points: DrawingAnchor[];
  color: string | null;
  width: number;
  /** Optional style overrides; legacy color/width remain the fallback. */
  style?: Partial<DrawingStyle>;
  /** Optional label for the text/callout tools. */
  text?: string;
  locked?: boolean;
  hidden?: boolean;
  /** Timeframes this drawing is painted on; omitted means every timeframe. */
  timeframes?: Timeframe[];
  /** Optional pane ownership for multi-pane drawings. */
  paneId?: string;
  /** Numeric paint/hit-test order; lower values are behind higher values. */
  zOrder?: number;
  /** Optional grouping for multi-select/group transforms. */
  groupId?: string;
  /** Optional parent group for nested groups. */
  parentGroupId?: string;
  /** Ownership for user, indicator, or study drawings. */
  owner?: DrawingOwner;
  /** Polyline closure/fill state. */
  filled?: boolean;
}

export interface ScreenPoint {
  x: number;
  y: number;
}

export interface ChartPoint {
  x: number;
  y: number;
}

export interface HoverState extends ChartPoint {
  index: number;
}

export interface PendingDrawing {
  type: DrawingType;
  points: DataPoint[];
}

export interface PendingPreview {
  type: DrawingType;
  /** Committed anchors plus the live pointer anchor, in data space. */
  anchors: DrawingAnchor[];
}

export interface DrawingHandleHover {
  drawingId: string;
  index: number;
}

export interface VisibleRange {
  from: number;
  to: number;
}

export interface PaneRect {
  top: number;
  bottom: number;
  height: number;
}

export interface StudyPaneRect extends PaneRect {
  id: string;
  title: string;
}

export type PaneScaleSide = "left" | "right";
export type PaneScaleMode = "price" | "percent" | "bounded" | "volume";

export interface PaneScaleRect extends PaneRect {
  id: string;
  side: PaneScaleSide;
  /** Legacy presentation mode used by the renderer until it reads domain/format. */
  mode: PaneScaleMode;
  log: boolean;
  min: number | null;
  max: number | null;
  domain: "price" | "ratio" | "volume" | "bounded" | "flag";
  format: "price" | "percent" | "volume" | "number";
  axisVisible: boolean;
  axisX: number;
  axisWidth: number;
}

export interface PaneLayoutRect extends PaneRect {
  id: string;
  main: boolean;
  collapsed: boolean;
  visible: boolean;
  studyIds: string[];
  scales: PaneScaleRect[];
  plotLeft: number;
  plotRight: number;
}

export interface ChartLayout {
  width: number;
  height: number;
  top: number;
  plotLeft: number;
  plotRight: number;
  plotWidth: number;
  plotBottom: number;
  priceAxisW: number;
  leftAxisW?: number;
  rightAxisW?: number;
  timeAxisH: number;
  main: PaneRect;
  studyPanes: StudyPaneRect[];
  panes?: PaneLayoutRect[];
  /** Height of the indicator volume band inside the main pane. */
  volumeHeight: number;
  scrollExtent?: number;
  paneScrollTop?: number;
}

export interface Series {
  [index: number]: number | null;
  length: number;
}

export interface BollingerBands {
  middle: (number | null)[];
  upper: (number | null)[];
  lower: (number | null)[];
  deviation: (number | null)[];
}

export interface PriceScaleTick {
  value: number;
  price: number;
  y: number;
  label: string;
}

export interface TimeTick {
  index: number;
  x: number;
  /** Timestamp for this tick, including projected past/future margins. */
  time?: UnixMs;
  /** Calendar-aware label chosen with the grid interval. */
  label?: string;
  /** Granularity used to produce the label. */
  granularity?: TimeTickGranularity;
}

export type TimeTickGranularity = "time" | "time-seconds" | "date" | "date-year" | "month" | "year";

export interface DrawingBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface Command {
  do: () => void;
  undo: () => void;
}

export interface ChartTheme {
  bg: string;
  axis: string;
  grid: string;
  separator: string;
  text: string;
  muted: string;
  faint: string;
  up: string;
  down: string;
  upSoft: string;
  downSoft: string;
  accent: string;
  accentSoft: string;
  accentText: string;
  series: string;
  seriesSoft: string;
  crosshair: string;
  crosshairBg: string;
  sma20: string;
  sma50: string;
  bbLine: string;
  bbFill: string;
  rsi: string;
  rsiFill: string;
  selection: string;
  drawing: string;
  drawingAlt: string;
  chip: string;
  chipText: string;
  candleUp?: string;
  candleDown?: string;
  wickUp?: string;
  wickDown?: string;
  volumeUp?: string;
  volumeDown?: string;
  volumeOpacity?: number;
  lastPriceVisible?: boolean;
  lastPriceColor?: string;
  watermarkVisible?: boolean;
  gridVisible?: boolean;
  gridStyle?: "solid" | "dashed" | "dotted";
  crosshairStyle?: "solid" | "dashed" | "dotted";
  /** Resolved symbol/bar colors; `candleUp`/`candleDown` remain the legacy aliases. */
  symbolUp?: string;
  symbolDown?: string;
  borderUp?: string;
  borderDown?: string;
  candleBodyVisible?: boolean;
  candleBorderVisible?: boolean;
  candleWickVisible?: boolean;
  candleBorderWidth?: number;
  candleHollowUp?: boolean;
  candleHollowDown?: boolean;
  priceLineVisible?: boolean;
  lastPriceLabelVisible?: boolean;
  lineColor?: string;
  seriesLineWidth?: number;
  seriesLineStyle?: "solid" | "dashed" | "dotted";
  seriesFillVisible?: boolean;
  seriesFillOpacity?: number;
  barWidth?: "thin" | "normal" | "thick";
  barOpacity?: number;
  barBorderVisible?: boolean;
  barBorderWidth?: number;
  crosshairVisible?: boolean;
  crosshairLabelBackground?: string;
  gridHorizontalVisible?: boolean;
  gridVerticalVisible?: boolean;
  watermarkColor?: string;
  watermarkOpacity?: number;
  alertLinesVisible?: boolean;
  alertLabelsVisible?: boolean;
  alertLineColor?: string;
  alertLineStyle?: "solid" | "dashed" | "dotted";
}
