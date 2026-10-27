import type { RendererLayout } from "../../../core/ports/IChartRenderer.js";
import type { ICanvas2DContext } from "../backend/ICanvas2DContext.js";
import type { NativeTheme } from "../theme.js";
import type { NativeProjection } from "./projection.js";

export function paintAxes(
  backend: ICanvas2DContext,
  layout: RendererLayout,
  projection: NativeProjection,
  theme: NativeTheme,
): void {
  const { plot, priceAxis, timeAxis } = layout;

  backend.setFont(theme.font);
  backend.setFill(theme.muted);

  backend.setTextAlign("left");
  backend.setTextBaseline("middle");
  for (const price of projection.priceTicks) {
    const y = projection.yForPrice(price);
    if (y < plot.top + 6 || y > plot.top + plot.height - 6) continue;
    backend.fillText(formatPrice(price), priceAxis.left + 5, y);
  }

  backend.setTextAlign("center");
  backend.setTextBaseline("top");
  for (const tick of projection.timeTicks) {
    backend.fillText(tick.label, tick.x, timeAxis.top + 6);
  }
}

function formatPrice(price: number): string {
  const absolute = Math.abs(price);
  if (absolute >= 100) return price.toFixed(2);
  if (absolute >= 1) return price.toFixed(3);
  return price.toFixed(5);
}
