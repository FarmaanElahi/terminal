import type {
  ChartState,
  RendererLayout,
  RendererPriceLabelOptions,
  RendererThemeTokens,
} from "../../../core/ports/IChartRenderer.js";
import type { RendererIndicatorModel } from "../../../core/indicator/renderer.js";
import type { DrawingScene } from "../../../core/drawing/types.js";
import type {
  CoordinateSystem,
  PaneBounds,
  PriceScale,
} from "../core/CoordinateSystem.js";

export interface NativeCrosshair {
  x: number;
  y: number;
}

export interface NativeMeasurement {
  start: { x: number; y: number };
  end: { x: number; y: number };
  finished: boolean;
}

export interface NativePane {
  id: string;
  kind: "price" | "study";
  bounds: PaneBounds;
  scale: PriceScale;
}

export interface NativeIndicatorScene extends RendererIndicatorModel {
  paneId: string;
}

export interface NativeFrame {
  state: ChartState;
  layout: RendererLayout;
  theme: RendererThemeTokens;
  coords: CoordinateSystem;
  panes: readonly NativePane[];
  indicators: readonly NativeIndicatorScene[];
  nativeData: ReadonlyMap<string, unknown>;
  drawings: DrawingScene;
  labels: RendererPriceLabelOptions;
  crosshair: NativeCrosshair | null;
  measurement: NativeMeasurement | null;
}

export function formatTimeLabel(time: number): string {
  const date = new Date(time);
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  const hours = String(date.getUTCHours()).padStart(2, "0");
  const minutes = String(date.getUTCMinutes()).padStart(2, "0");
  return `${month}/${day} ${hours}:${minutes}`;
}
