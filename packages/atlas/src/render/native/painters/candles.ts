import type { RendererLayout } from "../../../core/ports/IChartRenderer.js";
import type { RenderScene } from "../scene/SceneBuilder.js";
import type { NativeTheme } from "../theme.js";
import type { NativeProjection } from "./projection.js";

export function paintCandles(
  ctx: CanvasRenderingContext2D,
  scene: RenderScene,
  layout: RendererLayout,
  projection: NativeProjection,
  theme: NativeTheme,
): void {
  const plot = layout.plot;
  const count = projection.to - projection.from + 1;
  const spacing = plot.width / count;
  const bodyWidth = Math.max(1, Math.floor(spacing * 0.68));

  ctx.lineWidth = 1;
  for (let index = projection.from; index <= projection.to; index += 1) {
    const bar = scene.bars[index];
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
