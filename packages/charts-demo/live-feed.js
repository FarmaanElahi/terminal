import { MockFeed, nextStreamingBar, timeframeStepMs } from "@terminal/charts/core";

/**
 * Demo feed with a synthetic live tick source. The normal reference page uses
 * this so the streaming path is exercised without an external data provider;
 * automated visual tests keep the deterministic static MockFeed.
 *
 * States are kept per symbol/timeframe, so request.security() can consume a
 * different symbol/timeframe from the same synthetic feed and see its tail
 * move when the primary stream ticks.
 */
export class DemoFeed extends MockFeed {
  constructor(options) {
    super(options);
    this.live = new Map();
    this.timer = null;
  }

  barsFor(symbol, timeframe) {
    return this.stateFor(symbol, timeframe).bars;
  }

  subscribeBars({ symbol, timeframe, onBar }) {
    const state = this.stateFor(symbol, timeframe);
    state.subscribers.add(onBar);
    return () => state.subscribers.delete(onBar);
  }

  stateFor(symbol, timeframe) {
    const key = `${symbol}|${String(timeframe)}`;
    let state = this.live.get(key);
    if (!state) {
      const bars = [...super.barsFor(symbol, timeframe)];
      state = { bars, tick: 0, subscribers: new Set() };
      this.live.set(key, state);
      this.startTimer();
    }
    return state;
  }

  startTimer() {
    if (this.timer != null) return;
    this.timer = setInterval(() => this.advance(), 1_500);
    // Do not keep a Node test process alive just for the synthetic feed.
    this.timer.unref?.();
  }

  advance() {
    for (const [key, state] of this.live) {
      const timeframe = key.slice(key.indexOf("|") + 1);
      const previous = state.bars.at(-1);
      if (!previous) continue;
      state.tick += 1;
      let next;
      if (state.tick % 4 !== 0) {
        const spread = Math.max(0.01, previous.c * 0.0008);
        const close = Math.max(0.01, previous.c + (Math.random() - 0.5) * spread * 2);
        next = {
          ...previous,
          c: close,
          h: Math.max(previous.h, close),
          l: Math.min(previous.l, close),
        };
        state.bars[state.bars.length - 1] = next;
      } else {
        next = nextStreamingBar(previous);
        next.t = previous.t + (timeframeStepMs(timeframe) ?? 60_000);
        state.bars.push(next);
      }
      for (const subscriber of state.subscribers) subscriber(next);
    }
  }
}
