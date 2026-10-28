import {
  RENDER_LAYER_DATA,
  RENDER_LAYER_GRID,
  RENDER_LAYER_OVERLAY,
} from "../../../core/ports/IChartRenderer.js";
import type { RenderLayer } from "../../../core/ports/IChartRenderer.js";
import type { RendererSize } from "../../../core/types.js";
import type { PriceScale } from "../core/CoordinateSystem.js";
import { formatTimeLabel } from "../painters/projection.js";
import type { NativeFrame, NativePane } from "../painters/projection.js";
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
      paintAxes(ctx, frame, surface.width);
    } else if (layer === RENDER_LAYER_DATA) {
      const pricePane = frame.panes.find((pane) => pane.kind === "price");
      if (pricePane) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, pricePane.bounds.top, frame.layout.plotWidth, pricePane.bounds.height);
        ctx.clip();
        paintCandles(ctx, frame, pricePane, surface.dpr);
        ctx.restore();
      }
    } else if (layer === RENDER_LAYER_OVERLAY) {
      paintCrosshair(ctx, frame, surface.width);
    }

    ctx.restore();
  }
}

function paneAt(frame: NativeFrame, y: number): NativePane | null {
  let fallback: NativePane | null = null;
  for (const pane of frame.panes) {
    if (y >= pane.bounds.top && y <= pane.bounds.top + pane.bounds.height) return pane;
    fallback ??= pane;
  }
  return fallback;
}

function priceTicks(scale: PriceScale, height: number): number[] {
  const count = Math.max(2, Math.floor(height / 48));
  const step = niceStep((scale.max - scale.min) / count);
  const first = Math.ceil(scale.min / step) * step;
  const ticks: number[] = [];
  for (let value = first; value <= scale.max + step * 1e-6 && ticks.length < 128; value += step) {
    ticks.push(Number(value.toFixed(10)));
  }
  return ticks;
}

function timeTicks(frame: NativeFrame): Array<{ x: number; label: string }> {
  const { coords, state, layout } = frame;
  const spacing = coords.pxPerBar();
  if (spacing <= 0 || state.bars.length === 0) return [];
  const step = Math.max(1, Math.round(niceStep(96 / spacing)));
  const range = coords.visibleLogicalRange();
  const from = Math.max(0, Math.ceil(range.from / step) * step);
  const to = Math.min(state.bars.length - 1, Math.floor(range.to));
  const ticks: Array<{ x: number; label: string }> = [];
  for (let index = from; index <= to && ticks.length < 64; index += step) {
    const bar = state.bars[index];
    if (!bar) continue;
    const x = coords.logicalToX(index);
    if (x < 0 || x > layout.plotWidth) continue;
    ticks.push({ x, label: formatTimeLabel(bar.t) });
  }
  return ticks;
}

function paintGrid(ctx: CanvasRenderingContext2D, frame: NativeFrame): void {
  const { layout, theme } = frame;
  const { width, height, plotRight, plotBottom, timeAxisH } = layout;

  ctx.fillStyle = theme.axis;
  ctx.fillRect(plotRight, 0, width - plotRight, height);
  ctx.fillRect(0, plotBottom, width, timeAxisH);

  ctx.strokeStyle = theme.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const pane of frame.panes) {
    for (const price of priceTicks(pane.scale, pane.bounds.height)) {
      const y = Math.round(frame.coords.priceToY(price, pane.scale, pane.bounds)) + 0.5;
      if (y < pane.bounds.top || y > pane.bounds.top + pane.bounds.height) continue;
      ctx.moveTo(0, y);
      ctx.lineTo(plotRight, y);
    }
  }
  const top = frame.panes[0]?.bounds.top ?? layout.main.top;
  for (const tick of timeTicks(frame)) {
    const x = Math.round(tick.x) + 0.5;
    ctx.moveTo(x, top);
    ctx.lineTo(x, plotBottom);
  }
  ctx.stroke();
}

