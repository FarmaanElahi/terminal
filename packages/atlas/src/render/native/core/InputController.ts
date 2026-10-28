import { AtlasEmitter } from "../../../core/util/events.js";
import { PointerSession } from "./pointer-session.js";
import {
  WheelAccumulator,
  pinchMidpoint,
  pinchScale,
} from "./gestures.js";
import type {
  GesturePoint,
  WheelPlatform,
  WheelZoomAnchor,
} from "./gestures.js";

export type InputPointerType = "mouse" | "pen" | "touch" | "unknown";

export interface InputPoint extends GesturePoint {
  pointerType: InputPointerType;
  pressure: number;
  tiltX: number;
  tiltY: number;
}

export interface InputModifiers {
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
  meta: boolean;
}

export type InputPhase = "start" | "change" | "end" | "cancel";

export interface PointerInput {
  pointerId: number;
  point: InputPoint;
  button: number;
  buttons: number;
  modifiers: InputModifiers;
}

export interface PointerMoveInput extends PointerInput {
  deltaX: number;
  deltaY: number;
}

export interface WheelInput {
  point: InputPoint;
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  modifiers: InputModifiers;
  /** Positive increases the chart's right offset. */
  panPx: number;
  zoomFactor: number;
  anchor: WheelZoomAnchor;
}

export interface PanInput {
  /** Content delta in pixels; positive moves the chart right. */
  deltaX: number;
  deltaY: number;
  source: "pointer" | "wheel";
  phase: InputPhase;
  point: InputPoint;
}

export interface ZoomInput {
  factor: number;
  source: "wheel" | "pinch";
  phase: InputPhase;
  anchor: WheelZoomAnchor;
  point: InputPoint;
}

export interface PinchInput {
  scale: number;
  midpoint: InputPoint;
  phase: InputPhase;
}

export interface ClickInput {
  point: InputPoint;
  button: number;
  modifiers: InputModifiers;
}

export interface InputEventMap {
  "pointer:down": PointerInput;
  "pointer:move": PointerMoveInput;
  "pointer:up": PointerInput;
  "pointer:cancel": { pointerId: number; point: InputPoint | null };
  "pointer:leave": { point: InputPoint | null };
  wheel: WheelInput;
  pan: PanInput;
  zoom: ZoomInput;
  pinch: PinchInput;
  click: ClickInput;
}

export interface InputControllerOptions {
  platform?: WheelPlatform;
  /** Prevent browser scrolling when a wheel gesture is handled. */
  preventDefault?: boolean;
}

interface PinchSession {
  startDistance: number;
  lastScale: number;
}

/**
 * Owns pointer, wheel, touch, and pen input for the native renderer. It emits
 * normalized gestures; it does not know about scales, panes, or drawings.
 */
export class InputController {
  private readonly events = new AtlasEmitter<InputEventMap>();
  private readonly wheel = new WheelAccumulator();
  private readonly pointer = new PointerSession();
  private readonly pointers = new Map<number, InputPoint>();
  private readonly lastPoints = new Map<number, InputPoint>();
  private readonly platform: WheelPlatform;
  private readonly preventDefault: boolean;
  private target: HTMLElement | null = null;
  private primaryPointerId: number | null = null;
  private down: { point: InputPoint; button: number; modifiers: InputModifiers } | null = null;
  private panning = false;
  private pinch: PinchSession | null = null;

  constructor(options: InputControllerOptions = {}) {
    this.platform = options.platform ?? detectPlatform();
    this.preventDefault = options.preventDefault ?? true;
  }

  attach(target: HTMLElement): void {
    if (this.target === target) return;
    this.detach();
    if (!target || typeof target.addEventListener !== "function") return;
    this.target = target;
    target.style.touchAction = "none";
    target.addEventListener("pointerdown", this.handlePointerDown);
    target.addEventListener("pointermove", this.handlePointerMove);
    target.addEventListener("pointerup", this.handlePointerUp);
    target.addEventListener("pointercancel", this.handlePointerCancel);
    target.addEventListener("pointerleave", this.handlePointerLeave);
    target.addEventListener("lostpointercapture", this.handleLostCapture);
    target.addEventListener("wheel", this.handleWheel, { passive: false });
  }

  detach(): void {
    const target = this.target;
    if (!target) return;
    this.cancel();
    target.removeEventListener("pointerdown", this.handlePointerDown);
    target.removeEventListener("pointermove", this.handlePointerMove);
    target.removeEventListener("pointerup", this.handlePointerUp);
    target.removeEventListener("pointercancel", this.handlePointerCancel);
    target.removeEventListener("pointerleave", this.handlePointerLeave);
    target.removeEventListener("lostpointercapture", this.handleLostCapture);
    target.removeEventListener("wheel", this.handleWheel);
    this.target = null;
  }

  destroy(): void {
    this.detach();
    this.events.clear();
  }

  on<K extends keyof InputEventMap>(
    event: K,
    handler: (payload: InputEventMap[K]) => void,
  ): () => void {
    return this.events.on(event, handler);
  }

