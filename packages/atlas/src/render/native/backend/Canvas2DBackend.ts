import {
  RENDER_LAYER_DATA,
  RENDER_LAYER_DRAWINGS,
  RENDER_LAYER_GRID,
  RENDER_LAYER_OVERLAY,
} from "../../../core/ports/IChartRenderer.js";
import type { RenderLayer } from "../../../core/ports/IChartRenderer.js";
import type { RendererSize } from "../../../core/types.js";
import type { PriceScale } from "../core/CoordinateSystem.js";
import { seriesShownOn } from "../../../core/indicator/model/series.js";
import type { SeriesSpec } from "../../../core/indicator/model/series.js";
import type {
  VpvrLayerData,
  VolumeLayerData,
} from "../../../core/indicator/model/volume-layers.js";
import { formatTimeLabel } from "../painters/projection.js";
import {
  indicatorValueLabels,
  lastBarValue,
} from "../painters/axis-labels.js";
import type {
  NativeFrame,
  NativeIndicatorScene,
  NativePane,
} from "../painters/projection.js";
import type {
  Drawing,
  DrawingScene,
} from "../../../core/drawing/types.js";
import { drawingTool } from "../../../core/drawing/registry.js";
import {
  TEXT_BUBBLE_PAD_X,
  TEXT_BUBBLE_PAD_Y,
  drawingTextFontSize,
  drawingTextLines,
  textLineHeight,
} from "../../../core/drawing/text.js";
import {
  buildDrawingGeometry,
  type DrawingPrimitive,
  type DrawingProjection,
} from "../../../core/drawing/geometry.js";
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
      for (const pane of frame.panes) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, pane.bounds.top, frame.layout.plotWidth, pane.bounds.height);
        ctx.clip();
        paintIndicators(ctx, frame, pane);
        if (pane.kind === "price") {
          paintVolume(ctx, frame, pane);
          paintCandles(ctx, frame, pane, surface.dpr);
          paintVpvr(ctx, frame, pane);
          paintLastPrice(ctx, frame, pane);
        }
        ctx.restore();
      }
    } else if (layer === RENDER_LAYER_DRAWINGS) {
      paintDrawings(ctx, frame);
    } else if (layer === RENDER_LAYER_OVERLAY) {
      paintCrosshair(ctx, frame, surface.width);
      paintMeasurement(ctx, frame);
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
  if (scale.mode === "percent" && scale.base !== undefined && scale.base !== 0) {
    const base = scale.base;
    const pMin = ((scale.min - base) / base) * 100;
    const pMax = ((scale.max - base) / base) * 100;
    const step = niceStep((pMax - pMin) / count);
    const first = Math.ceil(pMin / step) * step;
    const ticks: number[] = [];
    for (let percent = first; percent <= pMax + step * 1e-6 && ticks.length < 128; percent += step) {
      ticks.push(base + (percent / 100) * base);
    }
    return ticks;
  }
  if (scale.log && scale.min > 0 && scale.max > scale.min) {
    const lo = Math.log10(scale.min);
    const hi = Math.log10(scale.max);
    const step = niceStep((hi - lo) / count);
    const first = Math.ceil(lo / step) * step;
    const ticks: number[] = [];
    for (let exponent = first; exponent <= hi + step * 1e-6 && ticks.length < 128; exponent += step) {
      ticks.push(10 ** exponent);
    }
    return ticks;
  }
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

  paintAxisValueLabels(ctx, frame);
}

function paintLastPrice(
  ctx: CanvasRenderingContext2D,
  frame: NativeFrame,
  pane: NativePane,
): void {
  if (!frame.labels.lastPriceLineVisible) return;
  const last = lastBarValue(frame.state.bars);
  if (last === null) return;
  const y = frame.coords.priceToY(last, pane.scale, pane.bounds);
  if (y < pane.bounds.top || y > pane.bounds.top + pane.bounds.height) return;
  const bar = frame.state.bars[frame.state.bars.length - 1];
  if (!bar) return;
  const color = frame.labels.lastPriceColor ??
    (bar.c >= bar.o ? frame.theme.up : frame.theme.down);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 1;
  setDash(ctx, frame.labels.lastPriceLineStyle);
  ctx.beginPath();
  ctx.moveTo(0, Math.round(y) + 0.5);
  ctx.lineTo(frame.layout.plotRight, Math.round(y) + 0.5);
  ctx.stroke();
  ctx.restore();
}

function paintAxisValueLabels(
  ctx: CanvasRenderingContext2D,
  frame: NativeFrame,
): void {
  const { layout, theme } = frame;
  const axisX = layout.plotRight;
  const axisWidth = layout.priceAxisW;
  ctx.save();
  ctx.beginPath();
  ctx.rect(axisX, layout.main.top, axisWidth, layout.plotBottom - layout.main.top);
  ctx.clip();

  if (frame.labels.indicatorValuesVisible) {
    for (const pane of frame.panes) {
      const labels = indicatorValueLabels(
        frame.indicators,
        pane.id,
        theme.up,
        theme.down,
      );
      for (const label of labels) {
        const y = frame.coords.priceToY(label.value, pane.scale, pane.bounds);
        if (y < pane.bounds.top + 7 || y > pane.bounds.top + pane.bounds.height - 7) continue;
        paintAxisChip(ctx, frame, axisX, axisWidth, y, label.value, pane.scale, label.color, false);
      }
    }
  }

  if (frame.labels.lastPriceLabelVisible) {
    const last = lastBarValue(frame.state.bars);
    const pricePane = frame.panes.find((pane) => pane.kind === "price");
    const bar = frame.state.bars[frame.state.bars.length - 1];
    if (last !== null && pricePane && bar) {
      const y = frame.coords.priceToY(last, pricePane.scale, pricePane.bounds);
      if (y >= pricePane.bounds.top && y <= pricePane.bounds.top + pricePane.bounds.height) {
        const color = frame.labels.lastPriceColor ??
          (bar.c >= bar.o ? theme.up : theme.down);
        paintAxisChip(
          ctx,
          frame,
          axisX,
          axisWidth,
          clamp(y, pricePane.bounds.top + 9, pricePane.bounds.top + pricePane.bounds.height - 9),
          last,
          pricePane.scale,
          color,
          true,
        );
      }
    }
  }

  ctx.restore();
}

