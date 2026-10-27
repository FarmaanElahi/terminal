import type { RendererLayout } from "../../../core/ports/IChartRenderer.js";
import type { NativeTheme } from "../theme.js";
import type { NativeProjection } from "./projection.js";

export function paintGrid(
  ctx: CanvasRenderingContext2D,
  layout: RendererLayout,
  projection: NativeProjection,
  theme: NativeTheme,
): void {
  const { plot, priceAxis, timeAxis } = layout;

  ctx.fillStyle = theme.axis;
  ctx.fillRect(priceAxis.left, priceAxis.top, priceAxis.width, priceAxis.height);
  ctx.fillRect(timeAxis.left, timeAxis.top, timeAxis.width, timeAxis.height);

  ctx.strokeStyle = theme.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const price of projection.priceTicks) {
    const y = Math.round(projection.yForPrice(price)) + 0.5;
    ctx.moveTo(plot.left, y);
    ctx.lineTo(plot.left + plot.width, y);
  }
  for (const tick of projection.timeTicks) {
    const x = Math.round(tick.x) + 0.5;
    ctx.moveTo(x, plot.top);
    ctx.lineTo(x, plot.top + plot.height);
  }
  ctx.stroke();
}
