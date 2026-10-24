/** Pure study math. No DOM, no chart state, no storage. */

import { ema, rsi, sma } from "./indicators.js";
import type { Bar } from "./types.js";
import type { StudyProfile, StudyProfileBin } from "./study-types.js";

type Series = (number | null)[];

const periodOf = (period: number): number => Math.max(1, Math.floor(period));

function aligned(length: number): Series {
  return new Array(length).fill(null);
}

function combine(a: Series, b: Series, fn: (left: number, right: number) => number): Series {
  const out = aligned(Math.max(a.length, b.length));
  for (let i = 0; i < out.length; i += 1) {
    const left = a[i];
    const right = b[i];
    if (left == null || right == null || !Number.isFinite(left) || !Number.isFinite(right)) continue;
    out[i] = fn(left, right);
  }
  return out;
}

export function wma(values: readonly (number | null)[], period: number): Series {
  const p = periodOf(period);
  const out = aligned(values.length);
  const denominator = (p * (p + 1)) / 2;
  for (let i = p - 1; i < values.length; i += 1) {
    let sum = 0;
    let valid = true;
    for (let j = 0; j < p; j += 1) {
      const value = values[i - p + 1 + j];
      if (value == null || !Number.isFinite(value)) {
        valid = false;
        break;
      }
      sum += value * (j + 1);
    }
    if (valid) out[i] = sum / denominator;
  }
  return out;
}

export function vwma(
  values: readonly (number | null)[],
  volumes: readonly number[],
  period: number,
): Series {
  const p = periodOf(period);
  const out = aligned(values.length);
  for (let i = p - 1; i < values.length; i += 1) {
    let weighted = 0;
    let volume = 0;
    let valid = true;
    for (let j = i - p + 1; j <= i; j += 1) {
      const value = values[j];
      const vol = volumes[j];
      if (value == null || vol == null || !Number.isFinite(value) || !Number.isFinite(vol)) {
        valid = false;
        break;
      }
      weighted += value * vol;
      volume += vol;
    }
    if (valid && volume > 0) out[i] = weighted / volume;
  }
  return out;
}

export function dema(values: readonly (number | null)[], period: number): Series {
  const first = ema(values, period);
  const second = ema(first, period);
  return combine(first, second, (a, b) => 2 * a - b);
}

export function tema(values: readonly (number | null)[], period: number): Series {
  const first = ema(values, period);
  const second = ema(first, period);
  const third = ema(second, period);
  const out = aligned(values.length);
  for (let i = 0; i < out.length; i += 1) {
    const a = first[i];
    const b = second[i];
    const c = third[i];
    if (a == null || b == null || c == null) continue;
    out[i] = 3 * a - 3 * b + c;
  }
  return out;
}

export function hma(values: readonly (number | null)[], period: number): Series {
  const p = periodOf(period);
  const half = wma(values, Math.max(1, Math.round(p / 2)));
  const full = wma(values, p);
  const raw = combine(half, full, (a, b) => 2 * a - b);
  return wma(raw, Math.max(1, Math.round(Math.sqrt(p))));
}

export function alma(
  values: readonly (number | null)[],
  period = 9,
  offset = 0.85,
  sigma = 6,
): Series {
  const p = periodOf(period);
  const out = aligned(values.length);
  const m = offset * (p - 1);
  const s = p / Math.max(0.01, sigma);
  const weights: number[] = [];
  let weightSum = 0;
  for (let i = 0; i < p; i += 1) {
    const weight = Math.exp(-((i - m) ** 2) / (2 * s * s));
    weights.push(weight);
    weightSum += weight;
  }
  for (let i = p - 1; i < values.length; i += 1) {
    let sum = 0;
    let valid = true;
    for (let j = 0; j < p; j += 1) {
      const value = values[i - p + 1 + j];
      if (value == null || !Number.isFinite(value)) {
        valid = false;
        break;
      }
      sum += value * (weights[j] ?? 0);
    }
    if (valid && weightSum > 0) out[i] = sum / weightSum;
  }
  return out;
}

