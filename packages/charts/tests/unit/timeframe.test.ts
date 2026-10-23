import { describe, expect, it } from "vitest";

import {
  defaultVisibleBars,
  formatTimeframe,
  isBuiltinTimeframe,
  isCustomTimeframe,
  isIntradayTimeframe,
  isMonthOrLongerTimeframe,
  normalizeTimeframe,
  normalizeTimeframeList,
  parseTimeframe,
  timeframeAmount,
  timeframeEquals,
  timeframeLabel,
  timeframeOptionLabel,
  timeframeStepMs,
  timeframeUnit,
} from "../../src/core/timeframe.js";
import type { Timeframe, TimeframeDefinition } from "../../src/core/types.js";

describe("timeframe contract", () => {
  it("round-trips arbitrary time intervals unchanged", () => {
    const intervals = ["1s", "90s", "7m", "45m", "3h", "2D", "2W", "6M", "12M"] as Timeframe[];
    for (const interval of intervals) {
      expect(parseTimeframe(interval)).toBe(interval);
      expect(formatTimeframe(interval)).toBe(interval);
      expect(isCustomTimeframe(interval)).toBe(false);
      expect(isBuiltinTimeframe(interval)).toBe(true);
      expect(timeframeEquals(interval, interval)).toBe(true);
    }
  });

  it("canonicalizes arbitrary interval input and loose aliases", () => {
    expect(parseTimeframe("07m")).toBe("7m");
    expect(parseTimeframe("2d")).toBe("2D");
    expect(parseTimeframe("2w")).toBe("2W");
    expect(parseTimeframe("1d")).toBe("1D");
    expect(parseTimeframe("6mo")).toBe("6M");
    expect(parseTimeframe("1y")).toBe("12M");
    expect(parseTimeframe("1yr")).toBe("12M");
    expect(parseTimeframe("180m")).toBe("3h");
    expect(parseTimeframe("90sec")).toBe("90s");
    expect(parseTimeframe(" 45 m ")).toBe("45m");
  });

  it("serializes object tick/volume/range definitions canonically", () => {
    const tick: TimeframeDefinition = { type: "tick", value: 100 };
    const volume: TimeframeDefinition = { type: "volume", value: 100_000 };
    const range: TimeframeDefinition = { type: "range", value: 0.5 };
    expect(formatTimeframe(tick)).toBe("tick:100");
    expect(formatTimeframe(volume)).toBe("volume:100000");
    expect(formatTimeframe(range)).toBe("range:0.5");
    expect(parseTimeframe("tick:100")).toEqual(tick);
    expect(parseTimeframe("volume:100000")).toEqual(volume);
    expect(parseTimeframe("range:0.5")).toEqual(range);
    expect(timeframeEquals(tick, "tick:100")).toBe(true);
    expect(timeframeEquals({ type: "range", value: 0.5 }, { type: "range", value: 0.5 })).toBe(true);
    expect(timeframeEquals({ type: "range", value: 0.5 }, { type: "range", value: 1 })).toBe(false);
  });

  it("rejects malformed or non-positive intervals", () => {
    for (const value of [
      null, undefined, "", "0m", "1.5m", "7Q", "-1m", "tick:0", "tick:-5",
      "volume:0", "range:-1", "nope", {},
    ]) {
      expect(parseTimeframe(value)).toBeNull();
    }
    expect(normalizeTimeframe("nope")).toBe("1D");
    expect(normalizeTimeframe("2d")).toBe("2D");
    expect(normalizeTimeframe({ type: "range", value: 2 })).toEqual({ type: "range", value: 2 });
  });

  it("normalizes drawing timeframe lists by canonical key", () => {
    const list = normalizeTimeframeList(["7m", "07m", "2D", { type: "tick", value: 100 }, "tick:100", "bad"]);
    expect(list.map(formatTimeframe)).toEqual(["7m", "2D", "tick:100"]);
  });

  it("classifies arbitrary units and computes fixed steps", () => {
    expect(timeframeUnit("90s")).toBe("s");
    expect(timeframeUnit("45m")).toBe("m");
    expect(timeframeUnit("3h")).toBe("h");
    expect(timeframeUnit("2D")).toBe("D");
    expect(timeframeUnit("2W")).toBe("W");
    expect(timeframeUnit("6M")).toBe("M");
    expect(timeframeUnit({ type: "tick", value: 10 })).toBeNull();
    expect(timeframeAmount("45m")).toBe(45);
    expect(timeframeAmount("6M")).toBe(6);
    expect(timeframeAmount({ type: "tick", value: 10 })).toBeNull();
    expect(timeframeStepMs("90s")).toBe(90_000);
    expect(timeframeStepMs("7m")).toBe(420_000);
    expect(timeframeStepMs("3h")).toBe(10_800_000);
    expect(timeframeStepMs("2D")).toBe(172_800_000);
    expect(timeframeStepMs("2W")).toBe(1_209_600_000);
    expect(timeframeStepMs("6M")).toBeNull();
    expect(isIntradayTimeframe("3h")).toBe(true);
    expect(isIntradayTimeframe("2D")).toBe(false);
    expect(isMonthOrLongerTimeframe("6M")).toBe(true);
  });

  it("provides stable labels and sensible default windows", () => {
    expect(timeframeLabel("2D")).toBe("2D");
    expect(timeframeLabel({ type: "tick", value: 100 })).toBe("100 tick");
    expect(timeframeOptionLabel({ type: "volume", value: 100_000 })).toBe("Volume 100,000");
    const values = (["90s", "45m", "3h", "2D", "2W", "6M", "12M", { type: "tick", value: 100 }] as Timeframe[]).map(defaultVisibleBars);
    expect(values.every((value) => value > 0)).toBe(true);
    expect(defaultVisibleBars("12M")).toBeLessThan(defaultVisibleBars("6M"));
  });
});
