/** Shared, DOM-free data and geometry contracts for the Atlas chart engine. */

export type UnixMs = number;
export type Timeframe = "1D" | "1W" | "1M";
export type PriceScaleMode = "linear" | "log" | "percent";
export type ChartTool = "cursor" | "trendline" | "hline" | "rect";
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

export interface DrawingAnchor {
  t: UnixMs;
  price: number;
}

export interface DataPoint extends DrawingAnchor {
  index: number;
}

export interface Drawing {
  id: string;
  type: DrawingType;
  points: DrawingAnchor[];
  color: string | null;
  width: number;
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
  point: DataPoint;
}

export interface PendingPreview {
  type: DrawingType;
  preview: [ScreenPoint, ScreenPoint];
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

export interface ChartLayout {
  width: number;
  height: number;
  top: number;
  plotLeft: number;
  plotRight: number;
  plotWidth: number;
  plotBottom: number;
  priceAxisW: number;
  timeAxisH: number;
  main: PaneRect;
  rsi: PaneRect | null;
  volumeHeight: number;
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

export interface StudiesData {
  sma20: (number | null)[];
  sma50: (number | null)[];
  bb: BollingerBands;
  rsi: (number | null)[];
}

export interface StudiesFlags {
  sma20: boolean;
  sma50: boolean;
  bb: boolean;
  rsi: boolean;
  volume: boolean;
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
}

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
  pane: string;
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
  rsiBand?: string;
}