export function rollingHigh(values: readonly (number | null)[], period: number): Series {
  const p = periodOf(period);
  const out = aligned(values.length);
  for (let i = p - 1; i < values.length; i += 1) {
    let high = -Infinity;
    for (let j = i - p + 1; j <= i; j += 1) {
      const value = values[j];
      if (value != null && Number.isFinite(value)) high = Math.max(high, value);
    }
    if (Number.isFinite(high)) out[i] = high;
  }
  return out;
}

export function rollingLow(values: readonly (number | null)[], period: number): Series {
  const p = periodOf(period);
  const out = aligned(values.length);
  for (let i = p - 1; i < values.length; i += 1) {
    let low = Infinity;
    for (let j = i - p + 1; j <= i; j += 1) {
      const value = values[j];
      if (value != null && Number.isFinite(value)) low = Math.min(low, value);
    }
    if (Number.isFinite(low)) out[i] = low;
  }
  return out;
}

export function highest(values: readonly (number | null)[]): number | null {
  let high: number | null = null;
  for (const value of values) {
    if (value != null && Number.isFinite(value)) high = high == null ? value : Math.max(high, value);
  }
  return high;
}

export function lowest(values: readonly (number | null)[]): number | null {
  let low: number | null = null;
  for (const value of values) {
    if (value != null && Number.isFinite(value)) low = low == null ? value : Math.min(low, value);
  }
  return low;
}

export function trueRange(bars: readonly Bar[]): number[] {
  return bars.map((bar, index) => {
    const previous = bars[index - 1];
    if (!previous) return bar.h - bar.l;
    return Math.max(bar.h - bar.l, Math.abs(bar.h - previous.c), Math.abs(bar.l - previous.c));
  });
}

/** Wilder's ATR, aligned to the input with null warm-up. */
export function atr(bars: readonly Bar[], period = 14): Series {
  const p = periodOf(period);
  const out = aligned(bars.length);
  if (bars.length < p) return out;
  const ranges = trueRange(bars);
  let sum = 0;
  for (let i = 0; i < p; i += 1) sum += ranges[i] ?? 0;
  let value = sum / p;
  out[p - 1] = value;
  for (let i = p; i < bars.length; i += 1) {
    value = (value * (p - 1) + (ranges[i] ?? 0)) / p;
    out[i] = value;
  }
  return out;
}

export interface KeltnerResult {
  middle: Series;
  upper: Series;
  lower: Series;
  atr: Series;
}

export function keltner(bars: readonly Bar[], period = 20, multiplier = 2): KeltnerResult {
  const close = bars.map((bar) => bar.c);
  const middle = ema(close, period);
  const range = atr(bars, period);
  const upper = aligned(bars.length);
  const lower = aligned(bars.length);
  for (let i = 0; i < bars.length; i += 1) {
    const basis = middle[i];
    const band = range[i];
    if (basis == null || band == null) continue;
    upper[i] = basis + band * multiplier;
    lower[i] = basis - band * multiplier;
  }
  return { middle, upper, lower, atr: range };
}

export interface MacdResult {
  macd: Series;
  signal: Series;
  histogram: Series;
}

export function macd(values: readonly (number | null)[], fast = 12, slow = 26, signalPeriod = 9): MacdResult {
  const fastEma = ema(values, fast);
  const slowEma = ema(values, slow);
  const line = combine(fastEma, slowEma, (a, b) => a - b);
  const signal = ema(line, signalPeriod);
  const histogram = combine(line, signal, (a, b) => a - b);
  return { macd: line, signal, histogram };
}

export interface StochasticResult {
  k: Series;
  d: Series;
}

