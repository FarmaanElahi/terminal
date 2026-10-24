/**
 * Compact pointer-session reducer for the plot press/pan/click lifecycle.
 * Owns the strict `> 5` threshold, crossing anchor and down-point click.
 */

import type { GesturePoint } from "../gestures.js";

export interface PointerMoveResult {
  panning: boolean;
  started: boolean;
  deltaX: number;
  deltaY: number;
  anchor: GesturePoint | null;
}

export interface PointerReleaseResult {
  click: boolean;
  pan: boolean;
  point: GesturePoint | null;
}

const IDLE_MOVE: PointerMoveResult = { panning: false, started: false, deltaX: 0, deltaY: 0, anchor: null };
const IDLE_RELEASE: PointerReleaseResult = { click: false, pan: false, point: null };

export class PointerSession {
  phase: "idle" | "pressed" | "panning" = "idle";
  private downX = 0;
  private downY = 0;
  private lastX = 0;
  private lastY = 0;

  get active(): boolean {
    return this.phase !== "idle";
  }

  press(point: GesturePoint): void {
    this.phase = "pressed";
    this.downX = point.x;
    this.downY = point.y;
    this.lastX = point.x;
    this.lastY = point.y;
  }

  move(point: GesturePoint): PointerMoveResult {
    if (this.phase === "pressed") {
      if (Math.abs(point.x - this.downX) + Math.abs(point.y - this.downY) <= 5) {
        this.lastX = point.x;
        this.lastY = point.y;
        return IDLE_MOVE;
      }
      this.phase = "panning";
      this.lastX = point.x;
      this.lastY = point.y;
      return { panning: true, started: true, deltaX: 0, deltaY: 0, anchor: { x: point.x, y: point.y } };
    }
    if (this.phase === "panning") {
      const deltaX = point.x - this.lastX;
      const deltaY = point.y - this.lastY;
      this.lastX = point.x;
      this.lastY = point.y;
      return { panning: true, started: false, deltaX, deltaY, anchor: null };
    }
    return IDLE_MOVE;
  }

  release(): PointerReleaseResult {
    const result =
      this.phase === "panning"
        ? { click: false, pan: true, point: null }
        : this.phase === "pressed"
          ? { click: true, pan: false, point: { x: this.downX, y: this.downY } }
          : { ...IDLE_RELEASE };
    this.phase = "idle";
    return result;
  }

  cancel(): void {
    this.phase = "idle";
  }
}
