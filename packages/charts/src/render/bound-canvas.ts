/**
 * Exact device-pixel canvas binding.
 *
 * The observer path mirrors the shipped reference platform structure: prefer
 * ResizeObserver's device-pixel-content-box, fall back to DPR media queries
 * plus edge-snapped client rects. Ratios are always derived from
 * bitmap/media, never from a rounded DPR.
 */

export interface CanvasRenderingInfo {
  readonly mediaWidth: number;
  readonly mediaHeight: number;
  readonly bitmapWidth: number;
  readonly bitmapHeight: number;
  readonly hpr: number;
  readonly vpr: number;
  readonly degraded: boolean;
}

export interface BitmapBudget {
  /** Maximum device pixels for one target. */
  readonly maxArea: number;
  /** Floor used when the CSS area alone exceeds the budget. */
  readonly minArea: number;
}

export const DEFAULT_BITMAP_BUDGET: BitmapBudget = {
  maxArea: 64 * 1024 * 1024,
  minArea: 16 * 1024 * 1024,
};

export interface BoundCanvasOptions {
  readonly className: string;
  readonly budget?: Partial<BitmapBudget>;
  readonly fallbackDpr?: () => number;
  readonly onBitmapChange?: (info: CanvasRenderingInfo) => void;
}

function positive(value: number, fallback = 1): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * Edge-snapped fallback used when device-pixel-content-box is unavailable:
 * round both element edges rather than a single width multiplication.
 */
export function snapDeviceSize(
  left: number,
  top: number,
  width: number,
  height: number,
  dpr: number,
): { width: number; height: number } {
  const ratio = positive(dpr);
  const x = Number.isFinite(left) ? left : 0;
  const y = Number.isFinite(top) ? top : 0;
  return {
    width: Math.max(1, Math.round((x + width) * ratio) - Math.round(x * ratio)),
    height: Math.max(1, Math.round((y + height) * ratio) - Math.round(y * ratio)),
  };
}

/**
 * Apply the pixel-area budget with one uniform ratio on both axes.
 * Returns a bitmap no larger than the budget and never smaller than 1x1.
 */
export function budgetDeviceSize(
  deviceWidth: number,
  deviceHeight: number,
  budget: BitmapBudget = DEFAULT_BITMAP_BUDGET,
): { width: number; height: number; degraded: boolean } {
  const width = Math.max(1, Math.floor(positive(deviceWidth)));
  const height = Math.max(1, Math.floor(positive(deviceHeight)));
  const area = width * height;
  const maxArea = Math.max(
    1,
    Math.floor(Math.max(positive(budget.minArea, DEFAULT_BITMAP_BUDGET.minArea), positive(budget.maxArea, DEFAULT_BITMAP_BUDGET.maxArea))),
  );
  if (area <= maxArea) return { width, height, degraded: false };
  const scale = Math.sqrt(maxArea / area);
  return {
    width: Math.max(1, Math.floor(width * scale)),
    height: Math.max(1, Math.floor(height * scale)),
    degraded: true,
  };
}

export function renderingInfo(
  mediaWidth: number,
  mediaHeight: number,
  deviceWidth: number,
  deviceHeight: number,
  budget: BitmapBudget = DEFAULT_BITMAP_BUDGET,
): CanvasRenderingInfo {
  const mediaW = positive(mediaWidth);
  const mediaH = positive(mediaHeight);
  const desiredW = Math.max(positive(deviceWidth, mediaW), mediaW);
  const desiredH = Math.max(positive(deviceHeight, mediaH), mediaH);
  const sized = budgetDeviceSize(desiredW, desiredH, budget);
  const width = Math.max(mediaW, sized.width);
  const height = Math.max(mediaH, sized.height);
  return {
    mediaWidth: mediaW,
    mediaHeight: mediaH,
    bitmapWidth: width,
    bitmapHeight: height,
    hpr: width / mediaW,
    vpr: height / mediaH,
    degraded: sized.degraded || desiredW > width || desiredH > height || width * height > budget.maxArea,
  };
}

export class BoundCanvas {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  private readonly _budget: BitmapBudget;
  private readonly _fallbackDpr: () => number;
  private readonly _onBitmapChange: ((info: CanvasRenderingInfo) => void) | undefined;
  private _info: CanvasRenderingInfo;
  private _observer: ResizeObserver | null = null;
  private _mediaWidth = 0;
  private _mediaHeight = 0;
  private _destroyed = false;

