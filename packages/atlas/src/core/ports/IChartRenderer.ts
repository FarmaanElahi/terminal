/**
 * Renderer port. Everything the current canvas renderer does crosses this
 * boundary: surface and layers, frame/invalidation, layout, axes, series,
 * studies, drawings, alerts, crosshair, hit-testing, labels, Math
 * stays where it is; the renderer only consumes the engine's state and reports
 * renderer-owned geometry back.
 */

import type { AtlasTheme, Bar, RendererSize, VisibleRange } from "../types.js";
import type {
  RendererIndicatorHandle,
  RendererIndicatorModel,
} from "../indicator/renderer.js";
import type { NativeIndicatorOutput } from "../indicator/NativeIndicator.js";
import type { LineStyle } from "../indicator/model/series.js";
import type { DrawingAnchor, DrawingScene } from "../drawing/types.js";

export type { VisibleRange } from "../types.js";

/** The per-pane vertical scale presentation. */
export type RendererScaleMode = "price" | "log" | "percent";

/** Native-indicator legend/status state. */
export type IndicatorStatus = "idle" | "loading" | "live";

/** Native/canvas theme tokens. Defaults live with RendererSettings. */
export interface RendererThemeTokens {
  background: string;
  axis: string;
  grid: string;
  text: string;
  muted: string;
  font: string;
  up: string;
  down: string;
  crosshair: string;
  chip: string;
  chipText: string;
}

/** Serializable theme block: preset plus the actual token values. */
export interface RendererThemeSettings extends RendererThemeTokens {
  mode: AtlasTheme;
}

/** Axis value-label presentation. Fonts are intentionally renderer-owned. */
export interface RendererPriceLabelOptions {
  lastPriceLineVisible: boolean;
  lastPriceLabelVisible: boolean;
  /** Fixed color; absent means direction-based theme color. */
  lastPriceColor?: string;
  lastPriceLineStyle: LineStyle;
  /** Show the latest value chip for each visible indicator series. */
  indicatorValuesVisible: boolean;
}

/** Serializable renderer state. Bump the version when the shape changes. */
export interface RendererSettingsSnapshot {
  version: 1;
  theme: RendererThemeSettings;
  priceLabels: RendererPriceLabelOptions;
  /** User-resized study panes, keyed by pane id. */
  paneHeights: Record<string, number>;
}

export interface RendererPoint {
  x: number;
  y: number;
}

export interface RendererDrawingAnchor {
  anchor: DrawingAnchor;
  paneId: string;
}

export interface RendererDrawingPointerEvent {
  phase: "anchor" | "move" | "cancel";
  point: RendererPoint;
  anchor: DrawingAnchor | null;
  paneId: string | null;
}

export type RendererDrawingPointerHandler = (
  event: RendererDrawingPointerEvent,
) => void;

export interface RendererTextEditEvent {
  id: string;
  text: string;
  action: "change" | "commit" | "cancel";
}

export type RendererTextEditHandler = (event: RendererTextEditEvent) => void;

export interface RendererRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface RendererPaneRect {
  top: number;
  bottom: number;
  height: number;
}

export interface RendererPaneScale extends RendererPaneRect {
  id: string;
  side: "left" | "right";
  mode: "price" | "percent" | "bounded" | "volume";
  log: boolean;
  min: number | null;
  max: number | null;
  domain: "price" | "ratio" | "volume" | "bounded" | "flag";
  format: "price" | "percent" | "volume" | "number";
  axisVisible: boolean;
  axisX: number;
  axisWidth: number;
}

export interface RendererPaneLayout extends RendererPaneRect {
  id: string;
  main: boolean;
  collapsed: boolean;
  visible: boolean;
  studyIds: readonly string[];
  scales: readonly RendererPaneScale[];
  plotLeft: number;
  plotRight: number;
}

export interface RendererStudyPane extends RendererPaneRect {
  id: string;
  title: string;
}

/** Full pixel layout owned by the renderer: panes, plot, axes, and chrome. */
export interface RendererLayout {
  width: number;
  height: number;
  top: number;
  plotLeft: number;
  plotRight: number;
  plotWidth: number;
  plotBottom: number;
  priceAxisW: number;
  leftAxisW: number;
  rightAxisW: number;
  timeAxisH: number;
  main: RendererPaneRect;
  studyPanes: readonly RendererStudyPane[];
  panes: readonly RendererPaneLayout[];
  volumeHeight: number;
  scrollExtent?: number;
  paneScrollTop?: number;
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
 * Paint layers are ordered bottom-to-top. `0` is the dead/none slot. An
 * invalidation names the lowest layer to repaint; every layer at or above it
 * repaints.
 */
export const RENDER_LAYER_NONE = 0;
export const RENDER_LAYER_GRID = 1;
export const RENDER_LAYER_DATA = 2;
export const RENDER_LAYER_DRAWINGS = 3;
export const RENDER_LAYER_OVERLAY = 4;

/** Repaint from the bottom layer, i.e. every layer. */
export const RENDER_LAYER_ALL = RENDER_LAYER_GRID;

export type RenderLayer =
  | typeof RENDER_LAYER_GRID
  | typeof RENDER_LAYER_DATA
  | typeof RENDER_LAYER_DRAWINGS
  | typeof RENDER_LAYER_OVERLAY;

/** Lowest layer to repaint. `0` means nothing is invalidated. */
export type RenderInvalidation = RenderLayer | typeof RENDER_LAYER_NONE;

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

  // Native indicator scenes and bespoke layer payloads.
  mountIndicator?(model: RendererIndicatorModel): RendererIndicatorHandle;
  updateIndicator?(handle: RendererIndicatorHandle, output: NativeIndicatorOutput): void;
  removeIndicator?(handle: RendererIndicatorHandle): void;
  setNativeData?(type: string, data: unknown): void;
  setDrawingScene?(scene: DrawingScene): void;
  setDrawingPointerHandler?(handler: RendererDrawingPointerHandler | null): void;
  setDrawingTextEditHandler?(handler: RendererTextEditHandler | null): void;
  drawingAnchorAt?(point: RendererPoint): RendererDrawingAnchor | null;

  // Layout, axes, panes.
  getLayout?(): RendererLayout;
  paneAt?(point: RendererPoint): string | null;
  scaleAt?(point: RendererPoint): RendererScaleHit | null;
  studyLabels?(): readonly RendererLabel[];
  setScaleMode?(paneId: string, mode: RendererScaleMode): void;
  getScaleMode?(paneId: string): RendererScaleMode | null;
  setScaleRange?(paneId: string, min: number, max: number): void;
  resetScale?(paneId: string): void;
  getSettings?(): RendererSettingsSnapshot;
  setSettings?(settings: RendererSettingsSnapshot): void;

  // Hit-testing: studies, drawings, alerts.
  drawingAt?(point: RendererPoint): string | null;
  studyAt?(point: RendererPoint): RendererHit | null;
  alertAt?(point: RendererPoint): string | null;

}
