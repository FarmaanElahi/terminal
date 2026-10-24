/** Pure gesture classifiers and kinematics. No DOM or chart state. */

export interface WheelInput {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
}

export interface WheelDecision {
  kind: "pan" | "zoom";
  /** Horizontal pixel delta for pan decisions. */
  dx: number;
  /** Normalized vertical pixel delta. */
  dy: number;
  /** Multiplicative zoom factor for zoom decisions. */
  factor: number;
}

export interface PanSample {
  x: number;
  time: number;
}

export interface GesturePoint {
  x: number;
  y: number;
}

export type WheelPlatform = "mac" | "other";

export type WheelZoomAnchor =
  | { kind: "right-offset" }
  | { kind: "cursor"; x: number };

export interface WheelGestureInput {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  /** Event timestamp in milliseconds. Used for the 100 ms axis-lock reset. */
  timeStamp?: number;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  /** Platform selects which modifier is "mod" and whether Shift swaps axes. */
  platform?: WheelPlatform;
  /** Cursor x when the caller requests cursor-anchored zoom. */
  cursorX?: number;
}

export interface WheelIntent {
  /** Signed pixel scroll. Positive increases the right offset by this many px. */
  panPx: number;
  /** Signed zoom steps, clamped to [-1, 1]. */
  zoomSteps: number;
  /** Multiplicative spacing factor. 1 when the event does not zoom. */
  zoomFactor: number;
  /** Where the caller should anchor the zoom. */
  anchor: WheelZoomAnchor;
  /** True when the event produced a pan or a zoom. */
  handled: boolean;
}

export interface PanStartDecision {
  active: boolean;
  /** Position at which the drag crossed the threshold (null while inactive). */
  anchor: GesturePoint | null;
}

/** Reference pan threshold. The crossing test is strict (`> threshold`). */
export const PAN_THRESHOLD_PX = 5;
/** One wheel "notch" is 100 raw wheel pixels. */
export const WHEEL_NOTCH_PX = 100;
/** DOM_DELTA_LINE factor, applied after the notch conversion. */
export const WHEEL_LINE_FACTOR = 32;
/** DOM_DELTA_PAGE factor, applied after the notch conversion. */
export const WHEEL_PAGE_FACTOR = 120;
/** Horizontal wheel pan distance per notch. */
export const WHEEL_PAN_PX_PER_NOTCH = 80;
/** Maximum spacing change per wheel event (10%). */
export const WHEEL_ZOOM_FRACTION_PER_NOTCH = 0.1;
/** Axis lock ratio: one axis dominates when it is >= 3x the other. */
export const WHEEL_AXIS_LOCK_RATIO = 3;
/** Accumulated wheel totals reset after this gap. */
export const WHEEL_AXIS_RESET_MS = 100;
/** Price-axis drag damping, as a fraction of (height - 1). */
export const PRICE_AXIS_DAMPING = 0.2;
/** Lower bound for the price-axis drag ratio. */
export const PRICE_AXIS_MIN_RATIO = 0.1;
/** Price-axis wheel moves the anchor by this many px per notch. */
export const PRICE_AXIS_WHEEL_PX_PER_NOTCH = 15;
/** Pinch zoom step per unit of cumulative scale change (10%). */
export const PINCH_ZOOM_PER_SCALE = 10;

function clamp(value: number, low: number, high: number): number {
  if (!Number.isFinite(value)) return low;
  return Math.max(low, Math.min(high, value));
}

/**
 * Convert a raw wheel delta to notches.
 *
 * Raw pixels are divided by 100 first; line/page modes then multiply by 32 and
 * 120 respectively. One line is therefore 0.32 notch and one page 1.2 notch.
 */
export function normalizeWheelNotches(delta: number, deltaMode: number): number {
  if (!Number.isFinite(delta)) return 0;
  const notches = delta / WHEEL_NOTCH_PX;
  if (deltaMode === 1) return notches * WHEEL_LINE_FACTOR;
  if (deltaMode === 2) return notches * WHEEL_PAGE_FACTOR;
  return notches;
}

/**
 * Legacy pixel normalization kept for compatibility with the pre-T07b chart
 * path. Equivalent to `normalizeWheelNotches(...) * 100`.
 */
export function normalizeWheelDelta(delta: number, deltaMode: number, _pageSize: number): number {
  return normalizeWheelNotches(delta, deltaMode) * WHEEL_NOTCH_PX;
}

/**
 * Classify a single wheel/trackpad event in the legacy (stateless) shape.
 *
 * New code should use `WheelAccumulator`, which applies the 100 ms accumulator,
 * the accumulated 3:1 axis lock, platform Shift handling and the zoom anchor.
 */
