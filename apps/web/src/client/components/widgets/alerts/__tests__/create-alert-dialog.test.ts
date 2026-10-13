import { describe, expect, it } from "vitest";
import { parseEventFormula } from "../create-alert-dialog.js";

describe("parseEventFormula", () => {
  it("parses simple CROSSOVER", () => {
    const res = parseEventFormula("CROSSOVER(C, 100)");
    expect(res).toEqual({
      operator: "crossover",
      lhs: "C",
      rhs: "100",
    });
  });

  it("parses CROSSOVER with nested functions and commas", () => {
    const res = parseEventFormula("CROSSOVER(EMA(C, 20), EMA(C, 50))");
    expect(res).toEqual({
      operator: "crossover",
      lhs: "EMA(C, 20)",
      rhs: "EMA(C, 50)",
    });
  });

  it("parses CROSSUNDER with complex RHS", () => {
    const res = parseEventFormula("CROSSUNDER(C, SMA(C, 200))");
    expect(res).toEqual({
      operator: "crossunder",
      lhs: "C",
      rhs: "SMA(C, 200)",
    });
  });

  it("parses CROSS", () => {
    const res = parseEventFormula("CROSS(RSI(14), 50)");
    expect(res).toEqual({
      operator: "cross",
      lhs: "RSI(14)",
      rhs: "50",
    });
  });

  it("returns null for non-event expressions", () => {
    expect(parseEventFormula("C > 100")).toBeNull();
    expect(parseEventFormula("RSI(14) < 30")).toBeNull();
    expect(parseEventFormula("")).toBeNull();
    expect(parseEventFormula("MALFORMED(((")).toBeNull();
  });
});
