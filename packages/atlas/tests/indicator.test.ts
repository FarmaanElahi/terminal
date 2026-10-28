import { describe, expect, it } from "vitest";

import {
  classicSpecs,
  getNativeIndicator,
  nativeIndicatorTypes,
  ohlcvFromBars,
  registerAllNativeIndicators,
} from "../src/core/indicator/index.js";
import type {
  NativeIndicatorContext,
  NativeIndicatorOutput,
  OHLCV,
} from "../src/core/indicator/index.js";
import type { Bar } from "../src/core/types.js";

function bars(count = 200): OHLCV[] {
  return Array.from({ length: count }, (_, index) => {
    const close = 100 + Math.sin(index / 5) * 8;
    return {
      time: 1_700_000_000_000 + index * 60_000,
      open: close - 0.5,
      high: close + 1.5,
      low: close - 1.5,
      close,
      volume: 100 + index,
    };
  });
}

function context(data: readonly OHLCV[]) {
  const emitted: NativeIndicatorOutput[] = [];
  const pushed: unknown[] = [];
  const statuses: string[] = [];
  const ctx: NativeIndicatorContext = {
    id: "indicator-test",
    symbol: "BTCUSDT",
    timeframe: "1h",
    live: false,
    bars: () => data,
    data: {} as NativeIndicatorContext["data"],
    emit: (output) => emitted.push(output),
    pushData: (payload) => pushed.push(payload),
    setStatus: (status) => statuses.push(status),
  };
  return { ctx, emitted, pushed, statuses };
}

describe("native indicators", () => {
  it("registers the classic catalog and volume layers", () => {
    registerAllNativeIndicators();
    expect(classicSpecs.length).toBeGreaterThan(70);
    for (const type of ["sma", "rsi", "macd", "bollinger-bands", "vwap", "volume", "vpvr"]) {
      expect(nativeIndicatorTypes()).toContain(type);
    }
  });

  it("computes a classic indicator into the shared series shape", () => {
    registerAllNativeIndicators();
    const descriptor = getNativeIndicator("sma");
    expect(descriptor).toBeDefined();
    if (!descriptor) return;

    const data = bars();
    const { ctx, emitted, statuses } = context(data);
    const indicator = descriptor.create();
    indicator.start(ctx, descriptor.defaultInputs());

    const series = emitted[0]?.series?.[0];
    expect(series).toBeDefined();
    expect(series && "points" in series ? series.points.length : 0).toBe(data.length);
    expect(statuses).toEqual(["idle"]);
  });

  it("pushes volume and VPVR layer settings", () => {
    registerAllNativeIndicators();
    const data = bars(30);

    const volume = getNativeIndicator("volume");
    expect(volume).toBeDefined();
    if (!volume) return;
    const volumeContext = context(data);
    volume.create().start(volumeContext.ctx, volume.defaultInputs());
    expect(volumeContext.pushed[0]).toMatchObject({
      upColor: expect.any(String),
      downColor: expect.any(String),
      heightFrac: 0.2,
    });

    const vpvr = getNativeIndicator("vpvr");
    expect(vpvr).toBeDefined();
    if (!vpvr) return;
    const profileContext = context(data);
    vpvr.create().start(profileContext.ctx, vpvr.defaultInputs());
    expect(profileContext.pushed[0]).toMatchObject({
      rows: 24,
      widthFrac: 0.3,
      showPoc: true,
      valueAreaFrac: 0.7,
    });
  });

  it("adapts Atlas bars to OHLCV", () => {
    const atlasBars: readonly Bar[] = [
      { t: 1, o: 10, h: 12, l: 9, c: 11, v: 5 },
    ];
    expect(ohlcvFromBars(atlasBars)).toEqual([
      { time: 1, open: 10, high: 12, low: 9, close: 11, volume: 5 },
    ]);
  });
});