export function stochastic(bars: readonly Bar[], period = 14, smooth = 3): StochasticResult {
  const p = periodOf(period);
  const k = aligned(bars.length);
  for (let i = p - 1; i < bars.length; i += 1) {
    let high = -Infinity;
    let low = Infinity;
    for (let j = i - p + 1; j <= i; j += 1) {
      const bar = bars[j];
      if (!bar) continue;
      high = Math.max(high, bar.h);
      low = Math.min(low, bar.l);
    }
    const close = bars[i]?.c;
    if (close == null || !Number.isFinite(high) || !Number.isFinite(low)) continue;
    k[i] = high === low ? 50 : ((close - low) / (high - low)) * 100;
  }
  return { k, d: sma(k, smooth) };
}

export function cci(bars: readonly Bar[], period = 20): Series {
  const p = periodOf(period);
  const typical = bars.map((bar) => (bar.h + bar.l + bar.c) / 3);
  const mean = sma(typical, p);
  const out = aligned(bars.length);
  for (let i = p - 1; i < bars.length; i += 1) {
    const basis = mean[i];
    const current = typical[i];
    if (basis == null || current == null) continue;
    let deviation = 0;
    for (let j = i - p + 1; j <= i; j += 1) deviation += Math.abs((typical[j] ?? basis) - basis);
    const averageDeviation = deviation / p;
    if (averageDeviation > 0) out[i] = (current - basis) / (0.015 * averageDeviation);
  }
  return out;
}

export interface AdxResult {
  plusDi: Series;
  minusDi: Series;
  adx: Series;
}

export function adx(bars: readonly Bar[], period = 14): AdxResult {
  const p = periodOf(period);
  const plusDi = aligned(bars.length);
  const minusDi = aligned(bars.length);
  const adxOut = aligned(bars.length);
  if (bars.length <= p) return { plusDi, minusDi, adx: adxOut };

  const ranges = trueRange(bars);
  const plusDm: number[] = [0];
  const minusDm: number[] = [0];
  for (let i = 1; i < bars.length; i += 1) {
    const bar = bars[i];
    const previous = bars[i - 1];
    if (!bar || !previous) {
      plusDm.push(0);
      minusDm.push(0);
      continue;
    }
    const up = bar.h - previous.h;
    const down = previous.l - bar.l;
    plusDm.push(up > down && up > 0 ? up : 0);
    minusDm.push(down > up && down > 0 ? down : 0);
  }

  let trSum = 0;
  let plusSum = 0;
  let minusSum = 0;
  for (let i = 1; i <= p; i += 1) {
    trSum += ranges[i] ?? 0;
    plusSum += plusDm[i] ?? 0;
    minusSum += minusDm[i] ?? 0;
  }
  let dxSum = 0;
  let dxCount = 0;
  for (let i = p; i < bars.length; i += 1) {
    if (i > p) {
      trSum = trSum - trSum / p + (ranges[i] ?? 0);
      plusSum = plusSum - plusSum / p + (plusDm[i] ?? 0);
      minusSum = minusSum - minusSum / p + (minusDm[i] ?? 0);
    }
    if (trSum > 0) {
      const plus = (plusSum / trSum) * 100;
      const minus = (minusSum / trSum) * 100;
      plusDi[i] = plus;
      minusDi[i] = minus;
      const sum = plus + minus;
      if (sum > 0) {
        const dx = (Math.abs(plus - minus) / sum) * 100;
        dxSum += dx;
        dxCount += 1;
        if (dxCount === p) {
          // Standard Wilder seed: first ADX is the mean of the first p DX values.
          adxOut[i] = dxSum / p;
        } else if (dxCount > p) {
          const previousAdx = adxOut[i - 1];
          if (previousAdx != null) adxOut[i] = (previousAdx * (p - 1) + dx) / p;
        }
      }
    }
  }
  return { plusDi, minusDi, adx: adxOut };
}

export function onBalanceVolume(bars: readonly Bar[]): number[] {
  const out: number[] = [];
  let value = 0;
  for (let i = 0; i < bars.length; i += 1) {
    const bar = bars[i];
    const previous = bars[i - 1];
    if (!bar) {
      out.push(value);
      continue;
    }
    if (previous) {
      if (bar.c > previous.c) value += bar.v;
      else if (bar.c < previous.c) value -= bar.v;
    }
    out.push(value);
  }
  return out;
}

