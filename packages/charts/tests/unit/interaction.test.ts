import { describe, expect, it } from "vitest";

import { createGestureSession } from "../../src/core/interaction/types.js";

describe("gesture session defaults", () => {
  it("starts idle on the plot with no pointers or transaction", () => {
    const session = createGestureSession();

    expect(session.phase).toBe("idle");
    expect(session.surface).toBe("plot");
    expect(session.pointerId).toBeNull();
    expect(session.downPoint).toBeNull();
    expect(session.anchorPoint).toBeNull();
    expect(session.lastPoint).toBeNull();
    expect(session.pressSelection).toEqual({ kind: "none" });
    expect(session.modifiers).toEqual({ shift: false, mod: false, alt: false });
    expect(session.transaction).toBeNull();
    expect(session.longPressTimer).toBeNull();
  });

  it("merges overrides without sharing mutable state between sessions", () => {
    const first = createGestureSession({ phase: "panning", modifiers: { shift: true, mod: false, alt: false } });
    const second = createGestureSession();

    expect(first.phase).toBe("panning");
    expect(first.modifiers.shift).toBe(true);
    expect(second.phase).toBe("idle");
    expect(second.modifiers.shift).toBe(false);
    expect(first).not.toBe(second);
  });
});
