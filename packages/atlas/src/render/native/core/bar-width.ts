/**
 * Device-pixel candle geometry. Body and wick share one integer device-pixel
 * center so they stay aligned at every DPR.
 */

/** Reference candle body width in device pixels. */
export function alignedCandlestickWidth(slot: number, hpr = 1): number {
  const ratio = Number.isFinite(hpr) && hpr > 0 ? hpr : 1;
  const size = Number.isFinite(slot) && slot > 0 ? slot : 1;
  let width: number;
  if (size >= 2.5 && size <= 4) {
    width = Math.floor(3 * ratio);
  } else {
    const shrink = 1 - (0.2 * Math.atan(Math.max(4, size) - 4)) / (0.5 * Math.PI);
    const shrinkWidth = Math.floor(size * shrink * ratio);
    const fullWidth = Math.floor(size * ratio);
    width = Math.max(Math.floor(ratio), Math.min(shrinkWidth, fullWidth));
  }
  if (width >= 2 && Math.floor(ratio) % 2 !== width % 2) width -= 1;
  return width;
}

/** Reference wick width, parity-matched to the body. */
export function alignedWickWidth(slot: number, candleWidth: number, hpr = 1): number {
  const ratio = Number.isFinite(hpr) && hpr > 0 ? hpr : 1;
  const size = Number.isFinite(slot) && slot > 0 ? slot : 1;
  const body = Math.max(1, Number.isFinite(candleWidth) ? Math.floor(candleWidth) : 1);
  const base = Math.floor(ratio);
  const cssWidth = size <= 50 ? 1 : size <= 180 ? 3 : 5;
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

/** Integer-device-pixel candle geometry returned in CSS coordinates. */
export function deviceCandlePixels(
  x: number,
  barSpacing: number,
  hpr = 1,
): DeviceCandlePixels {
  const ratio = Number.isFinite(hpr) && hpr > 0 ? hpr : 1;
  const slot = Math.max(1, Number.isFinite(barSpacing) ? barSpacing : 1);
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
