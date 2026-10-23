import { describe, expect, it } from "vitest";

import {
  CUSTOM_TIMEFRAME_PRESETS,
  TIMEFRAME_GROUPS,
  TIMEFRAME_IDS,
  TIMEFRAMES,
  defaultVisibleBars,
  formatTimeframe,
  isCustomTimeframe,
  isIntradayTimeframe,
  isMonthOrLongerTimeframe,
  normalizeTimeframe,
  normalizeTimeframeList,
  parseTimeframe,
  timeframeEquals,
  timeframeLabel,
  timeframeOptionLabel,
  timeframeStepMs,
  timeframeUnit,
} from "../../src/core/timeframe.js";
import type { Timeframe, TimeframeDefinition } from "../../src/core/types.js";

describe("timeframe contract", () => {
  it("round-trips every built-in id unchanged", () => {
    for (const id of TIMEFRAME_IDS) {
      expect(parseTimeframe(id)).toBe(id);
      expect(formatTimeframe(id)).toBe(id);
      expect(isCustomTimeframe(id)).toBe(false);
      expect(timeframeEquals(id, id)).toBe(true);
    }
  });

  it("exposes grouped seconds through months plus custom presets", () => {
    expect(TIMEFRAME_GROUPS.map((group) => group.label)).toEqual([
      "Seconds", "Minutes", "Hours", "Days", "Weeks", "Months",
    ]);
    expect(TIMEFRAME_IDS).toEqual([
      "1s", "5s", "15s", "30s",
      "1m", "3m", "5m", "15m", "30m",
      "1h", "2h", "4h",
      "1D", "1W", "1M", "3M", "12M",
    ]);
    expect(CUSTOM_TIMEFRAME_PRESETS.map(formatTimeframe)).toEqual([
      "tick:100", "tick:500", "volume:100000", "volume:1000000", "range:0.5", "range:1",
    ]);
    expect(TIMEFRAMES).toHaveLength(TIMEFRAME_IDS.length + CUSTOM_TIMEFRAME_PRESETS.length);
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

  it("accepts legacy and loose aliases without changing canonical built-ins", () => {
    expect(parseTimeframe("1d")).toBe("1D");
    expect(parseTimeframe("1w")).toBe("1W");
    expect(parseTimeframe("1mo")).toBe("1M");
    expect(parseTimeframe("3mo")).toBe("3M");
    expect(parseTimeframe("1y")).toBe("12M");
    expect(parseTimeframe("60m")).toBe("1h");
    expect(parseTimeframe("120m")).toBe("2h");
    expect(parseTimeframe("240m")).toBe("4h");
    expect(parseTimeframe("1min")).toBe("1m");
    expect(parseTimeframe("tick-250")).toEqual({ type: "tick", value: 250 });
    expect(parseTimeframe("volume:1e6")).toBeNull();
  });

  it("rejects malformed or non-positive definitions", () => {
    for (const value of [null, undefined, "", "2D", "tick:0", "tick:-5", "volume:0", "range:-1", "nope", {}]) {
      expect(parseTimeframe(value)).toBeNull();
    }
    expect(normalizeTimeframe("nope")).toBe("1D");
    expect(normalizeTimeframe("1w")).toBe("1W");
    expect(normalizeTimeframe({ type: "range", value: 2 })).toEqual({ type: "range", value: 2 });
  });

  it("normalizes drawing timeframe lists by canonical key", () => {
    const list = normalizeTimeframeList(["1m", "1m", { type: "tick", value: 100 }, "tick:100", "bad"]);
    expect(list.map(formatTimeframe)).toEqual(["1m", "tick:100"]);
  });

  it("classifies units and computes fixed steps", () => {
    expect(timeframeUnit("15s")).toBe("s");
    expect(timeframeUnit("4h")).toBe("h");
    expect(timeframeUnit("12M")).toBe("M");
    expect(timeframeUnit({ type: "tick", value: 10 })).toBeNull();
    expect(timeframeStepMs("1s")).toBe(1000);
    expect(timeframeStepMs("5m")).toBe(300_000);
    expect(timeframeStepMs("4h")).toBe(14_400_000);
    expect(timeframeStepMs("1D")).toBe(86_400_000);
    expect(timeframeStepMs("1W")).toBe(604_800_000);
    expect(timeframeStepMs("3M")).toBeNull();
    expect(isIntradayTimeframe("1h")).toBe(true);
    expect(isIntradayTimeframe("1D")).toBe(false);
    expect(isMonthOrLongerTimeframe("3M")).toBe(true);
  });

  it("provides stable labels and sensible default windows", () => {
    expect(timeframeLabel("1D")).toBe("1D");
    expect(timeframeLabel({ type: "tick", value: 100 })).toBe("100 tick");
    expect(timeframeOptionLabel({ type: "volume", value: 100_000 })).toBe("Volume 100,000");
    const values = (["1s", "1m", "1h", "1D", "1W", "1M", "3M", "12M", { type: "tick", value: 100 }] as Timeframe[]).map(defaultVisibleBars);
    expect(values.every((value) => value > 0)).toBe(true);
    expect(defaultVisibleBars("12M")).toBeLessThan(defaultVisibleBars("1M"));
  });
});
