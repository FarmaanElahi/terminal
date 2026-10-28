import { describe, expect, it } from "vitest";
import type { Bar, BrokerAdapter, NativeSymbol } from "../types.js";
import { CandleEngine, CandleStream } from "../candle-engine.js";
import { parseTimeframe } from "../timeframe.js";

const SYMBOL: NativeSymbol = {
  symbol: "NSE:RELIANCE",
  ticker: "RELIANCE",
  exchange: "NSE",
  instrumentKey: "NSE_EQ|INE002A01018",
};

function bar(
  time: number,
  open: number,
  high: number,
  low: number,
  close: number,
  volume: number,
): Bar {
  return { time, open, high, low, close, volume };
}

function adapter(historical: readonly Bar[], intraday: readonly Bar[]): BrokerAdapter {
  return {
    fetchHistorical: async () => [...historical],
    fetchIntraday: async () => [...intraday],
  };
}

interface Emission {
  time: number;
  open: number;
  close: number;
  volume: number;
  closed: boolean;
}

function streamFor(
  sourceBars: readonly Bar[],
  timeframe: string,
  now: () => number,
): { stream: CandleStream; emissions: Emission[] } {
  const plan = parseTimeframe(timeframe);
  if (!plan) throw new Error(`bad timeframe ${timeframe}`);
  const emissions: Emission[] = [];
  const stream = new CandleStream({
    symbol: SYMBOL,
    plan,
    sourceBars,
    now,
    emit: (emitted, closed) => {
      emissions.push({
        time: emitted.time,
        open: emitted.open,
        close: emitted.close,
        volume: emitted.volume,
        closed,
      });
    },
    livePollMs: 0,
  });
  return { stream, emissions };
}

describe("CandleEngine.load", () => {
  it("merges historical + intraday and aggregates weekly including today", async () => {
    const engine = new CandleEngine(
      adapter(
        [
          bar(Date.UTC(2026, 9, 26), 100, 105, 99, 103, 10),
          bar(Date.UTC(2026, 9, 27), 103, 108, 102, 107, 20),
        ],
        [bar(Date.UTC(2026, 9, 28), 107, 110, 104, 109, 30)],
      ),
    );

    const loaded = await engine.load(SYMBOL, "1W", { limit: 10 });
    expect(loaded.sourceBars).toHaveLength(3);
    expect(loaded.bars).toEqual([
      bar(Date.UTC(2026, 9, 26), 100, 110, 99, 109, 60),
    ]);
  });

  it("rejects unsupported timeframes", async () => {
    const engine = new CandleEngine(adapter([], []));
    await expect(engine.load(SYMBOL, "nope", {})).rejects.toThrow(
      "Unsupported timeframe",
    );
  });
});

