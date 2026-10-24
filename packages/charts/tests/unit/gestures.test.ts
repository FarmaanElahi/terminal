import { describe, expect, it } from "vitest";

import {
  PAN_THRESHOLD_PX,
  WheelAccumulator,
  classifyWheel,
  decayVelocity,
  normalizeWheelDelta,
  normalizeWheelNotches,
  pinchMidpoint,
  pinchScale,
  pinchZoomStep,
  priceAxisDragRatio,
  priceAxisWheelAnchorY,
  resolvePanStart,
  scaleRangeAroundCenter,
  shouldStartPan,
  timeAxisScaleRatio,
  velocityFromSamples,
  zoomFactor,
  zoomFactorFromNotches,
} from "../../src/core/gestures.js";

describe("pan threshold", () => {
  it("treats 5 px as a press and 6 px as the drag crossing", () => {
    expect(PAN_THRESHOLD_PX).toBe(5);
    expect(shouldStartPan(4, 0)).toBe(false);
    expect(shouldStartPan(5, 0)).toBe(false);
    expect(shouldStartPan(6, 0)).toBe(true);
    expect(shouldStartPan(3, 3)).toBe(true);
    expect(shouldStartPan(2, 2)).toBe(false);
  });

  it("anchors at the crossing point and discards pre-threshold movement", () => {
    expect(resolvePanStart({ x: 0, y: 0 }, { x: 4, y: 0 })).toEqual({ active: false, anchor: null });
    expect(resolvePanStart({ x: 0, y: 0 }, { x: 5, y: 0 })).toEqual({ active: false, anchor: null });
    expect(resolvePanStart({ x: 0, y: 0 }, { x: 6, y: 0 })).toEqual({
      active: true,
      anchor: { x: 6, y: 0 },
    });
    expect(resolvePanStart({ x: 10, y: 10 }, { x: 13, y: 13 })).toEqual({
      active: true,
      anchor: { x: 13, y: 13 },
    });
  });
});

describe("wheel normalization", () => {
  it("converts raw deltas to notches (raw / 100, line x32, page x120)", () => {
    expect(normalizeWheelNotches(100, 0)).toBe(1);
    expect(normalizeWheelNotches(2, 1)).toBeCloseTo(0.64);
    expect(normalizeWheelNotches(1, 2)).toBeCloseTo(1.2);
    expect(normalizeWheelNotches(0, 0)).toBe(0);
  });

  it("keeps the legacy pixel normalization equivalent to notches x100", () => {
    expect(normalizeWheelDelta(3, 0, 800)).toBe(3);
    expect(normalizeWheelDelta(2, 1, 800)).toBe(64);
    expect(normalizeWheelDelta(1, 2, 800)).toBe(120);
  });

  it("caps zoom at one 10% step per event", () => {
    expect(zoomFactorFromNotches(-1)).toBeCloseTo(1.1);
    expect(zoomFactorFromNotches(-10)).toBeCloseTo(1.1);
    expect(zoomFactorFromNotches(1)).toBeCloseTo(0.9);
    expect(zoomFactorFromNotches(0.1)).toBeCloseTo(0.99);
    expect(zoomFactor(-100)).toBeCloseTo(1.1);
  });
});

