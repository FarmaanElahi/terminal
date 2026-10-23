import { describe, expect, it } from "vitest";

import {
  canResampleTimeframe,
  normalizeFeedTimeframeConfig,
  resolveFeedTimeframeConfig,
  validateTimeframe,
} from "../../src/core/feed-config.js";
import { MOCK_FEED_TIMEFRAME_CONFIG } from "../../src/core/data.js";
import { formatTimeframe } from "../../src/core/timeframe.js";
import type { FeedTimeframeConfigInput, FeedTimeframeConfigSource } from "../../src/core/feed-config.js";

function config(patch: FeedTimeframeConfigInput = {}) {
  return normalizeFeedTimeframeConfig({
    supportedTimeframes: ["1m", "5m", "15m", "1D"],
    defaultTimeframe: "5m",
    allowCustomIntervals: true,
    baseTimeframe: "1m",
    supportsTicks: false,
    supportsVolumeBars: false,
    supportsRangeBars: false,
    trades: false,
    ...patch,
  });
}

describe("feed timeframe capabilities", () => {
  it("normalizes supported timeframes, default and base", () => {
    const normalized = config();
    expect(normalized.supportedTimeframes.map(formatTimeframe)).toEqual(["1m", "5m", "15m", "1D"]);
    expect(formatTimeframe(normalized.defaultTimeframe)).toBe("5m");
    expect(formatTimeframe(normalized.baseTimeframe)).toBe("1m");
    expect(normalized.allowCustomIntervals).toBe(true);
    expect(normalized.trades).toBe(false);
  });

  it("filters custom bars that the feed does not advertise", () => {
    const normalized = normalizeFeedTimeframeConfig({
      supportedTimeframes: ["1m", { type: "tick", value: 100 }, { type: "volume", value: 10_000 }],
      defaultTimeframe: "1m",
      baseTimeframe: "1m",
      supportsTicks: false,
      supportsVolumeBars: true,
      supportsRangeBars: false,
      trades: true,
    });
    expect(normalized.supportedTimeframes.map(formatTimeframe)).toEqual(["1m", "volume:10000"]);
    expect(normalized.supportsTicks).toBe(false);
    expect(normalized.supportsVolumeBars).toBe(true);
    expect(normalized.supportsRangeBars).toBe(false);
  });

  it("falls back to a supported default when the requested default is unavailable", () => {
    const normalized = normalizeFeedTimeframeConfig({
      supportedTimeframes: ["1D"],
      defaultTimeframe: { type: "range", value: 1 },
      baseTimeframe: "1D",
      supportsTicks: false,
      supportsVolumeBars: false,
      supportsRangeBars: false,
      trades: false,
    });
    expect(formatTimeframe(normalized.defaultTimeframe)).toBe("1D");
    expect(normalized.supportedTimeframes.map(formatTimeframe)).toEqual(["1D"]);
  });

  it("validates direct, resampled and unsupported intervals", () => {
    const capabilities = config();
    expect(validateTimeframe(capabilities, "5m").ok).toBe(true);
    expect(validateTimeframe(capabilities, "7m").ok).toBe(true);
    expect(validateTimeframe(capabilities, "45m").ok).toBe(true);
    expect(validateTimeframe(capabilities, "3h").ok).toBe(true);
    expect(validateTimeframe(capabilities, "2D").ok).toBe(true);
    expect(validateTimeframe(capabilities, "2W").ok).toBe(true);
    expect(validateTimeframe(capabilities, "6M").ok).toBe(true);
    expect(validateTimeframe(capabilities, "90s").ok).toBe(false);
    expect(validateTimeframe(capabilities, "90s").reason).toMatch(/cannot build 90s from 1m/);
    expect(validateTimeframe(capabilities, "0m").ok).toBe(false);
  });

  it("rejects custom intervals when the feed disables them", () => {
    const capabilities = config({ allowCustomIntervals: false });
    expect(validateTimeframe(capabilities, "5m").ok).toBe(true);
    expect(validateTimeframe(capabilities, "7m").ok).toBe(false);
    expect(validateTimeframe(capabilities, "7m").reason).toMatch(/not available/);
  });

  it("requires explicit custom-bar support and trades", () => {
    const noTicks = config({ supportsTicks: false, trades: true });
    expect(validateTimeframe(noTicks, "tick:100").ok).toBe(false);
    expect(validateTimeframe(noTicks, "tick:100").reason).toMatch(/Tick bars/);

    const ticks = config({ supportsTicks: true, trades: true });
    expect(validateTimeframe(ticks, "tick:100").ok).toBe(true);
    expect(validateTimeframe(ticks, "tick:250").ok).toBe(true);

    const volume = config({ supportsVolumeBars: true, trades: true });
    expect(validateTimeframe(volume, "volume:100000").ok).toBe(true);
    expect(validateTimeframe(volume, "range:1").ok).toBe(false);
  });

  it("checks resampleability from the base granularity", () => {
    expect(canResampleTimeframe("1s", "90s")).toBe(true);
    expect(canResampleTimeframe("1s", "7m")).toBe(true);
    expect(canResampleTimeframe("1m", "7m")).toBe(true);
    expect(canResampleTimeframe("1m", "45m")).toBe(true);
    expect(canResampleTimeframe("1m", "3h")).toBe(true);
    expect(canResampleTimeframe("1m", "2D")).toBe(true);
    expect(canResampleTimeframe("1m", "2W")).toBe(true);
    expect(canResampleTimeframe("1m", "6M")).toBe(true);
    expect(canResampleTimeframe("1m", "90s")).toBe(false);
    expect(canResampleTimeframe("5m", "7m")).toBe(false);
    expect(canResampleTimeframe("2D", "1D")).toBe(false);
    expect(canResampleTimeframe("3M", "6M")).toBe(true);
    expect(canResampleTimeframe("3M", "1M")).toBe(false);
    expect(canResampleTimeframe("3M", "2D")).toBe(false);
  });

  it("filters groups to supported timeframes and preserves labels", () => {
    const capabilities = normalizeFeedTimeframeConfig({
      supportedTimeframes: ["1m", "5m", "1D"],
      defaultTimeframe: "1m",
      baseTimeframe: "1m",
      groups: [
        { label: "Minutes", timeframes: ["1m", "5m", "15m"] },
        { label: "Days", timeframes: ["1D"] },
        { label: "Empty", timeframes: ["1h"] },
      ],
    });
    expect(capabilities.groups?.map((group) => group.label)).toEqual(["Minutes", "Days"]);
    expect(capabilities.groups?.map((group) => group.timeframes.map(formatTimeframe))).toEqual([
      ["1m", "5m"],
      ["1D"],
    ]);
  });

  it("exposes explicit mock capabilities without implying volume or range data", () => {
    expect(MOCK_FEED_TIMEFRAME_CONFIG.supportedTimeframes.map(formatTimeframe)).toContain("1D");
    expect(MOCK_FEED_TIMEFRAME_CONFIG.supportedTimeframes.map(formatTimeframe)).toContain("tick:100");
    expect(MOCK_FEED_TIMEFRAME_CONFIG.allowCustomIntervals).toBe(true);
    expect(MOCK_FEED_TIMEFRAME_CONFIG.baseTimeframe).toBe("1s");
    expect(MOCK_FEED_TIMEFRAME_CONFIG.supportsTicks).toBe(true);
    expect(MOCK_FEED_TIMEFRAME_CONFIG.supportsVolumeBars).toBe(false);
    expect(MOCK_FEED_TIMEFRAME_CONFIG.supportsRangeBars).toBe(false);
    expect(MOCK_FEED_TIMEFRAME_CONFIG.groups?.some((group) => group.label === "Ticks")).toBe(true);
    expect(MOCK_FEED_TIMEFRAME_CONFIG.groups?.some((group) => group.label === "Volume")).toBe(false);
  });

  it("resolves per-symbol feed configurations", () => {
    const source: FeedTimeframeConfigSource = {
      timeframeConfigForSymbol: (symbol: string) =>
        symbol === "SPY"
          ? {
              supportedTimeframes: ["1D", "1W"],
              defaultTimeframe: "1W",
              baseTimeframe: "1D",
            }
          : {
              supportedTimeframes: ["1m", "5m"],
              defaultTimeframe: "5m",
              allowCustomIntervals: true,
              baseTimeframe: "1m",
            },
    };
    const spy = resolveFeedTimeframeConfig(source, "SPY", "1D");
    const nvda = resolveFeedTimeframeConfig(source, "NVDA", "1D");
    expect(spy.supportedTimeframes.map(formatTimeframe)).toEqual(["1D", "1W"]);
    expect(formatTimeframe(spy.defaultTimeframe)).toBe("1W");
    expect(nvda.supportedTimeframes.map(formatTimeframe)).toEqual(["1m", "5m"]);
    expect(nvda.allowCustomIntervals).toBe(true);
  });

  it("resolves a conservative legacy config for feeds without capabilities", () => {
    const legacy = resolveFeedTimeframeConfig({}, "NVDA", "1W");
    expect(legacy.supportedTimeframes.map(formatTimeframe)).toEqual(["1W"]);
    expect(formatTimeframe(legacy.defaultTimeframe)).toBe("1W");
    expect(legacy.allowCustomIntervals).toBe(false);
    expect(validateTimeframe(legacy, "1D").ok).toBe(false);
  });
});
