import { describe, expect, it } from "vitest";

import { MOCK_FEED_TIMEFRAME_CONFIG, MockFeed, symbolSession } from "../../src/core/data.js";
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
    const minute = feed.barsFor("NVDA", "1m");
    const second = feed.barsFor("NVDA", "1s");
    const daily = feed.barsFor("NVDA", "1D");
    const weekly = feed.barsFor("NVDA", "1W");
    const monthly = feed.barsFor("NVDA", "1M");
    const quarterly = feed.barsFor("NVDA", "3M");
    const yearly = feed.barsFor("NVDA", "12M");
    const tick = feed.barsFor("NVDA", { type: "tick", value: 100 });
    const sevenMinute = feed.barsFor("NVDA", "7m");
    const fortyFiveMinute = feed.barsFor("NVDA", "45m");
    const threeHour = feed.barsFor("NVDA", "3h");
    const twoDay = feed.barsFor("NVDA", "2D");
    const twoWeek = feed.barsFor("NVDA", "2W");
    const sixMonth = feed.barsFor("NVDA", "6M");
    const ninetySecond = feed.barsFor("NVDA", "90s");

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
    expect(sevenMinute.length).toBeGreaterThan(0);
    expect(fortyFiveMinute.length).toBeGreaterThan(0);
    expect(threeHour.length).toBeGreaterThan(0);
    expect(twoDay.length).toBeGreaterThan(0);
    expect(twoWeek.length).toBeGreaterThan(0);
    expect(sixMonth.length).toBeGreaterThan(0);
    expect(ninetySecond.length).toBeGreaterThan(0);
    expect(() => feed.barsFor("NVDA", { type: "volume", value: 100_000 })).toThrow(/Volume bars/);
    expect(() => feed.barsFor("NVDA", { type: "range", value: 0.5 })).toThrow(/Range bars/);

    const resampled = resampleBars(minute, "15m", { session });
    expect(resampled.length).toBeGreaterThan(0);
    expect(resampled[0]!.t % 60_000).toBe(0);
    expect(resampled.every((bar) => bar.h >= Math.max(bar.o, bar.c) && bar.l <= Math.min(bar.o, bar.c))).toBe(true);
  });

  it("serves volume and range bars only when the feed explicitly advertises them", () => {
    const feed = new MockFeed({
      count: 800,
      delay: 0,
      timeframeConfig: {
        ...MOCK_FEED_TIMEFRAME_CONFIG,
        supportedTimeframes: [
          ...MOCK_FEED_TIMEFRAME_CONFIG.supportedTimeframes,
          { type: "volume", value: 100_000 },
          { type: "range", value: 0.5 },
        ],
        supportsVolumeBars: true,
        supportsRangeBars: true,
        trades: true,
      },
    });
    const volume = feed.barsFor("NVDA", { type: "volume", value: 100_000 });
    const range = feed.barsFor("NVDA", { type: "range", value: 0.5 });
    expect(volume.length).toBeGreaterThan(0);
    expect(range.length).toBeGreaterThan(0);
    expect(volume.slice(0, -1).every((bar) => bar.v >= 100_000)).toBe(true);
    expect(range.slice(0, -1).every((bar) => bar.h - bar.l >= 0.5)).toBe(true);
  });

  it("round-trips feed → resample → chart document with custom intervals", () => {
    const feed = new MockFeed({ count: 800, delay: 0 });
    const session = symbolSession("NVDA");
    const minute = feed.barsFor("NVDA", "1m");
    const bars = resampleBars(minute, "7m", { session });
    const first = bars[0]!;
    const last = bars[bars.length - 1]!;
    const document = createChartDocument({
      symbol: "NVDA",
      timeframe: "7m",
      chartType: "candle",
      theme: "dark",
      drawings: {
        "NVDA|7m": [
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
    expect(restored?.timeframe).toBe("7m");
    expect(restored?.drawings["NVDA|7m"]?.[0]?.id).toBe("resampled-line");

    const tickBars = feed.barsFor("NVDA", { type: "tick", value: 100 });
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
    const timeframes: Timeframe[] = ["7m", "2D", "6M", "90s"];
    state = {
      ...state,
      cells: state.cells.map((cell, index) => ({ ...cell, timeframe: timeframes[index]! })),
    };
    const raw = serializeWorkspaceState(state);
    expect(raw).toContain('"timeframe":"7m"');
    const restored = parseWorkspaceState(raw);
    expect(restored?.cells.map((cell) => formatTimeframe(cell.timeframe))).toEqual([
      "7m", "2D", "6M", "90s",
    ]);
  });

  it("dedupes concurrent range loads and never mixes timeframe results", async () => {
    const feed = new MockFeed({ count: 800, delay: 5 });
    const request = (timeframe: Timeframe, requestId: number) => ({
      symbol: "NVDA",
      timeframe,
      firstDataRequest: false,
      requestId,
    });
    const [first, second] = await Promise.all([
      feed.loadBars(request("7m", 1)),
      feed.loadBars(request("7m", 2)),
    ]);
    expect(first.bars).toBe(second.bars);

    const [seconds, minutes, daily, tick, sevenMinute, twoDay] = await Promise.all([
      feed.loadBars(request("1s", 3)),
      feed.loadBars(request("1m", 4)),
      feed.loadBars(request("1D", 5)),
      feed.loadBars(request({ type: "tick", value: 100 }, 6)),
      feed.loadBars(request("7m", 7)),
      feed.loadBars(request("2D", 8)),
    ]);
    expect(seconds.bars[1]!.t - seconds.bars[0]!.t).toBe(1000);
    expect(minutes.bars[1]!.t - minutes.bars[0]!.t).toBe(60_000);
    expect(daily.bars[1]!.t - daily.bars[0]!.t).toBeGreaterThanOrEqual(24 * 3_600_000);
    expect(tick.bars.length).toBeGreaterThan(0);
    expect(sevenMinute.bars.length).toBeGreaterThan(0);
    expect(twoDay.bars.length).toBeGreaterThan(0);
    expect(new Set([seconds.bars, minutes.bars, daily.bars, tick.bars, sevenMinute.bars, twoDay.bars]).size).toBe(6);
  });
});
