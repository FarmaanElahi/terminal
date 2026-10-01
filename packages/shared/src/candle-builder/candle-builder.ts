/**
 * Feed-agnostic, resolution-aware CandleBuilder.
 *
 * Folds raw trade ticks ({ timestamp, price, volume? }) into real-time
 * candles. Supports:
 *   - Arbitrary dynamic minute resolutions (1, 3, 5, 7, 13, 15, 30, 45, 60, 120, 240, etc.).
 *   - Arbitrary dynamic higher timeframes (1D, 2D, 1W, 2W, 1M, 3M, 6M, 12M).
 *   - Session-anchored bucket alignment (09:15 IST market open for India NSE/BSE).
 *   - Strict 12:00:00 AM UTC (00:00:00 UTC) timestamps for Daily, Weekly, and Monthly/Macro bars.
 *   - Exact starting UTC timestamps for intraday minute bars.
 *   - In-place candle mutation and bucket rollover (onBarClose + onBarUpdate).
 *   - Single-candle in-memory storage (zero historical retention).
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

/** [timestamp_ms, open, high, low, close, volume] */
export type CandleTuple = [number, number, number, number, number, number];

export function candleToTuple(candle: BuiltCandle): CandleTuple {
  return [candle.time, candle.open, candle.high, candle.low, candle.close, candle.volume];
}

export function tupleToCandle(tuple: CandleTuple): BuiltCandle {
  return {
    time: tuple[0],
    open: tuple[1],
    high: tuple[2],
    low: tuple[3],
    close: tuple[4],
    volume: tuple[5],
  };
}

export type TimeUnit = "minute" | "day" | "week" | "month";

export interface ParsedTimeframe {
  readonly raw: string;
  readonly multiplier: number;
  readonly unit: TimeUnit;
  readonly stepMinutes?: number;
}

/**
 * Parses any arbitrary timeframe string without hardcoded tables:
 * Examples: "1", "1m", "7m", "15m", "45m", "1h", "2h", "1D", "2D", "1W", "1M", "3M", "6M", "12M", "1Y".
 */
export function parseTimeframe(resolution: string): ParsedTimeframe {
  const raw = String(resolution).trim();
  const upper = raw.toUpperCase();

  // Match optional number followed by unit letter: ^(\d+)?([MHDWY])?$
  const match = upper.match(/^(\d+)?([A-Z])?$/);
  if (!match) {
    return { raw, multiplier: 1, unit: "minute", stepMinutes: 1 };
  }

  const numPart = match[1];
  const unitPart = match[2];
  const n = numPart ? parseInt(numPart, 10) : 1;
  const multiplier = Number.isFinite(n) && n > 0 ? n : 1;

  if (unitPart === "D") {
    return { raw, multiplier, unit: "day" };
  }
  if (unitPart === "W") {
    return { raw, multiplier, unit: "week" };
  }
  if (unitPart === "Y") {
    return { raw, multiplier: multiplier * 12, unit: "month" };
  }
  if (unitPart === "M") {
    // If just "M" or "1M", "3M", "12M" -> month unit
    // Note: if user passes "1m" (lowercase m), it might be minute or month.
    // By convention in trading:
    // "m" / minutes without unit or with lowercase 'm' (or <= 240) = minute,
    // "M" uppercase with no digits or "1M", "3M", "12M" = month.
    if (raw.endsWith("m") && !raw.endsWith("M") && multiplier <= 360) {
      return { raw, multiplier, unit: "minute", stepMinutes: multiplier };
    }
    return { raw, multiplier, unit: "month" };
  }
  if (unitPart === "H") {
    return { raw, multiplier, unit: "minute", stepMinutes: multiplier * 60 };
  }

  // Default: minute unit (e.g. "1", "5", "15m")
  return { raw, multiplier, unit: "minute", stepMinutes: multiplier };
}

// ─── India NSE/BSE Market Session Constants ──────────────────────────────────
// Note: India equity regular session begins at 09:15 AM IST (555 minutes from midnight).
// India Standard Time (IST) is UTC+5:30 (+330 minutes).
export const INDIA_SESSION_OPEN_MINUTE = 555; // 09:15 AM IST
export const INDIA_TIMEZONE_OFFSET_MINUTES = 330; // +5:30

