import type { RendererLayout } from "../../../core/ports/IChartRenderer.js";
import type { RenderScene } from "../scene/SceneBuilder.js";
import type { ICanvas2DContext } from "../backend/ICanvas2DContext.js";
import type { NativeTheme } from "../theme.js";
import type { NativeProjection } from "./projection.js";

export function paintCandles(
  backend: ICanvas2DContext,
  scene: RenderScene,
  layout: RendererLayout,
  projection: NativeProjection,
  theme: NativeTheme,
): void {
  const plot = layout.plot;
  const count = projection.to - projection.from + 1;
  const spacing = plot.width / count;
  const bodyWidth = Math.max(1, Math.floor(spacing * 0.68));

  backend.setLineWidth(1);
  for (let index = projection.from; index <= projection.to; index += 1) {
    const bar = scene.bars[index];
    if (!bar) continue;
    const color = bar.c >= bar.o ? theme.up : theme.down;
    const x = Math.round(projection.xForIndex(index)) + 0.5;
    const high = projection.yForPrice(bar.h);
    const low = projection.yForPrice(bar.l);
    const open = projection.yForPrice(bar.o);
    const close = projection.yForPrice(bar.c);

    backend.setStroke(color);
    backend.beginPath();
    backend.moveTo(x, high);
    backend.lineTo(x, low);
    backend.stroke();

    const top = Math.min(open, close);
    const height = Math.max(1, Math.abs(close - open));
    backend.setFill(color);
    backend.fillRect(
      x - bodyWidth / 2,
      top,
      bodyWidth,
      height,
    );
  }
}