describe("CandleStream intraday", () => {
  it("updates the forming bar and closes it on rollover", () => {
    const open = Date.UTC(2026, 9, 28, 3, 45);
    const fiveMinutes = 5 * 60_000;
    let now = open + 7 * 60_000; // 09:22 IST

    const { stream, emissions } = streamFor(
      [
        bar(open, 100, 102, 99, 101, 100),
        bar(open + fiveMinutes, 101, 103, 100, 102, 50),
      ],
      "5m",
      () => now,
    );

    stream.start();
    expect(emissions.at(-1)).toMatchObject({
      time: open + fiveMinutes,
      closed: false,
      volume: 50,
    });

    stream.applyTick({
      symbol: SYMBOL.symbol,
      time: open + fiveMinutes + 30_000,
      price: 105,
      lastQty: 10,
    });
    expect(emissions.at(-1)).toMatchObject({
      time: open + fiveMinutes,
      close: 105,
      volume: 60,
      closed: false,
    });

    now = open + 10 * 60_000 + 5_000; // 09:25:05 IST
    stream.applyTick({
      symbol: SYMBOL.symbol,
      time: now,
      price: 110,
      lastQty: 5,
    });

    const closed = emissions.filter((item) => item.closed && item.time === open + fiveMinutes);
    expect(closed).toHaveLength(1);
    expect(closed[0]).toMatchObject({ close: 105, volume: 60 });
    expect(emissions.at(-1)).toMatchObject({
      time: open + 2 * fiveMinutes,
      close: 110,
      volume: 5,
      closed: false,
    });

    // A stale tick from the closed bucket must not mutate the closed bar.
    stream.applyTick({
      symbol: SYMBOL.symbol,
      time: open + fiveMinutes + 60_000,
      price: 90,
      lastQty: 99,
    });
    expect(emissions.at(-1)).toMatchObject({
      time: open + 2 * fiveMinutes,
      close: 110,
      volume: 5,
    });
    expect(
      emissions.filter((item) => item.closed && item.time === open + fiveMinutes),
    ).toHaveLength(1);

    stream.stop();
  });

  it("anchors the first tick of a new session to 09:15 IST", () => {
    const previousDay = Date.UTC(2026, 9, 27, 9, 50); // 15:20 IST
    const nextSession = Date.UTC(2026, 9, 28, 3, 45); // 09:15 IST
    const { stream, emissions } = streamFor(
      [bar(previousDay, 100, 101, 99, 100, 10)],
      "10m",
      () => Date.UTC(2026, 9, 28, 3, 50),
    );
    stream.start();
    stream.applyTick({
      symbol: SYMBOL.symbol,
      time: nextSession,
      price: 105,
      lastQty: 5,
    });
    expect(emissions.at(-1)).toMatchObject({
      time: nextSession,
      open: 105,
      close: 105,
      volume: 5,
      closed: false,
    });
    stream.stop();
  });

  it("deduplicates repeated ticks by trade time for volume", () => {
    const open = Date.UTC(2026, 9, 28, 3, 45);
    const { stream, emissions } = streamFor(
      [bar(open, 100, 101, 99, 100, 0)],
      "5m",
      () => open + 60_000,
    );
    stream.start();

    const tick = {
      symbol: SYMBOL.symbol,
      time: open + 30_000,
      price: 101,
      lastQty: 10,
    };
    stream.applyTick(tick);
    stream.applyTick(tick);
    expect(emissions.at(-1)?.volume).toBe(10);
    stream.stop();
  });

  it("replaces OHLCV from a live snapshot and adds later ticks", () => {
    const open = Date.UTC(2026, 9, 28, 3, 45);
    let now = open + 7 * 60_000;
    const { stream, emissions } = streamFor(
      [bar(open, 100, 101, 99, 100, 10)],
      "5m",
      () => now,
    );
    stream.start();

    now = open + 60_000;
    stream.applyLiveBar(bar(open, 100, 106, 99, 105, 50));
    expect(emissions.at(-1)).toMatchObject({
      close: 105,
      volume: 50,
    });

    now = open + 2 * 60_000;
    stream.applyTick({
      symbol: SYMBOL.symbol,
      time: now,
      price: 107,
      lastQty: 5,
    });
    expect(emissions.at(-1)).toMatchObject({
      close: 107,
      volume: 55,
    });
    stream.stop();
  });
});

describe("CandleStream higher timeframes", () => {
  it("updates the current weekly bar from today's daily ticks", () => {
    const monday = Date.UTC(2026, 9, 26);
    const tuesday = Date.UTC(2026, 9, 27);
    const wednesday = Date.UTC(2026, 9, 28);
    let now = Date.UTC(2026, 9, 28, 4, 30);

    const { stream, emissions } = streamFor(
      [
        bar(monday, 100, 105, 99, 103, 10),
        bar(tuesday, 103, 108, 102, 107, 20),
        bar(wednesday, 107, 110, 104, 109, 30),
      ],
      "1W",
      () => now,
    );
    stream.start();
    expect(emissions.at(-1)).toMatchObject({
      time: monday,
      close: 109,
      volume: 60,
      closed: false,
    });

    stream.applyTick({
      symbol: SYMBOL.symbol,
      time: now,
      price: 115,
      lastQty: 5,
    });
    expect(emissions.at(-1)).toMatchObject({
      time: monday,
      close: 115,
      volume: 65,
      closed: false,
    });

    // A new week closes the previous weekly bar exactly once.
    now = Date.UTC(2026, 10, 2, 4, 30); // Monday, next week
    stream.applyTick({
      symbol: SYMBOL.symbol,
      time: now,
      price: 120,
      lastQty: 7,
    });
    const closed = emissions.filter((item) => item.closed && item.time === monday);
    expect(closed).toHaveLength(1);
    expect(closed[0]).toMatchObject({ close: 115, volume: 65 });
    expect(emissions.at(-1)).toMatchObject({
      time: Date.UTC(2026, 10, 2),
      open: 120,
      close: 120,
      closed: false,
    });

    stream.stop();
  });
});
