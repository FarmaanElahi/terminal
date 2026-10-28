import type { Bar } from "../../core/types.js";

/** Validate, de-duplicate by open time, and sort provider bars. */
export function normalizeBars(bars: readonly Bar[]): Bar[] {
  const byTime = new Map<number, Bar>();
  for (const bar of bars) {
    if (
      bar == null ||
      typeof bar !== "object" ||
      !Number.isFinite(bar.t) ||
      !Number.isFinite(bar.o) ||
      !Number.isFinite(bar.h) ||
      !Number.isFinite(bar.l) ||
      !Number.isFinite(bar.c)
    ) {
      continue;
    }
    const high = Math.max(bar.o, bar.h, bar.c);
    const low = Math.min(bar.o, bar.l, bar.c);
    byTime.set(bar.t, {
      t: bar.t,
      o: bar.o,
      h: high,
      l: low,
      c: bar.c,
      v: Number.isFinite(bar.v) ? Math.max(0, bar.v) : 0,
    });
  }
  return [...byTime.values()].sort((a, b) => a.t - b.t);
}