export interface CandleBuilderOptions {
  /** Resolution string (e.g. "1", "5", "15", "60", "1h", "1D", "1W", "1M", "12M"). */
  resolution: string;
  /**
   * Session start offset from midnight in minutes (default: 555 for 09:15 IST, India NSE/BSE).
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
  readonly parsed: ParsedTimeframe;
  readonly sessionOpenMinute: number;
  readonly timezoneOffsetMinutes: number;

  private activeCandle: BuiltCandle | null = null;
  private onBarUpdate?: (bar: BuiltCandle) => void;
  private onBarClose?: (closedBar: BuiltCandle) => void;
  private isDisposed = false;

  constructor(opts: CandleBuilderOptions) {
    this.parsed = parseTimeframe(opts.resolution);
    this.sessionOpenMinute = opts.sessionOpenMinute ?? INDIA_SESSION_OPEN_MINUTE;
    this.timezoneOffsetMinutes = opts.timezoneOffsetMinutes ?? INDIA_TIMEZONE_OFFSET_MINUTES;
    this.onBarUpdate = opts.onBarUpdate;
    this.onBarClose = opts.onBarClose;
  }

  get resolution(): string {
    return this.parsed.raw;
  }

  /**
   * Pre-seed the builder with the latest historical candle.
   */
  seed(candles: readonly BuiltCandle[]): void {
    if (this.isDisposed || candles.length === 0) return;
    const last = candles[candles.length - 1];
    if (last && Number.isFinite(last.time)) {
      this.activeCandle = { ...last };
    }
  }

  /**
   * Pre-seed directly from a CandleTuple.
   */
  seedTuple(tuple: CandleTuple): void {
    if (this.isDisposed) return;
    const baseline = tupleToCandle(tuple);
    if (this.activeCandle === null || this.activeCandle.time < baseline.time) {
      this.activeCandle = baseline;
    } else if (this.activeCandle.time === baseline.time) {
      this.activeCandle.open = baseline.open;
      this.activeCandle.high = Math.max(baseline.high, this.activeCandle.high);
      this.activeCandle.low = Math.min(baseline.low, this.activeCandle.low);
      this.activeCandle.volume = baseline.volume + this.activeCandle.volume;
    }
  }

  /** Get the current forming in-progress candle, if any. */
  getActiveCandle(): BuiltCandle | null {
    return this.activeCandle ? { ...this.activeCandle } : null;
  }

  getActiveTuple(): CandleTuple | null {
    return this.activeCandle ? candleToTuple(this.activeCandle) : null;
  }

  /**
   * Ingest a single raw trade tick:
   * Updates forming candle or detects bucket boundary rollover.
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
      // Out-of-order tick older than active bucket: ignore
      return {};
    }

    const updated = { ...this.activeCandle };
    if (this.onBarUpdate) {
      this.onBarUpdate(updated);
    }

    return { update: updated, closed: closedBar };
  }

  /**
   * Calculate bucket start timestamp in UTC epoch milliseconds:
   * - Daily, Weekly, and Monthly/Macro bars strictly start at 12:00:00 AM UTC (00:00:00 UTC).
   * - Intraday minute bars start at their exact starting time in UTC.
   */
  getBucketStart(timestampMs: number): number {
    if (this.parsed.unit === "day") {
      const localDate = new Date(timestampMs + this.timezoneOffsetMinutes * 60_000);
      const dayFloorUtc = Date.UTC(
        localDate.getUTCFullYear(),
        localDate.getUTCMonth(),
        localDate.getUTCDate(),
        0,
        0,
        0,
      );
      if (this.parsed.multiplier === 1) return dayFloorUtc;
      const epochDays = Math.floor(dayFloorUtc / 86_400_000);
      return Math.floor(epochDays / this.parsed.multiplier) * this.parsed.multiplier * 86_400_000;
    }

    if (this.parsed.unit === "week") {
      const localDate = new Date(timestampMs + this.timezoneOffsetMinutes * 60_000);
      const day = localDate.getUTCDay();
      const diffDays = localDate.getUTCDate() - day + (day === 0 ? -6 : 1);
      const mondayUtc = Date.UTC(
        localDate.getUTCFullYear(),
        localDate.getUTCMonth(),
        diffDays,
        0,
        0,
        0,
      );
      if (this.parsed.multiplier === 1) return mondayUtc;
      const epochWeeks = Math.floor(mondayUtc / (7 * 86_400_000));
      return Math.floor(epochWeeks / this.parsed.multiplier) * this.parsed.multiplier * (7 * 86_400_000);
    }

    if (this.parsed.unit === "month") {
      const localDate = new Date(timestampMs + this.timezoneOffsetMinutes * 60_000);
      const month = localDate.getUTCMonth();
      const stepMonths = this.parsed.multiplier;
      const bucketMonth = Math.floor(month / stepMonths) * stepMonths;
      return Date.UTC(localDate.getUTCFullYear(), bucketMonth, 1, 0, 0, 0);
    }

    // Intraday minute resolutions
    const stepMinutes = this.parsed.stepMinutes ?? 1;
    const tzOffsetMs = this.timezoneOffsetMinutes * 60_000;
    const localMs = timestampMs + tzOffsetMs;

    const totalMinutesInDay = Math.floor((localMs % 86_400_000) / 60_000);
    const dayStartLocalMs = localMs - (localMs % 86_400_000);

    const deltaFromSessionOpen = totalMinutesInDay - this.sessionOpenMinute;

    let bucketMinuteInDay: number;
    if (deltaFromSessionOpen >= 0) {
      // Regular trading session (>= 09:15 IST)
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
