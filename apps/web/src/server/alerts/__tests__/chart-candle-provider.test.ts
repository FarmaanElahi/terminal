import { describe, expect, it } from "vitest";
import { ChartCandleProvider, MAX_BARS, type ChartBarsFetcher } from "../chart-candle-provider.js";
import type { OHLCV } from "../../chart/providers/types.js";

function createMockFetcher(initialBars: Record<string, OHLCV[]> = {}): ChartBarsFetcher {
  return {
    async getBars(ticker: string, timeframe: string): Promise<OHLCV[]> {
      const key = `${ticker.toUpperCase()}:${timeframe}`;
      return initialBars[key] ?? [];
    },
  };
}

describe("ChartCandleProvider", () => {
  it("seeds bars from ChartDO and constructs typed Float64Array OhlcvViews", async () => {
    const baseTime = 1773136800000;
    const mockBars: OHLCV[] = [
      { time: baseTime, open: 100, high: 105, low: 99, close: 104, volume: 1000 },
      { time: baseTime + 60_000, open: 104, high: 108, low: 103, close: 107, volume: 1500 },
    ];

    const fetcher = createMockFetcher({ "NSE:RELIANCE:1m": mockBars });
    const provider = new ChartCandleProvider(fetcher);

    const view = await provider.getBars("NSE:RELIANCE", "1m");
    expect(view.length).toBe(2);
    expect(view.open.length).toBe(2);
    expect(view.close.length).toBe(2);
    expect(view.timestamp?.length).toBe(2);

    expect(view.open[0]).toBe(100);
    expect(view.high[0]).toBe(105);
    expect(view.low[0]).toBe(99);
    expect(view.close[0]).toBe(104);
    expect(view.volume[0]).toBe(1000);
    expect(view.timestamp?.[0]).toBe(baseTime);

    expect(view.open[1]).toBe(104);
    expect(view.close[1]).toBe(107);
  });

  it("caps seeded buffer to maximum 1000 bars", async () => {
    const count = 1200;
    const baseTime = 1773136800000;
    const bars: OHLCV[] = [];
    for (let i = 0; i < count; i++) {
      bars.push({
        time: baseTime + i * 60_000,
        open: 100 + i,
        high: 110 + i,
        low: 90 + i,
        close: 105 + i,
        volume: 500,
      });
    }

    const provider = new ChartCandleProvider(createMockFetcher());
    const view = provider.setBars("NSE:INFY", "1m", bars);

    expect(view.length).toBe(MAX_BARS);
    expect(view.close.length).toBe(MAX_BARS);
    // Oldest bars dropped; first bar in view should be bar 200
    expect(view.open[0]).toBe(100 + 200);
    // Last bar should be bar 1199
    expect(view.close[MAX_BARS - 1]).toBe(105 + 1199);
  });

  it("patches forming candle in-place on same bar timestamp", () => {
    const baseTime = 1773136800000;
    const initialBar: OHLCV = {
      time: baseTime,
      open: 100,
      high: 102,
      low: 98,
      close: 101,
      volume: 1000,
    };

    const provider = new ChartCandleProvider(createMockFetcher());
    provider.setBars("NSE:TCS", "1m", [initialBar]);

    const updatedBar: OHLCV = {
      time: baseTime,
      open: 100,
      high: 105,
      low: 97,
      close: 104.5,
      volume: 1400,
    };

    const view = provider.applyBar("NSE:TCS", "1m", updatedBar);
    expect(view.length).toBe(1);
    expect(view.close[0]).toBe(104.5);
    expect(view.high[0]).toBe(105);
    expect(view.low[0]).toBe(97);
    expect(view.volume[0]).toBe(1400);
  });

  it("appends new bar when timestamp advances", () => {
    const baseTime = 1773136800000;
    const bar1: OHLCV = {
      time: baseTime,
      open: 100,
      high: 102,
      low: 98,
      close: 101,
      volume: 1000,
    };

    const provider = new ChartCandleProvider(createMockFetcher());
    provider.setBars("NSE:TCS", "1m", [bar1]);

    const bar2: OHLCV = {
      time: baseTime + 60_000,
      open: 101,
      high: 106,
      low: 100,
      close: 105,
      volume: 2000,
    };

    const view = provider.applyBar("NSE:TCS", "1m", bar2);
    expect(view.length).toBe(2);
    expect(view.open[1]).toBe(101);
    expect(view.close[1]).toBe(105);
  });

  it("shifts left and preserves 1000 bars ceiling on rollover at capacity", () => {
    const baseTime = 1773136800000;
    const bars: OHLCV[] = [];
    for (let i = 0; i < MAX_BARS; i++) {
      bars.push({
        time: baseTime + i * 60_000,
        open: 100,
        high: 105,
        low: 95,
        close: 100 + i,
        volume: 100,
      });
    }

    const provider = new ChartCandleProvider(createMockFetcher());
    provider.setBars("NSE:RELIANCE", "1m", bars);

    const rolloverBar: OHLCV = {
      time: baseTime + MAX_BARS * 60_000,
      open: 1500,
      high: 1520,
      low: 1490,
      close: 1510,
      volume: 5000,
    };

    const view = provider.applyBar("NSE:RELIANCE", "1m", rolloverBar);
    expect(view.length).toBe(MAX_BARS);
    // Index 0 was previously bar 0 (close 100), now shifted to bar 1 (close 101)
    expect(view.close[0]).toBe(101);
    // Last bar at index 999 is the newly placed rollover bar
    expect(view.close[MAX_BARS - 1]).toBe(1510);
    expect(view.open[MAX_BARS - 1]).toBe(1500);
    expect(view.timestamp?.[MAX_BARS - 1]).toBe(baseTime + MAX_BARS * 60_000);
  });

  it("updates forming candle in-place on live ticks and rolls over on bar boundary", () => {
    // 09:15:00 UTC on a 1-minute candle
    const t0 = 1773136800000;
    const provider = new ChartCandleProvider(createMockFetcher());

    // First tick creates forming candle
    const v1 = provider.applyTick("NSE:INFY", "1m", 150, t0, 10);
    expect(v1.length).toBe(1);
    expect(v1.open[0]).toBe(150);
    expect(v1.close[0]).toBe(150);
    expect(v1.volume[0]).toBe(10);

    // Second tick at 09:15:20 (same bar window)
    const v2 = provider.applyTick("NSE:INFY", "1m", 155, t0 + 20_000, 15);
    expect(v2.length).toBe(1);
    expect(v2.open[0]).toBe(150);
    expect(v2.high[0]).toBe(155);
    expect(v2.close[0]).toBe(155);
    expect(v2.volume[0]).toBe(25);

    // Third tick drops low at 09:15:40
    const v3 = provider.applyTick("NSE:INFY", "1m", 148, t0 + 40_000, 5);
    expect(v3.length).toBe(1);
    expect(v3.low[0]).toBe(148);
    expect(v3.close[0]).toBe(148);
    expect(v3.volume[0]).toBe(30);

    // Fourth tick at 09:16:05 (next bar window -> rollover)
    const v4 = provider.applyTick("NSE:INFY", "1m", 152, t0 + 65_000, 50);
    expect(v4.length).toBe(2);
    expect(v4.open[1]).toBe(152);
    expect(v4.close[1]).toBe(152);
    expect(v4.volume[1]).toBe(50);
  });
});
