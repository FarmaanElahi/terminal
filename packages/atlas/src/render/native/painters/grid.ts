import type { NativeFrame } from "./projection.js";

export function paintGrid(ctx: CanvasRenderingContext2D, frame: NativeFrame): void {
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