function paintAxes(ctx: CanvasRenderingContext2D, frame: NativeFrame, _width: number): void {
  const { layout, theme } = frame;
  const { plotRight, plotBottom } = layout;

  ctx.font = theme.font;
  ctx.fillStyle = theme.muted;

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  for (const pane of frame.panes) {
    for (const price of priceTicks(pane.scale, pane.bounds.height)) {
      const y = frame.coords.priceToY(price, pane.scale, pane.bounds);
      if (y < pane.bounds.top + 6 || y > pane.bounds.top + pane.bounds.height - 6) continue;
      ctx.fillText(formatPrice(price, pane.scale), plotRight + 5, y);
    }
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (const tick of timeTicks(frame)) {
    if (tick.x <= 8 || tick.x >= plotRight - 8) continue;
    ctx.fillText(tick.label, tick.x, plotBottom + 6);
  }
}

function paintCandles(
  ctx: CanvasRenderingContext2D,
  frame: NativeFrame,
  pane: NativePane,
  hpr: number,
): void {
  const { coords, state, theme } = frame;
  const range = coords.visibleLogicalRange();
  const from = Math.max(0, Math.floor(range.from));
  const to = Math.min(state.bars.length - 1, Math.ceil(range.to));
  const spacing = coords.bodySpacing();

  for (let index = from; index <= to; index += 1) {
    const bar = state.bars[index];
    if (!bar) continue;
    const x = coords.logicalToX(index);
    if (x < -20 || x > frame.layout.plotWidth + 20) continue;
    const geometry = candleGeometry(x, spacing, hpr);
    if (!geometry) continue;
    const color = bar.c >= bar.o ? theme.up : theme.down;
    const yHigh = Math.round(coords.priceToY(bar.h, pane.scale, pane.bounds));
    const yLow = Math.round(coords.priceToY(bar.l, pane.scale, pane.bounds));
    const top = Math.round(
      Math.min(
        coords.priceToY(bar.o, pane.scale, pane.bounds),
        coords.priceToY(bar.c, pane.scale, pane.bounds),
      ),
    );
    const bottom = Math.round(
      Math.max(
        coords.priceToY(bar.o, pane.scale, pane.bounds),
        coords.priceToY(bar.c, pane.scale, pane.bounds),
      ),
    );

    ctx.fillStyle = color;
    ctx.fillRect(geometry.wickLeft, yHigh, geometry.wickWidth, Math.max(0, yLow - yHigh));
    ctx.fillRect(geometry.left, top, geometry.bodyWidth, Math.max(1, bottom - top));
  }
}

function paintCrosshair(
  ctx: CanvasRenderingContext2D,
  frame: NativeFrame,
  width: number,
): void {
  const { crosshair, layout, theme } = frame;
  if (!crosshair) return;
  const x = clamp(crosshair.x, 0, layout.plotWidth);
  const y = crosshair.y;
  const pane = paneAt(frame, y);
  if (!pane) return;

  const lineX = Math.round(x) + 0.5;
  ctx.save();
  ctx.strokeStyle = theme.crosshair;
  ctx.globalAlpha = 0.75;
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(lineX, frame.panes[0]?.bounds.top ?? 0);
  ctx.lineTo(lineX, layout.plotBottom);
  if (y >= pane.bounds.top && y <= pane.bounds.top + pane.bounds.height) {
    const lineY = Math.round(y) + 0.5;
    ctx.moveTo(0, lineY);
    ctx.lineTo(layout.plotRight, lineY);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;

  if (y >= pane.bounds.top && y <= pane.bounds.top + pane.bounds.height) {
    const price = frame.coords.yToPrice(y, pane.scale, pane.bounds);
    const chipWidth = Math.max(52, layout.priceAxisW - 10);
    const chipHeight = 18;
    const chipY = clamp(
      y - chipHeight / 2,
      pane.bounds.top + 1,
      pane.bounds.top + pane.bounds.height - chipHeight - 1,
    );
    ctx.fillStyle = theme.chip;
    ctx.fillRect(layout.plotRight + 5, chipY, chipWidth, chipHeight);
    ctx.fillStyle = theme.chipText;
    ctx.font = theme.font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      formatPrice(price, pane.scale),
      layout.plotRight + 5 + chipWidth / 2,
      chipY + chipHeight / 2,
    );
  }

  const time = frame.coords.logicalToTime(frame.coords.xToLogical(x));
  if (Number.isFinite(time)) {
    const chipWidth = 84;
    const chipHeight = 18;
    const chipX = clamp(x - chipWidth / 2, 0, width - chipWidth);
    ctx.fillStyle = theme.chip;
    ctx.fillRect(chipX, layout.plotBottom + 4, chipWidth, chipHeight);
    ctx.fillStyle = theme.chipText;
    ctx.font = theme.font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      formatTimeLabel(time),
      chipX + chipWidth / 2,
      layout.plotBottom + 4 + chipHeight / 2,
    );
  }

  ctx.restore();
}

function candleGeometry(
  x: number,
  barSpacing: number,
  hpr: number,
): { left: number; bodyWidth: number; wickLeft: number; wickWidth: number } | null {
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

function formatPrice(price: number, scale: PriceScale): string {
  const span = scale.max - scale.min;
  if (span < 1) return price.toFixed(4);
  if (span < 10) return price.toFixed(3);
  if (span < 1000) return price.toFixed(2);
  return price.toFixed(0);
}

function niceStep(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalized = raw / magnitude;
  if (normalized <= 1) return magnitude;
  if (normalized <= 2) return 2 * magnitude;
  if (normalized <= 2.5) return 2.5 * magnitude;
  if (normalized <= 5) return 5 * magnitude;
  return 10 * magnitude;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
