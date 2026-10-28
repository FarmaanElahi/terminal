import type { MessageLike } from "../indicator/i18n/types.js";

export type DrawingCategory = "lines" | "channels" | "cycles";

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
  | "sine-line";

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
}

export interface DrawingToolDefinition {
  type: DrawingType;
  category: DrawingCategory;
  label: MessageLike;
  anchors: number;
  variable?: boolean;
  requiresText?: boolean;
}

export interface DrawingToolGroup {
  category: DrawingCategory;
  label: MessageLike;
  tools: readonly DrawingToolDefinition[];
}
