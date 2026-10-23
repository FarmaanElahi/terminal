import { describe, expect, it } from "vitest";

import { SESSION_INFO } from "../../src/core/data.js";
import { zonedTimeToUtc } from "../../src/core/session.js";
import { createTimelineProjection } from "../../src/core/timeline.js";
import type { Bar, Timeframe } from "../../src/core/types.js";

const DAY = 86_400_000;

function bar(t: number, c = 100): Bar {
  return { t, o: c, h: c + 1, l: c - 1, c, v: 1 };
}

function dailyBars(count = 5): Bar[] {
  const start = zonedTimeToUtc(Date.UTC(2024, 0, 1, 9, 30), SESSION_INFO.timezone);
  return Array.from({ length: count }, (_, index) => bar(start + index * DAY));
}

describe("logical timeline projection", () => {
  it("projects real dates beyond both ends and round-trips drawing anchors", () => {
    const bars = dailyBars(5);
    const timeline = createTimelineProjection({
      bars,
      timeframe: "1D",
      session: SESSION_INFO,
      pastBars: 500,
      futureBars: 500,
    });

    const future = timeline.timeAt(5);
    expect(new Date(future).getUTCDay()).toBe(1);
    expect(new Date(future).toISOString().slice(0, 10)).toBe("2024-01-08");
    const past = timeline.timeAt(-1);
    expect(new Date(past).getUTCDay()).toBe(5);
    expect(new Date(past).toISOString().slice(0, 10)).toBe("2023-12-29");
    expect(timeline.timeAt(6)).toBeGreaterThan(future);
    expect(timeline.timeAt(-2)).toBeLessThan(past);

    expect(timeline.indexForTime(future)).toBe(5);
    expect(timeline.indexForTime(past)).toBe(-1);
    expect(timeline.indexForTime(bars[3]!.t)).toBe(3);
    expect(timeline.indexForTime(timeline.timeAt(499))).toBe(499);
    expect(timeline.indexForTime(timeline.timeAt(-500))).toBe(-500);
  });

  it("projects intraday and monthly intervals without hard-coded timeframe ids", () => {
    const open = zonedTimeToUtc(Date.UTC(2024, 0, 8, 9, 30), SESSION_INFO.timezone);
    const minuteBars = Array.from({ length: 3 }, (_, index) => bar(open + index * 60_000));
    const minute = createTimelineProjection({
      bars: minuteBars,
      timeframe: "1m",
      session: SESSION_INFO,
      pastBars: 2,
      futureBars: 2,
    });
    expect(minute.timeAt(3) - minute.timeAt(2)).toBe(60_000);
    expect(minute.timeAt(-1)).toBe(minuteBars[0]!.t - 60_000);

    const monthlyBars = [
      bar(zonedTimeToUtc(Date.UTC(2024, 0, 1, 9, 30), SESSION_INFO.timezone)),
      bar(zonedTimeToUtc(Date.UTC(2024, 1, 1, 9, 30), SESSION_INFO.timezone)),
      bar(zonedTimeToUtc(Date.UTC(2024, 2, 1, 9, 30), SESSION_INFO.timezone)),
    ];
    const monthly = createTimelineProjection({
      bars: monthlyBars,
      timeframe: "1M" as Timeframe,
      session: SESSION_INFO,
      pastBars: 1,
      futureBars: 2,
    });
    expect(new Date(monthly.timeAt(3)).toISOString().slice(0, 10)).toBe("2024-04-01");
    expect(new Date(monthly.timeAt(4)).toISOString().slice(0, 10)).toBe("2024-05-01");
    expect(new Date(monthly.timeAt(-1)).toISOString().slice(0, 10)).toBe("2023-12-01");
  });

  it("keeps fractional crosshair indexes inside the projected limits", () => {
    const bars = dailyBars(5);
    const timeline = createTimelineProjection({
      bars,
      timeframe: "1D",
      session: SESSION_INFO,
      pastBars: 3,
      futureBars: 3,
    });
    expect(timeline.timeAt(-10)).toBe(timeline.timeAt(-3));
    expect(timeline.timeAt(20)).toBe(timeline.timeAt(5 + 3 - 1));
    expect(timeline.indexForTime(timeline.timeAt(5.5))).toBe(5);
    expect(timeline.indexForTime(timeline.timeAt(-0.5))).toBe(-1);
  });
});
