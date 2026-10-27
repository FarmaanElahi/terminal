import type { RendererLayout, RendererRect } from "../../core/ports/IChartRenderer.js";

const TOP = 8;
const TIME_AXIS_H = 28;

/** Pixel layout for the single main pane. Pure math; no DOM or canvas. */
export function computeChartLayout(width: number, height: number): RendererLayout {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const priceAxisW = w < 720 ? 56 : 64;
  const plotRight = Math.max(1, w - priceAxisW);
  const plotBottom = Math.max(1, h - TIME_AXIS_H);
  const plot: RendererRect = {
    left: 0,
    top: TOP,
    width: Math.max(1, plotRight),
    height: Math.max(1, plotBottom - TOP),
  };
  return {
    surface: { left: 0, top: 0, width: w, height: h },
    plot,
    priceAxis: {
      left: plotRight,
      top: 0,
      width: Math.max(1, priceAxisW),
      height: h,
    },
    timeAxis: {
      left: 0,
      top: plotBottom,
      width: w,
      height: Math.max(1, h - plotBottom),
    },
    panes: [{ id: "main", rect: plot }],
  };
}
