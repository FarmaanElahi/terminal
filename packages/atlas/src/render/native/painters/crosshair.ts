import type { NativeFrame, NativeProjection } from "./projection.js";
import { formatTimeLabel } from "./projection.js";

export function paintCrosshair(ctx: CanvasRenderingContext2D, frame: NativeFrame): void {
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
    ctx.fillText(formatPrice(price, projection), plotRight + 5 + chipWidth / 2, chipY + chipHeight / 2);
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
    ctx.fillText(formatTimeLabel(bar.t), chipX + chipWidth / 2, plotBottom + 4 + chipHeight / 2);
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
