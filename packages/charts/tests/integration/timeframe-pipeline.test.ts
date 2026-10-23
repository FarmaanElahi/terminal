import { describe, expect, it } from "vitest";

import { MockFeed, symbolSession } from "../../src/core/data.js";
import { createChartDocument, parseChartDocument, serializeChartDocument } from "../../src/core/document.js";
import { resampleBars } from "../../src/core/resample.js";
import { formatTimeframe } from "../../src/core/timeframe.js";
import {
  createWorkspaceState,
  parseWorkspaceState,
  resizeWorkspace,
  serializeWorkspaceState,
} from "../../src/core/workspace.js";
import type { Timeframe } from "../../src/core/types.js";

describe("timeframe feed → resample → document pipeline", () => {
  it("serves all timeframe classes from one deterministic feed", () => {
    const feed = new MockFeed({ count: 800, delay: 0 });
    const session = symbolSession("NVDA");
    const minute = feed.snapshot("NVDA", "1m");
    const second = feed.snapshot("NVDA", "1s");
    const daily = feed.snapshot("NVDA", "1D");
    const weekly = feed.snapshot("NVDA", "1W");
    const monthly = feed.snapshot("NVDA", "1M");
    const quarterly = feed.snapshot("NVDA", "3M");
    const yearly = feed.snapshot("NVDA", "12M");
    const tick = feed.snapshot("NVDA", { type: "tick", value: 100 });
    const volume = feed.snapshot("NVDA", { type: "volume", value: 100_000 });
    const range = feed.snapshot("NVDA", { type: "range", value: 0.5 });

    expect(minute.length).toBeGreaterThan(0);
    expect(second.length).toBeGreaterThan(0);
    expect(second[1]!.t - second[0]!.t).toBe(1000);
    expect(minute[1]!.t - minute[0]!.t).toBe(60_000);
    expect(daily[1]!.t - daily[0]!.t).toBeGreaterThanOrEqual(24 * 3_600_000);
    expect(weekly.length).toBeLessThan(daily.length);
    expect(monthly.length).toBeLessThan(weekly.length);
    expect(quarterly.length).toBeLessThanOrEqual(monthly.length);
    expect(yearly.length).toBeLessThanOrEqual(quarterly.length);
    expect(tick.length).toBeGreaterThan(0);
    expect(volume.length).toBeGreaterThan(0);
    expect(range.length).toBeGreaterThan(0);

    const resampled = resampleBars(minute, "15m", { session });
    expect(resampled.length).toBeGreaterThan(0);
    expect(resampled[0]!.t % 60_000).toBe(0);
    expect(resampled.every((bar) => bar.h >= Math.max(bar.o, bar.c) && bar.l <= Math.min(bar.o, bar.c))).toBe(true);
  });

  it("round-trips feed → resample → chart document with a custom timeframe", () => {
    const feed = new MockFeed({ count: 800, delay: 0 });
    const session = symbolSession("NVDA");
    const minute = feed.snapshot("NVDA", "1m");
    const bars = resampleBars(minute, "15m", { session });
    const first = bars[0]!;
    const last = bars[bars.length - 1]!;
    const document = createChartDocument({
      symbol: "NVDA",
      timeframe: "15m",
      chartType: "candle",
      theme: "dark",
      drawings: {
        "NVDA|15m": [
          {
            id: "resampled-line",
            type: "trendline",
            points: [{ t: first.t, price: first.c }, { t: last.t, price: last.c }],
            color: null,
            width: 1.5,
          },
        ],
      },
    });
    const restored = parseChartDocument(serializeChartDocument(document));
    expect(restored?.timeframe).toBe("15m");
    expect(restored?.drawings["NVDA|15m"]?.[0]?.id).toBe("resampled-line");

    const tickBars = feed.snapshot("NVDA", { type: "tick", value: 100 });
    const tickDocument = createChartDocument({
      symbol: "NVDA",
      timeframe: { type: "tick", value: 100 },
      chartType: "candle",
      theme: "dark",
      drawings: {
        "NVDA|tick:100": [
          {
            id: "tick-line",
            type: "hline",
            points: [{ t: tickBars[0]!.t, price: tickBars[0]!.c }],
            color: null,
            width: 1.5,
          },
        ],
      },
    });
    const tickRestored = parseChartDocument(serializeChartDocument(tickDocument));
    expect(formatTimeframe(tickRestored?.timeframe ?? "1D")).toBe("tick:100");
    expect(tickRestored?.drawings["NVDA|tick:100"]?.[0]?.id).toBe("tick-line");
  });

  it("keeps per-cell workspace timeframes independent and canonical", () => {
    let state = resizeWorkspace(createWorkspaceState(), "2x2");
    const timeframes: Timeframe[] = ["1h", { type: "tick", value: 100 }, "3M", "1s"];
    state = {
      ...state,
      cells: state.cells.map((cell, index) => ({ ...cell, timeframe: timeframes[index]! })),
    };
    const raw = serializeWorkspaceState(state);
    expect(raw).toContain('"timeframe":"tick:100"');
    const restored = parseWorkspaceState(raw);
    expect(restored?.cells.map((cell) => formatTimeframe(cell.timeframe))).toEqual([
      "1h", "tick:100", "3M", "1s",
    ]);
  });

  it("dedupes concurrent loads and never mixes timeframe results", async () => {
    const feed = new MockFeed({ count: 800, delay: 5 });
    const [first, second] = await Promise.all([
      feed.load("NVDA", "15m"),
      feed.load("NVDA", "15m"),
    ]);
    expect(first).toBe(second);

    const [seconds, minutes, daily, tick] = await Promise.all([
      feed.load("NVDA", "1s"),
      feed.load("NVDA", "1m"),
      feed.load("NVDA", "1D"),
      feed.load("NVDA", { type: "tick", value: 100 }),
    ]);
    expect(seconds[1]!.t - seconds[0]!.t).toBe(1000);
    expect(minutes[1]!.t - minutes[0]!.t).toBe(60_000);
    expect(daily[1]!.t - daily[0]!.t).toBeGreaterThanOrEqual(24 * 3_600_000);
    expect(tick.length).toBeGreaterThan(0);
    expect(new Set([seconds, minutes, daily, tick]).size).toBe(4);
  });
});
