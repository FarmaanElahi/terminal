/**
 * Local candle engine.
 *
 * Fetches a broker's historical + current-session source bars, merges them,
 * aggregates to the chart timeframe, and keeps a forming bar alive from ticks
 * and periodic source-bar snapshots.
 *
 * Weekly/monthly bars are derived from daily source bars. The current period
 * therefore updates with today's forming daily bar on every tick.
 */

import type {
  Bar,
  BarRange,
  BrokerAdapter,
  LoadedBars,
  NativeSymbol,
  Tick,
  TimeframePlan,
} from "./types.js";
import {
  aggregateBars,
  anchoredBucket,
  istDateKey,
  mergeBars,
  normalizeBar,
  normalizeBars,
  parseTimeframe,
  sessionAnchorUtc,
  sourceDurationMs,
  utcDateBucket,
} from "./timeframe.js";

export interface CandleStreamOptions {
  symbol: NativeSymbol;
  plan: TimeframePlan;
  sourceBars: readonly Bar[];
  emit: (bar: Bar, closed: boolean) => void;
  fetchLiveBar?: () => Promise<Bar | null>;
  livePollMs?: number;
  now?: () => number;
  onError?: (error: unknown) => void;
}

function isUsableTick(tick: Tick): boolean {
  return (
    Number.isFinite(tick.time) &&
    tick.time > 0 &&
    Number.isFinite(tick.price) &&
    tick.price > 0
  );
}

function isCurrentSourceBar(bar: Bar, durationMs: number, now: number): boolean {
  return bar.time + durationMs > now;
}

function nextSourceBucket(
  plan: TimeframePlan,
  forming: Bar | null,
  lastCompleted: Bar | undefined,
  tickTime: number,
  exchange: string,
): number {
  if (plan.sourceUnit === "days") return utcDateBucket(tickTime);

  const duration = sourceDurationMs(plan);
  const tickDay = istDateKey(tickTime);
  if (forming && istDateKey(forming.time) === tickDay) {
    return anchoredBucket(forming.time, duration, tickTime);
  }
  if (lastCompleted && istDateKey(lastCompleted.time) === tickDay) {
    return anchoredBucket(lastCompleted.time, duration, tickTime);
  }

  // First tick of a new session: anchor to the exchange open, not to the
  // previous session's last bar. This keeps 2m/10m buckets aligned to 09:15.
  const open = sessionAnchorUtc(tickTime, exchange);
  const steps = Math.max(0, Math.floor((tickTime - open) / duration));
  return open + steps * duration;
}

/**
 * One live subscription: one symbol + one target timeframe.
 *
 * The stream does not own the transport. The provider calls `applyTick` for
 * ticks and the stream polls `fetchLiveBar` for OHLCV reconciliation.
 */
export class CandleStream {
  private readonly symbol: NativeSymbol;
  private readonly plan: TimeframePlan;
  private readonly emitBar: (bar: Bar, closed: boolean) => void;
  private readonly fetchLiveBar?: () => Promise<Bar | null>;
  private readonly livePollMs: number;
  private readonly now: () => number;
  private readonly onError?: (error: unknown) => void;

  private readonly completedSource: Bar[];
  private formingSource: Bar | null;
  private lastTickTime = 0;
  private lastVolumeTime = 0;
  private volumeCutoffTime = 0;
  private lastCumulativeVolume: number | null = null;
  private lastEmittedTargetTime: number | null = null;
  private readonly closedTargetTimes = new Set<number>();
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private pollInFlight = false;
  private stopped = false;

  constructor(options: CandleStreamOptions) {
    this.symbol = options.symbol;
    this.plan = options.plan;
    this.emitBar = options.emit;
    this.fetchLiveBar = options.fetchLiveBar;
    this.livePollMs = Math.max(0, Math.floor(options.livePollMs ?? 0));
    this.now = options.now ?? (() => Date.now());
    this.onError = options.onError;

    const source = normalizeBars(options.sourceBars);
    const duration = sourceDurationMs(this.plan);
    const last = source[source.length - 1];
    if (last && isCurrentSourceBar(last, duration, this.now())) {
      this.completedSource = source.slice(0, -1);
      this.formingSource = last;
      this.lastTickTime = last.time;
      this.lastVolumeTime = last.time;
    } else {
      this.completedSource = source;
      this.formingSource = null;
    }
  }