  cancel(): void {
    if (this.pinch) this.endPinch("cancel", null);
    if (this.panning) {
      const point = this.down?.point ?? emptyPoint();
      this.events.emit("pan", {
        deltaX: 0,
        deltaY: 0,
        source: "pointer",
        phase: "cancel",
        point,
      });
    }
    this.pointer.cancel();
    this.pointers.clear();
    this.lastPoints.clear();
    this.primaryPointerId = null;
    this.down = null;
    this.panning = false;
    this.pinch = null;
  }

  private readonly handlePointerDown = (event: PointerEvent): void => {
    const point = this.point(event);
    const modifiers = this.modifiers(event);
    this.events.emit("pointer:down", {
      pointerId: event.pointerId,
      point,
      button: event.button,
      buttons: event.buttons,
      modifiers,
    });
    if (event.button !== 0) return;

    if (event.pointerType === "touch") {
      this.pointers.set(event.pointerId, point);
      if (this.pointers.size >= 2) {
        this.beginPinch();
        this.capture(event.pointerId);
        return;
      }
    }

    if (this.primaryPointerId !== null) return;
    this.primaryPointerId = event.pointerId;
    this.lastPoints.set(event.pointerId, point);
    this.down = { point, button: event.button, modifiers };
    this.pointer.press(point);
    this.capture(event.pointerId);
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    const point = this.point(event);
    const modifiers = this.modifiers(event);
    const previous = this.lastPoints.get(event.pointerId);
    const deltaX = previous ? point.x - previous.x : 0;
    const deltaY = previous ? point.y - previous.y : 0;
    this.lastPoints.set(event.pointerId, point);
    this.events.emit("pointer:move", {
      pointerId: event.pointerId,
      point,
      deltaX,
      deltaY,
      button: event.button,
      buttons: event.buttons,
      modifiers,
    });

    if (event.pointerType === "touch" && this.pointers.has(event.pointerId)) {
      this.pointers.set(event.pointerId, point);
    }
    if (this.pinch) {
      this.updatePinch();
      return;
    }
    if (event.pointerId !== this.primaryPointerId) return;

    const move = this.pointer.move(point);
    if (move.started) {
      this.panning = true;
      this.events.emit("pan", {
        deltaX: 0,
        deltaY: 0,
        source: "pointer",
        phase: "start",
        point,
      });
      return;
    }
    if (move.panning) {
      this.panning = true;
      this.events.emit("pan", {
        deltaX: move.deltaX,
        deltaY: move.deltaY,
        source: "pointer",
        phase: "change",
        point,
      });
    }
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    const point = this.point(event);
    const modifiers = this.modifiers(event);
    this.events.emit("pointer:up", {
      pointerId: event.pointerId,
      point,
      button: event.button,
      buttons: event.buttons,
      modifiers,
    });
    this.releaseCapture(event.pointerId);
    this.lastPoints.delete(event.pointerId);

    if (event.pointerType === "touch") {
      this.pointers.delete(event.pointerId);
      if (this.pinch) {
        if (this.pointers.size < 2) this.endPinch("end", point);
        return;
      }
    }

    if (event.pointerId !== this.primaryPointerId) return;
    const result = this.pointer.release();
    if (result.pan) {
      this.panning = false;
      this.events.emit("pan", {
        deltaX: 0,
        deltaY: 0,
        source: "pointer",
        phase: "end",
        point,
      });
    } else if (result.click) {
      this.events.emit("click", {
        point: this.down?.point ?? point,
        button: this.down?.button ?? event.button,
        modifiers: this.down?.modifiers ?? modifiers,
      });
    }
    this.primaryPointerId = null;
    this.down = null;
  };

  private readonly handlePointerCancel = (event: PointerEvent): void => {
    const point = this.point(event);
    this.events.emit("pointer:cancel", {
      pointerId: event.pointerId,
      point,
    });
    this.releaseCapture(event.pointerId);
    this.lastPoints.delete(event.pointerId);
    this.pointers.delete(event.pointerId);
    if (this.pinch) {
      this.endPinch("cancel", point);
      return;
    }
    if (event.pointerId !== this.primaryPointerId) return;
    this.pointer.cancel();
    if (this.panning) {
      this.panning = false;
      this.events.emit("pan", {
        deltaX: 0,
        deltaY: 0,
        source: "pointer",
        phase: "cancel",
        point,
      });
    }
    this.primaryPointerId = null;
    this.down = null;
  };

  private readonly handlePointerLeave = (): void => {
    if (this.panning || this.pinch) return;
    this.lastPoints.clear();
    this.events.emit("pointer:leave", { point: null });
  };

  private readonly handleLostCapture = (): void => {
    if (this.primaryPointerId !== null || this.pinch) this.cancel();
  };

