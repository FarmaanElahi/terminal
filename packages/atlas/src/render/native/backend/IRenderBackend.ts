import type { RendererSize } from "../../../core/types.js";

/** One canvas surface owned by the backend. */
export interface RenderSurface {
  readonly id: string;
  readonly canvas: HTMLCanvasElement;
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
}

/**
 * Graphics backend. It knows canvas operations and surfaces; it knows nothing
 * about panes, series, studies, drawings, or chart state. WebGL can implement
 * the same surface without changing NativeRenderer or the painters.
 */
export interface IRenderBackend {
  createSurface(id: string, container: HTMLElement, size: RendererSize): RenderSurface;
  resizeSurface(surface: RenderSurface, size: RendererSize): void;
  destroySurface(surface: RenderSurface): void;

  begin(surface: RenderSurface): void;
  end(): void;
  clear(color?: string): void;

  save(): void;
  restore(): void;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
  setAlpha(alpha: number): void;
  setComposite(operation: GlobalCompositeOperation): void;

  setFill(style: string | CanvasGradient): void;
  setStroke(style: string): void;
  setLineWidth(width: number): void;
  setLineCap(cap: CanvasLineCap): void;
  setLineJoin(join: CanvasLineJoin): void;
  setLineDash(segments: readonly number[]): void;

  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  rect(x: number, y: number, width: number, height: number): void;
  arc(
    x: number,
    y: number,
    radius: number,
    start: number,
    end: number,
    counterclockwise?: boolean,
  ): void;
  arcTo(x1: number, y1: number, x2: number, y2: number, radius: number): void;
  ellipse(
    x: number,
    y: number,
    radiusX: number,
    radiusY: number,
    rotation: number,
    start: number,
    end: number,
    counterclockwise?: boolean,
  ): void;
  clip(): void;
  fill(): void;
  stroke(): void;

  fillRect(x: number, y: number, width: number, height: number): void;
  strokeRect(x: number, y: number, width: number, height: number): void;
  clearRect(x: number, y: number, width: number, height: number): void;

  setFont(font: string): void;
  setTextAlign(align: CanvasTextAlign): void;
  setTextBaseline(baseline: CanvasTextBaseline): void;
  fillText(text: string, x: number, y: number): void;
  /** Measured width in CSS pixels. */
  measureText(text: string): number;

  createLinearGradient(x0: number, y0: number, x1: number, y1: number): CanvasGradient;
}
