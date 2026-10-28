import type { NativeFrame } from "./projection.js";

export function paintCandles(ctx: CanvasRenderingContext2D, frame: NativeFrame): void {
  const { state, viewport, projection, theme } = frame;
  if (!projection) return;
  const bodyWidth = Math.max(1, Math.floor(viewport.barSpacing * 0.68));

  ctx.lineWidth = 1;
  for (let index = projection.from; index <= projection.to; index += 1) {
    const bar = state.bars[index];
    if (!bar) continue;
    const color = bar.c >= bar.o ? theme.up : theme.down;
    const x = Math.round(projection.xForIndex(index)) + 0.5;
    const high = projection.yForPrice(bar.h);
    const low = projection.yForPrice(bar.l);
    const open = projection.yForPrice(bar.o);
    const close = projection.yForPrice(bar.c);

    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, high);
    ctx.lineTo(x, low);
    ctx.stroke();

    const top = Math.min(open, close);
    const height = Math.max(1, Math.abs(close - open));
    ctx.fillStyle = color;
    ctx.fillRect(x - bodyWidth / 2, top, bodyWidth, height);
  }
}
