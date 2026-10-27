/**
 * Renderer port. Everything the current canvas renderer does crosses this
 * boundary: surface and layers, frame/invalidation, layout, axes, series,
 * studies, drawings, alerts, crosshair, hit-testing, labels, Math
 * stays where it is; the renderer only consumes the engine's state and reports
 * renderer-owned geometry back.
 */

import type { AtlasTheme, Bar, RendererSize, VisibleRange } from "../types.js";

export interface RendererPoint {
  x: number;
  y: number;
}

export interface RendererRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface RendererPaneLayout {
  id: string;
  rect: RendererRect;
}

/** Pixel layout owned by the renderer: surface, plot, and pane rectangles. */
export interface RendererLayout {
  surface: RendererRect;
  plot: RendererRect;
  priceAxis: RendererRect;
  timeAxis: RendererRect;
  panes: readonly RendererPaneLayout[];
}

export type RendererHitKind =
  | "series"
  | "drawing"
  | "study"
  | "alert"
  | "pane"
  | "scale"
  | "axis";

export interface RendererHit {
  kind: RendererHitKind;
  id: string;
  distance: number;
  cursor?: string;
  /** A sub-item id (study plot, drawing handle, alert chip). */
  itemId?: string;
}

export interface RendererScaleHit {
  paneId: string;
  scaleId: string;
  side: "left" | "right";
}

export interface RendererLabel {
  id: string;
  text: string;
  x: number;
  y: number;
  align: "left" | "center" | "right";
  color?: string;
}

/**
 * Paint layers are numeric bit flags. `0` is the dead/none slot; every real
 * layer gets its own bit so an invalidation mask can name any combination.
 */
export const RENDER_LAYER_NONE = 0;
export const RENDER_LAYER_GRID = 1;
export const RENDER_LAYER_DATA = 2;
export const RENDER_LAYER_DRAWINGS = 4;
export const RENDER_LAYER_OVERLAY = 8;
export const RENDER_LAYER_ALL =
  RENDER_LAYER_GRID |
  RENDER_LAYER_DATA |
  RENDER_LAYER_DRAWINGS |
  RENDER_LAYER_OVERLAY;

export type RenderLayer =
  | typeof RENDER_LAYER_GRID
  | typeof RENDER_LAYER_DATA
  | typeof RENDER_LAYER_DRAWINGS
  | typeof RENDER_LAYER_OVERLAY;

/**
 * Bitmask of dirty layers. `0` means nothing is dirty. The renderer repaints
 * the lowest dirty layer and every layer above it.
 */
export type RenderInvalidation = number;

/**
 * What a renderer can do. The engine reads this before calling optional
 * methods, so a backend with fewer capabilities degrades instead of failing.
 */
export interface RendererCapabilities {
  panes: boolean;
  axes: boolean;
  series: boolean;
  studies: boolean;
  drawings: boolean;
  alerts: boolean;
  crosshair: boolean;
  hitTesting: boolean;
  labels: boolean;
}

/**
 * Renderer-agnostic input for this slice. Fields are added as render
 * capabilities land; arrays are references, never per-frame copies.
 */
export interface ChartState {
  bars: readonly Bar[];
  visibleRange: VisibleRange | null;
  revision: number;
}

export interface RendererEventMap {
  "theme:changed": { theme: AtlasTheme };
  error: { error: Error };
}

export interface IChartRenderer {
  /** Stable backend id, e.g. "native". */
  readonly name: string;
  readonly capabilities: RendererCapabilities;
  readonly theme: AtlasTheme;

  mount(container: HTMLElement): void;
  resize(size: RendererSize): void;
  render(state: ChartState, invalidation?: RenderInvalidation): void;
  setTheme(theme: AtlasTheme): void;
  on<K extends keyof RendererEventMap>(
    event: K,
    handler: (payload: RendererEventMap[K]) => void,
  ): () => void;
  destroy(): void;

  /** Invalidate without painting; the next `render` repaints the channels. */
  invalidate?(invalidation: RenderInvalidation): void;

  // Layout, axes, panes.
  getLayout?(): RendererLayout;
  paneAt?(point: RendererPoint): string | null;
  scaleAt?(point: RendererPoint): RendererScaleHit | null;
  studyLabels?(): readonly RendererLabel[];

  // Hit-testing: studies, drawings, alerts.
  drawingAt?(point: RendererPoint): string | null;
  studyAt?(point: RendererPoint): RendererHit | null;
  alertAt?(point: RendererPoint): string | null;

}