export function classifyWheel(input: WheelInput, pageSize = 0): WheelDecision {
  const dx = normalizeWheelDelta(input.deltaX, input.deltaMode, pageSize);
  const dy = normalizeWheelDelta(input.deltaY, input.deltaMode, pageSize);
  if (input.ctrlKey || input.metaKey) {
    return { kind: "zoom", dx, dy, factor: zoomFactor(dy) };
  }
  if (input.shiftKey || Math.abs(dx) > Math.abs(dy) * WHEEL_AXIS_LOCK_RATIO) {
    return { kind: "pan", dx: input.shiftKey && dx === 0 ? dy : dx, dy, factor: 1 };
  }
  return { kind: "zoom", dx, dy, factor: zoomFactor(dy) };
}

/** Zoom factor from a pixel delta (legacy: delta / 100 notches). */
export function zoomFactor(deltaY: number): number {
  return zoomFactorFromNotches(deltaY / WHEEL_NOTCH_PX);
}

/** Zoom factor from notches, capped at one 10% step per event. */
export function zoomFactorFromNotches(notches: number): number {
  const step = clamp(notches, -1, 1);
  return 1 - step * WHEEL_ZOOM_FRACTION_PER_NOTCH;
}

/**
 * Stateful wheel classifier. One instance per chart/pane.
 *
 * - Totals reset when more than 100 ms passed since the previous event.
 * - Non-macOS Shift swaps axes and negates horizontal (`x = -dy`, `y = dx`).
 * - Axis lock uses accumulated totals and is skipped when either total is 0.
 * - Zoom step is `clamp(-notchY, -1, 1)`; pan is `80 * notchX` px.
 * - Modifier zoom anchors at the cursor; plain zoom keeps the right offset.
 */
export class WheelAccumulator {
  private totalX = 0;
  private totalY = 0;
  private lastTime = 0;

  reset(): void {
    this.totalX = 0;
    this.totalY = 0;
    this.lastTime = 0;
  }

  process(input: WheelGestureInput): WheelIntent {
    const platform: WheelPlatform = input.platform ?? "other";
    const time = Number.isFinite(input.timeStamp) ? (input.timeStamp as number) : 0;
    if (time - this.lastTime > WHEEL_AXIS_RESET_MS) {
      this.totalX = 0;
      this.totalY = 0;
    }
    this.lastTime = time;

    let x = Number.isFinite(input.deltaX) ? input.deltaX : 0;
    let y = Number.isFinite(input.deltaY) ? input.deltaY : 0;
    if (platform !== "mac" && input.shiftKey) {
      const swappedX = -y;
      const swappedY = x;
      x = swappedX;
      y = swappedY;
    }

    this.totalX += x;
    this.totalY += y;

    let dispatchX = x;
    let dispatchY = y;
    if (this.totalX !== 0 && this.totalY !== 0) {
      if (Math.abs(this.totalX) >= Math.abs(WHEEL_AXIS_LOCK_RATIO * this.totalY)) dispatchY = 0;
      if (Math.abs(this.totalY) >= Math.abs(WHEEL_AXIS_LOCK_RATIO * this.totalX)) dispatchX = 0;
    }

    const notchX = normalizeWheelNotches(dispatchX, input.deltaMode);
    const notchY = normalizeWheelNotches(dispatchY, input.deltaMode);
    const zoomSteps = clamp(-notchY, -1, 1);
    const zoomFactor = zoomFactorFromNotches(notchY);
    const panPx = notchX * WHEEL_PAN_PX_PER_NOTCH;

    const mod = platform === "mac" ? Boolean(input.metaKey) : Boolean(input.ctrlKey);
    const anchor: WheelZoomAnchor =
      zoomFactor !== 1 && mod
        ? { kind: "cursor", x: Number.isFinite(input.cursorX) ? (input.cursorX as number) : 0 }
        : { kind: "right-offset" };

    return {
      panPx,
      zoomSteps,
      zoomFactor,
      anchor,
      handled: panPx !== 0 || zoomFactor !== 1,
    };
  }
}

/**
 * Resolve whether a press has crossed the pan threshold.
 *
 * Strictly greater than `threshold` (5 px by default), so 5 px is still a
 * press/click and 6 px starts the drag. The returned anchor is the position at
 * the crossing event; pre-threshold movement is discarded by the caller.
 */
export function resolvePanStart(
  down: GesturePoint,
  current: GesturePoint,
  threshold = PAN_THRESHOLD_PX,
): PanStartDecision {
  if (!shouldStartPan(current.x - down.x, current.y - down.y, threshold)) {
    return { active: false, anchor: null };
  }
  return { active: true, anchor: { x: current.x, y: current.y } };
}

