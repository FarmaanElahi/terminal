import { describe, expect, it, vi } from "vitest";

import { InputController } from "../src/render/native/core/InputController.js";
import type {
  ClickInput,
  InputPoint,
  AxisSheetInput,
  FlingInput,
  LongPressInput,
  PanInput,
  PinchInput,
  PointerInput,
  ZoomInput,
} from "../src/render/native/core/InputController.js";

class FakeInputTarget {
  readonly style: Record<string, string> = {};
  readonly captured: number[] = [];
  private readonly listeners = new Map<string, Set<(event: unknown) => void>>();

  addEventListener(type: string, listener: (event: unknown) => void): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  getBoundingClientRect(): DOMRect {
    return {
      left: 0,
      top: 0,
      right: 800,
      bottom: 600,
      width: 800,
      height: 600,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    };
  }

  setPointerCapture(pointerId: number): void {
    this.captured.push(pointerId);
  }

  releasePointerCapture(): void {}

  dispatch(type: string, event: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }

  element(): HTMLElement {
    return this as unknown as HTMLElement;
  }
}

function pointer(
  overrides: Partial<PointerEvent> & { pointerId?: number } = {},
): PointerEvent {
  return {
    pointerId: 1,
    pointerType: "mouse",
    button: 0,
    buttons: 1,
    clientX: 0,
    clientY: 0,
    timeStamp: 0,
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    pressure: 0.5,
    tiltX: 0,
    tiltY: 0,
    preventDefault: vi.fn(),
    ...overrides,
  } as unknown as PointerEvent;
}

function wheel(overrides: Partial<WheelEvent> = {}): WheelEvent {
  return {
    deltaX: 0,
    deltaY: 0,
    deltaMode: 0,
    clientX: 0,
    clientY: 0,
    timeStamp: 0,
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    preventDefault: vi.fn(),
    ...overrides,
  } as unknown as WheelEvent;
}

function setup() {
  const target = new FakeInputTarget();
  const controller = new InputController({ platform: "other" });
  controller.attach(target.element());
  return { target, controller };
}