  private readonly handleWheel = (event: WheelEvent): void => {
    const point = this.point(event);
    const modifiers = this.modifiers(event);
    const intent = this.wheel.process({
      deltaX: event.deltaX,
      deltaY: event.deltaY,
      deltaMode: event.deltaMode,
      timeStamp: event.timeStamp,
      shiftKey: event.shiftKey,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      platform: this.platform,
      cursorX: point.x,
    });

    this.events.emit("wheel", {
      point,
      deltaX: event.deltaX,
      deltaY: event.deltaY,
      deltaMode: event.deltaMode,
      modifiers,
      panPx: intent.panPx,
      zoomFactor: intent.zoomFactor,
      anchor: intent.anchor,
    });

    if (intent.panPx !== 0) {
      this.events.emit("pan", {
        deltaX: -intent.panPx,
        deltaY: 0,
        source: "wheel",
        phase: "change",
        point,
      });
    }
    if (intent.zoomFactor !== 1) {
      this.events.emit("zoom", {
        factor: intent.zoomFactor,
        source: "wheel",
        phase: "change",
        anchor: intent.anchor,
        point,
      });
    }
    if (intent.handled && this.preventDefault) event.preventDefault();
  };

  private beginPinch(): void {
    const points = [...this.pointers.values()];
    const first = points[0];
    const second = points[1];
    if (!first || !second || this.pinch) return;
    this.pointer.cancel();
    if (this.panning) {
      this.events.emit("pan", {
        deltaX: 0,
        deltaY: 0,
        source: "pointer",
        phase: "cancel",
        point: this.down?.point ?? first,
      });
    }
    this.panning = false;
    this.primaryPointerId = null;
    this.down = null;
    const distance = Math.hypot(second.x - first.x, second.y - first.y);
    this.pinch = { startDistance: Math.max(1, distance), lastScale: 1 };
    this.events.emit("pinch", {
      scale: 1,
      midpoint: this.midpoint(first, second),
      phase: "start",
    });
  }

  private updatePinch(): void {
    if (!this.pinch) return;
    const points = [...this.pointers.values()];
    const first = points[0];
    const second = points[1];
    if (!first || !second) return;
    const distance = Math.hypot(second.x - first.x, second.y - first.y);
    const scale = pinchScale(distance, this.pinch.startDistance);
    const factor = scale / this.pinch.lastScale;
    const midpoint = this.midpoint(first, second);
    if (factor > 0 && factor !== 1) {
      this.events.emit("zoom", {
        factor,
        source: "pinch",
        phase: "change",
        anchor: { kind: "cursor", x: midpoint.x },
        point: midpoint,
      });
    }
    this.events.emit("pinch", {
      scale,
      midpoint,
      phase: "change",
    });
    this.pinch.lastScale = scale;
  }

  private endPinch(phase: "end" | "cancel", point: InputPoint | null): void {
    if (!this.pinch) return;
    const scale = this.pinch.lastScale;
    this.pinch = null;
    const points = [...this.pointers.values()];
    const first = points[0];
    const second = points[1];
    const midpoint =
      first && second
        ? this.midpoint(first, second)
        : point ?? first ?? emptyPoint();
    this.pointers.clear();
    this.lastPoints.clear();
    this.primaryPointerId = null;
    this.down = null;
    this.events.emit("pinch", { scale, midpoint, phase });
  }

  private midpoint(a: InputPoint, b: InputPoint): InputPoint {
    const point = pinchMidpoint(a, b);
    return {
      x: point.x,
      y: point.y,
      pointerType: "touch",
      pressure: 0,
      tiltX: 0,
      tiltY: 0,
    };
  }

  private point(event: PointerEvent | WheelEvent): InputPoint {
    const rect = this.target?.getBoundingClientRect?.();
    const pointerType =
      "pointerType" in event ? normalizePointerType(event.pointerType) : "unknown";
    return {
      x: event.clientX - (rect?.left ?? 0),
      y: event.clientY - (rect?.top ?? 0),
      pointerType,
      pressure: "pressure" in event && Number.isFinite(event.pressure) ? event.pressure : 0,
      tiltX: "tiltX" in event && Number.isFinite(event.tiltX) ? event.tiltX : 0,
      tiltY: "tiltY" in event && Number.isFinite(event.tiltY) ? event.tiltY : 0,
    };
  }

  private modifiers(event: PointerEvent | WheelEvent): InputModifiers {
    return {
      shift: event.shiftKey,
      ctrl: event.ctrlKey,
      alt: event.altKey,
      meta: event.metaKey,
    };
  }

  private capture(pointerId: number): void {
    try {
      this.target?.setPointerCapture?.(pointerId);
    } catch {
      // Capture is best-effort; the pointer session still tracks the gesture.
    }
  }

  private releaseCapture(pointerId: number): void {
    try {
      this.target?.releasePointerCapture?.(pointerId);
    } catch {
      // Nothing to release.
    }
  }
}

function detectPlatform(): WheelPlatform {
  const nav = (globalThis as { navigator?: { platform?: string } }).navigator;
  return nav?.platform && /Mac|iPhone|iPad/.test(nav.platform) ? "mac" : "other";
}

function normalizePointerType(value: string): InputPointerType {
  return value === "mouse" || value === "pen" || value === "touch" ? value : "unknown";
}

function emptyPoint(): InputPoint {
  return {
    x: 0,
    y: 0,
    pointerType: "unknown",
    pressure: 0,
    tiltX: 0,
    tiltY: 0,
  };
}