export function chaikinMoneyFlow(bars: readonly Bar[], period = 20): Series {
  const p = periodOf(period);
  const out = aligned(bars.length);
  for (let i = p - 1; i < bars.length; i += 1) {
    let flow = 0;
    let volume = 0;
    for (let j = i - p + 1; j <= i; j += 1) {
      const bar = bars[j];
      if (!bar) continue;
      const range = bar.h - bar.l;
      const multiplier = range === 0 ? 0 : ((bar.c - bar.l) - (bar.h - bar.c)) / range;
      flow += multiplier * bar.v;
      volume += bar.v;
    }
    if (volume > 0) out[i] = flow / volume;
  }
  return out;
}

export function chaikinOscillator(bars: readonly Bar[], fast = 3, slow = 10): Series {
  const ad: number[] = [];
  let value = 0;
  for (const bar of bars) {
    const range = bar.h - bar.l;
    const multiplier = range === 0 ? 0 : ((bar.c - bar.l) - (bar.h - bar.c)) / range;
    value += multiplier * bar.v;
    ad.push(value);
  }
  const fastEma = ema(ad, fast);
  const slowEma = ema(ad, slow);
  return combine(fastEma, slowEma, (a, b) => a - b);
}

export function rateOfChange(values: readonly (number | null)[], period = 12): Series {
  const p = periodOf(period);
  const out = aligned(values.length);
  for (let i = p; i < values.length; i += 1) {
    const current = values[i];
    const previous = values[i - p];
    if (current == null || previous == null || previous === 0) continue;
    out[i] = ((current - previous) / Math.abs(previous)) * 100;
  }
  return out;
}

export function tsi(values: readonly (number | null)[], long = 25, short = 13): Series {
  const momentum = aligned(values.length);
  for (let i = 1; i < values.length; i += 1) {
    const current = values[i];
    const previous = values[i - 1];
    if (current == null || previous == null) continue;
    momentum[i] = current - previous;
  }
  const absolute = momentum.map((value) => (value == null ? null : Math.abs(value)));
  const first = ema(momentum, long);
  const second = ema(first, short);
  const firstAbs = ema(absolute, long);
  const secondAbs = ema(firstAbs, short);
  const out = aligned(values.length);
  for (let i = 0; i < out.length; i += 1) {
    const num = second[i];
    const den = secondAbs[i];
    if (num == null || den == null || den === 0) continue;
    out[i] = (num / den) * 100;
  }
  return out;
}

export function williamsR(bars: readonly Bar[], period = 14): Series {
  const p = periodOf(period);
  const out = aligned(bars.length);
  for (let i = p - 1; i < bars.length; i += 1) {
    let high = -Infinity;
    let low = Infinity;
    for (let j = i - p + 1; j <= i; j += 1) {
      const bar = bars[j];
      if (!bar) continue;
      high = Math.max(high, bar.h);
      low = Math.min(low, bar.l);
    }
    const close = bars[i]?.c;
    if (close == null || high === low) continue;
    out[i] = ((high - close) / (high - low)) * -100;
  }
  return out;
}

function streakSeries(values: readonly (number | null)[]): Series {
  const out = aligned(values.length);
  if (out.length) out[0] = 0;
  let streak = 0;
  for (let i = 1; i < values.length; i += 1) {
    const current = values[i];
    const previous = values[i - 1];
    if (current == null || previous == null) {
      streak = 0;
      continue;
    }
    if (current > previous) streak = streak > 0 ? streak + 1 : 1;
    else if (current < previous) streak = streak < 0 ? streak - 1 : -1;
    else streak = 0;
    out[i] = streak;
  }
  return out;
}

