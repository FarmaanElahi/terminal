import type {
  ChartState,
  RendererLayout,
  RendererPriceLabelOptions,
} from "../../../core/ports/IChartRenderer.js";
import type { RendererIndicatorModel } from "../../../core/indicator/renderer.js";
import type {
  CoordinateSystem,
  PaneBounds,
  PriceScale,
} from "../core/CoordinateSystem.js";
import type { NativeTheme } from "../theme.js";

export interface NativeCrosshair {
  x: number;
  y: number;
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
  theme: NativeTheme;
  coords: CoordinateSystem;
  panes: readonly NativePane[];
  indicators: readonly NativeIndicatorScene[];
  nativeData: ReadonlyMap<string, unknown>;
  labels: RendererPriceLabelOptions;
  crosshair: NativeCrosshair | null;
}

export function formatTimeLabel(time: number): string {
  const date = new Date(time);
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  const hours = String(date.getUTCHours()).padStart(2, "0");
  const minutes = String(date.getUTCMinutes()).padStart(2, "0");
  return `${month}/${day} ${hours}:${minutes}`;
}
