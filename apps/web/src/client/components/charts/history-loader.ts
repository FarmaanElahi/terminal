/**
 * Scroll-back history loading.
 *
 * Vela does NOT paginate on pan: a chart loads a fixed depth (`MarketConfig.bars`,
 * default 500) and the oldest bar is a hard edge. The supported way to grow that
 * depth is a depth-only `setMarket({ bars })` — it re-enters the same backward
 * backfill the initial load uses, prepends older chunks, and keeps the viewport put
 * (`EngineOrchestrator.extendDepth`). Live polling restarts on that path too.
 *
 * So "infinite" history is this loop: watch the visible window, and when it comes
 * within a fraction of a screen of the oldest loaded bar, ask for another step.
 */

import type { Vela } from "@luxalgo/vela";

export interface ScrollBackHistoryOptions {
  /** Requested depth when the chart mounted (`MarketConfig.bars`). */
  initialBars?: number;
  /** Bars requested per step. */
  step?: number;
  /** Grow when the window is this fraction of a screen from the oldest bar. */
  prefetchFraction?: number;
}

const DEFAULT_STEP = 2000;
const DEFAULT_PREFETCH = 0.35;

/**
 * Attach the loader to one chart. Returns a disposer.
 *
 * Requests are serialised: a `viewport:changed` that fires while a step is in flight
 * is ignored, and `history:complete` re-arms the loop. A `genesis` completion means the
 * source has nothing older, so the loop retires instead of re-asking forever.
 */
export function enableScrollBackHistory(
  chart: Vela,
  options: ScrollBackHistoryOptions = {},
): () => void {
  const step = Math.max(1, Math.floor(options.step ?? DEFAULT_STEP));
  const prefetch = Math.min(0.9, Math.max(0.05, options.prefetchFraction ?? DEFAULT_PREFETCH));

  let target = Math.max(1, Math.floor(options.initialBars ?? 500));
  let oldest = 0;
  let loading = false;
  let exhausted = false;
  let disposed = false;

  const offHistory = chart.on("history:complete", ({ oldestTime, reason }) => {
    oldest = oldestTime;
    loading = false;
    if (reason === "genesis") exhausted = true;
  });

  const offViewport = chart.on("viewport:changed", ({ from, to }) => {
    if (disposed || loading || exhausted || oldest === 0) return;
    const span = to - from;
    if (!(span > 0)) return;
    if (from > oldest + span * prefetch) return;

    loading = true;
    target += step;
    void chart.setMarket({ bars: target }).catch(() => {
      loading = false;
    });
  });

  return () => {
    disposed = true;
    offHistory();
    offViewport();
  };
}
