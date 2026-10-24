import { afterEach, describe, expect, it, vi } from "vitest";

import { KeyboardController } from "../../src/core/interaction/keyboard-controller.js";
import type { KeyboardHost, KeyboardInput } from "../../src/core/interaction/keyboard-controller.js";

function makeHost(overrides: Partial<KeyboardHost> = {}) {
  const calls: string[] = [];
  const host: KeyboardHost = {
    usable: () => true,
    activeElementAllowed: () => true,
    panBars: (bars) => calls.push(`pan:${bars}`),
    zoom: (direction) => calls.push(`zoom:${direction}`),
    moveCrosshair: (dx, dy) => calls.push(`crosshair:${dx}:${dy}`),
    cancel: () => calls.push("cancel"),
    activateTool: (tool) => calls.push(`tool:${tool}`),
    undo: () => calls.push("undo"),
    redo: () => calls.push("redo"),
    deleteSelection: () => calls.push("delete"),
    placeAnchor: () => calls.push("anchor"),
    announce: () => calls.push("announce"),
    resetView: () => calls.push("reset"),
    fitContent: () => calls.push("fit"),
    ...overrides,
  };
  return { calls, host };
}

function keyEvent(key: string, options: Partial<KeyboardInput> = {}): KeyboardInput {
  return {
    key,
    code: options.code,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    target: null,
    defaultPrevented: false,
    repeat: false,
    preventDefault: vi.fn(),
    ...options,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("keyboard controller", () => {
  it("pans one bar per press and repeats after 300/100 ms", () => {
    vi.useFakeTimers();
    const { calls, host } = makeHost();
    const keyboard = new KeyboardController(host);

    const down = keyEvent("ArrowRight");
    expect(keyboard.handleKeyDown(down)).toBe(true);
    expect(down.preventDefault).toHaveBeenCalled();
    expect(calls).toEqual(["pan:1"]);

    vi.advanceTimersByTime(299);
    expect(calls).toEqual(["pan:1"]);
    vi.advanceTimersByTime(1);
    expect(calls).toEqual(["pan:1", "pan:1"]);
    vi.advanceTimersByTime(100);
    expect(calls).toEqual(["pan:1", "pan:1", "pan:1"]);

    expect(keyboard.handleKeyUp(keyEvent("ArrowRight"))).toBe(true);
    vi.advanceTimersByTime(500);
    expect(calls).toEqual(["pan:1", "pan:1", "pan:1"]);
  });

  it("zooms with Mod+ArrowUp/Down through the registry", () => {
    const { calls, host } = makeHost();
    const keyboard = new KeyboardController(host);

    expect(keyboard.handleKeyDown(keyEvent("ArrowUp", { metaKey: true }))).toBe(true);
    expect(keyboard.handleKeyDown(keyEvent("ArrowDown", { ctrlKey: true }))).toBe(true);
    expect(calls).toEqual(["zoom:1", "zoom:-1"]);
  });

  it("zooms through the registry and handles edit/delete/anchor/escape", () => {
    const { calls, host } = makeHost();
    const keyboard = new KeyboardController(host);

    expect(keyboard.handleKeyDown(keyEvent("+"))).toBe(true);
    expect(keyboard.handleKeyDown(keyEvent("z", { metaKey: true }))).toBe(true);
    expect(keyboard.handleKeyDown(keyEvent("z", { metaKey: true, shiftKey: true }))).toBe(true);
    expect(keyboard.handleKeyDown(keyEvent("Delete"))).toBe(true);
    expect(keyboard.handleKeyDown(keyEvent(" "))).toBe(true);
    expect(keyboard.handleKeyDown(keyEvent("Enter"))).toBe(true);
    expect(keyboard.handleKeyDown(keyEvent("Escape"))).toBe(true);
    expect(keyboard.handleKeyDown(keyEvent("v"))).toBe(true);

    expect(calls).toEqual([
      "zoom:1",
      "undo",
      "redo",
      "delete",
      "anchor",
      "announce",
      "cancel",
      "tool:cursor",
    ]);
  });

  it("moves the keyboard crosshair with Shift+Arrow", () => {
    const { calls, host } = makeHost();
    const keyboard = new KeyboardController(host);
    expect(keyboard.handleKeyDown(keyEvent("ArrowLeft", { shiftKey: true }))).toBe(true);
    expect(keyboard.handleKeyDown(keyEvent("ArrowDown", { shiftKey: true }))).toBe(true);
    expect(calls).toEqual(["crosshair:-1:0", "crosshair:0:8"]);
  });

  it("respects the input, focus and repeat guards", () => {
    const { calls, host } = makeHost();
    const keyboard = new KeyboardController(host);

    expect(
      keyboard.handleKeyDown(keyEvent("ArrowRight", { target: { tagName: "INPUT" } })),
    ).toBe(false);
    expect(keyboard.handleKeyDown(keyEvent("ArrowRight", { repeat: true }))).toBe(false);
    expect(calls).toEqual([]);

    const blocked = new KeyboardController(makeHost({ activeElementAllowed: () => false }).host);
    expect(blocked.handleKeyDown(keyEvent("ArrowRight"))).toBe(false);
  });

  it("stops repeat on dispose", () => {
    vi.useFakeTimers();
    const { calls, host } = makeHost();
    const keyboard = new KeyboardController(host);
    keyboard.handleKeyDown(keyEvent("ArrowRight"));
    keyboard.dispose();
    vi.advanceTimersByTime(1000);
    expect(calls).toEqual(["pan:1"]);
  });
});
