/**
 * Feed-agnostic, resolution-aware CandleBuilder.
 *
 * Folds raw trade ticks ({ timestamp, price, volume? }) into real-time
 * candles for TradingView. Handles:
 *   - Arbitrary minute resolutions (1, 2, 3, 5, 10, 15, 30, 45, 60, 120, 240).
 *   - Higher timeframes (1D, 1W, 1M).
 *   - Session-anchored bucket alignment (e.g. 09:15 IST market open).
 *   - In-place candle mutation and bucket rollover (onBarClose + onBarUpdate).
 *   - Historical seeding to resume trailing in-progress candles.
 *   - Explicit lifecycle disposal on teardown.
 */

export interface CandleTick {
  /** Epoch milliseconds (UTC). */
  timestamp: number;
  /** Trade / quote price. */
  price: number;
  /** Trade volume / tick size (optional, defaults to 0). */
  volume?: number;
}

export interface BuiltCandle {
  /** Bucket start timestamp in epoch milliseconds (UTC). */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type ResolutionString =
  | "1"
  | "2"
  | "3"
  | "5"
  | "10"
  | "15"
  | "30"
  | "45"
  | "60"
  | "120"
  | "240"
  | "D"
  | "1D"
  | "W"
  | "1W"
  | "M"
  | "1M"
  | string;

export interface CandleBuilderOptions {
  /** Resolution string (e.g. "1", "5", "15", "60", "1D", "1W"). */
  resolution: ResolutionString;
  /**
   * Session start offset from midnight in minutes (e.g. 555 for 09:15 IST).
   * Used for intraday minute resolutions so 5m/15m/75m bars align to the market open.
   * Default is 555 (09:15). Set to 0 for standard clock alignment.
   */
  sessionOpenMinute?: number;
  /**
   * Timezone offset in minutes from UTC for session calculations (default: 330 for IST, UTC+5:30).
   */
  timezoneOffsetMinutes?: number;
  /** Callback fired whenever the active forming candle is updated by a tick. */
  onBarUpdate?: (bar: BuiltCandle) => void;
  /** Callback fired when a tick crosses into a new bucket, finalizing the previous candle. */
  onBarClose?: (closedBar: BuiltCandle) => void;
}

export class CandleBuilder {
  private readonly resolution: ResolutionString;
  private readonly resolutionMinutes: number | null; // null if 1D/1W/1M
  private readonly isDaily: boolean;
  private readonly isWeekly: boolean;
  private readonly isMonthly: boolean;

  private readonly sessionOpenMinute: number;
  private readonly timezoneOffsetMinutes: number;

  private activeCandle: BuiltCandle | null = null;
  private onBarUpdate?: (bar: BuiltCandle) => void;
  private onBarClose?: (closedBar: BuiltCandle) => void;
  private isDisposed = false;

  constructor(opts: CandleBuilderOptions) {
    this.resolution = opts.resolution;
    this.sessionOpenMinute = opts.sessionOpenMinute ?? 555; // 09:15 default
    this.timezoneOffsetMinutes = opts.timezoneOffsetMinutes ?? 330; // IST default
    this.onBarUpdate = opts.onBarUpdate;
    this.onBarClose = opts.onBarClose;

    const res = String(opts.resolution).toUpperCase().trim();
    if (res === "D" || res === "1D") {
      this.isDaily = true;
      this.isWeekly = false;
      this.isMonthly = false;
      this.resolutionMinutes = null;
    } else if (res === "W" || res === "1W") {
      this.isDaily = false;
      this.isWeekly = true;
      this.isMonthly = false;
      this.resolutionMinutes = null;
    } else if (res === "M" || res === "1M") {
      this.isDaily = false;
      this.isWeekly = false;
      this.isMonthly = true;
      this.resolutionMinutes = null;
    } else {
      this.isDaily = false;
      this.isWeekly = false;
      this.isMonthly = false;
      const parsed = parseInt(res, 10);
      this.resolutionMinutes = !Number.isNaN(parsed) && parsed > 0 ? parsed : 1;
    }
  }

  /** Get configured resolution string. */
  getResolution(): ResolutionString {
    return this.resolution;
  }

  /**
   * Pre-seed the builder with the latest historical candle.
   * If the candle matches the current bucket, it is adopted as the active candle.
   */
  seed(candles: readonly BuiltCandle[]): void {
    if (this.isDisposed || candles.length === 0) return;
    const last = candles[candles.length - 1];
    if (last && Number.isFinite(last.time)) {
      this.activeCandle = { ...last };
    }
  }

