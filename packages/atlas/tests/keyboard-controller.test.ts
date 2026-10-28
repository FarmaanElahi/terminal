import { describe, expect, it, vi } from "vitest";

import {
  KeyboardController,
  keyToAction,
} from "../src/render/native/core/KeyboardController.js";
import type { KeyboardControllerDeps } from "../src/render/native/core/KeyboardController.js";

class FakeKeyTarget {
  private readonly listeners = new Map<string, Set<(event: unknown) => void>>();

  addEventListener(type: string, listener: (event: unknown) => void): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatch(type: string, event: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }

  element(): HTMLElement {
    return this as unknown as HTMLElement;
  }
}

function key(overrides: Partial<KeyboardEvent> = {}): KeyboardEvent {
  return {
    key: "",
    code: "",
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    preventDefault: vi.fn(),
    ...overrides,
  } as unknown as KeyboardEvent;
}

function deps(): KeyboardControllerDeps {
  return {
    panByBars: vi.fn(),
    zoomByStep: vi.fn(),
    stepCrosshair: vi.fn(),
    jumpToEdge: vi.fn(),
    resetView: vi.fn(),
    scrollToRealtime: vi.fn(),
    clearCrosshair: vi.fn(),
  };
}

describe("KeyboardController", () => {
  it("classifies navigation keys", () => {
    expect(keyToAction(key({ key: "ArrowLeft" }))).toEqual({ kind: "step", delta: -1 });
    expect(keyToAction(key({ key: "ArrowRight", shiftKey: true }))).toEqual({
      kind: "pan",
      bars: 10,
    });
    expect(keyToAction(key({ key: "ArrowRight", shiftKey: true, altKey: true }))).toEqual({
      kind: "realtime",
    });
    expect(keyToAction(key({ key: "+" }))).toEqual({ kind: "zoom", direction: 1 });
    expect(keyToAction(key({ key: "-" }))).toEqual({ kind: "zoom", direction: -1 });
    expect(keyToAction(key({ key: "Home" }))).toEqual({ kind: "edge", edge: "first" });
    expect(keyToAction(key({ key: "End" }))).toEqual({ kind: "edge", edge: "last" });
    expect(keyToAction(key({ key: "0" }))).toBeNull();
    expect(keyToAction(key({ key: "r", code: "KeyR", altKey: true }))).toEqual({
      kind: "reset",
    });
    expect(keyToAction(key({ key: "®", code: "KeyR", altKey: true }))).toEqual({
      kind: "reset",
    });
    expect(keyToAction(key({ key: "Escape" }))).toEqual({ kind: "clear" });
    expect(keyToAction(key({ key: "ArrowLeft", metaKey: true }))).toBeNull();
  });

  it("dispatches actions until detached", () => {
    const target = new FakeKeyTarget();
    const callbacks = deps();
    const controller = new KeyboardController(callbacks);
    controller.attach(target.element());

    const event = key({ key: "ArrowLeft" });
    target.dispatch("keydown", event);
    expect(callbacks.stepCrosshair).toHaveBeenCalledWith(-1);
    expect(event.preventDefault).toHaveBeenCalled();

    controller.detach();
    target.dispatch("keydown", key({ key: "ArrowLeft" }));
    expect(callbacks.stepCrosshair).toHaveBeenCalledTimes(1);
  });

  it("gives preempt a first chance", () => {
    const target = new FakeKeyTarget();
    const callbacks = deps();
    callbacks.preempt = vi.fn(() => true);
    const controller = new KeyboardController(callbacks);
    controller.attach(target.element());

    const event = key({ key: "Escape" });
    target.dispatch("keydown", event);

    expect(callbacks.preempt).toHaveBeenCalledWith(event);
    expect(callbacks.clearCrosshair).not.toHaveBeenCalled();
    expect(event.preventDefault).toHaveBeenCalled();
  });
});
