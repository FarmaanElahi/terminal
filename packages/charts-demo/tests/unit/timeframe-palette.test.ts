import { describe, expect, it } from "vitest";

import {
  describeTimeframe,
  parseTimeframeInput,
} from "../../ui/timeframe-palette.js";

describe("interval palette input", () => {
  it("treats bare numbers and M as minutes", () => {
    expect(parseTimeframeInput("1")).toBe("1m");
    expect(parseTimeframeInput("15")).toBe("15m");
    expect(parseTimeframeInput("1m")).toBe("1m");
    expect(parseTimeframeInput("1M")).toBe("1m");
    expect(parseTimeframeInput("1min")).toBe("1m");
    expect(describeTimeframe(parseTimeframeInput("1"))).toBe("1 minute");
    expect(describeTimeframe(parseTimeframeInput("15"))).toBe("15 minutes");
  });

  it("maps seconds, hours, days, weeks, months, and years", () => {
    expect(parseTimeframeInput("1s")).toBe("1s");
    expect(parseTimeframeInput("1h")).toBe("1h");
    expect(parseTimeframeInput("1d")).toBe("1D");
    expect(parseTimeframeInput("1w")).toBe("1W");
    expect(parseTimeframeInput("1mo")).toBe("1M");
    expect(parseTimeframeInput("3months")).toBe("3M");
    expect(parseTimeframeInput("1year")).toBe("12M");
    expect(describeTimeframe(parseTimeframeInput("1s"))).toBe("1 second");
    expect(describeTimeframe(parseTimeframeInput("2h"))).toBe("2 hours");
    expect(describeTimeframe(parseTimeframeInput("1d"))).toBe("1 day");
    expect(describeTimeframe(parseTimeframeInput("1w"))).toBe("1 week");
    expect(describeTimeframe(parseTimeframeInput("1mo"))).toBe("1 month");
  });

  it("keeps custom bar intervals available", () => {
    expect(parseTimeframeInput("tick:100")).toEqual({ type: "tick", value: 100 });
    expect(describeTimeframe(parseTimeframeInput("tick:100"))).toBe("Tick 100");
    expect(parseTimeframeInput("volume:100000")).toEqual({ type: "volume", value: 100000 });
    expect(parseTimeframeInput("range:0.5")).toEqual({ type: "range", value: 0.5 });
  });

  it("rejects empty, zero, and unknown intervals", () => {
    expect(parseTimeframeInput("")).toBeNull();
    expect(parseTimeframeInput("0")).toBeNull();
    expect(parseTimeframeInput("0m")).toBeNull();
    expect(parseTimeframeInput("abc")).toBeNull();
    expect(parseTimeframeInput("1x")).toBeNull();
  });
});
