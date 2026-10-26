/**
 * Shared bar-slot geometry for price bodies and column-based studies.
 *
 * `barSlotWidth` remains the study/column width contract. Candles and bar
 * glyphs use the reference-aligned helpers below, which are based on the
 * full bar slot rather than a fixed ratio.
 */
export const BAR_WIDTH_RATIO = 0.66;
export const MAX_BAR_WIDTH = 13;

export function barSlotWidth(barSpacing: number, scale = 1): number {
  if (!Number.isFinite(barSpacing) || barSpacing <= 0) return 1;
  const factor = Number.isFinite(scale) && scale > 0 ? scale : 1;
  return Math.max(1, Math.min(MAX_BAR_WIDTH, barSpacing * BAR_WIDTH_RATIO * factor));
}

/**
 * Width for studies that intentionally fill their bar slot. Slot-width studies
 * may subtract a fixed `slotGap`; normal columns use `barSlotWidth` instead.
 */
export function fullBarSlotWidth(barSpacing: number): number {
  if (!Number.isFinite(barSpacing) || barSpacing <= 0) return 1;
  return Math.max(1, barSpacing);
}

/** Near-full columns with a fixed pixel gap; used by volume. */
export function gappedBarSlotWidth(barSpacing: number, gap = 1): number {
  return Math.max(1, fullBarSlotWidth(barSpacing) - Math.max(0, gap));
}

/**
 * reference platform's candle body width in device pixels.
 *
 * `t` is the full bar slot in CSS px (barSpacing * scaleCoeff); `hpr` is the
 * bitmap/media ratio. There is deliberately no maximum width cap.
 */
export function alignedCandlestickWidth(t: number, hpr = 1): number {
  const ratio = Number.isFinite(hpr) && hpr > 0 ? hpr : 1;
  const slot = Number.isFinite(t) && t > 0 ? t : 1;
  let width: number;
  if (slot >= 2.5 && slot <= 4) {
    width = Math.floor(3 * ratio);
  } else {
    const shrink = 1 - (0.2 * Math.atan(Math.max(4, slot) - 4)) / (0.5 * Math.PI);
    const shrinkWidth = Math.floor(slot * shrink * ratio);
    const fullWidth = Math.floor(slot * ratio);
    width = Math.max(Math.floor(ratio), Math.min(shrinkWidth, fullWidth));
  }
  if (width >= 2 && Math.floor(ratio) % 2 !== width % 2) width -= 1;
  return width;
}

/**
 * reference platform's candle wick width in device pixels. The wick is 1 CSS px for
 * normal spacing, widens for very large slots, and always matches the body's
 * parity so both share a center.
 */
export function alignedWickWidth(t: number, candleWidth: number, hpr = 1): number {
  const ratio = Number.isFinite(hpr) && hpr > 0 ? hpr : 1;
  const slot = Number.isFinite(t) && t > 0 ? t : 1;
  const body = Math.max(1, Number.isFinite(candleWidth) ? Math.floor(candleWidth) : 1);
  const base = Math.floor(ratio);
  const cssWidth = slot <= 50 ? 1 : slot <= 180 ? 3 : 5;
  let width = Math.floor(cssWidth * ratio);
  if (width % 2 !== base % 2) width -= 1;
  return Math.max(base, Math.min(width, body));
}

export interface DeviceCandlePixels {
  /** CSS-coordinate body center. */
  center: number;
  /** CSS-coordinate body left edge. */
  left: number;
  /** CSS-coordinate body width (maps to an integer device width). */
  bodyWidth: number;
  /** CSS-coordinate wick left edge. */
  wickLeft: number;
  /** CSS-coordinate wick width (maps to an integer device width). */
  wickWidth: number;
}

/** Legacy CSS-space geometry at DPR 1; retained for tests and simple callers. */
export function candlePixels(x: number, barSpacing: number, scale = 1): {
  center: number;
  bodyWidth: number;
  left: number;
} {
  const { center, left, bodyWidth } = deviceCandlePixels(x, barSpacing, 1, scale);
  return { center, bodyWidth, left };
}

/**
 * Integer-device-pixel candle geometry. reference platform computes candle widths
 * and centers in the canvas bitmap coordinate space and parity-matches body
 * and wick widths. Returning CSS-space equivalents lets the existing scaled
 * canvas context paint exact device pixels without a separate transform pass.
 */
