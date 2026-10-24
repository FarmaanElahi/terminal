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

const LINE_HEIGHT = 32;
const PAGE_HEIGHT = 120;
/** TradingView clamps each wheel event to a 10% zoom step. */
const MAX_EVENT_ZOOM = 1.1;

export function normalizeWheelDelta(delta: number, deltaMode: number, _pageSize: number): number {
  if (!Number.isFinite(delta)) return 0;
  if (deltaMode === 1) return delta * LINE_HEIGHT;
  if (deltaMode === 2) return delta * PAGE_HEIGHT;
  return delta;
}

/**
 * Classify a wheel/trackpad event.
 * - Ctrl/Meta always zooms.
 * - Shift or a horizontally dominant event pans.
 * - Otherwise wheel zooms (the reference default; a shell setting can change it).
 */
export function classifyWheel(input: WheelInput, pageSize = 0): WheelDecision {
  const dx = normalizeWheelDelta(input.deltaX, input.deltaMode, pageSize);
  const dy = normalizeWheelDelta(input.deltaY, input.deltaMode, pageSize);
  if (input.ctrlKey || input.metaKey) {
    return { kind: "zoom", dx, dy, factor: zoomFactor(dy) };
  }
  if (input.shiftKey || Math.abs(dx) > Math.abs(dy) * 3) {
    return { kind: "pan", dx: input.shiftKey && dx === 0 ? dy : dx, dy, factor: 1 };
  }
  return { kind: "zoom", dx, dy, factor: zoomFactor(dy) };
}

export function zoomFactor(deltaY: number): number {
  // Normalize to one wheel notch, then limit each event to a 10% step.
  const step = Math.max(-1, Math.min(1, deltaY / 100));
  return Math.max(1 - (MAX_EVENT_ZOOM - 1), Math.min(MAX_EVENT_ZOOM, 1 - step * 0.1));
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

export function shouldStartPan(dx: number, dy: number, threshold = 5): boolean {
  return Math.abs(dx) + Math.abs(dy) >= threshold;
}

export function panDistanceForVelocity(velocity: number, elapsedMs: number): number {
  return velocity * elapsedMs;
}