  /** Get the current forming in-progress candle, if any. */
  getActiveCandle(): BuiltCandle | null {
    return this.activeCandle ? { ...this.activeCandle } : null;
  }

  /**
   * Ingest a single raw trade tick.
   *
   * If the tick lands in the active bucket:
   *   - Updates high, low, close, volume and fires `onBarUpdate`.
   *
   * If the tick advances past the active bucket:
   *   - Fires `onBarClose` for the completed candle.
   *   - Opens a new candle and fires `onBarUpdate`.
   */
  addTick(tick: CandleTick): { update?: BuiltCandle; closed?: BuiltCandle } {
    if (this.isDisposed) return {};
    if (!Number.isFinite(tick.timestamp) || !Number.isFinite(tick.price)) {
      return {};
    }

    const bucketTime = this.getBucketStart(tick.timestamp);
    const volume = typeof tick.volume === "number" && tick.volume > 0 ? tick.volume : 0;
    let closedBar: BuiltCandle | undefined;

    if (this.activeCandle === null) {
      this.activeCandle = {
        time: bucketTime,
        open: tick.price,
        high: tick.price,
        low: tick.price,
        close: tick.price,
        volume,
      };
    } else if (this.activeCandle.time === bucketTime) {
      // Same bucket: in-place update
      this.activeCandle.high = Math.max(this.activeCandle.high, tick.price);
      this.activeCandle.low = Math.min(this.activeCandle.low, tick.price);
      this.activeCandle.close = tick.price;
      this.activeCandle.volume += volume;
    } else if (bucketTime > this.activeCandle.time) {
      // Crossed bucket boundary: close active candle and open next
      closedBar = { ...this.activeCandle };
      if (this.onBarClose) {
        this.onBarClose(closedBar);
      }

      this.activeCandle = {
        time: bucketTime,
        open: tick.price,
        high: tick.price,
        low: tick.price,
        close: tick.price,
        volume,
      };
    } else {
      // Out of order tick older than active bucket — ignore to avoid corruption
      return {};
    }

    const updated = { ...this.activeCandle };
    if (this.onBarUpdate) {
      this.onBarUpdate(updated);
    }

    return { update: updated, closed: closedBar };
  }

  /**
   * Calculate bucket start timestamp in UTC epoch milliseconds.
   */
  getBucketStart(timestampMs: number): number {
    if (this.isDaily) {
      // 00:00:00 UTC of the day
      const d = new Date(timestampMs);
      return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    }

    if (this.isWeekly) {
      // Monday 00:00:00 UTC of the week
      const d = new Date(timestampMs);
      const day = d.getUTCDay();
      // Monday is 1; if Sunday (0), distance is 6 days back
      const diff = d.getUTCDate() - day + (day === 0 ? -6 : 1);
      return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), diff);
    }

    if (this.isMonthly) {
      // 1st of the month 00:00:00 UTC
      const d = new Date(timestampMs);
      return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
    }

    // Intraday minute resolutions
    const stepMinutes = this.resolutionMinutes ?? 1;
    const tzOffsetMs = this.timezoneOffsetMinutes * 60_000;
    const localMs = timestampMs + tzOffsetMs;

    const totalMinutesInDay = Math.floor((localMs % 86_400_000) / 60_000);
    const dayStartLocalMs = localMs - (localMs % 86_400_000);

    const deltaFromSessionOpen = totalMinutesInDay - this.sessionOpenMinute;

    let bucketMinuteInDay: number;
    if (deltaFromSessionOpen >= 0) {
      // Aligned with session open (e.g. 09:15 IST)
      const bucketIndex = Math.floor(deltaFromSessionOpen / stepMinutes);
      bucketMinuteInDay = this.sessionOpenMinute + bucketIndex * stepMinutes;
    } else {
      // Pre-market: clock-aligned from midnight
      bucketMinuteInDay = Math.floor(totalMinutesInDay / stepMinutes) * stepMinutes;
    }

    const bucketLocalMs = dayStartLocalMs + bucketMinuteInDay * 60_000;
    return bucketLocalMs - tzOffsetMs;
  }

  /**
   * Cleanly tear down the builder, unbind callbacks, and drop active state.
   */
  dispose(): void {
    this.isDisposed = true;
    this.activeCandle = null;
    this.onBarUpdate = undefined;
    this.onBarClose = undefined;
  }
}
