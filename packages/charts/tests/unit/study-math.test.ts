import { describe, expect, it } from "vitest";

import {
  adx,
  alma,
  atr,
  baseSeries,
  cci,
  chaikinMoneyFlow,
  chaikinOscillator,
  compositeRsi,
  dema,
  hma,
  keltner,
  macd,
  onBalanceVolume,
  parabolicSar,
  rateOfChange,
  stochastic,
  superTrend,
  tema,
  trueRange,
  tsi,
  volumeProfile,
  volumeWeightedAveragePrice,
  vwma,
  williamsR,
  wma,
} from "../../src/core/study-math.js";
import type { Bar } from "../../src/core/types.js";

const bars: Bar[] = [
  { t: 1, o: 10, h: 12, l: 9, c: 11, v: 100 },
  { t: 2, o: 11, h: 13, l: 10, c: 12, v: 200 },
  { t: 3, o: 12, h: 14, l: 11, c: 13, v: 300 },
  { t: 4, o: 13, h: 15, l: 12, c: 14, v: 400 },
  { t: 5, o: 14, h: 16, l: 13, c: 15, v: 500 },
];

describe("study math", () => {
  it("computes weighted and volume-weighted averages", () => {
    expect(wma([1, 2, 3], 2)).toEqual([null, 1.6666666666666667, 2.6666666666666665]);
    expect(vwma([1, 2, 3], [1, 2, 3], 2)).toEqual([null, 1.6666666666666667, 2.6]);
  });

  it("keeps DEMA, TEMA, HMA, and ALMA aligned and finite", () => {
    const close = bars.map((bar) => bar.c);
    for (const series of [dema(close, 2), tema(close, 2), hma(close, 3), alma(close, 3)]) {
      expect(series).toHaveLength(bars.length);
      expect(series.some((value) => value != null && Number.isFinite(value))).toBe(true);
    }
    expect(alma([5, 5, 5], 3)).toEqual([null, null, 5]);
  });

  it("computes true range, ATR, and Keltner bands", () => {
    expect(trueRange(bars)).toEqual([3, 3, 3, 3, 3]);
    expect(atr(bars, 2)).toEqual([null, 3, 3, 3, 3]);
    const result = keltner(bars, 2, 2);
    expect(result.middle).toHaveLength(bars.length);
    expect(result.upper[4]).toBeGreaterThan(result.middle[4] ?? 0);
    expect(result.lower[4]).toBeLessThan(result.middle[4] ?? 0);
  });

  it("computes MACD, stochastic, CCI, ATR, and DMI", () => {
    const close = bars.map((bar) => bar.c);
    const macdResult = macd(close, 2, 3, 2);
    expect(macdResult.macd).toHaveLength(bars.length);
    expect(macdResult.signal).toHaveLength(bars.length);
    expect(macdResult.histogram[4]).toBeCloseTo((macdResult.macd[4] ?? 0) - (macdResult.signal[4] ?? 0), 8);

    const stochasticResult = stochastic(bars, 3, 2);
    expect(stochasticResult.k[4]).toBe(80);
    expect(stochasticResult.d[4]).toBe(80);

    expect(cci(bars, 3)[4]).not.toBeNull();
    const dmi = adx(bars, 2);
    expect(dmi.plusDi[4]).not.toBeNull();
    expect(dmi.adx[4]).not.toBeNull();
  });

  it("computes volume and breadth series", () => {
    expect(onBalanceVolume(bars)).toEqual([0, 200, 500, 900, 1400]);
    expect(chaikinMoneyFlow(bars, 2)[4]).not.toBeNull();
    expect(chaikinOscillator(bars, 2, 3)[4]).not.toBeNull();
  });

  it("computes momentum transforms", () => {
    const close = bars.map((bar) => bar.c);
    expect(rateOfChange(close, 2)).toEqual([null, null, 18.181818181818183, 16.666666666666664, 15.384615384615385]);
    expect(tsi(close, 2, 2)[4]).not.toBeNull();
    expect(williamsR(bars, 3)[4]).toBeLessThan(0);
    expect(compositeRsi(Array.from({ length: 120 }, (_, index) => 100 + index))[119]).not.toBeNull();
  });

  it("computes VWAP, SuperTrend, PSAR, profile, and base detection", () => {
    const vwap = volumeWeightedAveragePrice(bars, 0);
    const expectedVwap =
      bars.reduce((sum, bar) => sum + ((bar.h + bar.l + bar.c) / 3) * bar.v, 0) /
      bars.reduce((sum, bar) => sum + bar.v, 0);
    expect(vwap[4]).toBeCloseTo(expectedVwap, 8);
    const trend = superTrend(bars, 2, 3);
    expect(trend.line[4]).not.toBeNull();
    expect([-1, 1]).toContain(trend.direction[4]);
    expect(parabolicSar(bars)[4]).not.toBeNull();

    const profile = volumeProfile(bars, 5, 0, 4);
    expect(profile.bins).toHaveLength(5);
    expect(profile.pointOfControl).not.toBeNull();
    expect(profile.valueAreaHigh).not.toBeNull();

    expect(baseSeries([10, 10, 10, 10], 3, 0.01)[3]).toBe(1);
  });
});

describe("volume profile value area", () => {
  const profileBars = (volumes: readonly number[]): Bar[] =>
    volumes.map((volume, index) => {
      const center = index + 0.5;
      return {
        t: index + 1,
        o: center,
        h: center + 0.5,
        l: center - 0.5,
        c: center,
        v: volume,
      };
    });

  it("includes the bin that crosses the value-area threshold", () => {
    const profile = volumeProfile(profileBars([5, 4, 3, 1]), 4, 0, 3);
    expect(profile.valueAreaLow).toBeCloseTo(0.5, 9);
    expect(profile.valueAreaHigh).toBeCloseTo(2.5, 9);
  });

  it("honours a custom value-area percentage", () => {
    const profile = volumeProfile(profileBars([5, 4, 3, 1]), 4, 0, 3, 0.5);
    expect(profile.valueAreaLow).toBeCloseTo(0.5, 9);
    expect(profile.valueAreaHigh).toBeCloseTo(1.5, 9);
  });

  it("breaks POC ties toward the lower price and handles zero volume", () => {
    const profile = volumeProfile(profileBars([3, 5, 5, 1]), 4, 0, 3);
    expect(profile.pointOfControl).toBeCloseTo(1.5, 9);

    const empty = volumeProfile(profileBars([0, 0, 0, 0]), 4, 0, 3);
    expect(empty.pointOfControl).toBeNull();
    expect(empty.valueAreaHigh).toBeNull();
    expect(empty.valueAreaLow).toBeNull();
  });
});
