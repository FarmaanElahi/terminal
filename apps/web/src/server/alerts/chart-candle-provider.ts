/**
 * ChartCandleProvider — Multi-timeframe in-memory OHLCV buffer manager.
 * Caches up to 1,000 bars from ChartDO across arbitrary timeframes and maintains
 * typed OhlcvView (Float64Array) structures with zero-copy subarrays and
 * in-place forming candle patching on live ticks and timeframe rollovers.
 * Zero non-null assertions (!).
 */

import type { OhlcvView } from "@terminal/shared";
import { getBarOpenTime } from "../chart/candle-builder.js";
import type { OHLCV } from "../chart/providers/types.js";

export const MAX_BARS = 1000;

export interface ChartBarsFetcher {
  getBars(
    ticker: string,
    timeframe: string,
    range?: { limit?: number; from?: number; to?: number },
  ): Promise<OHLCV[]>;
}

interface CandleBuffer {
  count: number;
  seeded: boolean;
  readonly open: Float64Array;
  readonly high: Float64Array;
  readonly low: Float64Array;
  readonly close: Float64Array;
  readonly volume: Float64Array;
  readonly timestamp: Float64Array;
}

function createBuffer(bars: readonly OHLCV[] = [], seeded = false): CandleBuffer {
  const buf: CandleBuffer = {
    count: 0,
    seeded,
    open: new Float64Array(MAX_BARS),
    high: new Float64Array(MAX_BARS),
    low: new Float64Array(MAX_BARS),
    close: new Float64Array(MAX_BARS),
    volume: new Float64Array(MAX_BARS),
    timestamp: new Float64Array(MAX_BARS),
  };

  const slice = bars.length > MAX_BARS ? bars.slice(-MAX_BARS) : bars;
  buf.count = slice.length;

  for (let i = 0; i < slice.length; i++) {
    const b = slice[i];
    if (b !== undefined) {
      buf.open[i] = b.open;
      buf.high[i] = b.high;
      buf.low[i] = b.low;
      buf.close[i] = b.close;
      buf.volume[i] = b.volume;
      buf.timestamp[i] = b.time;
    }
  }

  return buf;
}

function toOhlcvView(buf: CandleBuffer): OhlcvView {
  const count = buf.count;
  return {
    length: count,
    open: buf.open.subarray(0, count),
    high: buf.high.subarray(0, count),
    low: buf.low.subarray(0, count),
    close: buf.close.subarray(0, count),
    volume: buf.volume.subarray(0, count),
    timestamp: buf.timestamp.subarray(0, count),
  };
}

export class ChartCandleProvider {
  private readonly buffers = new Map<string, CandleBuffer>();
  private readonly inFlightFetches = new Map<string, Promise<OhlcvView>>();

  constructor(private readonly chartFetcher: ChartBarsFetcher) {}

  private channelKey(symbol: string, timeframe: string): string {
    return `${symbol.toUpperCase()}:${timeframe}`;
  }

  /**
   * Fetches historical bars from ChartDO if not cached, converts to typed OhlcvView,
   * and caches the buffer up to 1,000 bars. Concurrent calls for the same channel are coalesced.
   */
  async getBars(symbol: string, timeframe: string): Promise<OhlcvView> {
    const key = this.channelKey(symbol, timeframe);
    const existing = this.buffers.get(key);
    if (existing && existing.seeded && existing.count > 0) {
      return toOhlcvView(existing);
    }

    const inFlight = this.inFlightFetches.get(key);
    if (inFlight) {
      return inFlight;
    }

    const promise = (async () => {
      try {
        const bars = await this.chartFetcher.getBars(symbol, timeframe, { limit: MAX_BARS });
        const buf = createBuffer(bars, true);
        if (existing && !existing.seeded && existing.count > 0) {
          const lastIdx = existing.count - 1;
          const tickPrice = existing.close[lastIdx];
          const tickTime = existing.timestamp[lastIdx];
          if (tickPrice !== undefined && tickTime !== undefined && buf.count > 0) {
            const bufLastIdx = buf.count - 1;
            const bufLastTime = buf.timestamp[bufLastIdx];
            if (bufLastTime !== undefined && tickTime >= bufLastTime) {
              buf.close[bufLastIdx] = tickPrice;
            }
          }
        }
        this.buffers.set(key, buf);
        return toOhlcvView(buf);
      } finally {
        this.inFlightFetches.delete(key);
      }
    })();

    this.inFlightFetches.set(key, promise);
    return promise;
  }

  /**
   * Synchronously retrieves a cached view for the channel, if present.
   */
  getView(symbol: string, timeframe: string): OhlcvView | undefined {
    const key = this.channelKey(symbol, timeframe);
    const buf = this.buffers.get(key);
    return buf ? toOhlcvView(buf) : undefined;
  }

  /**
   * Seeds or replaces the buffer for a channel directly.
   */
  setBars(symbol: string, timeframe: string, bars: readonly OHLCV[]): OhlcvView {
    const key = this.channelKey(symbol, timeframe);
    const buf = createBuffer(bars, true);
    this.buffers.set(key, buf);
    return toOhlcvView(buf);
  }

