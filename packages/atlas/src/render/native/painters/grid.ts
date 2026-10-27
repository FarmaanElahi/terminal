import type { RendererLayout } from "../../../core/ports/IChartRenderer.js";
import type { ICanvas2DContext } from "../backend/ICanvas2DContext.js";
import type { NativeTheme } from "../theme.js";
import type { NativeProjection } from "./projection.js";

export function paintGrid(
  backend: ICanvas2DContext,
  layout: RendererLayout,
  projection: NativeProjection,
  theme: NativeTheme,
): void {
  const { plot, priceAxis, timeAxis } = layout;

  backend.setFill(theme.axis);
  backend.fillRect(priceAxis.left, priceAxis.top, priceAxis.width, priceAxis.height);
  backend.fillRect(timeAxis.left, timeAxis.top, timeAxis.width, timeAxis.height);

  backend.setStroke(theme.grid);
  backend.setLineWidth(1);
  backend.beginPath();
  for (const price of projection.priceTicks) {
    const y = Math.round(projection.yForPrice(price)) + 0.5;
    backend.moveTo(plot.left, y);
    backend.lineTo(plot.left + plot.width, y);
  }
  for (const tick of projection.timeTicks) {
    const x = Math.round(tick.x) + 0.5;
    backend.moveTo(x, plot.top);
    backend.lineTo(x, plot.top + plot.height);
  }
  backend.stroke();
}
