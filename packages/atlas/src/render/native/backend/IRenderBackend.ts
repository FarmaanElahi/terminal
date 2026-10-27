import type { RenderInvalidation, RendererLayout } from "../../../core/ports/IChartRenderer.js";
import type { AtlasTheme, RendererSize } from "../../../core/types.js";
import type { RenderScene } from "../scene/SceneBuilder.js";

/** One canvas surface owned by the backend. */
export interface RenderSurface {
  readonly id: string;
  readonly canvas: HTMLCanvasElement;
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
}

/**
 * Scene-level render backend. The renderer hands it a built scene, layout, and
 * theme; the backend owns clearing and drawing. Canvas lifecycle and primitive
 * calls are implementation details behind this port.
 */
export interface IRenderBackend {
  readonly kind: "canvas2d" | "webgl";

  createSurface(id: string, container: HTMLElement, size: RendererSize): RenderSurface;
  resizeSurface(surface: RenderSurface, size: RendererSize): void;
  destroySurface(surface: RenderSurface): void;

  render(
    surface: RenderSurface,
    scene: RenderScene,
    layout: RendererLayout,
    theme: AtlasTheme,
    invalidation?: RenderInvalidation,
  ): void;
}
