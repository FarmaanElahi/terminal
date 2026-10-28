import {
  RENDER_LAYER_DATA,
  RENDER_LAYER_GRID,
  RENDER_LAYER_OVERLAY,
} from "../../../core/ports/IChartRenderer.js";
import type { RenderLayer } from "../../../core/ports/IChartRenderer.js";
import type { RendererSize } from "../../../core/types.js";
import { formatTimeLabel } from "../painters/projection.js";
import type { NativeFrame, NativeProjection } from "../painters/projection.js";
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

/** Canvas 2D native backend. Canvas APIs stay inside this class. */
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

  render(surface: RenderSurface, frame: NativeFrame, layer: RenderLayer): void {
    if (!(surface instanceof CanvasSurface) || !surface.context) return;
    const ctx = surface.context;

    ctx.save();
    ctx.setTransform(surface.dpr, 0, 0, surface.dpr, 0, 0);
    ctx.clearRect(0, 0, surface.width, surface.height);

    if (layer === RENDER_LAYER_GRID) {
      ctx.fillStyle = frame.theme.background;
      ctx.fillRect(0, 0, surface.width, surface.height);
      paintGrid(ctx, frame);
      paintAxes(ctx, frame);
    } else if (layer === RENDER_LAYER_DATA) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(
        frame.layout.plotLeft,
        frame.layout.main.top,
        frame.layout.plotWidth,
        frame.layout.main.height,
      );
      ctx.clip();
      paintCandles(ctx, frame, surface.dpr);
      ctx.restore();
    } else if (layer === RENDER_LAYER_OVERLAY) {
      paintCrosshair(ctx, frame);
    }

    ctx.restore();
  }
}

function paintGrid(ctx: CanvasRenderingContext2D, frame: NativeFrame): void {
  const { layout, projection, theme } = frame;
  if (!projection) return;
  const { width, height, plotLeft, plotRight, plotBottom, timeAxisH, main } = layout;

  ctx.fillStyle = theme.axis;
  ctx.fillRect(plotRight, 0, width - plotRight, height);
  ctx.fillRect(0, plotBottom, width, timeAxisH);

  ctx.strokeStyle = theme.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const price of projection.priceTicks) {
    const y = Math.round(projection.yForPrice(price)) + 0.5;
    ctx.moveTo(plotLeft, y);
    ctx.lineTo(plotRight, y);
  }
  for (const tick of projection.timeTicks) {
    const x = Math.round(tick.x) + 0.5;
    ctx.moveTo(x, main.top);
    ctx.lineTo(x, plotBottom);
  }
  ctx.stroke();
}

