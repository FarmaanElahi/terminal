/**
 * Opt-in kinetic pan. The controller owns velocity decay and frame scheduling;
 * the chart supplies the pixel pan and transaction commit callbacks.
 */

import {
  decayVelocity,
  panDistanceForVelocity,
  velocityFromSamples,
  type PanSample,
} from "../gestures.js";

export interface InertiaClock {
  now(): number;
  request(callback: (time: number) => void): number;
  cancel(id: number): void;
}

export interface InertiaTarget {
  panByPixels(pixels: number): void;
  finish(): void;
}

const MIN_START_VELOCITY = 0.05;
const MIN_ACTIVE_VELOCITY = 0.01;
const MAX_FRAME_MS = 64;
const HALF_LIFE_MS = 140;

const defaultClock: InertiaClock = {
  now: () => performance.now(),
  request: (callback) => requestAnimationFrame(callback),
  cancel: (id) => cancelAnimationFrame(id),
};

export class InertiaController {
  private readonly target: InertiaTarget;
  private readonly clock: InertiaClock;
  private velocity = 0;
  private lastTime = 0;
  private frame = 0;
  private _running = false;

  constructor(target: InertiaTarget, clock: InertiaClock = defaultClock) {
    this.target = target;
    this.clock = clock;
  }

  get running(): boolean {
    return this._running;
  }

  velocityFrom(samples: readonly PanSample[]): number {
    return velocityFromSamples(samples);
  }

  start(velocity: number): boolean {
    if (this._running) this.stop();
    if (!Number.isFinite(velocity) || Math.abs(velocity) < MIN_START_VELOCITY) return false;
    this.velocity = velocity;
    this.lastTime = this.clock.now();
    this._running = true;
    this.schedule();
    return true;
  }

  /** Stop without calling finish; the caller owns transaction cleanup. */
  stop(): void {
    if (this.frame) this.clock.cancel(this.frame);
    this.frame = 0;
    this._running = false;
    this.velocity = 0;
  }

  private schedule(): void {
    this.frame = this.clock.request(() => this.step());
  }

  private step(): void {
    if (!this._running) return;
    const now = this.clock.now();
    const elapsed = Math.max(0, Math.min(MAX_FRAME_MS, now - this.lastTime));
    if (elapsed <= 0) {
      this.schedule();
      return;
    }
    this.lastTime = now;
    this.velocity = decayVelocity(this.velocity, elapsed, HALF_LIFE_MS);
    if (Math.abs(this.velocity) < MIN_ACTIVE_VELOCITY) {
      this.stop();
      this.target.finish();
      return;
    }
    this.target.panByPixels(panDistanceForVelocity(this.velocity, elapsed));
    this.schedule();
  }
}