function percentRank(values: readonly (number | null)[], period: number): Series {
  const p = periodOf(period);
  const out = aligned(values.length);
  for (let i = p; i < values.length; i += 1) {
    const current = values[i];
    if (current == null) continue;
    let below = 0;
    let count = 0;
    for (let j = i - p + 1; j <= i; j += 1) {
      const value = values[j];
      if (value == null) continue;
      if (value < current) below += 1;
      count += 1;
    }
    if (count > 0) out[i] = (below / count) * 100;
  }
  return out;
}

export function compositeRsi(values: readonly (number | null)[]): Series {
  const shortRsi = rsi(values, 3);
  const streakRsi = rsi(streakSeries(values), 2);
  const roc1 = rateOfChange(values, 1);
  const rank = percentRank(roc1, 100);
  const out = aligned(values.length);
  for (let i = 0; i < out.length; i += 1) {
    const a = shortRsi[i];
    const b = streakRsi[i];
    const c = rank[i];
    if (a == null || b == null || c == null) continue;
    out[i] = (a + b + c) / 3;
  }
  return out;
}

export function volumeWeightedAveragePrice(bars: readonly Bar[], anchorIndex = 0): Series {
  const out = aligned(bars.length);
  let cumulativeVolume = 0;
  let cumulativePriceVolume = 0;
  for (let i = Math.max(0, anchorIndex); i < bars.length; i += 1) {
    const bar = bars[i];
    if (!bar) continue;
    const typical = (bar.h + bar.l + bar.c) / 3;
    cumulativeVolume += bar.v;
    cumulativePriceVolume += typical * bar.v;
    if (cumulativeVolume > 0) out[i] = cumulativePriceVolume / cumulativeVolume;
  }
  return out;
}

export interface SuperTrendResult {
  line: Series;
  direction: number[];
  upper: Series;
  lower: Series;
}

export function superTrend(bars: readonly Bar[], period = 10, multiplier = 3): SuperTrendResult {
  const range = atr(bars, period);
  const line = aligned(bars.length);
  const upper = aligned(bars.length);
  const lower = aligned(bars.length);
  const direction: number[] = new Array(bars.length).fill(0);
  let previousUpper: number | null = null;
  let previousLower: number | null = null;
  let previousDirection = 1;
  for (let i = 0; i < bars.length; i += 1) {
    const bar = bars[i];
    const average = range[i];
    if (!bar || average == null) continue;
    const midpoint = (bar.h + bar.l) / 2;
    let currentUpper = midpoint + multiplier * average;
    let currentLower = midpoint - multiplier * average;
    const previousClose = bars[i - 1]?.c;
    if (previousClose != null && previousUpper != null && currentUpper < previousUpper && previousClose > previousUpper) {
      currentUpper = previousUpper;
    }
    if (previousClose != null && previousLower != null && currentLower > previousLower && previousClose < previousLower) {
      currentLower = previousLower;
    }
    let currentDirection = previousDirection;
    if (previousClose != null) {
      if (previousDirection === 1 && bar.c < currentLower) currentDirection = -1;
      else if (previousDirection === -1 && bar.c > currentUpper) currentDirection = 1;
    }
    upper[i] = currentUpper;
    lower[i] = currentLower;
    direction[i] = currentDirection;
    line[i] = currentDirection === 1 ? currentLower : currentUpper;
    previousUpper = currentUpper;
    previousLower = currentLower;
    previousDirection = currentDirection;
  }
  return { line, direction, upper, lower };
}

export function parabolicSar(bars: readonly Bar[], step = 0.02, max = 0.2): Series {
  const out = aligned(bars.length);
  if (bars.length < 2) return out;
  let rising = (bars[1]?.c ?? 0) >= (bars[0]?.c ?? 0);
  let sar = rising ? bars[0]?.l ?? 0 : bars[0]?.h ?? 0;
  let extreme = rising ? bars[0]?.h ?? 0 : bars[0]?.l ?? 0;
  let acceleration = step;
  out[0] = sar;
  for (let i = 1; i < bars.length; i += 1) {
    const bar = bars[i];
    const previous = bars[i - 1];
    if (!bar || !previous) continue;
    sar = sar + acceleration * (extreme - sar);
    if (rising) {
      sar = Math.min(sar, previous.l, bar.l);
      if (bar.h > extreme) {
        extreme = bar.h;
        acceleration = Math.min(max, acceleration + step);
      }
      if (bar.l < sar) {
        rising = false;
        sar = extreme;
        extreme = bar.l;
        acceleration = step;
      }
    } else {
      sar = Math.max(sar, previous.h, bar.h);
      if (bar.l < extreme) {
        extreme = bar.l;
        acceleration = Math.min(max, acceleration + step);
      }
      if (bar.h > sar) {
        rising = true;
        sar = extreme;
        extreme = bar.h;
        acceleration = step;
      }
    }
    out[i] = sar;
  }
  return out;
}

