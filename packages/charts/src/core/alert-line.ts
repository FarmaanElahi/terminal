/**
 * Shared geometry for the price-alert line chip. The renderer paints it and the
 * chart controller uses the same rect for the trash hit target.
 */

import { clamp } from "./utils.js";
import type { PriceScale } from "./scale.js";
import type { ChartLayout } from "./types.js";

export interface AlertLineChip {
  /** Price level label, without the alert/symbol name. */
  text: string;
  /** Horizontal alert line. */
  lineY: number;
  /** Chip containing the price and trash affordance, in chart coordinates. */
  x: number;
  y: number;
  width: number;
  height: number;
  trash: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

export function alertLineChipVisible(
  chip: AlertLineChip,
  hover: { x: number; y: number } | null | undefined,
  tolerance = 6,
): boolean {
  if (!hover) return false;
  if (Math.abs(hover.y - chip.lineY) <= tolerance) return true;
  return (
    hover.x >= chip.x &&
    hover.x <= chip.x + chip.width &&
    hover.y >= chip.y &&
    hover.y <= chip.y + chip.height
  );
}

export function alertLineChip(
  level: number,
  scale: PriceScale,
  layout: ChartLayout,
): AlertLineChip | null {
  if (!Number.isFinite(level)) return null;
  const lineY = scale.toY(level);
  const main = layout.main;
  if (lineY < main.top + 8 || lineY > main.bottom - 8) return null;
  const plotLeft = layout.plotLeft ?? 0;
  const plotRight = layout.plotRight;
  const text = scale.label(scale.project(level));
  const width = Math.max(64, Math.min(plotRight - plotLeft - 8, text.length * 6.4 + 38));
  const height = 18;
  const x = clamp(
    (plotLeft + plotRight) / 2 - width / 2,
    plotLeft + 4,
    Math.max(plotLeft + 4, plotRight - width - 4),
  );
  const y = clamp(lineY - height / 2, main.top + 2, Math.max(main.top + 2, main.bottom - height - 2));
  return {
    text,
    lineY,
    x,
    y,
    width,
    height,
    trash: {
      x: x + width - 19,
      y: y + 2,
      width: 15,
      height: 14,
    },
  };
}
