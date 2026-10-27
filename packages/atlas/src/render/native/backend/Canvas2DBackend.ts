import {
  RENDER_LAYER_DATA,
  RENDER_LAYER_GRID,
} from "../../../core/ports/IChartRenderer.js";
import type { RenderLayer, RendererLayout } from "../../../core/ports/IChartRenderer.js";
import type { AtlasTheme, RendererSize } from "../../../core/types.js";
import { paintAxes } from "../painters/axes.js";
import { paintCandles } from "../painters/candles.js";
import { paintGrid } from "../painters/grid.js";
import { createProjection } from "../painters/projection.js";
import type { RenderScene } from "../scene/SceneBuilder.js";
import { NATIVE_THEMES } from "../theme.js";
import type { IRenderBackend, RenderSurface } from "./IRenderBackend.js";

class CanvasSurface implements RenderSurface {
  readonly id: RenderLayer;
  readonly canvas: HTMLCanvasElement;
  width: number;
  height: number;
  dpr: number;
  readonly context: CanvasRenderingContext2D | null;

  constructor(id: RenderLayer, canvas: HTMLCanvasElement, size: RendererSize) {
    this.id = id;
    this.canvas = canvas;
    this.width = Math.max(1, size.width);
    this.height = Math.max(1, size.height);
    this.dpr = Math.max(1, size.dpr);
    this.context = canvas.getContext("2d");
    this.applySize();
  }

  resize(size: RendererSize): void {
    this.width = Math.max(1, size.width);
    this.height = Math.max(1, size.height);
    this.dpr = Math.max(1, size.dpr);
    this.applySize();
  }

  private applySize(): void {
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
  }
}

/** Canvas 2D scene backend. Canvas APIs stay inside this class. */
export class Canvas2DBackend implements IRenderBackend {
  readonly kind = "canvas2d" as const;

  createSurface(id: RenderLayer, container: HTMLElement, size: RendererSize): RenderSurface {
    const document = container.ownerDocument ?? globalThis.document;
    const canvas = document.createElement("canvas");
    canvas.style.display = "block";
    canvas.style.position = "absolute";
    canvas.style.left = "0";
    canvas.style.top = "0";
    container.appendChild(canvas);
    return new CanvasSurface(id, canvas, size);
  }

  resizeSurface(surface: RenderSurface, size: RendererSize): void {
    if (surface instanceof CanvasSurface) surface.resize(size);
  }

  destroySurface(surface: RenderSurface): void {
    surface.canvas.remove();
  }

  render(
    surface: RenderSurface,
    scene: RenderScene,
    layout: RendererLayout,
    theme: AtlasTheme,
    layer: RenderLayer,
  ): void {
    if (!(surface instanceof CanvasSurface) || !surface.context) return;
    const ctx = surface.context;
    const tokens = NATIVE_THEMES[theme];

    ctx.save();
    ctx.setTransform(surface.dpr, 0, 0, surface.dpr, 0, 0);
    ctx.clearRect(0, 0, surface.width, surface.height);

    if (layer === RENDER_LAYER_GRID) {
      ctx.fillStyle = tokens.background;
      ctx.fillRect(0, 0, surface.width, surface.height);
      const projection = createProjection(scene, layout);
      if (projection) {
        paintGrid(ctx, layout, projection, tokens);
        paintAxes(ctx, layout, projection, tokens);
      }
    } else if (layer === RENDER_LAYER_DATA) {
      const projection = createProjection(scene, layout);
      if (projection) paintCandles(ctx, scene, layout, projection, tokens);
    }

    ctx.restore();
  }
}
