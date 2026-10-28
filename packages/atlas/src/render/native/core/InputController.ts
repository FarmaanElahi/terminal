import { AtlasEmitter } from "../../../core/util/events.js";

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

/** Inertial pan intent after a pointer is released. */
export interface FlingInput {
  point: InputPoint;
  velocityX: number;
  velocityY: number;
}

/** A held pointer that did not turn into a pan. */
export interface LongPressInput {
  pointerId: number;
  point: InputPoint;
  duration: number;
}

/** Touch gesture on a pane's price-axis edge. */
export interface AxisSheetInput {
  point: InputPoint;
  side: "left" | "right";
  phase: "open" | "close";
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
  fling: FlingInput;
  "long-press": LongPressInput;
  "axis:sheet": AxisSheetInput;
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
  private longPressTimer: ReturnType<typeof setTimeout> | null = null;
  private longPressPoint: InputPoint | null = null;
  private longPressPointerId: number | null = null;
  private axisSheetPointerId: number | null = null;
  private lastMoveTime = 0;
  private velocityX = 0;
  private velocityY = 0;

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
    this.cancelLongPress();
    this.closeAxisSheet(null);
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
    this.velocityX = 0;
    this.velocityY = 0;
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
    this.lastMoveTime = event.timeStamp || Date.now();
    this.velocityX = 0;
    this.velocityY = 0;
    this.startLongPress(event.pointerId, point);
    if (event.pointerType === "touch" && this.isAxisPoint(point)) {
      this.axisSheetPointerId = event.pointerId;
      this.events.emit("axis:sheet", { point, side: "right", phase: "open" });
    }
    this.capture(event.pointerId);
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    const point = this.point(event);
    const modifiers = this.modifiers(event);
    const previous = this.lastPoints.get(event.pointerId);
    const deltaX = previous ? point.x - previous.x : 0;
    const deltaY = previous ? point.y - previous.y : 0;
    this.lastPoints.set(event.pointerId, point);
    if (event.pointerId === this.primaryPointerId) {
      const now = event.timeStamp || Date.now();
      const dt = Math.max(8, now - this.lastMoveTime);
      this.lastMoveTime = now;
      this.velocityX = this.velocityX * 0.65 + (deltaX / dt) * 0.35;
      this.velocityY = this.velocityY * 0.65 + (deltaY / dt) * 0.35;
      if (Math.abs(deltaX) + Math.abs(deltaY) > 0) this.cancelLongPress();
    }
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
    this.cancelLongPress();
    this.closeAxisSheet(point, event.pointerId);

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
      if (Math.hypot(this.velocityX, this.velocityY) > 0.05) {
        this.events.emit("fling", {
          point,
          velocityX: this.velocityX,
          velocityY: this.velocityY,
        });
      }
    } else if (result.click) {
      this.events.emit("click", {
        point: this.down?.point ?? point,
        button: this.down?.button ?? event.button,
        modifiers: this.down?.modifiers ?? modifiers,
      });
    }
    this.primaryPointerId = null;
    this.down = null;
    this.velocityX = 0;
    this.velocityY = 0;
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
    this.cancelLongPress();
    this.closeAxisSheet(point, event.pointerId);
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
    this.velocityX = 0;
    this.velocityY = 0;
  };

  private readonly handlePointerLeave = (): void => {
    if (this.panning || this.pinch) return;
    this.cancelLongPress();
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

  private isAxisPoint(point: InputPoint): boolean {
    const width = this.target?.getBoundingClientRect?.().width ?? 0;
    return width > 0 && point.x >= width - 64;
  }

  private startLongPress(pointerId: number, point: InputPoint): void {
    this.cancelLongPress();
    this.longPressPointerId = pointerId;
    this.longPressPoint = point;
    this.longPressTimer = setTimeout(() => {
      this.longPressTimer = null;
      if (
        this.longPressPointerId === pointerId &&
        this.primaryPointerId === pointerId &&
        this.down &&
        this.pointer.phase === "pressed"
      ) {
        this.events.emit("long-press", { pointerId, point, duration: 450 });
      }
    }, 450);
  }

  private cancelLongPress(): void {
    if (this.longPressTimer !== null) {
      clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }
    this.longPressPointerId = null;
    this.longPressPoint = null;
  }

  private closeAxisSheet(point: InputPoint | null, pointerId?: number): void {
    if (this.axisSheetPointerId === null) return;
    if (pointerId !== undefined && pointerId !== this.axisSheetPointerId) return;
    this.axisSheetPointerId = null;
    this.events.emit("axis:sheet", {
      point: point ?? this.down?.point ?? emptyPoint(),
      side: "right",
      phase: "close",
    });
  }

  private beginPinch(): void {
    this.cancelLongPress();
    this.closeAxisSheet(null);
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

/** Pure gesture classifiers and kinematics. No DOM or chart state. */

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
