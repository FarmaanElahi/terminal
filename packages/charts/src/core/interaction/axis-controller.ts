/**
 * Axis drag controller.
 *
 * Price axes use the damped ratio around the captured range centre; the time
 * axis scales spacing while keeping the right edge fixed. Percent/indexed price
 * scales are a no-op, matching reference platform. The controller returns the next
 * range/spacing and AtlasChart applies it (live) inside a history transaction.
 */

import {
  priceAxisDragRatio,
  scaleRangeAroundCenter,
  timeAxisScaleRatio,
} from "../gestures.js";
import type { GesturePoint } from "../gestures.js";

export interface PriceAxisStart {
  kind: "price";
  paneId: string;
  scaleId: string;
  startY: number;
  min: number;
  max: number;
  height: number;
  percent?: boolean;
}

export interface TimeAxisStart {
  kind: "time";
  startX: number;
  width: number;
  startSpacing: number;
  startFirstBar: number;
  minSpacing: number;
  maxSpacing: number;
}

export type AxisStart = PriceAxisStart | TimeAxisStart;

export type AxisMove =
  | { kind: "price"; paneId: string; scaleId: string; min: number; max: number }
  | { kind: "time"; barSpacing: number; firstBar: number }
  | null;

export class AxisController {
  private _state: AxisStart | null = null;

  get active(): boolean {
    return this._state !== null;
  }

  get kind(): "price" | "time" | null {
    return this._state?.kind ?? null;
  }

  begin(start: AxisStart): boolean {
    if (start.kind === "price" && start.percent) return false;
    this._state = start;
    return true;
  }

  move(point: GesturePoint): AxisMove {
    const state = this._state;
    if (!state) return null;

    if (state.kind === "price") {
      const ratio = priceAxisDragRatio(state.startY, point.y, state.height);
      if (!Number.isFinite(ratio) || ratio <= 0) return null;
      const range = scaleRangeAroundCenter(state.min, state.max, ratio);
      if (!Number.isFinite(range.min) || !Number.isFinite(range.max) || range.max <= range.min) {
        return null;
      }
      return { kind: "price", paneId: state.paneId, scaleId: state.scaleId, ...range };
    }

    const ratio = timeAxisScaleRatio(state.startX, point.x, state.width);
    const barSpacing = Math.max(
      state.minSpacing,
      Math.min(state.maxSpacing, state.startSpacing * ratio),
    );
    if (!Number.isFinite(barSpacing) || barSpacing <= 0) return null;
    const rightEdge = state.startFirstBar + state.width / state.startSpacing;
    const firstBar = rightEdge - state.width / barSpacing;
    return { kind: "time", barSpacing, firstBar };
  }

  cancel(): void {
    this._state = null;
  }
}
