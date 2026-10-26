import type { ChartLayout, PaneRect } from "../core/types.js";

/** Lower chart band reserved for main-pane volume studies. */
export function studyBandRect(layout: ChartLayout): PaneRect {
  const height = Math.max(8, Math.min(layout.volumeHeight, layout.main.height));
  return {
    top: layout.main.bottom - height,
    bottom: layout.main.bottom,
    height,
  };
}