export function deviceCandlePixels(
  x: number,
  barSpacing: number,
  hpr = 1,
  scale = 1,
): DeviceCandlePixels {
  const ratio = Number.isFinite(hpr) && hpr > 0 ? hpr : 1;
  const slot = Math.max(1, (Number.isFinite(barSpacing) ? barSpacing : 1) * (Number.isFinite(scale) && scale > 0 ? scale : 1));
  const anchor = Math.round(x * ratio);
  const bodyDeviceWidth = alignedCandlestickWidth(slot, ratio);
  const bodyLeft = anchor - Math.floor(bodyDeviceWidth / 2);
  const wickDeviceWidth = alignedWickWidth(slot, bodyDeviceWidth, ratio);
  const wickLeft = anchor - Math.floor(wickDeviceWidth / 2);
  const parity = Math.floor(ratio) % 2;
  return {
    center: (anchor + (parity ? 0.5 : 0)) / ratio,
    left: bodyLeft / ratio,
    bodyWidth: bodyDeviceWidth / ratio,
    wickLeft: wickLeft / ratio,
    wickWidth: wickDeviceWidth / ratio,
  };
}

export interface DeviceBarPixels {
  /** CSS-coordinate center. */
  center: number;
  /** CSS-coordinate left edge. */
  left: number;
  /** CSS-coordinate bar width. */
  width: number;
  /** CSS-coordinate floor(width / 2), used for tick vertical caps. */
  half: number;
  /** CSS-coordinate distance from center to the outer tick end. */
  tick: number;
}

/**
 * OHLC/HLC bar geometry. reference platform bars are filled high-low rectangles at
 * 30% of the slot, not candle bodies; ticks extend to 1.5x the bar width.
 */
export function deviceBarPixels(
  x: number,
  barSpacing: number,
  hpr = 1,
  scale = 1,
): DeviceBarPixels {
  const ratio = Number.isFinite(hpr) && hpr > 0 ? hpr : 1;
  const slot = Math.max(1, (Number.isFinite(barSpacing) ? barSpacing : 1) * (Number.isFinite(scale) && scale > 0 ? scale : 1));
  const anchor = Math.round(x * ratio);
  const parity = Math.floor(ratio) % 2;
  let widthDevice = Math.max(Math.floor(ratio), Math.floor(0.3 * slot * ratio));
  if (widthDevice >= 2 && widthDevice % 2 !== parity) widthDevice -= 1;
  const tickDevice = Math.ceil(1.5 * widthDevice);
  const leftDevice = anchor - Math.floor(widthDevice / 2);
  return {
    center: anchor / ratio,
    left: leftDevice / ratio,
    width: widthDevice / ratio,
    half: Math.floor(widthDevice / 2) / ratio,
    tick: tickDevice / ratio,
  };
}

export interface DeviceSlotPixels {
  /** CSS-coordinate center. */
  center: number;
  /** CSS-coordinate left edge. */
  left: number;
  /** CSS-coordinate width (maps to an integer device width). */
  width: number;
  /** CSS-coordinate wick left edge for slot-based candle types. */
  wickLeft: number;
  /** CSS-coordinate wick width for slot-based candle types. */
  wickWidth: number;
}

/**
 * Full-slot geometry for Renko/line-break/columns. `scale` is the slot
 * multiplier (1 for Renko, 0.9 for line break); `gapDevice` is removed from
 * columns in device pixels.
 */
export function deviceSlotPixels(
  x: number,
  barSpacing: number,
  hpr = 1,
  scale = 1,
  gapDevice = 0,
): DeviceSlotPixels {
  const ratio = Number.isFinite(hpr) && hpr > 0 ? hpr : 1;
  const slot = Math.max(1, (Number.isFinite(barSpacing) ? barSpacing : 1) * (Number.isFinite(scale) && scale > 0 ? scale : 1));
  const anchor = Math.round(x * ratio);
  const widthDevice = Math.max(1, Math.round(slot * ratio) - Math.max(0, Math.floor(gapDevice)));
  const wickDevice = Math.max(1, Math.floor(ratio));
  const leftDevice = anchor - Math.floor(widthDevice / 2);
  const centerDevice = leftDevice + widthDevice / 2;
  return {
    center: centerDevice / ratio,
    left: leftDevice / ratio,
    width: widthDevice / ratio,
    wickLeft: (centerDevice - wickDevice / 2) / ratio,
    wickWidth: wickDevice / ratio,
  };
}
