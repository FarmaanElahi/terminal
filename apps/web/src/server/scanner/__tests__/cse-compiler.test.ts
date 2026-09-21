import { describe, expect, it } from "vitest";
import { compileExecutionPlan, hashSymbols } from "../cse-compiler.js";

describe("cse-compiler", () => {
  it("compiles conditions and columns into an execution plan", () => {
    const plan = compileExecutionPlan(
      [
        { formula: "close > EMA(close, 20)" },
        { formula: "RSI(14) < 30" },
      ],
      [
        { id: "col_ema", formula: "EMA(close, 20)" },
        { id: "col_rsi", formula: "RSI(14)" },
      ],
    );

    expect(plan.conditions.length).toBe(2);
    expect(plan.columns.length).toBe(2);
    expect(plan.maxLookback).toBeGreaterThanOrEqual(20);
    expect(plan.querySignature).toContain("EMA(close, 20)");
    expect(plan.querySignature).toContain("RSI(14)");
  });

  it("handles empty condition and column lists gracefully", () => {
    const plan = compileExecutionPlan([], []);
    expect(plan.conditions.length).toBe(0);
    expect(plan.columns.length).toBe(0);
    expect(plan.maxLookback).toBe(1);
    expect(plan.querySignature).toBe("logic:and|conds:[]|cols:[]|syms:*");

    const planWithSyms = compileExecutionPlan([], [], "and", ["NSE:TCS", "NSE:RELIANCE"]);
    const expectedHash = hashSymbols(["NSE:RELIANCE", "NSE:TCS"]);
    expect(planWithSyms.querySignature).toBe(`logic:and|conds:[]|cols:[]|syms:${expectedHash}`);
  });

  it("adds temporal extra lookback for temporal trueWhen conditions", () => {
    const plan = compileExecutionPlan([
      { formula: "close > open", trueWhen: "within_last", trueWhenParam: 10 },
    ]);

    expect(plan.conditions[0]?.lookback).toBeGreaterThanOrEqual(10);
  });
});
