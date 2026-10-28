import type { MessageLike } from "../indicator/i18n/types.js";

export type DrawingCategory =
  | "lines"
  | "channels"
  | "cycles"
  | "brushes"
  | "arrows"
  | "shapes"
  | "annotations";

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
  | "cyclic-lines"
  | "time-cycle"
  | "sine-line"
  | "brush"
  | "highlighter"
  | "arrow"
  | "arrow-mark-up"
  | "arrow-mark-down"
  | "rectangle"
  | "rotated-rectangle"
  | "path"
  | "circle"
  | "ellipse"
  | "triangle"
  | "arc"
  | "curve"
  | "double-curve"
  | "text"
  | "note"
  | "price-note"
  | "pin"
  | "callout"
  | "comment"
  | "price-level"
  | "signpost"
  | "flag-mark";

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

export interface Drawing {
  id: string;
  type: DrawingType;
  paneId: string;
  anchors: DrawingAnchor[];
  style: DrawingStyle;
  text?: string;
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
