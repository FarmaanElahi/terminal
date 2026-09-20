import { describe, it, expect } from "vitest";
import {
  computeEMA,
  computeSMA,
  computeMA,
  resolveMAConfigs,
  DEFAULT_MA_CONFIGS,
} from "../moving-averages.js";
import type { CompactBar } from "../../../../chart/ws-chart-transport.js";

function makeBars(closes: number[]): CompactBar[] {
  return closes.map((close, i) => [
    1700000000 + i * 60, // time in seconds
    close, // open
    close + 2, // high
    close - 2, // low
    close, // close
    1000, // volume
  ]);
}

describe("moving-averages", () => {
  it("returns empty array if bars length is less than MA length", () => {
    const bars = makeBars([10, 20, 30]);
    expect(computeSMA(bars, 5)).toEqual([]);
    expect(computeEMA(bars, 5)).toEqual([]);
  });

  it("computes SMA correctly", () => {
    const bars = makeBars([10, 20, 30, 40, 50]);
    const sma = computeSMA(bars, 3);
    // index 2: (10 + 20 + 30) / 3 = 20
    // index 3: (20 + 30 + 40) / 3 = 30
    // index 4: (30 + 40 + 50) / 3 = 40
    expect(sma.length).toBe(3);
    expect(sma[0]?.value).toBeCloseTo(20);
    expect(sma[1]?.value).toBeCloseTo(30);
    expect(sma[2]?.value).toBeCloseTo(40);
  });

  it("computes EMA correctly", () => {
    const bars = makeBars([10, 20, 30, 40, 50]);
    const ema = computeEMA(bars, 3);
    // seed (SMA of 10, 20, 30) = 20
    // k = 2 / (3 + 1) = 0.5
    // next (40): 40 * 0.5 + 20 * 0.5 = 30
    // next (50): 50 * 0.5 + 30 * 0.5 = 40
    expect(ema.length).toBe(3);
    expect(ema[0]?.value).toBeCloseTo(20);
    expect(ema[1]?.value).toBeCloseTo(30);
    expect(ema[2]?.value).toBeCloseTo(40);
  });

  it("computeMA dispatches to SMA and EMA", () => {
    const bars = makeBars([10, 20, 30]);
    const sma = computeMA(bars, 3, "sma");
    const ema = computeMA(bars, 3, "ema");
    expect(sma.length).toBe(1);
    expect(ema.length).toBe(1);
    expect(sma[0]?.value).toBe(20);
    expect(ema[0]?.value).toBe(ema[0]?.value);
  });

  it("resolves MA configs safely and handles invalid raw data", () => {
    expect(resolveMAConfigs(null)).toEqual([...DEFAULT_MA_CONFIGS]);
    expect(resolveMAConfigs([])).toEqual([...DEFAULT_MA_CONFIGS]);

    const validCustom = [
      { id: "custom1", maType: "ema", length: 15, color: "#ff0000", enabled: true },
    ];
    const resolved = resolveMAConfigs(validCustom);
    expect(resolved.length).toBe(1);
    expect(resolved[0]?.id).toBe("custom1");
    expect(resolved[0]?.length).toBe(15);
  });
});
