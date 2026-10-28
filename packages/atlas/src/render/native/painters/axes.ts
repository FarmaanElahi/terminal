import type { NativeFrame, NativeProjection } from "./projection.js";

export function paintAxes(ctx: CanvasRenderingContext2D, frame: NativeFrame): void {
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

function formatPrice(price: number, projection: NativeProjection): string {
  const span = projection.priceMax - projection.priceMin;
  if (span < 1) return price.toFixed(4);
  if (span < 10) return price.toFixed(3);
  if (span < 1000) return price.toFixed(2);
  return price.toFixed(0);
}