  start(): void {
    if (this.stopped) return;
    this.emitTarget();
    if (this.fetchLiveBar && this.livePollMs > 0) {
      this.pollTimer = setInterval(() => {
        void this.pollLiveBar();
      }, this.livePollMs);
    }
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  /** Applies one trade tick. Safe to call with duplicate/out-of-order ticks. */
  applyTick(tick: Tick): void {
    if (this.stopped || !isUsableTick(tick)) return;
    if (this.formingSource && tick.time < this.formingSource.time) {
      // Stale tick from before the forming bucket opened.
      return;
    }

    const bucket = nextSourceBucket(
      this.plan,
      this.formingSource,
      this.completedSource[this.completedSource.length - 1],
      tick.time,
      this.symbol.exchange,
    );

    if (this.formingSource && bucket > this.formingSource.time) {
      this.completeFormingSource();
      this.formingSource = {
        time: bucket,
        open: tick.price,
        high: tick.price,
        low: tick.price,
        close: tick.price,
        volume: 0,
      };
      this.lastTickTime = tick.time;
      this.lastVolumeTime = 0;
      this.lastCumulativeVolume = null;
      this.volumeCutoffTime = 0;
    } else if (!this.formingSource) {
      const lastCompleted = this.completedSource[this.completedSource.length - 1];
      if (lastCompleted && bucket < lastCompleted.time) {
        // Stale tick from a closed bucket; closed candles are immutable.
        return;
      }
      this.formingSource = {
        time: bucket,
        open: tick.price,
        high: tick.price,
        low: tick.price,
        close: tick.price,
        volume: 0,
      };
      this.lastTickTime = tick.time;
      this.lastVolumeTime = 0;
      this.lastCumulativeVolume = null;
      this.volumeCutoffTime = 0;
    } else if (bucket < this.formingSource.time) {
      // Stale tick from a closed bucket; closed candles are immutable.
      return;
    }

    const forming = this.formingSource;
    if (!forming) return;

    if (tick.price > forming.high) forming.high = tick.price;
    if (tick.price < forming.low) forming.low = tick.price;
    forming.close = tick.price;

    if (
      typeof tick.cumulativeVolume === "number" &&
      Number.isFinite(tick.cumulativeVolume) &&
      tick.cumulativeVolume >= 0
    ) {
      const previous = this.lastCumulativeVolume;
      if (previous !== null && tick.cumulativeVolume >= previous && tick.time > this.volumeCutoffTime) {
        forming.volume += tick.cumulativeVolume - previous;
      }
      this.lastCumulativeVolume = tick.cumulativeVolume;
      this.lastVolumeTime = Math.max(this.lastVolumeTime, tick.time);
    } else if (
      typeof tick.lastQty === "number" &&
      Number.isFinite(tick.lastQty) &&
      tick.lastQty > 0 &&
      tick.time > this.lastVolumeTime &&
      tick.time > this.volumeCutoffTime
    ) {
      forming.volume += tick.lastQty;
      this.lastVolumeTime = tick.time;
    }

    this.lastTickTime = Math.max(this.lastTickTime, tick.time);
    this.emitTarget();
  }

  /**
   * Applies a broker snapshot for the current source bar. The snapshot is
   * authoritative for OHLCV; subsequent ticks reconcile on top of it.
   */
  applyLiveBar(bar: Bar): void {
    if (this.stopped) return;
    const normalized = normalizeBar(bar);
    if (!normalized) return;
    if (this.formingSource && normalized.time < this.formingSource.time) {
      return;
    }

    const bucket =
      this.plan.sourceUnit === "days"
        ? utcDateBucket(normalized.time)
        : nextSourceBucket(
            this.plan,
            this.formingSource,
            this.completedSource[this.completedSource.length - 1],
            normalized.time,
            this.symbol.exchange,
          );

    if (this.formingSource && bucket === this.formingSource.time) {
      this.formingSource = { ...normalized, time: bucket };
      this.lastCumulativeVolume = null;
      this.volumeCutoffTime = Math.max(this.volumeCutoffTime, this.now());
      this.lastVolumeTime = Math.max(this.lastVolumeTime, this.volumeCutoffTime);
      this.emitTarget();
      return;
    }

    if (this.formingSource && bucket > this.formingSource.time) {
      this.completeFormingSource();
      this.formingSource = { ...normalized, time: bucket };
      this.lastCumulativeVolume = null;
      this.volumeCutoffTime = Math.max(this.volumeCutoffTime, this.now());
      this.lastVolumeTime = Math.max(this.lastVolumeTime, this.volumeCutoffTime);
      this.emitTarget();
      return;
    }

    if (!this.formingSource) {
      this.formingSource = { ...normalized, time: bucket };
      this.lastCumulativeVolume = null;
      this.volumeCutoffTime = Math.max(this.volumeCutoffTime, this.now());
      this.lastVolumeTime = Math.max(this.lastVolumeTime, this.volumeCutoffTime);
      this.emitTarget();
    }
    // Older snapshots are ignored: closed source bars are immutable.
  }

  private completeFormingSource(): void {
    const forming = this.formingSource;
    if (!forming) return;
    const normalized = normalizeBar(forming);
    if (normalized) {
      this.completedSource.push(normalized);
    }
    this.formingSource = null;
  }

  private emitTarget(): void {
    const source = this.formingSource
      ? [...this.completedSource, this.formingSource]
      : [...this.completedSource];
    const target = aggregateBars(source, this.plan);
    const current = target[target.length - 1];
    if (!current) return;

    if (
      this.lastEmittedTargetTime !== null &&
      current.time !== this.lastEmittedTargetTime
    ) {
      const previous = target.find((bar) => bar.time === this.lastEmittedTargetTime);
      if (previous && !this.closedTargetTimes.has(previous.time)) {
        this.closedTargetTimes.add(previous.time);
        this.emitBar(previous, true);
      }
    }

    this.lastEmittedTargetTime = current.time;
    this.emitBar(current, false);
  }

  private async pollLiveBar(): Promise<void> {
    if (this.stopped || this.pollInFlight || !this.fetchLiveBar) return;
    this.pollInFlight = true;
    try {
      const bar = await this.fetchLiveBar();
      if (bar && !this.stopped) this.applyLiveBar(bar);
    } catch (error) {
      this.onError?.(error);
    } finally {
      this.pollInFlight = false;
    }
  }
}

/** Loads source bars, merges them, and aggregates to the requested timeframe. */
export class CandleEngine {
  constructor(private readonly adapter: BrokerAdapter) {}

