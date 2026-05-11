/**
 * Resolution-aware in-progress bar builder.
 *
 * `LiveBucketBuilder` folds a stream of "base" bars (1-minute for
 * intraday resolutions, 1-day for weekly+ resolutions) into the
 * active bucket for the chart's resolution, returning an aggregated
 * bar suitable for `subscribeBars` to emit.
 *
 * Invariants:
 *   - Bars within the same bucket are stored keyed by `ts` so an
 *     updated in-progress 1m / 1d bar REPLACES (not double-counts)
 *     its earlier states. This is the key correctness property
 *     when the Upstox WS pushes the same minute multiple times as
 *     it forms.
 *   - When a bar's `bucketStartFor(bar.ts)` advances past the
 *     current bucket, the previous bucket is finalised and surfaced
 *     as `closed`, while the new bucket opens with only the new bar.
 *   - Out-of-order bars (older than the active bucket) are silently
 *     dropped — TV already has a later state for that range.
 */

export interface BaseBar {
  /** Epoch ms — the bucket start of the base bar (e.g. 1m or 1d boundary). */
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface AggregatedBar {
  /** Epoch ms — the chart-resolution bucket start. */
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface AddTickResult {
  /** Always set when the tick belonged to the current bucket OR
   *  opened a fresh one; absent when the tick was rejected (older
   *  bucket). */
  emit?: AggregatedBar;
  /** Set when the tick rolled past the active bucket, finalising the
   *  previous one. Consumers should emit `closed` first (so TV
   *  freezes that bar) and then `emit` for the new bucket. */
  closed?: AggregatedBar;
}

export interface LiveBucketBuilderOptions {
  /**
   * Map a base bar's `ts` to its enclosing chart-resolution bucket
   * start (epoch ms). For minute-buckets this is
   * `floor(ts / bucketSizeMs) * bucketSizeMs`; for weekly /
   * monthly it's a calendar-aware boundary.
   */
  bucketStartFor: (ts: number) => number;
}

export class LiveBucketBuilder {
  private readonly bucketStartFor: (ts: number) => number;
  private currentBucketStart: number | null = null;
  private readonly entries = new Map<number, BaseBar>();

  constructor(opts: LiveBucketBuilderOptions) {
    this.bucketStartFor = opts.bucketStartFor;
  }

  /**
   * Pre-populate from a list of historical base bars (e.g. today's
   * 1m bars for a 5m chart, or this week's 1d bars for a 1W chart).
   * Only bars belonging to the MOST RECENT bucket are kept — bars
   * older than that bucket are already covered by the chart's
   * history fetch. The builder's bucket becomes the most recent
   * bucket present in the seed list.
   */
  seed(bars: readonly BaseBar[]): void {
    let maxBucket: number | null = null;
    for (const b of bars) {
      const bucket = this.bucketStartFor(b.ts);
      if (maxBucket === null || bucket > maxBucket) maxBucket = bucket;
    }
    this.entries.clear();
    this.currentBucketStart = maxBucket;
    if (maxBucket === null) return;
    for (const b of bars) {
      if (this.bucketStartFor(b.ts) === maxBucket) {
        this.entries.set(b.ts, b);
      }
    }
  }

  /**
   * Fold a base bar into the active bucket and report what to emit.
   * See `AddTickResult` for the closed/emit semantics around bucket
   * boundaries.
   */
  addTick(bar: BaseBar): AddTickResult {
    const tickBucket = this.bucketStartFor(bar.ts);
    if (this.currentBucketStart === null) {
      this.currentBucketStart = tickBucket;
      this.entries.set(bar.ts, bar);
      const emit = this.currentEmit();
      return emit === null ? {} : { emit };
    }
    if (tickBucket === this.currentBucketStart) {
      this.entries.set(bar.ts, bar);
      const emit = this.currentEmit();
      return emit === null ? {} : { emit };
    }
    if (tickBucket > this.currentBucketStart) {
      const closed = this.currentEmit();
      this.currentBucketStart = tickBucket;
      this.entries.clear();
      this.entries.set(bar.ts, bar);
      const emit = this.currentEmit();
      const out: AddTickResult = {};
      if (closed !== null) out.closed = closed;
      if (emit !== null) out.emit = emit;
      return out;
    }
    // tickBucket < currentBucketStart — old bar; ignore.
    return {};
  }

  /**
   * Snapshot the active bucket as an aggregated bar (without
   * mutating state). Returns null when the bucket is empty (no
   * seed bars and no ticks yet).
   */
  currentEmit(): AggregatedBar | null {
    if (this.currentBucketStart === null || this.entries.size === 0) {
      return null;
    }
    const ordered = Array.from(this.entries.values()).sort(
      (a, b) => a.ts - b.ts,
    );
    const first = ordered[0]!;
    const last = ordered[ordered.length - 1]!;
    let high = first.high;
    let low = first.low;
    let volume = 0;
    for (const m of ordered) {
      if (m.high > high) high = m.high;
      if (m.low < low) low = m.low;
      volume += m.volume;
    }
    return {
      ts: this.currentBucketStart,
      open: first.open,
      high,
      low,
      close: last.close,
      volume,
    };
  }

  /** For tests / debugging. */
  get bucketStart(): number | null {
    return this.currentBucketStart;
  }
}