describe("wheel accumulator", () => {
  it("zooms proportionally with a per-event cap", () => {
    const wheel = new WheelAccumulator();
    expect(wheel.process({ deltaX: 0, deltaY: -100, deltaMode: 0 })).toMatchObject({
      panPx: 0,
      zoomSteps: 1,
      zoomFactor: 1.1,
      anchor: { kind: "right-offset" },
      handled: true,
    });
    expect(wheel.process({ deltaX: 0, deltaY: 1000, deltaMode: 0 }).zoomFactor).toBeCloseTo(0.9);
    expect(wheel.process({ deltaX: 0, deltaY: 10, deltaMode: 0 }).zoomFactor).toBeCloseTo(0.99);
  });

  it("pans 80 px per horizontal notch", () => {
    const wheel = new WheelAccumulator();
    expect(wheel.process({ deltaX: 100, deltaY: 0, deltaMode: 0 }).panPx).toBe(80);
    expect(wheel.process({ deltaX: -120, deltaY: 0, deltaMode: 0 }).panPx).toBe(-96);
  });

  it("locks the dominant axis at 3:1", () => {
    const panOnly = new WheelAccumulator();
    expect(panOnly.process({ deltaX: 100, deltaY: 20, deltaMode: 0 })).toMatchObject({
      panPx: 80,
      zoomFactor: 1,
    });

    const zoomOnly = new WheelAccumulator();
    expect(zoomOnly.process({ deltaX: 20, deltaY: 100, deltaMode: 0 })).toMatchObject({
      panPx: 0,
      zoomFactor: 0.9,
    });

    const both = new WheelAccumulator();
    expect(both.process({ deltaX: 50, deltaY: 50, deltaMode: 0 })).toMatchObject({
      panPx: 40,
      zoomFactor: 0.95,
    });
  });

  it("applies the 3:1 lock to accumulated totals", () => {
    const wheel = new WheelAccumulator();
    expect(wheel.process({ deltaX: 40, deltaY: 0, deltaMode: 0, timeStamp: 0 }).panPx).toBe(32);
    expect(wheel.process({ deltaX: 40, deltaY: 0, deltaMode: 0, timeStamp: 50 }).panPx).toBe(32);
    // Totals are (80, 20): x is >= 3x y, so the vertical component is dropped.
    expect(
      wheel.process({ deltaX: 0, deltaY: 20, deltaMode: 0, timeStamp: 60 }),
    ).toMatchObject({ panPx: 0, zoomFactor: 1 });
  });

  it("resets accumulated totals after a 100 ms gap", () => {
    const wheel = new WheelAccumulator();
    expect(wheel.process({ deltaX: 120, deltaY: 0, deltaMode: 0, timeStamp: 0 }).panPx).toBe(96);
    // Without a reset the totals (120, 30) would drop y; after the reset the
    // vertical event zooms.
    const intent = wheel.process({ deltaX: 0, deltaY: 30, deltaMode: 0, timeStamp: 150 });
    expect(intent.panPx).toBe(0);
    expect(intent.zoomFactor).toBeCloseTo(0.97);
  });

  it("swaps axes with Shift only on non-macOS", () => {
    const other = new WheelAccumulator();
    expect(
      other.process({ deltaX: 0, deltaY: -100, deltaMode: 0, shiftKey: true, platform: "other" }),
    ).toMatchObject({ panPx: 80, zoomFactor: 1 });

    const mac = new WheelAccumulator();
    expect(
      mac.process({ deltaX: 0, deltaY: -100, deltaMode: 0, shiftKey: true, platform: "mac" }),
    ).toMatchObject({ panPx: 0, zoomFactor: 1.1 });
  });

  it("anchors modifier zoom at the cursor and plain zoom at the right offset", () => {
    const other = new WheelAccumulator();
    expect(
      other.process({ deltaX: 0, deltaY: -100, deltaMode: 0, ctrlKey: true, cursorX: 42 }),
    ).toMatchObject({ anchor: { kind: "cursor", x: 42 } });
    expect(other.process({ deltaX: 0, deltaY: -100, deltaMode: 0 })).toMatchObject({
      anchor: { kind: "right-offset" },
    });

    const mac = new WheelAccumulator();
    expect(
      mac.process({
        deltaX: 0,
        deltaY: -100,
        deltaMode: 0,
        metaKey: true,
        cursorX: 7,
        platform: "mac",
      }),
    ).toMatchObject({ anchor: { kind: "cursor", x: 7 } });
    // Ctrl is not Mod on macOS: it behaves like a plain wheel (E20).
    expect(
      mac.process({ deltaX: 0, deltaY: -100, deltaMode: 0, ctrlKey: true, platform: "mac" }),
    ).toMatchObject({ anchor: { kind: "right-offset" } });
  });

  it("converts line and page wheel modes through the accumulator", () => {
    const line = new WheelAccumulator();
    const lineIntent = line.process({ deltaX: 0, deltaY: -2, deltaMode: 1 });
    expect(lineIntent.zoomSteps).toBeCloseTo(0.64);
    expect(lineIntent.zoomFactor).toBeCloseTo(1.064);

    const page = new WheelAccumulator();
    expect(page.process({ deltaX: 0, deltaY: -1, deltaMode: 2 })).toMatchObject({
      zoomSteps: 1,
      zoomFactor: 1.1,
    });
  });

  it("keeps the legacy stateless classifier behavior", () => {
    expect(classifyWheel({ deltaX: 0, deltaY: -100, deltaMode: 0 }).kind).toBe("zoom");
    expect(classifyWheel({ deltaX: 80, deltaY: 10, deltaMode: 0 }).kind).toBe("pan");
    expect(classifyWheel({ deltaX: 0, deltaY: -100, deltaMode: 0, shiftKey: true }).kind).toBe("pan");
    expect(classifyWheel({ deltaX: 0, deltaY: -100, deltaMode: 0, ctrlKey: true }).factor).toBeGreaterThan(1);
    expect(classifyWheel({ deltaX: 0, deltaY: -1000, deltaMode: 0 }).factor).toBeCloseTo(1.1);
    expect(classifyWheel({ deltaX: 0, deltaY: 1000, deltaMode: 0 }).factor).toBeCloseTo(0.9);
  });
});

