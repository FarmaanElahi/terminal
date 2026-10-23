import { describe, expect, it } from "vitest";

import { SESSION_INFO } from "../../src/core/data.js";
import { TimeScale, timeTicks } from "../../src/core/scale.js";
import { zonedTimeToUtc } from "../../src/core/session.js";
import type { Bar, Timeframe } from "../../src/core/types.js";

const DAY = 86_400_000;

function bar(t: number, c = 100): Bar {
  return { t, o: c, h: c + 1, l: c - 1, c, v: 1 };
}

function monthlyBars(count = 240): Bar[] {
  return Array.from({ length: count }, (_, index) =>
    bar(
      zonedTimeToUtc(
        Date.UTC(2000 + Math.floor(index / 12), index % 12, 1, 9, 30),
        SESSION_INFO.timezone,
      ),
      100 + index,
    ),
  );
}

function dailyBars(count = 60, start = Date.UTC(2024, 0, 1)): Bar[] {
  return Array.from({ length: count }, (_, index) => {
    const day = new Date(start + index * DAY);
    const wall = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 9, 30);
    return bar(zonedTimeToUtc(wall, SESSION_INFO.timezone), 100 + index);
  });
}

function minuteBars(count = 390): Bar[] {
  const open = zonedTimeToUtc(Date.UTC(2024, 0, 8, 9, 30), SESSION_INFO.timezone);
  return Array.from({ length: count }, (_, index) => bar(open + index * 60_000, 100 + index * 0.01));
}

function scaleFor(bars: number, barSpacing: number): TimeScale {
  const scale = new TimeScale();
  scale.setBounds(0, 1000);
  scale.barSpacing = barSpacing;
  scale.firstBar = 0;
  return scale;
}

describe("calendar-aware time ticks", () => {
  it("chooses monthly intervals that grow with zoom", () => {
    const bars = monthlyBars();
    const wide = timeTicks(scaleFor(bars.length, 5), { from: 0, to: bars.length - 1 }, 96, {
      bars,
      timeframe: "1M",
      session: SESSION_INFO,
    });
    expect(wide.length).toBeGreaterThan(1);
    expect(wide[1]!.index - wide[0]!.index).toBe(24);
    expect(wide[0]!.label).toBe("2000");
    expect(wide[0]!.granularity).toBe("year");
    expect(new Set(wide.map((tick) => tick.label)).size).toBe(wide.length);

    const medium = timeTicks(scaleFor(bars.length, 10), { from: 0, to: bars.length - 1 }, 96, {
      bars,
      timeframe: "1M",
      session: SESSION_INFO,
    });
    expect(medium[1]!.index - medium[0]!.index).toBe(12);
    expect(medium[0]!.label).toBe("2000");

    const dense = timeTicks(scaleFor(bars.length, 2), { from: 0, to: bars.length - 1 }, 96, {
      bars,
      timeframe: "1M",
      session: SESSION_INFO,
    });
    expect(dense[1]!.index - dense[0]!.index).toBe(60);
    expect(dense[0]!.label).toBe("2000");
    expect(dense[1]!.label).toBe("2005");
  });

  it("aligns daily ticks to week starts and month starts", () => {
    const bars = dailyBars(400);
    const weeks = timeTicks(scaleFor(bars.length, 8), { from: 0, to: bars.length - 1 }, 96, {
      bars,
      timeframe: "1D",
      session: SESSION_INFO,
    });
    expect(weeks.length).toBeGreaterThan(1);
    expect(weeks[1]!.index - weeks[0]!.index).toBe(14);
    for (const tick of weeks) {
      expect(new Date(bars[tick.index]!.t).getUTCDay()).toBe(1);
    }
    expect(weeks[0]!.granularity).toBe("date-year");

    const months = timeTicks(scaleFor(60, 4), { from: 0, to: 59 }, 96, {
      bars: dailyBars(60),
      timeframe: "1D",
      session: SESSION_INFO,
    });
    expect(months[0]!.index).toBe(0);
    expect(months[0]!.label).toBe("Jan 24");
    expect(months[1]!.index).toBe(31);
    expect(months[1]!.label).toBe("Feb 24");
    expect(months[0]!.granularity).toBe("month");
  });

  it("uses session-anchored intraday labels and changes interval with zoom", () => {
    const bars = minuteBars();
    const fifteen = timeTicks(scaleFor(bars.length, 8), { from: 0, to: bars.length - 1 }, 96, {
      bars,
      timeframe: "1m",
      session: SESSION_INFO,
    });
    expect(fifteen[1]!.index - fifteen[0]!.index).toBe(15);
    expect(fifteen[0]!.label).toBe("09:30");
    expect(fifteen[0]!.granularity).toBe("time");

    const hourly = timeTicks(scaleFor(bars.length, 2), { from: 0, to: bars.length - 1 }, 96, {
      bars,
      timeframe: "1m",
      session: SESSION_INFO,
    });
    expect(hourly[1]!.index - hourly[0]!.index).toBe(60);
    expect(hourly[0]!.label).toBe("09:30");
    expect(hourly[1]!.label).toBe("10:30");
  });

  it("uses deterministic bar-count steps for custom bars", () => {
    const bars = Array.from({ length: 100 }, (_, index) =>
      bar(Date.UTC(2024, 0, 8, 9, 30) + index * 60_000, 100 + index),
    );
    const timeframe: Timeframe = { type: "tick", value: 100 };
    const wide = timeTicks(scaleFor(bars.length, 8), { from: 0, to: bars.length - 1 }, 96, {
      bars,
      timeframe,
      session: SESSION_INFO,
    });
    expect(wide[1]!.index - wide[0]!.index).toBe(20);
    expect(wide[0]!.index).toBe(0);

    const dense = timeTicks(scaleFor(bars.length, 2), { from: 0, to: bars.length - 1 }, 96, {
      bars,
      timeframe,
      session: SESSION_INFO,
    });
    expect(dense[1]!.index - dense[0]!.index).toBe(50);
  });

  it("keeps a single fallback tick when the view is inside one bucket", () => {
    const bars = monthlyBars(6);
    const ticks = timeTicks(scaleFor(bars.length, 20), { from: 2, to: 2 }, 96, {
      bars,
      timeframe: "1M",
      session: SESSION_INFO,
    });
    expect(ticks).toHaveLength(1);
    expect(ticks[0]!.index).toBe(2);
    expect(ticks[0]!.label).toBeTruthy();
  });

  it("retains index stepping when bars/timeframe metadata is unavailable", () => {
    const scale = new TimeScale();
    scale.setBounds(0, 600);
    scale.barSpacing = 6;
    scale.firstBar = 20;
    const ticks = timeTicks(scale, { from: 0, to: 200 });
    expect(ticks.length).toBeGreaterThan(0);
    expect(ticks.every((tick) => tick.label === undefined)).toBe(true);
  });
});
