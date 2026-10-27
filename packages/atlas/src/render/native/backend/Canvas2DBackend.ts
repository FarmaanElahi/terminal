import type { RendererLayout } from "../../../core/ports/IChartRenderer.js";
import type { AtlasTheme, RendererSize } from "../../../core/types.js";
import type { IRenderBackend, RenderSurface } from "./IRenderBackend.js";
import type { ICanvas2DContext } from "./ICanvas2DContext.js";
import { paintAxes } from "../painters/axes.js";
import { paintCandles } from "../painters/candles.js";
import { paintGrid } from "../painters/grid.js";
import { createProjection } from "../painters/projection.js";
import type { RenderScene } from "../scene/SceneBuilder.js";
import { NATIVE_THEMES } from "../theme.js";

class CanvasSurface implements RenderSurface {
  readonly id: string;
  readonly canvas: HTMLCanvasElement;
  width: number;
  height: number;
  dpr: number;
  readonly context: CanvasRenderingContext2D | null;

  constructor(id: string, canvas: HTMLCanvasElement, size: RendererSize) {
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

/** Canvas 2D implementation of the native render backend. */
export class Canvas2DBackend implements IRenderBackend, ICanvas2DContext {
  readonly kind = "canvas2d" as const;
  private current: CanvasSurface | null = null;

  createSurface(id: string, container: HTMLElement, size: RendererSize): RenderSurface {
    const document = container.ownerDocument ?? globalThis.document;
    const canvas = document.createElement("canvas");
    canvas.style.display = "block";
    container.appendChild(canvas);
    return new CanvasSurface(id, canvas, size);
  }

  resizeSurface(surface: RenderSurface, size: RendererSize): void {
    if (surface instanceof CanvasSurface) surface.resize(size);
  }

  destroySurface(surface: RenderSurface): void {
    if (this.current === surface) this.current = null;
    surface.canvas.remove();
  }

  render(
    surface: RenderSurface,
    scene: RenderScene,
    layout: RendererLayout,
    theme: AtlasTheme,
  ): void {
    if (!(surface instanceof CanvasSurface) || !surface.context) return;
    const tokens = NATIVE_THEMES[theme];
    this.begin(surface);
    this.clear(tokens.background);
    const projection = createProjection(scene, layout);
    if (projection) {
      paintGrid(this, layout, projection, tokens);
      paintCandles(this, scene, layout, projection, tokens);
      paintAxes(this, layout, projection, tokens);
    }
    this.end();
  }

  begin(surface: RenderSurface): void {
    if (!(surface instanceof CanvasSurface) || !surface.context) return;
    this.current = surface;
    surface.context.save();
    surface.context.setTransform(surface.dpr, 0, 0, surface.dpr, 0, 0);
  }

  end(): void {
    this.current?.context?.restore();
    this.current = null;
  }

  clear(color?: string): void {
    const surface = this.current;
    const context = surface?.context;
    if (!surface || !context) return;
    if (color) {
      context.fillStyle = color;
      context.fillRect(0, 0, surface.width, surface.height);
    } else {
      context.clearRect(0, 0, surface.width, surface.height);
    }
  }

  save(): void {
    this.current?.context?.save();
  }

  restore(): void {
    this.current?.context?.restore();
  }

  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.current?.context?.setTransform(a, b, c, d, e, f);
  }

  translate(x: number, y: number): void {
    this.current?.context?.translate(x, y);
  }

  rotate(angle: number): void {
    this.current?.context?.rotate(angle);
  }

  setAlpha(alpha: number): void {
    const context = this.current?.context;
    if (context) context.globalAlpha = alpha;
  }

  setComposite(operation: GlobalCompositeOperation): void {
    const context = this.current?.context;
    if (context) context.globalCompositeOperation = operation;
  }

  setFill(style: string | CanvasGradient): void {
    const context = this.current?.context;
    if (context) context.fillStyle = style;
  }

  setStroke(style: string): void {
    const context = this.current?.context;
    if (context) context.strokeStyle = style;
  }

  setLineWidth(width: number): void {
    const context = this.current?.context;
    if (context) context.lineWidth = width;
  }

  setLineCap(cap: CanvasLineCap): void {
    const context = this.current?.context;
    if (context) context.lineCap = cap;
  }

  setLineJoin(join: CanvasLineJoin): void {
    const context = this.current?.context;
    if (context) context.lineJoin = join;
  }

  setLineDash(segments: readonly number[]): void {
    this.current?.context?.setLineDash([...segments]);
  }

  beginPath(): void {
    this.current?.context?.beginPath();
  }

  closePath(): void {
    this.current?.context?.closePath();
  }

  moveTo(x: number, y: number): void {
    this.current?.context?.moveTo(x, y);
  }

  lineTo(x: number, y: number): void {
    this.current?.context?.lineTo(x, y);
  }

  rect(x: number, y: number, width: number, height: number): void {
    this.current?.context?.rect(x, y, width, height);
  }

  arc(
    x: number,
    y: number,
    radius: number,
    start: number,
    end: number,
    counterclockwise?: boolean,
  ): void {
    this.current?.context?.arc(x, y, radius, start, end, counterclockwise);
  }

  arcTo(x1: number, y1: number, x2: number, y2: number, radius: number): void {
    this.current?.context?.arcTo(x1, y1, x2, y2, radius);
  }

  ellipse(
    x: number,
    y: number,
    radiusX: number,
    radiusY: number,
    rotation: number,
    start: number,
    end: number,
    counterclockwise?: boolean,
  ): void {
    this.current?.context?.ellipse(
      x,
      y,
      radiusX,
      radiusY,
      rotation,
      start,
      end,
      counterclockwise,
    );
  }

  clip(): void {
    this.current?.context?.clip();
  }

  fill(): void {
    this.current?.context?.fill();
  }

  stroke(): void {
    this.current?.context?.stroke();
  }

  fillRect(x: number, y: number, width: number, height: number): void {
    this.current?.context?.fillRect(x, y, width, height);
  }

  strokeRect(x: number, y: number, width: number, height: number): void {
    this.current?.context?.strokeRect(x, y, width, height);
  }

  clearRect(x: number, y: number, width: number, height: number): void {
    this.current?.context?.clearRect(x, y, width, height);
  }

  setFont(font: string): void {
    const context = this.current?.context;
    if (context) context.font = font;
  }

  setTextAlign(align: CanvasTextAlign): void {
    const context = this.current?.context;
    if (context) context.textAlign = align;
  }

  setTextBaseline(baseline: CanvasTextBaseline): void {
    const context = this.current?.context;
    if (context) context.textBaseline = baseline;
  }

  fillText(text: string, x: number, y: number): void {
    this.current?.context?.fillText(text, x, y);
  }

  measureText(text: string): number {
    return this.current?.context?.measureText(text).width ?? 0;
  }

  createLinearGradient(x0: number, y0: number, x1: number, y1: number): CanvasGradient {
    const context = this.current?.context;
    if (!context) throw new Error("No active render surface");
    return context.createLinearGradient(x0, y0, x1, y1);
  }
}
