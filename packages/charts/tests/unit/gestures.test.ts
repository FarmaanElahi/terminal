import { describe, expect, it } from "vitest";

import { classifyWheel, decayVelocity, normalizeWheelDelta, shouldStartPan, velocityFromSamples } from "../../src/core/gestures.js";

describe("gesture classifier and kinematics", () => {
  it("normalizes pixel, line, and page wheel deltas", () => {
    expect(normalizeWheelDelta(3, 0, 800)).toBe(3);
    expect(normalizeWheelDelta(2, 1, 800)).toBe(64);
    expect(normalizeWheelDelta(1, 2, 800)).toBe(120);
  });

  it("classifies wheel intent without stealing ctrl/meta zoom", () => {
    expect(classifyWheel({ deltaX: 0, deltaY: -100, deltaMode: 0 }).kind).toBe("zoom");
    expect(classifyWheel({ deltaX: 80, deltaY: 10, deltaMode: 0 }).kind).toBe("pan");
    expect(classifyWheel({ deltaX: 0, deltaY: -100, deltaMode: 0, shiftKey: true }).kind).toBe("pan");
    expect(classifyWheel({ deltaX: 0, deltaY: -100, deltaMode: 0, ctrlKey: true }).kind).toBe("zoom");
    expect(classifyWheel({ deltaX: 0, deltaY: -100, deltaMode: 0, ctrlKey: true }).factor).toBeGreaterThan(1);
    expect(classifyWheel({ deltaX: 20, deltaY: 10, deltaMode: 0 }).kind).toBe("zoom");
    expect(classifyWheel({ deltaX: 0, deltaY: -1000, deltaMode: 0 }).factor).toBeCloseTo(1.1);
    expect(classifyWheel({ deltaX: 0, deltaY: 1000, deltaMode: 0 }).factor).toBeCloseTo(0.9);
  });

  it("uses a movement threshold and frame-independent decay", () => {
    expect(shouldStartPan(2, 2)).toBe(false);
    expect(shouldStartPan(4, 0)).toBe(false);
    expect(shouldStartPan(3, 2)).toBe(true);
    expect(decayVelocity(1, 140)).toBeCloseTo(0.5);
    expect(decayVelocity(1, 280)).toBeCloseTo(0.25);
  });

  it("derives bounded velocity from a recent sample window", () => {
    expect(velocityFromSamples([{ x: 0, time: 0 }, { x: 100, time: 100 }])).toBe(1);
    expect(velocityFromSamples([{ x: 0, time: 0 }])).toBe(0);
    expect(velocityFromSamples([{ x: 0, time: 0 }, { x: 1000, time: 1 }])).toBe(6);
  });
});
