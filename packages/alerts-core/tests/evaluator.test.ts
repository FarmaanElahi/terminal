import { describe, expect, it } from "vitest";
import {
  ALERT_OPERATORS,
  ALERT_TRIGGERS,
  computeAlertEventId,
  createAlertState,
  crossingDirection,
  evaluateAlertSample,
  reconcileStudyBinding,
  type AlertDefinition,
  type AlertSample,
  type StudyBinding,
} from "../src/index.js";

const alert: AlertDefinition = {
  id: "alert-1",
  name: "Cross",
  symbol: "NVDA",
  alertType: "price",
  display: "priceLine",
  lhs: { kind: "price" },
  rhs: { kind: "constant", value: 100 },
  operator: "crossesAbove",
  trigger: "once",
  enabled: true,
  createdAt: 1,
};

function sample(time: number, lhs: number, rhs = 100, closed = true): AlertSample {
  return { symbol: "NVDA", time, lhs, rhs, price: lhs, closed };
}

describe("event-only operators", () => {
  it("exposes only crossing operators", () => {
    expect(ALERT_OPERATORS).toEqual(["crossesAbove", "crossesBelow", "crosses"]);
    expect(ALERT_TRIGGERS).toEqual(["once", "oncePerBar", "oncePerBarClose", "oncePerMinute"]);
    expect(ALERT_OPERATORS).not.toContain("greaterThan");
    expect(ALERT_OPERATORS).not.toContain("lessThan");
  });

  it("detects crossings in either direction and reports direction", () => {
    expect(crossingDirection(99, 100, 101, 100, "crossesAbove")).toBe("above");
    expect(crossingDirection(101, 100, 99, 100, "crossesBelow")).toBe("below");
    expect(crossingDirection(99, 100, 101, 100, "crosses")).toBe("above");
    expect(crossingDirection(101, 100, 99, 100, "crosses")).toBe("below");
    expect(crossingDirection(99, 100, 101, 100, "crossesBelow")).toBeNull();
    expect(crossingDirection(101, 100, 99, 100, "crossesAbove")).toBeNull();
  });

  it("does not treat touching or staying on one side as a crossing", () => {
    expect(crossingDirection(99, 100, 100, 100, "crossesAbove")).toBeNull();
    expect(crossingDirection(101, 100, 100, 100, "crossesBelow")).toBeNull();
    expect(crossingDirection(100, 100, 101, 100, "crossesAbove")).toBe("above");
    expect(crossingDirection(100, 100, 99, 100, "crossesBelow")).toBe("below");
    expect(crossingDirection(99, 100, 99.5, 100, "crosses")).toBeNull();
  });

  it("supports moving operands (plot crossing a live price)", () => {
    expect(crossingDirection(99, 100, 101, 100.5, "crossesAbove")).toBe("above");
    expect(crossingDirection(101, 100, 100.4, 100.5, "crossesBelow")).toBe("below");
  });
});