  constructor(host: HTMLElement, options: BoundCanvasOptions) {
    this._budget = {
      maxArea: options.budget?.maxArea ?? DEFAULT_BITMAP_BUDGET.maxArea,
      minArea: options.budget?.minArea ?? DEFAULT_BITMAP_BUDGET.minArea,
    };
    this._fallbackDpr = options.fallbackDpr ?? (() => window.devicePixelRatio || 1);
    this._onBitmapChange = options.onBitmapChange;
    this.canvas = document.createElement("canvas");
    this.canvas.className = options.className;
    this.canvas.setAttribute("aria-hidden", "true");
    this.canvas.style.cssText = [
      "position:absolute",
      "left:0",
      "top:0",
      "width:100%",
      "height:100%",
      "touch-action:none",
    ].join(";");
    host.appendChild(this.canvas);
    const context = this.canvas.getContext("2d");
    if (!context) throw new Error("Canvas 2D is unavailable");
    this.ctx = context;
    this._info = renderingInfo(1, 1, 1, 1, this._budget);
    this._installObserver();
  }

  get info(): CanvasRenderingInfo {
    return this._info;
  }

  get bitmapWidth(): number {
    return this._info.bitmapWidth;
  }

  get bitmapHeight(): number {
    return this._info.bitmapHeight;
  }

  get hpr(): number {
    return this._info.hpr;
  }

  get vpr(): number {
    return this._info.vpr;
  }

  get degraded(): boolean {
    return this._info.degraded;
  }

  /**
   * Set the CSS box and derive a fallback device size immediately. The
   * observer replaces this with the true device box when it reports.
   */
  resize(mediaWidth: number, mediaHeight: number, fallbackDpr?: number): boolean {
    if (this._destroyed) return false;
    const width = positive(mediaWidth);
    const height = positive(mediaHeight);
    this._mediaWidth = width;
    this._mediaHeight = height;
    const dpr = positive(fallbackDpr ?? this._fallbackDpr());
    const device = snapDeviceSize(0, 0, width, height, dpr);
    return this.suggest(device.width, device.height);
  }

  /** Apply a suggested bitmap size from the observer or fallback path. */
  suggest(deviceWidth: number, deviceHeight: number): boolean {
    if (this._destroyed || this._mediaWidth <= 0 || this._mediaHeight <= 0) return false;
    const next = renderingInfo(
      this._mediaWidth,
      this._mediaHeight,
      deviceWidth,
      deviceHeight,
      this._budget,
    );
    if (
      next.bitmapWidth === this._info.bitmapWidth &&
      next.bitmapHeight === this._info.bitmapHeight &&
      next.hpr === this._info.hpr &&
      next.vpr === this._info.vpr &&
      next.degraded === this._info.degraded
    ) {
      return false;
    }
    this._info = next;
    this.canvas.style.width = `${next.mediaWidth}px`;
    this.canvas.style.height = `${next.mediaHeight}px`;
    if (this.canvas.width !== next.bitmapWidth) this.canvas.width = next.bitmapWidth;
    if (this.canvas.height !== next.bitmapHeight) this.canvas.height = next.bitmapHeight;
    this.ctx.setTransform(next.hpr, 0, 0, next.vpr, 0, 0);
    this._onBitmapChange?.(next);
    return true;
  }

  /** Clear the full bitmap, then restore the exact media transform. */
  clear(): void {
    const { bitmapWidth, bitmapHeight, hpr, vpr } = this._info;
    this.ctx.save();
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, bitmapWidth, bitmapHeight);
    this.ctx.setTransform(hpr, 0, 0, vpr, 0, 0);
    this.ctx.restore();
  }

  destroy(): void {
    this._destroyed = true;
    this._observer?.disconnect();
    this._observer = null;
    this.canvas.remove();
  }

  private _installObserver(): void {
    if (typeof ResizeObserver !== "function") return;
    try {
      this._observer = new ResizeObserver((entries) => {
        const entry = entries[0];
        const box = entry?.devicePixelContentBoxSize?.[0];
        if (box) this.suggest(box.inlineSize, box.blockSize);
      });
      this._observer.observe(this.canvas, { box: "device-pixel-content-box" });
    } catch {
      this._observer = null;
    }
  }
}