function paintAxisChip(
  ctx: CanvasRenderingContext2D,
  frame: NativeFrame,
  axisX: number,
  axisWidth: number,
  y: number,
  value: number,
  scale: PriceScale,
  color: string,
  filled: boolean,
): void {
  const chipWidth = Math.max(48, axisWidth - 10);
  const chipHeight = filled ? 18 : 14;
  const left = axisX + 5;
  const top = y - chipHeight / 2;
  ctx.save();
  ctx.beginPath();
  ctx.rect(axisX, top - 2, axisWidth, chipHeight + 4);
  ctx.clip();
  ctx.fillStyle = filled ? color : frame.theme.chip;
  ctx.fillRect(left, top, chipWidth, chipHeight);
  if (!filled) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.strokeRect(left + 0.5, top + 0.5, chipWidth - 1, chipHeight - 1);
  }
  ctx.fillStyle = filled ? frame.theme.chipText : color;
  ctx.font = filled
    ? "600 10.5px ui-sans-serif, system-ui, -apple-system, sans-serif"
    : "600 9.5px ui-sans-serif, system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(formatPrice(value, scale), left + chipWidth / 2, y);
  ctx.restore();
}

function paintIndicators(
  ctx: CanvasRenderingContext2D,
  frame: NativeFrame,
  pane: NativePane,
): void {
  for (const indicator of frame.indicators) {
    if (indicator.paneId !== pane.id) continue;
    paintIndicator(ctx, frame, pane, indicator);
  }
}

