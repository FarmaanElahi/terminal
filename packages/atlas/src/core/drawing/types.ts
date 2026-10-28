import type { MessageLike } from "../indicator/i18n/types.js";

export type DrawingCategory =
  | "lines"
  | "channels"
  | "brushes"
  | "arrows"
  | "shapes"
  | "annotations"
  | "measurements"
  | "forecasts";

/**
 * Core drawing set. The registry is intentionally open-ended: adding a type
 * should not require changing NativeRenderer.
 */
export type DrawingType =
  | "trendline"
  | "ray"
  | "info-line"
  | "extended-line"
  | "trend-angle"
  | "horizontal-line"
  | "horizontal-ray"
  | "vertical-line"
  | "crossline"
  | "parallel-channel"
  | "regression-channel"
  | "flat-top-bottom"
  | "disjoint-channel"
  | "brush"
  | "highlighter"
  | "arrow"
  | "arrow-mark-up"
  | "arrow-mark-down"
  | "rectangle"
  | "rotated-rectangle"
  | "path"
  | "polyline"
  | "circle"
  | "ellipse"
  | "triangle"
  | "arc"
  | "curve"
  | "text"
  | "note"
  | "price-note"
  | "callout"
  | "comment"
  | "price-level"
  | "signpost"
  | "flag-mark"
  | "iconstamp"
  | "date-price-range"
  | "fib-extension"
  | "fib-extension-trend"
  | "fib-retracement";

export type DrawingLineStyle = "solid" | "dashed" | "dotted";

export interface DrawingAnchor {
  /** Bar time, epoch milliseconds. */
  time: number;
  price: number;
}

export interface DrawingStyle {
  color: string;
  width: number;
  lineStyle: DrawingLineStyle;
  fillColor?: string;
  fillOpacity?: number;
  textColor?: string;
  textSize?: number;
  extendLeft?: boolean;
  extendRight?: boolean;
}

export interface FibLevel {
  ratio: number;
  color: string;
  enabled: boolean;
  label?: string;
}

export interface DrawingProps {
  levels?: FibLevel[];
  reverse?: boolean;
  background?: boolean;
  showPrice?: boolean;
  showDate?: boolean;
  showRatios?: boolean;
  showPrices?: boolean;
  labelSide?: "left" | "right";
}

export interface Drawing {
  id: string;
  type: DrawingType;
  paneId: string;
  anchors: DrawingAnchor[];
  style: DrawingStyle;
  text?: string;
  glyph?: string;
  size?: "small" | "normal" | "large" | "huge";
  props?: DrawingProps;
  visible: boolean;
  locked: boolean;
  zOrder: number;
}

export interface DrawingScene {
  drawings: readonly Drawing[];
  preview: Drawing | null;
  selectedId: string | null;
  hoveredId: string | null;
  activeTool: DrawingType | "cursor";
  editingTextId: string | null;
}

export interface DrawingDocument {
  version: 1;
  drawings: Drawing[];
}

export interface DrawingToolDefinition {
  type: DrawingType;
  category: DrawingCategory;
  label: MessageLike;
  anchors: number;
  variable?: boolean;
  /** Keep collecting anchors until an explicit finish (double-click). */
  continuous?: boolean;
  requiresText?: boolean;
  /** Use the inline chart editor; otherwise text is edited in settings. */
  inlineText?: boolean;
  /** Optional props seeded for a new instance. */
  defaultProps?: DrawingProps;
  /** Which anchors expose resize handles. `first` pins the target/anchor 0. */
  handleMode?: "all" | "first";
  /** Body drag behavior for pinned annotations. `last` keeps anchor 0 fixed. */
  bodyMove?: "all" | "last";
  /** Whether anchor handles may resize the drawing. Omitted means yes when it has 2+ anchors. */
  resizable?: boolean;
  /** Tool-owned stroke presentation, consumed by renderers instead of type checks. */
  lineCap?: "butt" | "round" | "square";
  lineJoin?: "bevel" | "round" | "miter";
  /** Extra global alpha applied while painting (e.g. highlighter). */
  alpha?: number;
}

export interface DrawingToolGroup {
  category: DrawingCategory;
  label: MessageLike;
  tools: readonly DrawingToolDefinition[];
}