export function volumeProfile(
  bars: readonly Bar[],
  bins = 24,
  visibleFrom = 0,
  visibleTo = bars.length - 1,
  valueAreaPercent = 0.7,
): StudyProfile {
  const from = Math.max(0, Math.min(visibleFrom, bars.length - 1));
  const to = Math.max(from, Math.min(visibleTo, bars.length - 1));
  const slice = bars.slice(from, to + 1);
  if (!slice.length) return { bins: [], pointOfControl: null, valueAreaHigh: null, valueAreaLow: null };
  let low = Infinity;
  let high = -Infinity;
  for (const bar of slice) {
    low = Math.min(low, bar.l);
    high = Math.max(high, bar.h);
  }
  if (!Number.isFinite(low) || !Number.isFinite(high)) {
    return { bins: [], pointOfControl: null, valueAreaHigh: null, valueAreaLow: null };
  }
  const count = Math.max(1, Math.floor(bins));
  const width = high === low ? Math.max(0.01, Math.abs(high) * 0.001) : (high - low) / count;
  const result: StudyProfileBin[] = Array.from({ length: count }, (_, index) => ({
    price: low + width * (index + 0.5),
    volume: 0,
  }));
  for (const bar of slice) {
    const center = (bar.h + bar.l + bar.c) / 3;
    const index = Math.max(0, Math.min(count - 1, Math.floor((center - low) / width)));
    const bin = result[index];
    if (bin) bin.volume += bar.v;
  }
  const total = result.reduce((sum, bin) => sum + bin.volume, 0);
  if (!(total > 0)) {
    return { bins: result, pointOfControl: null, valueAreaHigh: null, valueAreaLow: null };
  }
  let poc: StudyProfileBin | null = null;
  for (const bin of result) {
    if (!poc || bin.volume > poc.volume || (bin.volume === poc.volume && bin.price < poc.price)) {
      poc = bin;
    }
  }
  const sorted = [...result].sort((a, b) => b.volume - a.volume || a.price - b.price);
  const target = total * Math.max(0, Math.min(1, valueAreaPercent));
  let accumulated = 0;
  let valueAreaHigh: number | null = null;
  let valueAreaLow: number | null = null;
  for (const bin of sorted) {
    accumulated += bin.volume;
    // Include the bin that crosses the threshold; excluding it understates VA.
    valueAreaHigh = valueAreaHigh == null ? bin.price : Math.max(valueAreaHigh, bin.price);
    valueAreaLow = valueAreaLow == null ? bin.price : Math.min(valueAreaLow, bin.price);
    if (accumulated >= target) break;
  }
  return { bins: result, pointOfControl: poc?.price ?? null, valueAreaHigh, valueAreaLow };
}

export function baseSeries(close: readonly (number | null)[], lookback = 20, tolerance = 0.02): Series {
  const p = periodOf(lookback);
  const out = aligned(close.length);
  for (let i = p - 1; i < close.length; i += 1) {
    const current = close[i];
    if (current == null) continue;
    const high = highest(close.slice(i - p + 1, i + 1));
    const low = lowest(close.slice(i - p + 1, i + 1));
    if (high == null || low == null || high === 0) continue;
    out[i] = (high - low) / Math.abs(current) <= tolerance ? 1 : 0;
  }
  return out;
}