  async load(
    symbol: NativeSymbol,
    timeframe: string,
    range: BarRange,
  ): Promise<LoadedBars> {
    const plan = parseTimeframe(timeframe);
    if (!plan) throw new Error(`Unsupported timeframe: ${timeframe}`);

    const [historical, intraday] = await Promise.all([
      this.adapter.fetchHistorical(symbol, plan, range),
      this.adapter.fetchIntraday(symbol, plan),
    ]);
    const sourceBars = mergeBars(historical, intraday);
    const aggregated = aggregateBars(sourceBars, plan);
    const to = range.to;
    const capped = to !== undefined
      ? aggregated.filter((bar) => bar.time <= to)
      : aggregated;
    const limit = range.limit && range.limit > 0 ? Math.floor(range.limit) : 0;
    const bars = limit > 0 && capped.length > limit
      ? capped.slice(-limit)
      : capped;

    return { plan, sourceBars, bars };
  }

  createStream(
    symbol: NativeSymbol,
    plan: TimeframePlan,
    sourceBars: readonly Bar[],
    emit: (bar: Bar, closed: boolean) => void,
    options?: Pick<CandleStreamOptions, "fetchLiveBar" | "livePollMs" | "now" | "onError">,
  ): CandleStream {
    return new CandleStream({
      symbol,
      plan,
      sourceBars,
      emit,
      ...options,
    });
  }
}
