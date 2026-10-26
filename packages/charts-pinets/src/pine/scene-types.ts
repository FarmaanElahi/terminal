import type {
  CandlePoint,
  StudyBand,
  StudyFillSchema,
  StudyLabelStyle,
  StudyLevel,
  StudyMarkerLocation,
  StudyMarkerShape,
  StudyProfile,
} from "@terminal/charts/core";

/** Pine compiler series output. Value arrays stay bar-aligned; candles are points. */
export interface PineSceneSeries {
  values: (number | null)[];
  colors?: (string | null)[];
  dashes?: (readonly number[] | null)[];
  texts?: (string | null)[];
  candles?: (CandlePoint | null)[];
}

/** Internal Pine scene IR consumed by the neutral output builder. */
export interface PineSceneResult {
  plots: Record<string, PineSceneSeries>;
  fills?: StudyFillSchema[];
  markers?: StudyMarker[];
  levels?: StudyLevel[];
  bands?: StudyBand[];
  profile?: StudyProfile;
  drawings?: StudyDrawing[];
}

/** Pine `yloc.*` anchor semantics for label and marker text. */
export type StudyLabelYLoc = "price" | "abovebar" | "belowbar" | "auto";

export interface StudyMarker {
  index: number;
  price?: number;
  label?: string;
  color?: string;
  shape?: StudyMarkerShape;
  location?: StudyMarkerLocation;
  size?: number;
}

/** Common identity for Pine-issued drawing events (scene transient). */
export interface StudyDrawingBase {
  id?: string;
  zOrder?: number;
  paneId?: string;
  overlay?: boolean;
  owner?: "indicator";
}

export interface StudyLineDrawing extends StudyDrawingBase {
  kind: "line";
  index1: number;
  value1: number;
  index2: number;
  value2: number;
  color?: string;
  width?: number;
  dash?: readonly number[];
  extend?: "none" | "left" | "right" | "both";
  arrow?: "left" | "right" | "both";
}

export interface StudyLabelDrawing extends StudyDrawingBase {
  kind: "label";
  index: number;
  value: number;
  text: string;
  color?: string;
  textColor?: string;
  size?: number;
  style?: StudyLabelStyle;
  yloc?: StudyLabelYLoc;
  offsetX?: number;
  offsetY?: number;
  textAlign?: "left" | "center" | "right";
  lineHeightFactor?: number;
  bold?: boolean;
  fontWeight?: number;
  italic?: boolean;
  fontType?: "default" | "monospace";
  tooltip?: string;
  backgroundColor?: string;
}

export interface StudyPolylineDrawing extends StudyDrawingBase {
  kind: "polyline";
  points: readonly { index: number; value: number }[];
  color?: string;
  fillColor?: string;
  fillOpacity?: number;
  width?: number;
  dash?: readonly number[];
  closed?: boolean;
  curved?: boolean;
  arrow?: "left" | "right" | "both";
}

export interface StudyLineFillDrawing extends StudyDrawingBase {
  kind: "linefill";
  line1: StudyLineDrawing;
  line2: StudyLineDrawing;
  fillColor?: string;
  opacity?: number;
}

export interface StudyBoxDrawing extends StudyDrawingBase {
  kind: "box";
  left: number;
  top: number;
  right: number;
  bottom: number;
  fillColor?: string;
  borderColor?: string;
  borderWidth?: number;
  borderStyle?: "solid" | "dashed" | "dotted";
  text?: string;
  textColor?: string;
  textSize?: number;
  textAlign?: "left" | "center" | "right";
  textVerticalAlign?: "top" | "middle" | "bottom";
  textFontType?: "default" | "monospace";
  textBold?: boolean;
  textItalic?: boolean;
  wordWrap?: boolean;
  extend?: "none" | "left" | "right" | "both";
}

export type StudyTablePosition =
  | "top_left"
  | "top_center"
  | "top_right"
  | "middle_left"
  | "middle_center"
  | "middle_right"
  | "bottom_left"
  | "bottom_center"
  | "bottom_right";

export interface StudyTableCellStyle {
  textColor?: string;
  backgroundColor?: string;
  leftBorderColor?: string;
  leftBorderWidth?: number;
  bottomBorderColor?: string;
  bottomBorderWidth?: number;
  textAlign?: "left" | "center" | "right";
  verticalAlign?: "top" | "middle" | "bottom";
  widthInPercent?: number;
  heightInPercent?: number;
  merged?: boolean;
  colSpan?: number;
  rowSpan?: number;
  fontSize?: number;
  fontType?: "default" | "monospace";
  bold?: boolean;
  italic?: boolean;
  tooltip?: string;
}

export interface StudyTableCell extends StudyTableCellStyle {
  column: number;
  row: number;
  text: string;
}

export interface StudyTableDrawing extends StudyDrawingBase {
  kind: "table";
  id: string;
  position: StudyTablePosition;
  columns: number;
  rows: number;
  cells: readonly StudyTableCell[];
  borderColor?: string;
  borderWidth?: number;
  frameColor?: string;
  frameWidth?: number;
  textSize?: number;
  textColor?: string;
  backgroundColor?: string;
  crosshairReactive?: boolean;
}

export type StudyDrawing =
  | StudyLineDrawing
  | StudyLabelDrawing
  | StudyBoxDrawing
  | StudyTableDrawing
  | StudyPolylineDrawing
  | StudyLineFillDrawing;