/**
 * Price-axis drag ratio.
 *
 * `(startInvY + 0.2(H-1)) / (currentInvY + 0.2(H-1))`, with the current
 * inverted coordinate clamped at 0 and the result floored at 0.1. The caller
 * applies it around the centre of the captured range.
 */
export function priceAxisDragRatio(startY: number, currentY: number, height: number): number {
  if (!Number.isFinite(startY) || !Number.isFinite(currentY) || !Number.isFinite(height) || height <= 0) {
    return 1;
  }
  const startInv = height - startY;
  const currentInv = Math.max(0, height - currentY);
  const damping = PRICE_AXIS_DAMPING * (height - 1);
  const denominator = currentInv + damping;
  if (denominator <= 0) return Number.POSITIVE_INFINITY;
  return Math.max(PRICE_AXIS_MIN_RATIO, (startInv + damping) / denominator);
}

/** Apply a scale ratio around the centre of a price range. */
export function scaleRangeAroundCenter(
  min: number,
  max: number,
  ratio: number,
): { min: number; max: number } {
  if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(ratio) || ratio <= 0) {
    return { min, max };
  }
  const center = (min + max) / 2;
  const half = ((max - min) / 2) * ratio;
  return { min: center - half, max: center + half };
}

/** Price-axis wheel anchor: 15 px per notch. */
export function priceAxisWheelAnchorY(anchorY: number, deltaYNotches: number): number {
  if (!Number.isFinite(anchorY) || !Number.isFinite(deltaYNotches)) return anchorY;
  return anchorY + PRICE_AXIS_WHEEL_PX_PER_NOTCH * deltaYNotches;
}

/**
 * Time-axis drag ratio: `(W - x) / (W - startX)`, both clamped to [0, W].
 * The right edge stays fixed; returns 1 when there is no usable denominator.
 */
export function timeAxisScaleRatio(startX: number, currentX: number, width: number): number {
  if (!Number.isFinite(startX) || !Number.isFinite(currentX) || !Number.isFinite(width) || width <= 0) {
    return 1;
  }
  const current = clamp(width - currentX, 0, width);
  const start = clamp(width - startX, 0, width);
  if (start === 0) return 1;
  return current / start;
}

/** Midpoint of a pinch, in pane-local pixels. */
export function pinchMidpoint(a: GesturePoint, b: GesturePoint): GesturePoint {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** Cumulative pinch scale: current distance divided by the start distance. */
export function pinchScale(distance: number, startDistance: number): number {
  if (!Number.isFinite(distance) || !Number.isFinite(startDistance) || startDistance <= 0) return 1;
  return Math.max(0, distance) / startDistance;
}

/**
 * Pinch zoom request: `10 * (currentScale - previousScale)`, in the same
 * "step" units as the wheel zoom. Defaults to the initial scale of 1.
 */
export function pinchZoomStep(currentScale: number, previousScale = 1): number {
  if (!Number.isFinite(currentScale) || !Number.isFinite(previousScale)) return 0;
  return PINCH_ZOOM_PER_SCALE * (currentScale - previousScale);
}

/** Exponential velocity decay with a frame-rate-independent half-life. */
export function decayVelocity(velocity: number, elapsedMs: number, halfLifeMs = 140): number {
  if (!Number.isFinite(velocity) || !Number.isFinite(elapsedMs) || elapsedMs <= 0) return 0;
  return velocity * Math.pow(0.5, elapsedMs / Math.max(1, halfLifeMs));
}

/** Velocity in pixels per millisecond from recent pointer samples. */
export function velocityFromSamples(samples: readonly PanSample[], windowMs = 80): number {
  if (samples.length < 2) return 0;
  const last = samples[samples.length - 1];
  if (!last) return 0;
  const cutoff = last.time - windowMs;
  let first = samples[0];
  for (let index = samples.length - 2; index >= 0; index -= 1) {
    const sample = samples[index];
    if (!sample || sample.time <= cutoff) {
      first = sample ?? first;
      break;
    }
  }
  if (!first || last.time <= first.time) return 0;
  const velocity = (last.x - first.x) / (last.time - first.time);
  return Math.max(-6, Math.min(6, velocity));
}

/** Strict Manhattan threshold: 5 px is still a click, 6 px starts a drag. */
export function shouldStartPan(dx: number, dy: number, threshold = PAN_THRESHOLD_PX): boolean {
  return Math.abs(dx) + Math.abs(dy) > threshold;
}

export function panDistanceForVelocity(velocity: number, elapsedMs: number): number {
  return velocity * elapsedMs;
}
