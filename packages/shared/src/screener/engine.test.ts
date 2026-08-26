import { describe, expect, test } from "vitest";

import { OhlcvStore, type Candle } from "../ohlcv/index.js";
import { runScan, type ScanRequest } from "./engine.js";

function fillCandles(
  closes: readonly number[],
  startTs = 1_700_000_000,
): Candle[] {
  return closes.map((c, i) => ({
    t: startTs + i * 86_400,
    o: c,
    h: c + 1,
    l: c - 1,
    c,
    v: 1000,
  }));
}

describe("screener engine", () => {
  test("C > 110 filter picks bars closing above 110", () => {
    const store = new OhlcvStore(1000);
    store.loadHistory("NSE:A", "1D", fillCandles([100, 105, 110, 115]));
    store.loadHistory("NSE:B", "1D", fillCandles([100, 101, 102, 103]));
    store.loadHistory("NSE:C", "1D", fillCandles([200, 199, 198, 197]));

    const scan: ScanRequest = {
      conditions: [{ formula: "C > 110" }],
      columns: [{ id: "close", type: "value", formula: "C" }],
    };
    const result = runScan(scan, ["NSE:A", "NSE:B", "NSE:C"], (s, tf) =>
      store.getView(s, tf),
    );
    expect(result.tickers).toEqual(["NSE:A", "NSE:C"]);
    expect(result.values).toEqual([[115], [197]]);
  });

  test("C/MINC20 > 1.2 finds the stock closest to its 20-bar low multiplier", () => {
    const store = new OhlcvStore(1000);
    // A: low-then-surge — last close is 1.5× the 20-bar min
    const aCloses = [
      100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100,
      100, 100, 100, 100, 100, 150,
    ];
    // B: flat — last close is exactly 1.0× the min
    const bCloses = new Array(20).fill(100);
    store.loadHistory("NSE:A", "1D", fillCandles(aCloses));
    store.loadHistory("NSE:B", "1D", fillCandles(bCloses));

    const scan: ScanRequest = {
      conditions: [{ formula: "C / MINC20 > 1.2" }],
      columns: [
        { id: "close", type: "value", formula: "C" },
        { id: "ratio", type: "value", formula: "C / MINC20" },
      ],
    };
    const result = runScan(scan, ["NSE:A", "NSE:B"], (s, tf) =>
      store.getView(s, tf),
    );
    expect(result.tickers).toEqual(["NSE:A"]);
    expect(result.values[0]![0]).toBe(150);
    expect(result.values[0]![1]).toBeCloseTo(1.5, 10);
  });

  test("lookback is honoured — conditions still pass with only a tail slice", () => {
    // Small ring buffer so we exercise the ring-buffer path.
    const store = new OhlcvStore(30);
    // Only need last 20 closes for MINC20 — lookback should ensure we don't crash.
    const closes = [...Array(30).keys()].map((i) => 100 + i); // 100..129 increasing
    store.loadHistory("NSE:X", "1D", fillCandles(closes));

    const scan: ScanRequest = {
      conditions: [{ formula: "C > MINC20" }],
      columns: [{ id: "c", type: "value", formula: "C" }],
    };
    const result = runScan(scan, ["NSE:X"], (s, tf) => store.getView(s, tf));
    expect(result.tickers).toEqual(["NSE:X"]);
    expect(result.values[0]![0]).toBe(129);
  });

  test("OR logic passes any-match", () => {
    const store = new OhlcvStore(100);
    store.loadHistory("NSE:A", "1D", fillCandles([100, 110])); // C>100 but <120
    store.loadHistory("NSE:B", "1D", fillCandles([50, 55])); // neither
    store.loadHistory("NSE:C", "1D", fillCandles([50, 130])); // C>120 only

    const scan: ScanRequest = {
      conditions: [{ formula: "C > 105" }, { formula: "C > 120" }],
      conditionalLogic: "or",
      columns: [{ id: "c", type: "value", formula: "C" }],
    };
    const r = runScan(scan, ["NSE:A", "NSE:B", "NSE:C"], (s, tf) =>
      store.getView(s, tf),
    );
    expect(r.tickers).toEqual(["NSE:A", "NSE:C"]);
  });

  test("invalid formula produces null column and fails the condition gracefully", () => {
    const store = new OhlcvStore(100);
    store.loadHistory("NSE:A", "1D", fillCandles([100, 110]));
    const scan: ScanRequest = {
      conditions: [{ formula: "NOT_A_REAL_THING" }],
      columns: [{ id: "x", type: "value", formula: "ALSO_NOT_REAL" }],
    };
    const r = runScan(scan, ["NSE:A"], (s, tf) => store.getView(s, tf));
    // Condition fails → no tickers match.
    expect(r.tickers).toEqual([]);
  });

  test("IPO stocks with fewer bars than indicator warmup still evaluate and filter correctly", () => {
    const store = new OhlcvStore(1000);
    // RAMBHAJO-like IPO stock with 41 bars (EMA20 warmup lookback is 61, RSI14 is 42, fallback 500)
    const rambhajoCloses = new Array(41).fill(200);
    rambhajoCloses[40] = 255.69;
    store.loadHistory("NSE:RAMBHAJO", "1D", fillCandles(rambhajoCloses));

    // Stock with only 1 day of trading (day 1 of IPO)
    store.loadHistory("NSE:NEWIPO", "1D", fillCandles([300]));

    // 1) Constant filter (1 == 1) should match all stocks including IPOs
    const constScan: ScanRequest = {
      conditions: [{ formula: "1 == 1" }],
      columns: [{ id: "c", type: "value", formula: "C" }],
    };
    const r1 = runScan(constScan, ["NSE:RAMBHAJO", "NSE:NEWIPO"], (s, tf) =>
      store.getView(s, tf),
    );
    expect(r1.tickers).toEqual(["NSE:RAMBHAJO", "NSE:NEWIPO"]);
    expect(r1.values[0]![0]).toBeCloseTo(255.69);
    expect(r1.values[1]![0]).toBe(300);

    // 2) EMA(C, 20) on 41-bar IPO stock (lookback is 61, but stock only has 41 bars)
    const emaScan: ScanRequest = {
      conditions: [{ formula: "EMA(C, 20) > 200" }],
      columns: [{ id: "ema", type: "value", formula: "EMA(C, 20)" }],
    };
    const r2 = runScan(emaScan, ["NSE:RAMBHAJO"], (s, tf) => store.getView(s, tf));
    expect(r2.tickers).toEqual(["NSE:RAMBHAJO"]);
    expect(r2.values[0]![0]).toBeGreaterThan(200);

    // 3) SMA(C, 20) on 41-bar IPO stock (41 bars >= 20)
    const smaScan: ScanRequest = {
      conditions: [{ formula: "C > SMAC20" }],
      columns: [{ id: "c", type: "value", formula: "C" }],
    };
    const r3 = runScan(smaScan, ["NSE:RAMBHAJO"], (s, tf) => store.getView(s, tf));
    expect(r3.tickers).toEqual(["NSE:RAMBHAJO"]);
  });
});