function paintAxes(ctx: CanvasRenderingContext2D, frame: NativeFrame): void {
  const { layout, projection, theme } = frame;
  if (!projection) return;
  const { plotRight, plotBottom, main } = layout;

  ctx.font = theme.font;
  ctx.fillStyle = theme.muted;

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  for (const price of projection.priceTicks) {
    const y = projection.yForPrice(price);
    if (y < main.top + 6 || y > main.bottom - 6) continue;
    ctx.fillText(formatPrice(price, projection), plotRight + 5, y);
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (const tick of projection.timeTicks) {
    if (tick.x <= layout.plotLeft + 8 || tick.x >= plotRight - 8) continue;
    ctx.fillText(tick.label, tick.x, plotBottom + 6);
  }
}

function paintCandles(ctx: CanvasRenderingContext2D, frame: NativeFrame, hpr: number): void {
  const { state, viewport, projection, theme } = frame;
  if (!projection) return;

  for (let index = projection.from; index <= projection.to; index += 1) {
    const bar = state.bars[index];
    if (!bar) continue;
    const geometry = candleGeometry(
      projection.xForIndex(index),
      viewport.barSpacing,
      hpr,
    );
    const color = bar.c >= bar.o ? theme.up : theme.down;
    const yHigh = Math.round(projection.yForPrice(bar.h));
    const yLow = Math.round(projection.yForPrice(bar.l));
    const top = Math.round(Math.min(projection.yForPrice(bar.o), projection.yForPrice(bar.c)));
    const bottom = Math.round(
      Math.max(projection.yForPrice(bar.o), projection.yForPrice(bar.c)),
    );
    const height = Math.max(1, bottom - top);

    ctx.fillStyle = color;
    ctx.fillRect(
      geometry.wickLeft,
      yHigh,
      geometry.wickWidth,
      Math.max(0, yLow - yHigh),
    );
    ctx.fillRect(geometry.left, top, geometry.bodyWidth, height);
  }
}

/** Integer-device-pixel candle body and wick geometry, returned in CSS pixels. */
function candleGeometry(
  x: number,
  barSpacing: number,
  hpr: number,
): { left: number; bodyWidth: number; wickLeft: number; wickWidth: number } {
  const ratio = Number.isFinite(hpr) && hpr > 0 ? hpr : 1;
  const slot = Math.max(1, Number.isFinite(barSpacing) ? barSpacing : 1);
  const anchor = Math.round(x * ratio);
  const bodyWidth = alignedCandlestickWidth(slot, ratio);
  const bodyLeft = anchor - Math.floor(bodyWidth / 2);
  const wickWidth = alignedWickWidth(slot, bodyWidth, ratio);
  const wickLeft = anchor - Math.floor(wickWidth / 2);
  return {
    left: bodyLeft / ratio,
    bodyWidth: bodyWidth / ratio,
    wickLeft: wickLeft / ratio,
    wickWidth: wickWidth / ratio,
  };
}

function alignedCandlestickWidth(slot: number, hpr: number): number {
  const ratio = Number.isFinite(hpr) && hpr > 0 ? hpr : 1;
  const size = Number.isFinite(slot) && slot > 0 ? slot : 1;
  let width: number;
  if (size >= 2.5 && size <= 4) {
    width = Math.floor(3 * ratio);
  } else {
    const shrink = 1 - (0.2 * Math.atan(Math.max(4, size) - 4)) / (0.5 * Math.PI);
    const shrinkWidth = Math.floor(size * shrink * ratio);
    const fullWidth = Math.floor(size * ratio);
    width = Math.max(Math.floor(ratio), Math.min(shrinkWidth, fullWidth));
  }
  if (width >= 2 && Math.floor(ratio) % 2 !== width % 2) width -= 1;
  return width;
}

function alignedWickWidth(slot: number, candleWidth: number, hpr: number): number {
  const ratio = Number.isFinite(hpr) && hpr > 0 ? hpr : 1;
  const size = Number.isFinite(slot) && slot > 0 ? slot : 1;
  const body = Math.max(1, Number.isFinite(candleWidth) ? Math.floor(candleWidth) : 1);
  const base = Math.floor(ratio);
  const cssWidth = size <= 50 ? 1 : size <= 180 ? 3 : 5;
  let width = Math.floor(cssWidth * ratio);
  if (width % 2 !== base % 2) width -= 1;
  return Math.max(base, Math.min(width, body));
}

function paintCrosshair(ctx: CanvasRenderingContext2D, frame: NativeFrame): void {
  const { crosshair, layout, projection, state, theme } = frame;
  if (!crosshair || !projection) return;

  const { width, plotLeft, plotRight, plotBottom, priceAxisW, main } = layout;
  const x = clamp(crosshair.x, plotLeft, plotRight);
  const y = crosshair.y;
  const lineX = Math.round(x) + 0.5;
  const inMain = y >= main.top && y <= main.bottom;

  ctx.save();
  ctx.strokeStyle = theme.crosshair;
  ctx.globalAlpha = 0.75;
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(lineX, main.top);
  ctx.lineTo(lineX, plotBottom);
  if (inMain) {
    const lineY = Math.round(y) + 0.5;
    ctx.moveTo(plotLeft, lineY);
    ctx.lineTo(plotRight, lineY);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;

  if (inMain) {
    const price = projection.priceForY(y);
    const chipWidth = Math.max(52, priceAxisW - 10);
    const chipHeight = 18;
    const chipY = clamp(y - chipHeight / 2, main.top + 1, main.bottom - chipHeight - 1);
    ctx.fillStyle = theme.chip;
    ctx.fillRect(plotRight + 5, chipY, chipWidth, chipHeight);
    ctx.fillStyle = theme.chipText;
    ctx.font = theme.font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      formatPrice(price, projection),
      plotRight + 5 + chipWidth / 2,
      chipY + chipHeight / 2,
    );
  }

  const index = Math.round(projection.indexForX(x));
  const bar = state.bars[clamp(index, 0, state.bars.length - 1)];
  if (bar) {
    const chipWidth = 84;
    const chipHeight = 18;
    const chipX = clamp(x - chipWidth / 2, 0, width - chipWidth);
    ctx.fillStyle = theme.chip;
    ctx.fillRect(chipX, plotBottom + 4, chipWidth, chipHeight);
    ctx.fillStyle = theme.chipText;
    ctx.font = theme.font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      formatTimeLabel(bar.t),
      chipX + chipWidth / 2,
      plotBottom + 4 + chipHeight / 2,
    );
  }

  ctx.restore();
}

function formatPrice(price: number, projection: NativeProjection): string {
  const span = projection.priceMax - projection.priceMin;
  if (span < 1) return price.toFixed(4);
  if (span < 10) return price.toFixed(3);
  if (span < 1000) return price.toFixed(2);
  return price.toFixed(0);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
