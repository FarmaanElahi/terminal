/** Shared, DOM-free value types for the Atlas engine and its ports. */

export interface Bar {
  /** Bar open time, UTC milliseconds. */
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export type TimeframeUnit = "s" | "m" | "h" | "D" | "W" | "M";

export type Timeframe = `${number}${TimeframeUnit}`;

export type AtlasTheme = "dark" | "light";

export interface SessionInfo {
  timezone: string;
  open: string;
  close: string;
  weekdays: readonly number[];
}

export interface VisibleRange {
  from: number;
  to: number;
}

export interface RendererSize {
  width: number;
  height: number;
  dpr: number;
}

/** A renderable user drawing. */
export type DrawingRecord = import("./drawing/types.js").Drawing;

/** A pane in the current single-pane slice. */
export interface PaneState {
  id: string;
  collapsed: boolean;
  maximized: boolean;
}

export interface ReplayState {
  active: boolean;
  index: number;
}
