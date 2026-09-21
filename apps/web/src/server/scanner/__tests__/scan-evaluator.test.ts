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

    // Filter to targetSymbols including BULL
    const bullOnly = evaluator.evaluatePlan(plan, matrix, "and", ["BULL", "NON_EXISTENT"]);
    expect(bullOnly.length).toBe(1);
    expect(bullOnly[0]?.symbol).toBe("BULL");
  });
});
