import { describe, expect, it } from "vitest";
import { encodeBars } from "../candle-packer.js";
import { compileExecutionPlan } from "../cse-compiler.js";
import { MatrixStore } from "../matrix-store.js";
import { ScanEvaluator } from "../scan-evaluator.js";
import type { CompactBarInput } from "../types.js";

describe("scan-evaluator", () => {
  it("evaluates condition and column formulas against MatrixStore", () => {
    const matrix = new MatrixStore();
    const evaluator = new ScanEvaluator();

    // Stock A: Bullish trend (close rising from 100 to 200)
    const candlesA: CompactBarInput[] = [];
    for (let i = 0; i < 50; i++) {
      candlesA.push({
        t: 1700000000 + i * 86400,
        o: 100 + i * 2,
        h: 102 + i * 2,
        l: 99 + i * 2,
        c: 101 + i * 2,
        v: 1000,
      });
    }
    matrix.setStockBuffer("BULL", encodeBars(candlesA));

    // Stock B: Bearish trend (close falling from 200 to 100)
    const candlesB: CompactBarInput[] = [];
    for (let i = 0; i < 50; i++) {
      candlesB.push({
        t: 1700000000 + i * 86400,
        o: 200 - i * 2,
        h: 202 - i * 2,
        l: 198 - i * 2,
        c: 199 - i * 2,
        v: 1000,
      });
    }
    matrix.setStockBuffer("BEAR", encodeBars(candlesB));

    // Query: close > EMA(close, 10)
    const plan = compileExecutionPlan(
      [{ formula: "close > EMA(close, 10)" }],
      [{ id: "last_close", formula: "close" }],
      "and",
    );

    const matches = evaluator.evaluatePlan(plan, matrix, "and");

    // Only BULL should pass close > EMA(close, 10)
    expect(matches.length).toBe(1);
    expect(matches[0]?.symbol).toBe("BULL");
    expect(matches[0]?.values[0]).toBeCloseTo(101 + 49 * 2);

    // Filter to targetSymbols excluding BULL
    const bearOnly = evaluator.evaluatePlan(plan, matrix, "and", ["BEAR"]);
    expect(bearOnly.length).toBe(0);

    const bullOnly = evaluator.evaluatePlan(plan, matrix, "and", ["BULL", "NON_EXISTENT"]);
    expect(bullOnly.length).toBe(1);
    expect(bullOnly[0]?.symbol).toBe("BULL");

    // Decoupled test: filterSymbols alone returns ["BULL"]
    const filteredSymbols = evaluator.filterSymbols(plan, matrix, "and");
    expect(filteredSymbols).toEqual(["BULL"]);

    // Decoupled test: computeColumns alone evaluates values for given symbols without checking conditions
    const computedRows = evaluator.computeColumns(plan, matrix, ["BULL", "BEAR"]);
    expect(computedRows.length).toBe(2);
    expect(computedRows[0]?.symbol).toBe("BULL");
    expect(computedRows[1]?.symbol).toBe("BEAR");
    expect(computedRows[1]?.values[0]).toBeCloseTo(199 - 49 * 2);
  });

  it("benchmarks evaluation time over 3,161 stocks x 500 bars", () => {
    const matrix = new MatrixStore(3200);
    const evaluator = new ScanEvaluator();

    const candles: CompactBarInput[] = [];
    for (let i = 0; i < 500; i++) {
      candles.push({
        t: 1700000000 + i * 86400,
        o: 100 + (i % 20),
        h: 105 + (i % 20),
        l: 95 + (i % 20),
        c: 102 + (i % 20),
        v: 1000 + (i % 500),
      });
    }
    const buf = encodeBars(candles);

    // Populate 3,161 stocks
    for (let i = 0; i < 3161; i++) {
      matrix.setStockBuffer(`NSE:STOCK_${i}`, buf);
    }

    const plan = compileExecutionPlan(
      [
        { formula: "close > EMA(close, 20)" },
        { formula: "RSI(14) > 50" },
      ],
      [
        { id: "c_close", formula: "close" },
        { id: "c_rsi", formula: "RSI(14)" },
      ],
      "and",
    );

    // Warm-up JIT
    evaluator.evaluatePlan(plan, matrix, "and");

    // Benchmark
    const start = performance.now();
    const iterations = 5;
    let totalMatches = 0;
    for (let it = 0; it < iterations; it++) {
      const res = evaluator.evaluatePlan(plan, matrix, "and");
      totalMatches = res.length;
    }
    const elapsed = (performance.now() - start) / iterations;
    console.log(`\n>>> [BENCHMARK] 3,161 stocks evaluated in ${elapsed.toFixed(2)} ms per pass (matches: ${totalMatches}) <<<\n`);

    expect(elapsed).toBeLessThan(1000);
  });

  it("evaluates multi-timeframe conditions and columns (1D, 1W, 1M)", async () => {
    const { encodeMultiTimeframeBars } = await import("../candle-packer.js");
    const matrix = new MatrixStore();
    const evaluator = new ScanEvaluator();

    // Stock A: 1D bullish, 1W bullish (weekly close rising 100 -> 200)
    const dailyA: CompactBarInput[] = [];
    for (let i = 0; i < 50; i++) {
      dailyA.push({ t: 0, o: 100 + i, h: 105 + i, l: 95 + i, c: 102 + i, v: 1000 });
    }
    const weeklyA: CompactBarInput[] = [];
    for (let i = 0; i < 20; i++) {
      weeklyA.push({ t: 0, o: 100 + i * 5, h: 108 + i * 5, l: 98 + i * 5, c: 105 + i * 5, v: 5000 });
    }
    const monthlyA: CompactBarInput[] = [];
    for (let i = 0; i < 10; i++) {
      monthlyA.push({ t: 0, o: 50 + i * 10, h: 60 + i * 10, l: 45 + i * 10, c: 55 + i * 10, v: 20000 });
    }
    matrix.setStockBuffer("STOCK_A", encodeMultiTimeframeBars({ daily: dailyA, weekly: weeklyA, monthly: monthlyA }));

    // Stock B: 1D bullish, but 1W bearish (weekly close falling 200 -> 100)
    const weeklyB: CompactBarInput[] = [];
    for (let i = 0; i < 20; i++) {
      weeklyB.push({ t: 0, o: 200 - i * 5, h: 205 - i * 5, l: 190 - i * 5, c: 195 - i * 5, v: 5000 });
    }
    matrix.setStockBuffer("STOCK_B", encodeMultiTimeframeBars({ daily: dailyA, weekly: weeklyB, monthly: monthlyA }));

    // Plan with 1W condition: weekly close > weekly EMA(close, 5)
    // and 1M column: monthly close
    const plan = compileExecutionPlan(
      [{ formula: "close > EMA(close, 5)", timeframe: "1W" }],
      [
        { id: "daily_close", formula: "close", timeframe: "1D" },
        { id: "weekly_close", formula: "close", timeframe: "1W" },
        { id: "monthly_close", formula: "close", timeframe: "1M" },
      ],
      "and",
    );

    const matches = evaluator.evaluatePlan(plan, matrix, "and");

    // Only STOCK_A should match because its weekly close is in an uptrend
    expect(matches.length).toBe(1);
    expect(matches[0]?.symbol).toBe("STOCK_A");
    expect(matches[0]?.values[0]).toBeCloseTo(102 + 49); // Daily close
    expect(matches[0]?.values[1]).toBeCloseTo(105 + 19 * 5); // Weekly close
    expect(matches[0]?.values[2]).toBeCloseTo(55 + 9 * 10); // Monthly close
  });
});

