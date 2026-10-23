/**
 * Shared bar-slot geometry for price bodies and column-based studies.
 *
 * Keeping this in one place prevents candle and volume bars from drifting to
 * different widths when the time scale zooms or a study applies a width
 * multiplier. The ratio leaves a consistent gap between neighbouring bars.
 */
export const BAR_WIDTH_RATIO = 0.66;
export const MAX_BAR_WIDTH = 13;

export function barSlotWidth(barSpacing: number, scale = 1): number {
  if (!Number.isFinite(barSpacing) || barSpacing <= 0) return 1;
  const factor = Number.isFinite(scale) && scale > 0 ? scale : 1;
  return Math.max(1, Math.min(MAX_BAR_WIDTH, barSpacing * BAR_WIDTH_RATIO * factor));
}

/**
 * Width for studies that intentionally fill their bar slot, such as volume.
 * Rounding up avoids sub-pixel seams between adjacent semi-transparent bars.
 */
export function fullBarSlotWidth(barSpacing: number): number {
  if (!Number.isFinite(barSpacing) || barSpacing <= 0) return 1;
  return Math.max(1, barSpacing);
}