function paintIndicator(
  ctx: CanvasRenderingContext2D,
  frame: NativeFrame,
  pane: NativePane,
  indicator: NativeIndicatorScene,
): void {
  const output = indicator.output;
  for (const background of output.backgrounds ?? []) {
    const from = frame.coords.timeToLogical(background.from);
    const to = frame.coords.timeToLogical(background.to);
    if (!Number.isFinite(from) || !Number.isFinite(to)) continue;
    const x = frame.coords.logicalToX(Math.min(from, to));
    const width = Math.max(1, frame.coords.logicalToX(Math.max(from, to)) - x);
    ctx.fillStyle = background.color;
    ctx.fillRect(x, pane.bounds.top, width, pane.bounds.height);
  }

  for (const fill of output.fills ?? []) {
    const from = findPoints(output.series, fill.fromSeriesId);
    const to = findPoints(output.series, fill.toSeriesId);
    if (!from || !to) continue;
    paintFill(ctx, frame, pane, from, to, fill);
  }

  for (const series of output.series ?? []) {
    if (!seriesShownOn(series, "pane")) continue;
    paintSeries(ctx, frame, pane, series);
  }

  for (const line of output.lines ?? []) {
    const x1 = line.xloc === "bar_time"
      ? frame.coords.timeToLogical(line.x1)
      : line.x1;
    const x2 = line.xloc === "bar_time"
      ? frame.coords.timeToLogical(line.x2)
      : line.x2;
    ctx.save();
    ctx.strokeStyle = line.color ?? frame.theme.text;
    ctx.lineWidth = Math.max(0.5, line.width);
    setDash(ctx, line.style);
    ctx.beginPath();
    ctx.moveTo(frame.coords.logicalToX(x1), frame.coords.priceToY(line.y1, pane.scale, pane.bounds));
    ctx.lineTo(frame.coords.logicalToX(x2), frame.coords.priceToY(line.y2, pane.scale, pane.bounds));
    ctx.stroke();
    ctx.restore();
  }

  for (const polyline of output.polylines ?? []) {
    if (polyline.points.length < 2) continue;
    ctx.save();
    ctx.beginPath();
    for (let index = 0; index < polyline.points.length; index += 1) {
      const point = polyline.points[index];
      if (!point) continue;
      const logical = point.xloc === "bar_time"
        ? frame.coords.timeToLogical(point.x)
        : point.x;
      const x = frame.coords.logicalToX(logical);
      const y = frame.coords.priceToY(point.price, pane.scale, pane.bounds);
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    if (polyline.fillColor) {
      ctx.closePath();
      ctx.fillStyle = polyline.fillColor;
      ctx.fill();
    }
    if (polyline.lineColor) {
      ctx.strokeStyle = polyline.lineColor;
      ctx.lineWidth = Math.max(0.5, polyline.lineWidth);
      setDash(ctx, polyline.lineStyle);
      ctx.stroke();
    }
    ctx.restore();
  }

  for (const box of output.boxes ?? []) {
    const left = frame.coords.logicalToX(
      box.xloc === "bar_time" ? frame.coords.timeToLogical(box.left) : box.left,
    );
    const right = frame.coords.logicalToX(
      box.xloc === "bar_time" ? frame.coords.timeToLogical(box.right) : box.right,
    );
    const top = frame.coords.priceToY(box.top, pane.scale, pane.bounds);
    const bottom = frame.coords.priceToY(box.bottom, pane.scale, pane.bounds);
    if (box.bgColor) {
      ctx.fillStyle = box.bgColor;
      ctx.fillRect(Math.min(left, right), Math.min(top, bottom), Math.abs(right - left), Math.abs(bottom - top));
    }
    if (box.borderColor && box.borderWidth > 0) {
      ctx.strokeStyle = box.borderColor;
      ctx.lineWidth = box.borderWidth;
      setDash(ctx, box.borderStyle);
      ctx.strokeRect(Math.min(left, right), Math.min(top, bottom), Math.abs(right - left), Math.abs(bottom - top));
      setDash(ctx, undefined);
    }
    if (box.text) {
      ctx.fillStyle = box.textColor ?? frame.theme.text;
      ctx.font = frame.theme.font;
      ctx.textAlign = box.hAlign;
      ctx.textBaseline = box.vAlign === "top" ? "top" : box.vAlign === "bottom" ? "bottom" : "middle";
      ctx.fillText(
        box.text,
        box.hAlign === "left" ? Math.min(left, right) + 3 : box.hAlign === "right" ? Math.max(left, right) - 3 : (left + right) / 2,
        box.vAlign === "top" ? Math.min(top, bottom) + 3 : box.vAlign === "bottom" ? Math.max(top, bottom) - 3 : (top + bottom) / 2,
      );
    }
  }

  for (const label of output.labels ?? []) {
    const x = frame.coords.logicalToX(
      label.xloc === "bar_time" ? frame.coords.timeToLogical(label.x) : label.x,
    );
    const y = label.yloc === "abovebar"
      ? pane.bounds.top + 12
      : label.yloc === "belowbar"
        ? pane.bounds.top + pane.bounds.height - 12
        : label.yloc === "top"
          ? pane.bounds.top + 12
          : label.yloc === "bottom"
            ? pane.bounds.top + pane.bounds.height - 12
            : frame.coords.priceToY(label.y, pane.scale, pane.bounds);
    if (label.color && label.color !== "#00000000") {
      ctx.fillStyle = label.color;
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    if (label.text) {
      ctx.fillStyle = label.textColor ?? frame.theme.text;
      ctx.font = frame.theme.font;
      ctx.textAlign = label.textAlign;
      ctx.textBaseline = "middle";
      ctx.fillText(label.text, x, y - 6);
    }
  }

  for (const linefill of output.linefills ?? []) {
    const line1 = linefill.line1;
    const line2 = linefill.line2;
    const x1 = frame.coords.logicalToX(line1.xloc === "bar_time" ? frame.coords.timeToLogical(line1.x1) : line1.x1);
    const x2 = frame.coords.logicalToX(line1.xloc === "bar_time" ? frame.coords.timeToLogical(line1.x2) : line1.x2);
    const y1 = frame.coords.priceToY(line1.y1, pane.scale, pane.bounds);
    const y2 = frame.coords.priceToY(line1.y2, pane.scale, pane.bounds);
    const x3 = frame.coords.logicalToX(line2.xloc === "bar_time" ? frame.coords.timeToLogical(line2.x1) : line2.x1);
    const x4 = frame.coords.logicalToX(line2.xloc === "bar_time" ? frame.coords.timeToLogical(line2.x2) : line2.x2);
    const y3 = frame.coords.priceToY(line2.y1, pane.scale, pane.bounds);
    const y4 = frame.coords.priceToY(line2.y2, pane.scale, pane.bounds);
    ctx.fillStyle = linefill.color ?? "rgba(91,156,246,0.15)";
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x4, y4);
    ctx.lineTo(x3, y3);
    ctx.closePath();
    ctx.fill();
  }

  for (const table of output.tables ?? []) {
    const width = Math.min(frame.layout.plotWidth * 0.4, table.columns * 72);
    const height = Math.min(pane.bounds.height * 0.5, table.rows * 20);
    const left = table.position.includes("left")
      ? 4
      : table.position.includes("center")
        ? (frame.layout.plotWidth - width) / 2
        : frame.layout.plotWidth - width - 4;
    const top = table.position.includes("top")
      ? pane.bounds.top + 4
      : table.position.includes("middle")
        ? pane.bounds.top + (pane.bounds.height - height) / 2
        : pane.bounds.top + pane.bounds.height - height - 4;
    ctx.fillStyle = table.bgColor ?? "rgba(12,17,22,0.75)";
    ctx.fillRect(left, top, width, height);
    ctx.strokeStyle = table.frameColor ?? frame.theme.grid;
    ctx.lineWidth = Math.max(1, table.frameWidth);
    ctx.strokeRect(left, top, width, height);
    const cellWidth = width / Math.max(1, table.columns);
    const cellHeight = height / Math.max(1, table.rows);
    for (let row = 0; row < table.cells.length; row += 1) {
      const cells = table.cells[row] ?? [];
      for (let column = 0; column < cells.length; column += 1) {
        const cell = cells[column];
        if (!cell) continue;
        if (cell.bgColor) {
          ctx.fillStyle = cell.bgColor;
          ctx.fillRect(left + column * cellWidth, top + row * cellHeight, cellWidth, cellHeight);
        }
        if (cell.text) {
          ctx.fillStyle = cell.textColor ?? frame.theme.text;
          ctx.font = frame.theme.font;
          ctx.textAlign = cell.hAlign;
          ctx.textBaseline = "middle";
          ctx.fillText(
            cell.text,
            left + column * cellWidth + (cell.hAlign === "left" ? 3 : cell.hAlign === "right" ? cellWidth - 3 : cellWidth / 2),
            top + row * cellHeight + cellHeight / 2,
          );
        }
      }
    }
  }

  for (const priceLine of output.priceLines ?? []) {
    const y = frame.coords.priceToY(priceLine.price, pane.scale, pane.bounds);
    if (y < pane.bounds.top || y > pane.bounds.top + pane.bounds.height) continue;
    ctx.save();
    ctx.strokeStyle = priceLine.color ?? frame.theme.muted;
    ctx.lineWidth = priceLine.width ?? 1;
    setDash(ctx, priceLine.lineStyle);
    ctx.beginPath();
    ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(frame.layout.plotRight, Math.round(y) + 0.5);
    ctx.stroke();
    ctx.restore();
  }
}

function paintFill(
  ctx: CanvasRenderingContext2D,
  frame: NativeFrame,
  pane: NativePane,
  from: readonly { value: number | null }[],
  to: readonly { value: number | null }[],
  fill: { color?: string; colors?: Array<string | null> },
): void {
  const range = visibleIndexRange(frame, Math.min(from.length, to.length));
  let started = false;
  ctx.beginPath();
  for (let index = range.from; index <= range.to; index += 1) {
    const top = from[index]?.value;
    const bottom = to[index]?.value;
    if (top == null || bottom == null || !Number.isFinite(top) || !Number.isFinite(bottom)) {
      started = false;
      continue;
    }
    const x = frame.coords.logicalToX(index);
    const y = frame.coords.priceToY(top, pane.scale, pane.bounds);
    if (!started) {
      ctx.moveTo(x, y);
      started = true;
    } else {
      ctx.lineTo(x, y);
    }
  }
  for (let index = range.to; index >= range.from; index -= 1) {
    const top = from[index]?.value;
    const bottom = to[index]?.value;
    if (top == null || bottom == null || !Number.isFinite(top) || !Number.isFinite(bottom)) {
      continue;
    }
    ctx.lineTo(
      frame.coords.logicalToX(index),
      frame.coords.priceToY(bottom, pane.scale, pane.bounds),
    );
  }
  ctx.closePath();
  ctx.fillStyle = fill.color ?? "rgba(91,156,246,0.1)";
  ctx.fill();
}

function paintSeries(
  ctx: CanvasRenderingContext2D,
  frame: NativeFrame,
  pane: NativePane,
  series: SeriesSpec,
): void {
  if ("points" in series) {
    paintLineLike(ctx, frame, pane, series);
  } else if ("bars" in series) {
    paintCandleSeries(ctx, frame, pane, series);
  } else if ("markers" in series) {
    paintMarkers(ctx, frame, pane, series);
  }
}

function paintLineLike(
  ctx: CanvasRenderingContext2D,
  frame: NativeFrame,
  pane: NativePane,
  series: Extract<SeriesSpec, { points: unknown }>,
): void {
  const range = visibleIndexRange(frame, series.points.length);
  const baseValue = series.style.base ?? 0;
  const baseY = frame.coords.priceToY(baseValue, pane.scale, pane.bounds);
  const width = Math.max(1, Math.floor(frame.coords.bodySpacing() * 0.9));

  if (series.kind === "histogram" || series.kind === "columns") {
    for (let index = range.from; index <= range.to; index += 1) {
      const point = series.points[index];
      if (point?.value == null || !Number.isFinite(point.value)) continue;
      const x = frame.coords.logicalToX(index);
      const y = frame.coords.priceToY(point.value, pane.scale, pane.bounds);
      ctx.fillStyle = point.color ?? series.style.color;
      ctx.fillRect(x - width / 2, Math.min(y, baseY), width, Math.max(1, Math.abs(baseY - y)));
    }
    return;
  }

  if (series.kind === "circles" || series.kind === "cross") {
    for (let index = range.from; index <= range.to; index += 1) {
      const point = series.points[index];
      if (point?.value == null || !Number.isFinite(point.value)) continue;
      const x = frame.coords.logicalToX(index);
      const y = frame.coords.priceToY(point.value, pane.scale, pane.bounds);
      ctx.fillStyle = point.color ?? series.style.color;
      if (series.kind === "circles") {
        ctx.beginPath();
        ctx.arc(x, y, 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(x - 2, y - 0.5, 4, 1);
        ctx.fillRect(x - 0.5, y - 2, 1, 4);
      }
    }
    return;
  }

  if (series.kind === "area") {
    ctx.beginPath();
    let started = false;
    let lastX = 0;
    for (let index = range.from; index <= range.to; index += 1) {
      const point = series.points[index];
      if (point?.value == null || !Number.isFinite(point.value)) continue;
      const x = frame.coords.logicalToX(index);
      const y = frame.coords.priceToY(point.value, pane.scale, pane.bounds);
      if (!started) {
        ctx.moveTo(x, baseY);
        ctx.lineTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
      lastX = x;
    }
    if (started) {
      ctx.lineTo(lastX, baseY);
      ctx.closePath();
      ctx.globalAlpha = 0.18;
      ctx.fillStyle = series.style.color;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  ctx.save();
  ctx.strokeStyle = series.style.color;
  ctx.lineWidth = Math.max(0.5, series.style.width ?? 1);
  setDash(ctx, series.style.lineStyle);
  ctx.beginPath();
  let started = false;
  for (let index = range.from; index <= range.to; index += 1) {
    const point = series.points[index];
    if (point?.value == null || !Number.isFinite(point.value)) {
      started = false;
      continue;
    }
    const x = frame.coords.logicalToX(index);
    const y = frame.coords.priceToY(point.value, pane.scale, pane.bounds);
    if (!started) {
      ctx.moveTo(x, y);
      started = true;
    } else if (series.kind === "step") {
      const previous = series.points[index - 1]?.value;
      if (previous != null && Number.isFinite(previous)) {
        ctx.lineTo(x, frame.coords.priceToY(previous, pane.scale, pane.bounds));
      }
      ctx.lineTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
  }
  ctx.stroke();
  ctx.restore();
}

function paintCandleSeries(
  ctx: CanvasRenderingContext2D,
  frame: NativeFrame,
  pane: NativePane,
  series: Extract<SeriesSpec, { bars: unknown }>,
): void {
  const range = visibleIndexRange(frame, series.bars.length);
  for (let index = range.from; index <= range.to; index += 1) {
    const bar = series.bars[index];
    if (!bar) continue;
    const x = frame.coords.logicalToX(index);
    const geometry = candleGeometry(x, frame.coords.bodySpacing(), 1);
    if (!geometry) continue;
    const color = bar.close >= bar.open
      ? series.style?.up ?? frame.theme.up
      : series.style?.down ?? frame.theme.down;
    const yHigh = frame.coords.priceToY(bar.high, pane.scale, pane.bounds);
    const yLow = frame.coords.priceToY(bar.low, pane.scale, pane.bounds);
    const top = Math.min(
      frame.coords.priceToY(bar.open, pane.scale, pane.bounds),
      frame.coords.priceToY(bar.close, pane.scale, pane.bounds),
    );
    const bottom = Math.max(
      frame.coords.priceToY(bar.open, pane.scale, pane.bounds),
      frame.coords.priceToY(bar.close, pane.scale, pane.bounds),
    );
    ctx.fillStyle = color;
    ctx.fillRect(geometry.wickLeft, yHigh, geometry.wickWidth, Math.max(0, yLow - yHigh));
    ctx.fillRect(geometry.left, top, geometry.bodyWidth, Math.max(1, bottom - top));
  }
}

function paintMarkers(
  ctx: CanvasRenderingContext2D,
  frame: NativeFrame,
  pane: NativePane,
  series: Extract<SeriesSpec, { markers: unknown }>,
): void {
  for (const marker of series.markers) {
    const index = frame.coords.timeToLogical(marker.time);
    if (!Number.isFinite(index)) continue;
    const x = frame.coords.logicalToX(index);
    const y =
      marker.position === "aboveBar"
        ? pane.bounds.top + 10
        : marker.position === "belowBar"
          ? pane.bounds.top + pane.bounds.height - 10
          : frame.coords.priceToY(0, pane.scale, pane.bounds);
    ctx.fillStyle = marker.color;
    if (marker.shape === "circle") {
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();
    } else if (marker.shape === "square") {
      ctx.fillRect(x - 3, y - 3, 6, 6);
    } else if (marker.shape === "diamond") {
      ctx.beginPath();
      ctx.moveTo(x, y - 5);
      ctx.lineTo(x + 4, y);
      ctx.lineTo(x, y + 5);
      ctx.lineTo(x - 4, y);
      ctx.closePath();
      ctx.fill();
    } else if (marker.shape === "cross" || marker.shape === "xcross") {
      ctx.fillRect(x - 4, y - 0.5, 8, 1);
      ctx.fillRect(x - 0.5, y - 4, 1, 8);
    } else {
      ctx.beginPath();
      if (marker.shape === "arrowDown" || marker.shape === "triangleDown") {
        ctx.moveTo(x, y + 4);
        ctx.lineTo(x + 4, y - 3);
        ctx.lineTo(x - 4, y - 3);
      } else {
        ctx.moveTo(x, y - 4);
        ctx.lineTo(x + 4, y + 3);
        ctx.lineTo(x - 4, y + 3);
      }
      ctx.closePath();
      ctx.fill();
    }
    if (marker.text) {
      ctx.fillStyle = frame.theme.text;
      ctx.font = frame.theme.font;
      ctx.textAlign = "center";
      ctx.textBaseline = marker.position === "aboveBar" ? "bottom" : "top";
      ctx.fillText(marker.text, x, marker.position === "aboveBar" ? y - 6 : y + 6);
    }
  }
}

function paintVolume(
  ctx: CanvasRenderingContext2D,
  frame: NativeFrame,
  pane: NativePane,
): void {
  const data = frame.nativeData.get("volume") as VolumeLayerData | undefined;
  if (!data) return;
  const range = visibleIndexRange(frame, frame.state.bars.length);
  let max = 0;
  for (let index = range.from; index <= range.to; index += 1) {
    max = Math.max(max, frame.state.bars[index]?.v ?? 0);
  }
  if (max <= 0) return;
  const height = pane.bounds.height * data.heightFrac;
  const bottom = pane.bounds.top + pane.bounds.height;
  const width = Math.max(1, frame.coords.bodySpacing() * 0.9);
  for (let index = range.from; index <= range.to; index += 1) {
    const bar = frame.state.bars[index];
    if (!bar) continue;
    const x = frame.coords.logicalToX(index);
    const barHeight = (bar.v / max) * height;
    ctx.fillStyle = bar.c >= bar.o ? data.upColor : data.downColor;
    ctx.fillRect(x - width / 2, bottom - barHeight, width, barHeight);
  }
}

function paintVpvr(
  ctx: CanvasRenderingContext2D,
  frame: NativeFrame,
  pane: NativePane,
): void {
  const data = frame.nativeData.get("vpvr") as VpvrLayerData | undefined;
  if (!data) return;
  const range = visibleIndexRange(frame, frame.state.bars.length);
  if (range.to < range.from) return;
  let low = Infinity;
  let high = -Infinity;
  for (let index = range.from; index <= range.to; index += 1) {
    const bar = frame.state.bars[index];
    if (!bar) continue;
    low = Math.min(low, bar.l);
    high = Math.max(high, bar.h);
  }
  if (!Number.isFinite(low) || !Number.isFinite(high)) return;
  const rows = Math.max(2, data.rows);
  const width = high === low ? 0.01 : (high - low) / rows;
  const bins = Array.from({ length: rows }, () => ({ up: 0, down: 0 }));
  for (let index = range.from; index <= range.to; index += 1) {
    const bar = frame.state.bars[index];
    if (!bar) continue;
    const bucket = Math.max(
      0,
      Math.min(rows - 1, Math.floor((((bar.h + bar.l + bar.c) / 3) - low) / width)),
    );
    const bin = bins[bucket];
    if (!bin) continue;
    if (bar.c >= bar.o) bin.up += bar.v;
    else bin.down += bar.v;
  }
  let max = 0;
  for (const bin of bins) max = Math.max(max, bin.up + bin.down);
  if (max <= 0) return;
  const plotWidth = frame.layout.plotWidth * data.widthFrac;
  for (let row = 0; row < bins.length; row += 1) {
    const bin = bins[row];
    if (!bin) continue;
    const price = low + width * (row + 0.5);
    const y = frame.coords.priceToY(price, pane.scale, pane.bounds);
    const total = bin.up + bin.down;
    const barWidth = (total / max) * plotWidth;
    ctx.fillStyle = bin.up >= bin.down ? data.upColor : data.downColor;
    ctx.globalAlpha = 0.55;
    ctx.fillRect(frame.layout.plotRight - barWidth, y - 1, barWidth, 2);
  }
  ctx.globalAlpha = 1;
  if (data.showPoc) {
    let poc = 0;
    for (let row = 1; row < bins.length; row += 1) {
      const current = bins[row];
      const best = bins[poc];
      if (current && best && current.up + current.down > best.up + best.down) poc = row;
    }
    const y = frame.coords.priceToY(low + width * (poc + 0.5), pane.scale, pane.bounds);
    ctx.strokeStyle = frame.theme.text;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(frame.layout.plotRight - plotWidth, y);
    ctx.lineTo(frame.layout.plotRight, y);
    ctx.stroke();
  }
}

function findPoints(
  series: readonly SeriesSpec[] | undefined,
  id: string,
): readonly { value: number | null }[] | null {
  for (const candidate of series ?? []) {
    if (candidate.id === id && "points" in candidate) return candidate.points;
  }
  return null;
}

function visibleIndexRange(
  frame: NativeFrame,
  length: number,
): { from: number; to: number } {
  const range = frame.coords.visibleLogicalRange();
  return {
    from: Math.max(0, Math.floor(range.from)),
    to: Math.min(length - 1, Math.ceil(range.to)),
  };
}

function setDash(
  ctx: CanvasRenderingContext2D,
  style: "solid" | "dashed" | "dotted" | undefined,
): void {
  ctx.setLineDash(style === "dashed" ? [5, 3] : style === "dotted" ? [1, 3] : []);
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
  const colorOverrides = new Map<number, string>();
  for (const indicator of frame.indicators) {
    for (const override of indicator.output.barColors ?? []) {
      const color = override.bodyColor ?? override.color;
      if (color) colorOverrides.set(override.time, color);
    }
  }

  for (let index = from; index <= to; index += 1) {
    const bar = state.bars[index];
    if (!bar) continue;
    const x = coords.logicalToX(index);
    if (x < -20 || x > frame.layout.plotWidth + 20) continue;
    const geometry = candleGeometry(x, spacing, hpr);
    if (!geometry) continue;
    const color = colorOverrides.get(bar.t) ?? (bar.c >= bar.o ? theme.up : theme.down);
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

function paintDrawings(ctx: CanvasRenderingContext2D, frame: NativeFrame): void {
  const scene = frame.drawings;
  for (const drawing of scene.drawings) {
    paintDrawing(ctx, frame, drawing, false);
  }
  if (scene.preview) paintDrawing(ctx, frame, scene.preview, true);
  for (const drawing of scene.drawings) {
    if (drawing.id === scene.editingTextId) continue;
    if (drawing.id !== scene.selectedId && drawing.id !== scene.hoveredId) continue;
    paintDrawingHandles(ctx, frame, drawing);
  }
  if (scene.preview) paintDrawingHandles(ctx, frame, scene.preview);
}

function paintDrawing(
  ctx: CanvasRenderingContext2D,
  frame: NativeFrame,
  drawing: Drawing,
  preview: boolean,
): void {
  const pane = frame.panes.find((item) => item.id === drawing.paneId);
  if (!pane) return;
  const geometry = buildDrawingGeometry(drawing, drawingProjection(frame, pane));
  if (!geometry.visible) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, pane.bounds.top, frame.layout.plotWidth, pane.bounds.height);
  ctx.clip();
  if (preview) ctx.globalAlpha = 0.72;
  const tool = drawingTool(drawing.type);
  if (tool.alpha !== undefined) ctx.globalAlpha *= tool.alpha;

  if (geometry.fill && geometry.fill.length > 2 && drawing.style.fillColor) {
    ctx.beginPath();
    const [first, ...rest] = geometry.fill;
    if (first) {
      ctx.moveTo(first.x, first.y);
      for (const point of rest) ctx.lineTo(point.x, point.y);
      ctx.closePath();
      ctx.globalAlpha = preview ? 0.35 : drawing.style.fillOpacity ?? 0.2;
      ctx.fillStyle = drawing.style.fillColor;
      ctx.fill();
      ctx.globalAlpha = preview ? 0.72 : 1;
    }
  }

  for (const primitive of geometry.primitives) {
    paintDrawingPrimitive(ctx, frame, drawing, primitive);
  }
  ctx.restore();
}

function paintDrawingPrimitive(
  ctx: CanvasRenderingContext2D,
  frame: NativeFrame,
  drawing: Drawing,
  primitive: DrawingPrimitive,
): void {
  const style = drawing.style;
  const alpha = ctx.globalAlpha;
  ctx.strokeStyle = style.color;
  ctx.fillStyle = style.color;
  ctx.lineWidth = Math.max(1, style.width);
  if (primitive.kind === "line") {
    setDash(ctx, primitive.dashed ? "dashed" : style.lineStyle);
    ctx.strokeStyle = primitive.color ?? style.color;
    ctx.beginPath();
    ctx.moveTo(primitive.a.x, primitive.a.y);
    ctx.lineTo(primitive.b.x, primitive.b.y);
    ctx.stroke();
    setDash(ctx, undefined);
    return;
  }
  if (primitive.kind === "polyline") {
    setDash(ctx, style.lineStyle);
    const tool = drawingTool(drawing.type);
    ctx.lineCap = tool.lineCap ?? "butt";
    ctx.lineJoin = tool.lineJoin ?? "miter";
    ctx.beginPath();
    const [first, ...rest] = primitive.points;
    if (first) {
      ctx.moveTo(first.x, first.y);
      for (const point of rest) ctx.lineTo(point.x, point.y);
      if (primitive.closed) ctx.closePath();
      ctx.stroke();
    }
    setDash(ctx, undefined);
    return;
  }
  if (primitive.kind === "box") {
    const { left, top, right, bottom } = primitive.rect;
    if (primitive.fill) {
      const fill = primitive.fillColor ?? style.fillColor;
      if (fill) {
        ctx.fillStyle = fill;
        ctx.globalAlpha = alpha * (primitive.fillOpacity ?? style.fillOpacity ?? 1);
        ctx.fillRect(left, top, right - left, bottom - top);
        ctx.globalAlpha = alpha;
      }
    }
    if (primitive.stroke !== false) {
      ctx.strokeStyle = primitive.strokeColor ?? style.color;
      ctx.lineWidth = Math.max(1, style.width);
      setDash(ctx, style.lineStyle);
      ctx.strokeRect(left, top, right - left, bottom - top);
      setDash(ctx, undefined);
    }
    return;
  }
  if (primitive.kind === "ellipse") {
    ctx.beginPath();
    ctx.ellipse(primitive.center.x, primitive.center.y, primitive.rx, primitive.ry, primitive.rotation, 0, Math.PI * 2);
    if (style.fillColor) {
      ctx.fillStyle = style.fillColor;
      ctx.globalAlpha = alpha * (style.fillOpacity ?? 1);
      ctx.fill();
      ctx.globalAlpha = alpha;
    }
    ctx.strokeStyle = style.color;
    ctx.lineWidth = Math.max(1, style.width);
    ctx.stroke();
    return;
  }
  if (primitive.kind === "arc") {
    ctx.beginPath();
    ctx.arc(primitive.center.x, primitive.center.y, primitive.radius, primitive.startAngle, primitive.endAngle);
    ctx.strokeStyle = style.color;
    ctx.lineWidth = Math.max(1, style.width);
    ctx.stroke();
    return;
  }
  if (primitive.kind === "glyph") {
    const [first, ...rest] = primitive.points;
    if (first) {
      ctx.beginPath();
      ctx.moveTo(first.x, first.y);
      for (const point of rest) ctx.lineTo(point.x, point.y);
      ctx.closePath();
      ctx.fillStyle = style.color;
      ctx.fill();
    }
    return;
  }
  if (primitive.kind === "bubble") {
    const { left, top, right, bottom } = primitive.rect;
    const radius = 4;
    ctx.beginPath();
    if (primitive.tail) {
      ctx.moveTo(primitive.tail.x, primitive.tail.y);
      ctx.lineTo(
        Math.max(left, Math.min(right, primitive.tail.x)),
        primitive.tail.y < top ? top : bottom,
      );
    }
    ctx.moveTo(left + radius, top);
    ctx.lineTo(right - radius, top);
    ctx.quadraticCurveTo(right, top, right, top + radius);
    ctx.lineTo(right, bottom - radius);
    ctx.quadraticCurveTo(right, bottom, right - radius, bottom);
    ctx.lineTo(left + radius, bottom);
    ctx.quadraticCurveTo(left, bottom, left, bottom - radius);
    ctx.lineTo(left, top + radius);
    ctx.quadraticCurveTo(left, top, left + radius, top);
    ctx.closePath();
    ctx.fillStyle = style.fillColor ?? style.color;
    ctx.globalAlpha = alpha * (style.fillOpacity ?? 1);
    ctx.fill();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = style.color;
    ctx.stroke();
    const fontSize = drawingTextFontSize(style.textSize);
    const lineHeight = textLineHeight(fontSize);
    const lines = drawingTextLines(primitive.text, "");
    ctx.fillStyle = style.textColor ?? frame.theme.text;
    ctx.font = `${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
    ctx.textAlign = primitive.align;
    ctx.textBaseline = "top";
    const textX =
      primitive.align === "center"
        ? (left + right) / 2
        : primitive.align === "right"
          ? right - TEXT_BUBBLE_PAD_X
          : left + TEXT_BUBBLE_PAD_X;
    lines.forEach((line, index) => {
      ctx.fillText(line, textX, top + TEXT_BUBBLE_PAD_Y + index * lineHeight);
    });
    return;
  }
  if (primitive.kind === "stamp") {
    ctx.fillStyle = primitive.color ?? style.textColor ?? style.color;
    ctx.font = `${primitive.sizePx}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(primitive.glyph, primitive.x, primitive.y);
    return;
  }
  if (primitive.kind === "text") {
    if (drawing.id === frame.drawings.editingTextId) return;
    const fontSize = drawingTextFontSize(style.textSize);
    const lines = drawingTextLines(primitive.text, "");
    ctx.fillStyle = primitive.color ?? style.textColor ?? frame.theme.text;
    ctx.font = `${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
    ctx.textAlign = primitive.align;
    if (primitive.baseline === "top") {
      ctx.textBaseline = "top";
      const lineHeight = textLineHeight(fontSize);
      lines.forEach((line, index) => {
        ctx.fillText(line, primitive.x, primitive.y + index * lineHeight);
      });
    } else if (primitive.baseline === "middle") {
      ctx.textBaseline = "middle";
      const lineHeight = textLineHeight(fontSize);
      lines.forEach((line, index) => {
        ctx.fillText(line, primitive.x, primitive.y + index * lineHeight);
      });
    } else {
      ctx.textBaseline = "bottom";
      ctx.fillText(primitive.text, primitive.x, primitive.y);
    }
    return;
  }
  if (primitive.kind === "arrow") {
    ctx.save();
    ctx.translate(primitive.tip.x, primitive.tip.y);
    ctx.rotate(primitive.angle);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-primitive.size, primitive.size / 2);
    ctx.lineTo(-primitive.size, -primitive.size / 2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}


function paintDrawingHandles(
  ctx: CanvasRenderingContext2D,
  frame: NativeFrame,
  drawing: Drawing,
): void {
  const pane = frame.panes.find((item) => item.id === drawing.paneId);
  if (!pane) return;
  const geometry = buildDrawingGeometry(drawing, drawingProjection(frame, pane));
  if (!geometry.visible) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, pane.bounds.top, frame.layout.plotWidth, pane.bounds.height);
  ctx.clip();
  for (const handle of geometry.handles) {
    ctx.beginPath();
    ctx.arc(handle.x, handle.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = frame.theme.background;
    ctx.fill();
    ctx.strokeStyle = drawing.style.color;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  ctx.restore();
}

function drawingProjection(frame: NativeFrame, pane: NativePane): DrawingProjection {
  return {
    paneId: pane.id,
    pane: {
      left: 0,
      top: pane.bounds.top,
      right: frame.layout.plotWidth,
      bottom: pane.bounds.top + pane.bounds.height,
    },
    timeToX: (time) => frame.coords.timeToX(time),
    priceToY: (price) => frame.coords.priceToY(price, pane.scale, pane.bounds),
    bars: frame.state.bars,
  };
}

function paintMeasurement(ctx: CanvasRenderingContext2D, frame: NativeFrame): void {
  const measurement = frame.measurement;
  if (!measurement) return;
  const start = measurement.start;
  const end = measurement.end;
  const pane = paneAt(frame, start.y) ?? paneAt(frame, end.y);
  if (!pane) return;
  const startPrice = frame.coords.yToPrice(start.y, pane.scale, pane.bounds);
  const endPrice = frame.coords.yToPrice(end.y, pane.scale, pane.bounds);
  const startTime = frame.coords.logicalToTime(frame.coords.xToLogical(start.x));
  const endTime = frame.coords.logicalToTime(frame.coords.xToLogical(end.x));
  const delta = endPrice - startPrice;
  const percent = startPrice !== 0 ? (delta / startPrice) * 100 : 0;
  const up = delta >= 0;
  const color = up ? frame.theme.up : frame.theme.down;
  const left = Math.min(start.x, end.x);
  const right = Math.max(start.x, end.x);
  const top = Math.min(start.y, end.y);
  const bottom = Math.max(start.y, end.y);
  const midX = (start.x + end.x) / 2;
  const midY = (start.y + end.y) / 2;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, pane.bounds.top, frame.layout.plotWidth, pane.bounds.height);
  ctx.clip();

  ctx.globalAlpha = 0.12;
  ctx.fillStyle = color;
  ctx.fillRect(left, top, right - left, bottom - top);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(midX, start.y);
  ctx.lineTo(midX, end.y);
  ctx.moveTo(start.x, midY);
  ctx.lineTo(end.x, midY);
  ctx.stroke();
  ctx.setLineDash([]);

  const arrowY = up ? top : bottom;
  const direction = up ? 1 : -1;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(midX, arrowY);
  ctx.lineTo(midX - 5, arrowY + direction * 7);
  ctx.lineTo(midX + 5, arrowY + direction * 7);
  ctx.closePath();
  ctx.fill();

  const signed = (value: number): string => `${value >= 0 ? "+" : ""}${value.toFixed(2)}`;
  const hasTime = Number.isFinite(startTime) && Number.isFinite(endTime);
  const duration = hasTime ? formatMeasurementDuration(endTime - startTime) : "";
  const bars = hasTime
    ? frame.state.bars.filter((bar) => bar.t >= Math.min(startTime, endTime) && bar.t <= Math.max(startTime, endTime)).length
    : 0;
  const lines = [
    `${signed(delta)} (${signed(percent)}%)`,
    duration ? (bars > 0 ? `${bars} bars, ${duration}` : duration) : "",
  ];
  ctx.font = "12px ui-sans-serif, system-ui, -apple-system, sans-serif";
  const width = Math.max(20, ...lines.map((line) => ctx.measureText(line).width)) + 16;
  const lineHeight = 16;
  const height = lines.length * lineHeight + 8;
  const labelX = Math.max(8, Math.min(midX - width / 2, frame.layout.plotWidth - width - 8));
  let labelY = bottom + 8;
  if (labelY + height > pane.bounds.top + pane.bounds.height) labelY = top - height - 8;
  labelY = Math.max(pane.bounds.top + 8, labelY);
  ctx.fillStyle = frame.theme.background;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.rect(labelX, labelY, width, height);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = frame.theme.text;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const center = labelX + width / 2;
  lines.forEach((line, index) => {
    ctx.fillText(line, center, labelY + 8 + lineHeight / 2 + index * lineHeight);
  });
  ctx.restore();
}

function formatMeasurementDuration(ms: number): string {
  const duration = Math.abs(ms);
  const day = 86_400_000;
  const hour = 3_600_000;
  const minute = 60_000;
  if (duration >= day) {
    const days = Math.floor(duration / day);
    const hours = Math.round((duration % day) / hour);
    return hours ? `${days}d ${hours}h` : `${days}d`;
  }
  if (duration >= hour) {
    const hours = Math.floor(duration / hour);
    const minutes = Math.round((duration % hour) / minute);
    return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  if (duration >= minute) return `${Math.round(duration / minute)}m`;
  return `${Math.round(duration / 1000)}s`;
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
  if (scale.mode === "percent" && scale.base !== undefined && scale.base !== 0) {
    return `${(((price - scale.base) / scale.base) * 100).toFixed(2)}%`;
  }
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