describe("OhlcvStore", () => {
  test("loadHistory de-duplicates and sorts", () => {
    const store = new OhlcvStore(100);
    store.loadHistory("X", "1D", [
      { t: 3, o: 3, h: 3, l: 3, c: 3, v: 1 },
      { t: 1, o: 1, h: 1, l: 1, c: 1, v: 1 },
      { t: 2, o: 2, h: 2, l: 2, c: 2, v: 1 },
      { t: 2, o: 99, h: 99, l: 99, c: 99, v: 99 }, // later → wins
    ]);
    const v = store.getView("X", "1D")!;
    expect(v.length).toBe(3);
    expect(Array.from(v.close)).toEqual([1, 99, 3]);
  });

  test("addRealtime appends and in-place-updates", () => {
    const store = new OhlcvStore(100);
    store.addRealtime("X", "1m", { t: 1000, o: 1, h: 2, l: 1, c: 2, v: 10 });
    store.addRealtime("X", "1m", { t: 1000, o: 1, h: 3, l: 1, c: 3, v: 20 }); // update
    store.addRealtime("X", "1m", { t: 1060, o: 3, h: 4, l: 3, c: 4, v: 30 }); // append
    const v = store.getView("X", "1m")!;
    expect(v.length).toBe(2);
    expect(Array.from(v.close)).toEqual([3, 4]);
    expect(Array.from(v.volume)).toEqual([20, 30]);
  });

  test("ring buffer drops oldest on overflow", () => {
    const store = new OhlcvStore(3);
    for (let i = 0; i < 5; i++) {
      store.addRealtime("X", "1m", {
        t: i * 60,
        o: i,
        h: i,
        l: i,
        c: i,
        v: i,
      });
    }
    const v = store.getView("X", "1m")!;
    expect(v.length).toBe(3);
    expect(Array.from(v.close)).toEqual([2, 3, 4]);
  });

  test("getTailView returns the last N rows only", () => {
    const store = new OhlcvStore(100);
    store.loadHistory(
      "X",
      "1D",
      fillCandles([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]),
    );
    const v = store.getTailView("X", "1D", 3)!;
    expect(v.length).toBe(3);
    expect(Array.from(v.close)).toEqual([8, 9, 10]);
  });
});