describe("axis formulas", () => {
  it("uses the damped price-axis ratio around the range centre", () => {
    // 60 px drag at H=791: (395+158)/(335+158) = 1.12170...
    expect(priceAxisDragRatio(396, 456, 791)).toBeCloseTo(1.1217038, 6);
    expect(priceAxisDragRatio(400, 400, 791)).toBe(1);

    const range = scaleRangeAroundCenter(100, 200, priceAxisDragRatio(396, 456, 791));
    expect(range.min).toBeCloseTo(93.9148075, 5);
    expect(range.max).toBeCloseTo(206.0851925, 5);
  });

  it("floors the price ratio at 0.1", () => {
    expect(priceAxisDragRatio(2, 0, 2)).toBe(0.1);
    expect(priceAxisDragRatio(0, 0, 0)).toBe(1);
  });

  it("moves the price-axis wheel anchor 15 px per notch", () => {
    expect(priceAxisWheelAnchorY(400, -1)).toBe(385);
    expect(priceAxisWheelAnchorY(400, 1)).toBe(415);
  });

  it("scales time by (W-x)/(W-startX) with a fixed right edge", () => {
    expect(timeAxisScaleRatio(100, 200, 1000)).toBeCloseTo(800 / 900);
    expect(timeAxisScaleRatio(1000, 500, 1000)).toBe(1);
    expect(timeAxisScaleRatio(0, 1200, 1000)).toBe(0);
    expect(timeAxisScaleRatio(100, 200, 0)).toBe(1);
  });
});

describe("pinch", () => {
  it("uses the pointer midpoint", () => {
    expect(pinchMidpoint({ x: 0, y: 0 }, { x: 10, y: 20 })).toEqual({ x: 5, y: 10 });
  });

  it("derives cumulative scale and a 10x step", () => {
    expect(pinchScale(220, 200)).toBeCloseTo(1.1);
    expect(pinchScale(0, 0)).toBe(1);
    expect(pinchZoomStep(1.1, 1)).toBeCloseTo(1);
    expect(pinchZoomStep(0.9, 1)).toBeCloseTo(-1);
    expect(pinchZoomStep(1.1, 1.05)).toBeCloseTo(0.5);
  });
});

describe("kinematics", () => {
  it("uses frame-independent decay", () => {
    expect(decayVelocity(1, 140)).toBeCloseTo(0.5);
    expect(decayVelocity(1, 280)).toBeCloseTo(0.25);
    expect(decayVelocity(1, 0)).toBe(0);
  });

  it("derives bounded velocity from a recent sample window", () => {
    expect(velocityFromSamples([{ x: 0, time: 0 }, { x: 100, time: 100 }])).toBe(1);
    expect(velocityFromSamples([{ x: 0, time: 0 }])).toBe(0);
    expect(velocityFromSamples([{ x: 0, time: 0 }, { x: 1000, time: 1 }])).toBe(6);
  });
});
