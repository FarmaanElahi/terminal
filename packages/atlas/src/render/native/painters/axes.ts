import type { RendererLayout } from "../../../core/ports/IChartRenderer.js";
import type { NativeTheme } from "../theme.js";
import type { NativeProjection } from "./projection.js";

export function paintAxes(
  ctx: CanvasRenderingContext2D,
  layout: RendererLayout,
  projection: NativeProjection,
  theme: NativeTheme,
): void {
  const { plot, priceAxis, timeAxis } = layout;

  ctx.font = theme.font;
  ctx.fillStyle = theme.muted;

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  for (const price of projection.priceTicks) {
    const y = projection.yForPrice(price);
    if (y < plot.top + 6 || y > plot.top + plot.height - 6) continue;
    ctx.fillText(formatPrice(price), priceAxis.left + 5, y);
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (const tick of projection.timeTicks) {
    ctx.fillText(tick.label, tick.x, timeAxis.top + 6);
  }
}

function formatPrice(price: number): string {
  const absolute = Math.abs(price);
  if (absolute >= 100) return price.toFixed(2);
  if (absolute >= 1) return price.toFixed(3);
  return price.toFixed(5);
}