describe("scan-evaluator evaluateFormula", () => {
  function build() {
    const matrix = new MatrixStore();
    const candles: CompactBarInput[] = [];
    for (let i = 0; i < 60; i++) {
      candles.push({ t: 1700000000 + i * 86400, o: 100, h: 102, l: 98, c: 100 + i, v: 1000 });
    }
    matrix.setStockBuffer("NSE:UP", encodeBars(candles));
    return { matrix, evaluator: new ScanEvaluator() };
  }

  it("evaluates boolean and numeric formulas on the last bar", () => {
    const { matrix, evaluator } = build();
    expect(evaluator.evaluateFormula(matrix, "NSE:UP", "C > EMA(C, 10)").result).toBe(true);
    const r = evaluator.evaluateFormula(matrix, "NSE:UP", "C");
    expect(r.result).toBeCloseTo(159);
    expect(r.ltp).toBeCloseTo(159);
  });

  it("supports CROSSOVER (no cross on a monotonic series)", () => {
    const { matrix, evaluator } = build();
    const r = evaluator.evaluateFormula(matrix, "NSE:UP", "CROSSOVER(C, 120)");
    expect(r.error).toBeUndefined();
    expect(r.result === false || r.result === 0).toBe(true);
  });

  it("reports unknown symbols and bad formulas without throwing", () => {
    const { matrix, evaluator } = build();
    expect(evaluator.evaluateFormula(matrix, "NSE:NOPE", "C > 1").error).toMatch(/not found/);
    expect(evaluator.evaluateFormula(matrix, "NSE:UP", "C >> 1 ((").error).toBeTruthy();
  });
});
