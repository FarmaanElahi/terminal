import type { RenderLayer } from "../../../core/ports/IChartRenderer.js";
import type { RendererSize } from "../../../core/types.js";
import type { NativeFrame } from "../painters/projection.js";

/** One canvas surface owned by the backend. */
export interface RenderSurface {
  readonly id: RenderLayer;
  readonly canvas: HTMLCanvasElement;
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
}

/**
 * Native render backend. The renderer hands it a frame and a layer; the backend
 * owns clearing, transforms, and primitive calls.
 */
export interface IRenderBackend {
  readonly kind: "canvas2d" | "webgl";

  createSurface(id: RenderLayer, container: HTMLElement, size: RendererSize): RenderSurface;
  resizeSurface(surface: RenderSurface, size: RendererSize): void;
  destroySurface(surface: RenderSurface): void;

  render(surface: RenderSurface, frame: NativeFrame, layer: RenderLayer): void;
}