  /**
   * Real-time in-place patching:
   * - If bar matches the timestamp of the last bar in buffer, updates in-place:
   *   close[N-1] = bar.close; high[N-1] = bar.high; low[N-1] = bar.low; volume[N-1] = bar.volume;
   * - If bar is newer than last bar, appends the new bar.
   *   When buffer reaches 1,000, shifts left by 1 and places new bar at index 999.
   */
  applyBar(symbol: string, timeframe: string, bar: OHLCV): OhlcvView {
    const key = this.channelKey(symbol, timeframe);
    let buf = this.buffers.get(key);
    if (!buf) {
      buf = createBuffer([bar]);
      this.buffers.set(key, buf);
      return toOhlcvView(buf);
    }

    const n = buf.count;
    if (n === 0) {
      buf.open[0] = bar.open;
      buf.high[0] = bar.high;
      buf.low[0] = bar.low;
      buf.close[0] = bar.close;
      buf.volume[0] = bar.volume;
      buf.timestamp[0] = bar.time;
      buf.count = 1;
      return toOhlcvView(buf);
    }

    const lastTime = buf.timestamp[n - 1];
    if (bar.time === lastTime) {
      buf.close[n - 1] = bar.close;
      buf.high[n - 1] = bar.high;
      buf.low[n - 1] = bar.low;
      buf.volume[n - 1] = bar.volume;
      return toOhlcvView(buf);
    }

    if (lastTime !== undefined && bar.time > lastTime) {
      if (n >= MAX_BARS) {
        buf.open.copyWithin(0, 1, MAX_BARS);
        buf.high.copyWithin(0, 1, MAX_BARS);
        buf.low.copyWithin(0, 1, MAX_BARS);
        buf.close.copyWithin(0, 1, MAX_BARS);
        buf.volume.copyWithin(0, 1, MAX_BARS);
        buf.timestamp.copyWithin(0, 1, MAX_BARS);

        const targetIdx = MAX_BARS - 1;
        buf.open[targetIdx] = bar.open;
        buf.high[targetIdx] = bar.high;
        buf.low[targetIdx] = bar.low;
        buf.close[targetIdx] = bar.close;
        buf.volume[targetIdx] = bar.volume;
        buf.timestamp[targetIdx] = bar.time;
        buf.count = MAX_BARS;
      } else {
        buf.open[n] = bar.open;
        buf.high[n] = bar.high;
        buf.low[n] = bar.low;
        buf.close[n] = bar.close;
        buf.volume[n] = bar.volume;
        buf.timestamp[n] = bar.time;
        buf.count = n + 1;
      }
      return toOhlcvView(buf);
    }

    return toOhlcvView(buf);
  }

  /**
   * Real-time tick patching:
   * Determines canonical bar timestamp for timeframe and updates the forming candle in-place.
   * If the tick crosses into a new bar window, rolls over by appending a new bar.
   */
  applyTick(
    symbol: string,
    timeframe: string,
    price: number,
    time: number,
    volume?: number,
  ): OhlcvView {
    const barTime = getBarOpenTime(time, timeframe);
    const key = this.channelKey(symbol, timeframe);
    let buf = this.buffers.get(key);

    if (!buf) {
      buf = createBuffer(
        [
          {
            time: barTime,
            open: price,
            high: price,
            low: price,
            close: price,
            volume: volume ?? 0,
          },
        ],
        false,
      );
      this.buffers.set(key, buf);
      return toOhlcvView(buf);
    }

    const n = buf.count;
    if (n === 0) {
      buf.open[0] = price;
      buf.high[0] = price;
      buf.low[0] = price;
      buf.close[0] = price;
      buf.volume[0] = volume ?? 0;
      buf.timestamp[0] = barTime;
      buf.count = 1;
      return toOhlcvView(buf);
    }

    const lastTime = buf.timestamp[n - 1];
    if (barTime === lastTime) {
      buf.close[n - 1] = price;
      const curHigh = buf.high[n - 1];
      const curLow = buf.low[n - 1];
      if (curHigh !== undefined && price > curHigh) buf.high[n - 1] = price;
      if (curLow !== undefined && price < curLow) buf.low[n - 1] = price;
      if (volume !== undefined) {
        const curVol = buf.volume[n - 1];
        buf.volume[n - 1] = (curVol ?? 0) + volume;
      }
      return toOhlcvView(buf);
    }

    if (lastTime !== undefined && barTime > lastTime) {
      const newBar: OHLCV = {
        time: barTime,
        open: price,
        high: price,
        low: price,
        close: price,
        volume: volume ?? 0,
      };
      return this.applyBar(symbol, timeframe, newBar);
    }

    return toOhlcvView(buf);
  }

  has(symbol: string, timeframe: string): boolean {
    return this.buffers.has(this.channelKey(symbol, timeframe));
  }

  delete(symbol: string, timeframe: string): void {
    this.buffers.delete(this.channelKey(symbol, timeframe));
  }

  clear(symbol?: string): void {
    if (!symbol) {
      this.buffers.clear();
      this.inFlightFetches.clear();
      return;
    }
    const upper = symbol.toUpperCase();
    for (const key of this.buffers.keys()) {
      if (key.startsWith(`${upper}:`)) {
        this.buffers.delete(key);
      }
    }
    for (const key of this.inFlightFetches.keys()) {
      if (key.startsWith(`${upper}:`)) {
        this.inFlightFetches.delete(key);
      }
    }
  }
}
