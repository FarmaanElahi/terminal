import type { RendererLayout } from "../../../core/ports/IChartRenderer.js";
import type { NativeTheme } from "../theme.js";
import type { NativeProjection } from "./projection.js";

export function paintGrid(
  ctx: CanvasRenderingContext2D,
  layout: RendererLayout,
  projection: NativeProjection,
  theme: NativeTheme,
): void {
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
