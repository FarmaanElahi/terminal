import type { Bar } from "../../types.js";
import type { Millis } from "./time.js";

/** A single price bar. `time` is the bar's open time in epoch ms. */
export interface OHLCV {
  time: Millis;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

/** Adapt Atlas bars into the indicator/compute contract. */
export function ohlcvFromBars(bars: readonly Bar[]): OHLCV[] {
  return bars.map((bar) => ({
    time: bar.t,
    open: bar.o,
    high: bar.h,
    low: bar.l,
    close: bar.c,
    volume: bar.v,
  }));
}