describe("state machine triggers", () => {
  it("primes without firing, then fires once and latches", () => {
    const state = createAlertState(alert.id);
    const primed = evaluateAlertSample(alert, state, sample(1, 99), { now: 1000 });
    expect(primed.event).toBeNull();
    const fired = evaluateAlertSample(alert, primed.state, sample(2, 101), { now: 2000 });
    expect(fired.event?.direction).toBe("above");
    expect(fired.state.status).toBe("triggered");
    const again = evaluateAlertSample(alert, fired.state, sample(3, 99), { now: 3000 });
    expect(again.event).toBeNull();
    expect(again.state.lastBarTime).toBe(2);
  });

  it("oncePerBar suppresses a second crossing in the same bar", () => {
    const perBar = { ...alert, trigger: "oncePerBar" as const };
    const primed = evaluateAlertSample(perBar, createAlertState(alert.id), sample(1, 99), { now: 1000 });
    const fired = evaluateAlertSample(perBar, primed.state, sample(2, 101), { now: 2000 });
    expect(fired.event).not.toBeNull();
    const sameBar = evaluateAlertSample(perBar, fired.state, sample(2, 99), { now: 2100 });
    expect(sameBar.event).toBeNull();
    const nextBar = evaluateAlertSample(perBar, {
      ...sameBar.state,
      lastLhs: 99,
    }, sample(3, 101), { now: 3000 });
    expect(nextBar.event).not.toBeNull();
  });

  it("oncePerBarClose ignores open samples and advances only on closed bars", () => {
    const closeOnly = { ...alert, trigger: "oncePerBarClose" as const };
    const primed = evaluateAlertSample(closeOnly, createAlertState(alert.id), sample(1, 99), { now: 1000 });
    const open = evaluateAlertSample(closeOnly, primed.state, sample(2, 101, 100, false), { now: 2000 });
    expect(open.event).toBeNull();
    expect(open.state.lastLhs).toBe(99);
    const closed = evaluateAlertSample(closeOnly, open.state, sample(2, 101, 100, true), { now: 3000 });
    expect(closed.event).not.toBeNull();
    expect(closed.state.lastTriggerBarTime).toBe(2);
  });

  it("oncePerMinute gates by wall clock while still being event-only", () => {
    const perMinute = { ...alert, trigger: "oncePerMinute" as const };
    const primed = evaluateAlertSample(perMinute, createAlertState(alert.id), sample(1, 99), { now: 1_000 });
    const first = evaluateAlertSample(perMinute, primed.state, sample(2, 101), { now: 2_000 });
    expect(first.event).not.toBeNull();
    const second = evaluateAlertSample(perMinute, first.state, sample(3, 99), { now: 3_000 });
    expect(second.event).toBeNull();
    const third = evaluateAlertSample(perMinute, second.state, sample(4, 101), { now: 4_000 });
    expect(third.event).toBeNull();
    const afterMinute = evaluateAlertSample(perMinute, third.state, sample(5, 99), { now: 63_000 });
    expect(afterMinute.event).toBeNull();
    const crossingAgain = evaluateAlertSample(perMinute, afterMinute.state, sample(6, 101), { now: 64_000 });
    expect(crossingAgain.event).not.toBeNull();
  });

  it("marks expired definitions without firing", () => {
    const expiring = { ...alert, expireAt: 5_000 };
    const primed = evaluateAlertSample(expiring, createAlertState(alert.id), sample(1, 99), { now: 1_000 });
    const expired = evaluateAlertSample(expiring, primed.state, sample(2, 101), { now: 6_000 });
    expect(expired.event).toBeNull();
    expect(expired.state.status).toBe("expired");
  });

  it("uses deterministic event ids for the same crossing", () => {
    const primed = evaluateAlertSample(alert, createAlertState(alert.id), sample(1, 99), { now: 1_000 });
    const first = evaluateAlertSample(alert, primed.state, sample(2, 101), { now: 2_000 });
    const second = evaluateAlertSample(alert, primed.state, sample(2, 101), { now: 9_999 });
    expect(first.event?.id).toBe(second.event?.id);
    expect(first.event?.id).toBe(computeAlertEventId(alert.id, 2, "above", 0));
    expect(first.event?.dedupeKey).toBe(`${alert.id}|2|above|0`);
  });

  it("does not evaluate a disabled or stale definition", () => {
    const disabled = evaluateAlertSample(
      { ...alert, enabled: false },
      createAlertState(alert.id),
      sample(1, 101),
      { now: 1_000 },
    );
    expect(disabled.event).toBeNull();
    expect(disabled.state.status).toBe("disabled");
    const stale = evaluateAlertSample(
      { ...alert, stale: true, error: "Inputs changed" },
      createAlertState(alert.id),
      sample(1, 101),
      { now: 1_000 },
    );
    expect(stale.event).toBeNull();
    expect(stale.state.status).toBe("stale");
  });
});

describe("plot binding reconciliation", () => {
  const lhs = {
    kind: "studyPlot" as const,
    studyType: "ema",
    studyName: "EMA",
    plotId: "ema",
    inputs: { length: 20 },
    inputsHash: "ema-20",
  };
  const rhs = {
    kind: "studyPlot" as const,
    studyType: "rsi",
    studyName: "RSI",
    plotId: "rsi",
    inputs: { length: 14 },
    inputsHash: "rsi-14",
  };
  const plotVsPlot: AlertDefinition = {
    ...alert,
    alertType: "plot",
    display: "marker",
    timeframe: "1D",
    lhs,
    rhs,
  };
  const bindings: StudyBinding[] = [
    { symbol: "NVDA", timeframe: "1D", instanceId: "ema-1", studyType: "ema", studyName: "EMA", inputsHash: "ema-20" },
    { symbol: "NVDA", timeframe: "1D", instanceId: "rsi-1", studyType: "rsi", studyName: "RSI", inputsHash: "rsi-14" },
  ];

  it("checks both plot operands in a plot-vs-plot alert", () => {
    expect(reconcileStudyBinding(plotVsPlot, bindings)).toBeNull();
    const mismatched = bindings.map((binding) =>
      binding.studyType === "rsi" ? { ...binding, inputsHash: "rsi-21" } : binding,
    );
    expect(reconcileStudyBinding(plotVsPlot, mismatched)).toEqual({
      stale: true,
      error: "RSI inputs changed. Re-arm the alert after reviewing the indicator settings.",
    });
  });
});
