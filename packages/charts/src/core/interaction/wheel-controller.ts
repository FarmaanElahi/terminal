/**
 * Wheel/trackpad controller.
 *
 * Wraps `WheelAccumulator` (100 ms axis lock) and the price-axis wheel path.
 * The controller is chart-agnostic: it returns a plan and AtlasChart applies it.
 */

import {
  WHEEL_PAN_PX_PER_NOTCH,
  WheelAccumulator,
  normalizeWheelNotches,
  priceAxisDragRatio,
  priceAxisWheelAnchorY,
  scaleRangeAroundCenter,
} from "../gestures.js";
import type { GesturePoint, WheelPlatform, WheelZoomAnchor } from "../gestures.js";

export type WheelSurface = "plot" | "priceAxis";

export interface WheelAxisTarget {
  paneId: string;
  scaleId: string;
  min: number;
  max: number;
  height: number;
  /** Percent/indexed scales do not scale in reference platform. */
  percent: boolean;
}

export interface WheelRequest {
  surface: WheelSurface;
  point: GesturePoint;
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  timeStamp?: number;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  platform: WheelPlatform;
  axis?: WheelAxisTarget | null;
}

export type WheelPlan =
  | { kind: "none" }
  | {
      kind: "plot";
      panPx: number;
      zoomFactor: number;
      anchor: WheelZoomAnchor;
    }
  | {
      kind: "price";
      paneId: string;
      scaleId: string;
      min: number;
      max: number;
    };

const NONE: WheelPlan = { kind: "none" };

export class WheelController {
  private readonly accumulator = new WheelAccumulator();

  process(request: WheelRequest): WheelPlan {
    if (request.surface === "priceAxis") {
      const axis = request.axis;
      if (!axis || axis.percent) return NONE;
      const notches = normalizeWheelNotches(request.deltaY, request.deltaMode);
      if (notches === 0) return NONE;
      const anchorY = priceAxisWheelAnchorY(request.point.y, notches);
      const ratio = priceAxisDragRatio(request.point.y, anchorY, axis.height);
      if (!Number.isFinite(ratio) || ratio <= 0) return NONE;
      const range = scaleRangeAroundCenter(axis.min, axis.max, ratio);
      if (!Number.isFinite(range.min) || !Number.isFinite(range.max) || range.max <= range.min) {
        return NONE;
      }
      return {
        kind: "price",
        paneId: axis.paneId,
        scaleId: axis.scaleId,
        min: range.min,
        max: range.max,
      };
    }

    const intent = this.accumulator.process({
      deltaX: request.deltaX,
      deltaY: request.deltaY,
      deltaMode: request.deltaMode,
      timeStamp: request.timeStamp,
      shiftKey: request.shiftKey,
      ctrlKey: request.ctrlKey,
      metaKey: request.metaKey,
      platform: request.platform,
      cursorX: request.point.x,
    });

    return {
      kind: "plot",
      panPx: intent.panPx,
      zoomFactor: intent.zoomFactor,
      anchor: intent.anchor,
    };
  }
}
