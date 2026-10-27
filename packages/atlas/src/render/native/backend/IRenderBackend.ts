import type {
  ChartState,
  RenderLayer,
  RendererLayout,
} from "../../../core/ports/IChartRenderer.js";
import type { AtlasTheme, RendererSize } from "../../../core/types.js";

/** One canvas surface owned by the backend. */
export interface RenderSurface {
  readonly id: RenderLayer;
  readonly canvas: HTMLCanvasElement;
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
}

/**
 * Native render backend. The renderer hands it chart state, layout, and theme;
 * the backend owns clearing and drawing. Canvas lifecycle and primitive calls
 * are implementation details behind this port.
 */
export interface IRenderBackend {
  readonly kind: "canvas2d" | "webgl";

  createSurface(id: RenderLayer, container: HTMLElement, size: RendererSize): RenderSurface;
  resizeSurface(surface: RenderSurface, size: RendererSize): void;
  destroySurface(surface: RenderSurface): void;

  render(
    surface: RenderSurface,
    state: ChartState,
    layout: RendererLayout,
    theme: AtlasTheme,
    layer: RenderLayer,
  ): void;
}
