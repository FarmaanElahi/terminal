import { describe, expect, it } from "vitest";
import {
  ScreenerGateway,
  resolveMarketForSymbol,
  type FormulaEvaluator,
} from "../screener-gateway.js";
import type { FormulaEvalItem, FormulaEvalResult } from "../types.js";

function fake(market: string, calls: Record<string, FormulaEvalItem[]>): FormulaEvaluator {
  return {
    async evaluateFormulas(items) {
      calls[market] = items;
      return items.map((i): FormulaEvalResult => ({
        id: i.id, symbol: i.symbol, result: true, ltp: market === "us" ? 1 : 2,
      }));
    },
  };
}

describe("resolveMarketForSymbol", () => {
  it("maps exchanges to markets", () => {
    expect(resolveMarketForSymbol("NSE:RELIANCE")).toBe("india");
    expect(resolveMarketForSymbol("bse:500325")).toBe("india");
    expect(resolveMarketForSymbol("NASDAQ:AAPL")).toBe("us");
    expect(resolveMarketForSymbol("NYSE:IBM")).toBe("us");
  });
});

describe("ScreenerGateway", () => {
  it("groups by market and preserves input order", async () => {
    const calls: Record<string, FormulaEvalItem[]> = {};
    const gw = new ScreenerGateway((m) => fake(m, calls));
    const items: FormulaEvalItem[] = [
      { id: "a", symbol: "NSE:INFY", formula: "C > 1" },
      { id: "b", symbol: "NASDAQ:AAPL", formula: "C > 1" },
      { id: "c", symbol: "BSE:500325", formula: "C > 1" },
    ];
    const res = await gw.evaluateFormulas(items);
    expect(res.map((r) => r.id)).toEqual(["a", "b", "c"]);
    expect(calls.india?.map((i) => i.id)).toEqual(["a", "c"]);
    expect(calls.us?.map((i) => i.id)).toEqual(["b"]);
  });

  it("isolates a failing market", async () => {
    const calls: Record<string, FormulaEvalItem[]> = {};
    const gw = new ScreenerGateway((m) =>
      m === "us"
        ? { evaluateFormulas: async () => { throw new Error("boom"); } }
        : fake(m, calls),
    );
    const res = await gw.evaluateFormulas([
      { id: "a", symbol: "NSE:INFY", formula: "C > 1" },
      { id: "b", symbol: "NYSE:IBM", formula: "C > 1" },
    ]);
    expect(res[0]?.result).toBe(true);
    expect(res[1]?.result).toBeNull();
    expect(res[1]?.error).toContain("boom");
  });

  it("returns [] for empty input", async () => {
    const gw = new ScreenerGateway(() => { throw new Error("unused"); });
    expect(await gw.evaluateFormulas([])).toEqual([]);
  });
});
