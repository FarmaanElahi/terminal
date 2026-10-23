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

const LINE_HEIGHT = 16;
const MAX_EVENT_ZOOM = 1.35;

export function normalizeWheelDelta(delta: number, deltaMode: number, pageSize: number): number {
  if (!Number.isFinite(delta)) return 0;
  if (deltaMode === 1) return delta * LINE_HEIGHT;
  if (deltaMode === 2) return delta * Math.max(1, pageSize);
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
  if (input.shiftKey || Math.abs(dx) > Math.abs(dy) * 1.1) {
    return { kind: "pan", dx: input.shiftKey && dx === 0 ? dy : dx, dy, factor: 1 };
  }
  return { kind: "zoom", dx, dy, factor: zoomFactor(dy) };
}

export function zoomFactor(deltaY: number): number {
  const clamped = Math.max(-320, Math.min(320, deltaY));
  return Math.max(1 / MAX_EVENT_ZOOM, Math.min(MAX_EVENT_ZOOM, Math.exp(-clamped * 0.0013)));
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

export function shouldStartPan(dx: number, dy: number, threshold = 3): boolean {
  return Math.hypot(dx, dy) >= threshold;
}

export function panDistanceForVelocity(velocity: number, elapsedMs: number): number {
  return velocity * elapsedMs;
}
