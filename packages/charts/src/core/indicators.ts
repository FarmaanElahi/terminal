/** Series indicators. All return arrays aligned to the input, with null warm-up. */

import type { Bar, BollingerBands, StudiesData } from "./types.js";

export function sma(values: readonly (number | null)[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (period <= 0) return out;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < values.length; i += 1) {
    const value = values[i];
    if (value == null || !Number.isFinite(value)) {
      sum = 0;
      count = 0;
      continue;
    }
    sum += value;
    count += 1;
    if (count > period) {
      const dropped = values[i - period];
      if (dropped == null || !Number.isFinite(dropped)) {
        sum = 0;
        count = 0;
        continue;
      }
      sum -= dropped;
      count = period;
    }
    if (count === period) out[i] = sum / period;
  }
  return out;
}

export function ema(values: readonly (number | null)[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (period <= 0) return out;
  const k = 2 / (period + 1);
  let seedSum = 0;
  let seedCount = 0;
  let previous: number | null = null;
  for (let i = 0; i < values.length; i += 1) {
    const value = values[i];
    if (value == null || !Number.isFinite(value)) {
      seedSum = 0;
      seedCount = 0;
      previous = null;
      continue;
    }
    if (previous == null) {
      seedSum += value;
      seedCount += 1;
      if (seedCount === period) {
        previous = seedSum / period;
        out[i] = previous;
      }
    } else {
      previous = value * k + previous * (1 - k);
      out[i] = previous;
    }
  }
  return out;
}

export function stdev(values: readonly (number | null)[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (period <= 1) return out;
  for (let i = period - 1; i < values.length; i += 1) {
    let sum = 0;
    let sumSq = 0;
    let valid = true;
    for (let j = i - period + 1; j <= i; j += 1) {
      const value = values[j];
      if (value == null || !Number.isFinite(value)) { valid = false; break; }
      sum += value;
      sumSq += value * value;
    }
    if (!valid) continue;
    const mean = sum / period;
    out[i] = Math.sqrt(Math.max(0, sumSq / period - mean * mean));
  }
  return out;
}

export function bollinger(
  values: readonly (number | null)[],
  period = 20,
  multiplier = 2,
): BollingerBands {
  const middle = sma(values, period);
  const deviation = stdev(values, period);
  const upper: (number | null)[] = new Array(values.length).fill(null);
  const lower: (number | null)[] = new Array(values.length).fill(null);
  for (let i = 0; i < values.length; i += 1) {
    const mean = middle[i];
    const sd = deviation[i];
    if (mean == null || sd == null) continue;
    upper[i] = mean + sd * multiplier;
    lower[i] = mean - sd * multiplier;
  }
  return { middle, upper, lower, deviation };
}

function rsiFromAverages(avgGain: number, avgLoss: number): number {
  if (avgGain === 0 && avgLoss === 0) return 50;
  if (avgLoss === 0) return 100;
  if (avgGain === 0) return 0;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

/** Wilder's RSI. */
export function rsi(values: readonly (number | null)[], period = 14): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (period <= 0 || values.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i += 1) {
    const a = values[i - 1];
    const b = values[i];
    if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b)) return out;
    const diff = b - a;
    if (diff >= 0) gain += diff;
    else loss -= diff;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  out[period] = rsiFromAverages(avgGain, avgLoss);
  for (let i = period + 1; i < values.length; i += 1) {
    const a = values[i - 1];
    const b = values[i];
    if (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b)) continue;
    const diff = b - a;
    const up = Math.max(diff, 0);
    const down = Math.max(-diff, 0);
    avgGain = (avgGain * (period - 1) + up) / period;
    avgLoss = (avgLoss * (period - 1) + down) / period;
    out[i] = rsiFromAverages(avgGain, avgLoss);
  }
  return out;
}

export function closeSeries(bars: readonly Bar[]): number[] {
  return bars.map((bar) => bar.c);
}

/** Compute everything the reference chart can display, once per data set. */
export function computeStudies(bars: readonly Bar[]): StudiesData {
  const close = closeSeries(bars);
  return {
    sma20: sma(close, 20),
    sma50: sma(close, 50),
    bb: bollinger(close, 20, 2),
    rsi: rsi(close, 14),
  };
}