describe("InputController", () => {
  it("classifies wheel zoom and horizontal scroll", () => {
    const { target, controller } = setup();
    const zooms: ZoomInput[] = [];
    const pans: PanInput[] = [];
    controller.on("zoom", (event) => zooms.push(event));
    controller.on("pan", (event) => pans.push(event));

    const zoomEvent = wheel({ deltaY: -100, timeStamp: 0 });
    target.dispatch("wheel", zoomEvent);
    expect(zooms).toHaveLength(1);
    expect(zooms[0]?.factor).toBeCloseTo(1.1, 8);
    expect(zooms[0]?.source).toBe("wheel");
    expect(zooms[0]?.anchor).toEqual({ kind: "right-offset" });
    expect(zoomEvent.preventDefault).toHaveBeenCalled();

    const panEvent = wheel({ deltaX: 100, timeStamp: 1000 });
    target.dispatch("wheel", panEvent);
    expect(pans.at(-1)).toMatchObject({
      deltaX: -80,
      deltaY: 0,
      source: "wheel",
      phase: "change",
    });
    expect(panEvent.preventDefault).toHaveBeenCalled();

    controller.destroy();
  });

  it("emits pointer pan phases and does not click after a drag", () => {
    const { target, controller } = setup();
    const pans: PanInput[] = [];
    const clicks: ClickInput[] = [];
    controller.on("pan", (event) => pans.push(event));
    controller.on("click", (event) => clicks.push(event));

    target.dispatch("pointerdown", pointer({ clientX: 10, clientY: 10 }));
    target.dispatch("pointermove", pointer({ clientX: 20, clientY: 10, buttons: 1 }));
    target.dispatch("pointermove", pointer({ clientX: 60, clientY: 10, buttons: 1 }));
    target.dispatch("pointerup", pointer({ clientX: 60, clientY: 10, buttons: 0 }));

    expect(pans.map((event) => event.phase)).toEqual(["start", "change", "end"]);
    expect(pans[1]?.deltaX).toBe(40);
    expect(clicks).toHaveLength(0);

    controller.destroy();
  });

  it("emits a click when the pointer stays below the drag threshold", () => {
    const { target, controller } = setup();
    const clicks: ClickInput[] = [];
    controller.on("click", (event) => clicks.push(event));

    target.dispatch("pointerdown", pointer({ clientX: 10, clientY: 10 }));
    target.dispatch("pointerup", pointer({ clientX: 11, clientY: 10, buttons: 0 }));

    expect(clicks).toHaveLength(1);
    expect(clicks[0]?.point).toMatchObject({ x: 10, y: 10 });

    controller.destroy();
  });

  it("carries pen pressure and tilt on pointer events", () => {
    const { target, controller } = setup();
    const downs: PointerInput[] = [];
    controller.on("pointer:down", (event) => downs.push(event));

    target.dispatch(
      "pointerdown",
      pointer({
        pointerType: "pen",
        clientX: 5,
        clientY: 6,
        pressure: 0.7,
        tiltX: 4,
        tiltY: -3,
      }),
    );

    expect(downs[0]?.point).toMatchObject<Partial<InputPoint>>({
      x: 5,
      y: 6,
      pointerType: "pen",
      pressure: 0.7,
      tiltX: 4,
      tiltY: -3,
    });

    controller.destroy();
  });

  it("emits a fling after a fast pan", () => {
    const { target, controller } = setup();
    const flings: FlingInput[] = [];
    controller.on("fling", (event) => flings.push(event));
    target.dispatch("pointerdown", pointer({ clientX: 10, clientY: 10, timeStamp: 0 }));
    target.dispatch("pointermove", pointer({ clientX: 40, clientY: 10, buttons: 1, timeStamp: 16 }));
    target.dispatch("pointermove", pointer({ clientX: 140, clientY: 10, buttons: 1, timeStamp: 32 }));
    target.dispatch("pointerup", pointer({ clientX: 140, clientY: 10, buttons: 0, timeStamp: 48 }));
    expect(flings).toHaveLength(1);
    expect(flings[0]?.velocityX).toBeGreaterThan(0.05);
    controller.destroy();
  });

  it("emits long-press when a pointer is held without dragging", () => {
    vi.useFakeTimers();
    const { target, controller } = setup();
    const presses: LongPressInput[] = [];
    controller.on("long-press", (event) => presses.push(event));
    target.dispatch("pointerdown", pointer({ clientX: 10, clientY: 10 }));
    vi.advanceTimersByTime(500);
    expect(presses).toHaveLength(1);
    target.dispatch("pointerup", pointer({ clientX: 10, clientY: 10, buttons: 0 }));
    controller.destroy();
    vi.useRealTimers();
  });

  it("opens and closes a touch axis sheet on the right edge", () => {
    const { target, controller } = setup();
    const sheets: AxisSheetInput[] = [];
    controller.on("axis:sheet", (event) => sheets.push(event));
    target.dispatch(
      "pointerdown",
      pointer({ pointerId: 7, pointerType: "touch", clientX: 760, clientY: 200 }),
    );
    target.dispatch(
      "pointerup",
      pointer({ pointerId: 7, pointerType: "touch", clientX: 760, clientY: 200, buttons: 0 }),
    );
    expect(sheets.map((event) => event.phase)).toEqual(["open", "close"]);
    controller.destroy();
  });

  it("emits pinch phases and pinch zoom", () => {
    const { target, controller } = setup();
    const pinches: PinchInput[] = [];
    const zooms: ZoomInput[] = [];
    controller.on("pinch", (event) => pinches.push(event));
    controller.on("zoom", (event) => zooms.push(event));

    target.dispatch(
      "pointerdown",
      pointer({ pointerId: 1, pointerType: "touch", clientX: 0, clientY: 0 }),
    );
    target.dispatch(
      "pointerdown",
      pointer({ pointerId: 2, pointerType: "touch", clientX: 100, clientY: 0 }),
    );
    target.dispatch(
      "pointermove",
      pointer({ pointerId: 2, pointerType: "touch", clientX: 200, clientY: 0, buttons: 1 }),
    );
    target.dispatch(
      "pointerup",
      pointer({ pointerId: 2, pointerType: "touch", clientX: 200, clientY: 0, buttons: 0 }),
    );

    expect(pinches.map((event) => event.phase)).toEqual(["start", "change", "end"]);
    expect(pinches[1]?.scale).toBeCloseTo(2, 8);
    expect(zooms[0]).toMatchObject({
      source: "pinch",
      phase: "change",
      anchor: { kind: "cursor", x: 100 },
    });
    expect(zooms[0]?.factor).toBeCloseTo(2, 8);

    controller.destroy();
  });
});
