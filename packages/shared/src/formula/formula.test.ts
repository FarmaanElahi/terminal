/**
 * Ported test corpus — mirrors terminal-data/tests/formula/test_formula.py.
 *
 * Each test section maps 1:1 to its Python counterpart to make divergences
 * easy to spot if/when the parent engine evolves.
 */

import { describe, expect, test } from "vitest";

import { FormulaError } from "./errors.js";
import { evaluate, type OhlcvView } from "./evaluator.js";
import { tokenize } from "./lexer.js";
import { parse, type UserFuncDef } from "./parser.js";
import { preprocess } from "./params.js";
import {
  approxEqual,
  boolsMatchFloats,
  cmpArray,
  refEMA,
  refRolling,
  refShift,
  refSMA,
  sampleOhlcv,
  smallOhlcv,
} from "./_test_helpers.js";

// ---------------------------------------------------------------------------
// §11.1 Parser acceptance
// ---------------------------------------------------------------------------

const VALID_FORMULAS: string[] = [
  "C > 100",
  "c > 100",
  "CLOSE > 100",
  "C / C.21 > 1.2",
  "SMA(C, 50)",
  "EMA(C, 20) > EMA(C, 50)",
  "C > SMA(C, 50) AND V > SMA(V, 20) * 1.5",
  "NOT C < SMA(C, 200)",
  "(H - L) / C * 100 > 3",
  "O > H.1",
  "H < H.1 AND L > L.1",
  "SMA(H - L, 14) > 2.0",
  "EMA(C, 12) - EMA(C, 26) > 0",
];

describe("parser acceptance", () => {
  for (const f of VALID_FORMULAS) {
    test(`parses: ${f}`, () => {
      expect(parse(f)).toBeDefined();
    });
  }
});

// ---------------------------------------------------------------------------
// §11.2 Evaluation accuracy
// ---------------------------------------------------------------------------

describe("evaluation accuracy", () => {
  const sample = sampleOhlcv();
  const small = smallOhlcv();

  test("SMA matches reference", () => {
    const r = evaluate(parse("SMA(C, 20)"), sample);
    expect(r.dtype).toBe("float");
    const cmp = approxEqual(r.values as Float64Array, refSMA(sample.close, 20));
    expect(cmp.ok, JSON.stringify(cmp)).toBe(true);
  });

  test("EMA matches reference", () => {
    const r = evaluate(parse("EMA(C, 20)"), sample);
    const cmp = approxEqual(r.values as Float64Array, refEMA(sample.close, 20));
    expect(cmp.ok).toBe(true);
  });

  test("shift matches reference", () => {
    const r = evaluate(parse("C.5"), sample);
    const cmp = approxEqual(r.values as Float64Array, refShift(sample.close, 5));
    expect(cmp.ok).toBe(true);
  });

  test("comparison matches manual", () => {
    const r = evaluate(parse("C > SMA(C, 50)"), sample);
    const expected = cmpArray(sample.close, refSMA(sample.close, 50), (a, b) => a > b);
    expect(r.dtype).toBe("bool");
    const cmp = boolsMatchFloats(r.values as Uint8Array, expected);
    expect(cmp.ok).toBe(true);
  });

  test("simple field access", () => {
    const r = evaluate(parse("C"), small);
    expect(Array.from(r.values)).toEqual([103, 108, 112, 115]);
  });

  test("arithmetic element-wise", () => {
    const r = evaluate(parse("H - L"), small);
    const exp = new Float64Array([
      small.high[0]! - small.low[0]!,
      small.high[1]! - small.low[1]!,
      small.high[2]! - small.low[2]!,
      small.high[3]! - small.low[3]!,
    ]);
    const cmp = approxEqual(r.values as Float64Array, exp);
    expect(cmp.ok).toBe(true);
  });

  test("C > O boolean", () => {
    const r = evaluate(parse("C > O"), small);
    expect(r.dtype).toBe("bool");
    expect(Array.from(r.values)).toEqual([1, 1, 1, 1]);
  });

  test("C.1 first value NaN", () => {
    const r = evaluate(parse("C.1"), small);
    expect(Number.isNaN(r.values[0]!)).toBe(true);
    expect(Array.from(r.values as Float64Array).slice(1)).toEqual([103, 108, 112]);
  });

  test("C / C.1 ratio", () => {
    const r = evaluate(parse("C / C.1"), small);
    expect(Number.isNaN(r.values[0]!)).toBe(true);
    expect(r.values[1]).toBeCloseTo(108 / 103, 10);
  });

  test("compound AND", () => {
    const r = evaluate(parse("C > O AND V > 1000"), small);
    expect(Array.from(r.values)).toEqual([0, 1, 1, 1]);
  });

  test("compound OR", () => {
    const r = evaluate(parse("C > 200 OR V > 1400"), small);
    expect(Array.from(r.values)).toEqual([0, 0, 0, 1]);
  });

  test("NOT operator", () => {
    const r = evaluate(parse("NOT C > 110"), small);
    expect(Array.from(r.values)).toEqual([1, 1, 0, 0]);
  });

  test("unary negation", () => {
    const r = evaluate(parse("-C"), small);
    expect(Array.from(r.values as Float64Array)).toEqual([-103, -108, -112, -115]);
  });

  test("parenthesised arithmetic", () => {
    const r = evaluate(parse("(H - L) / C * 100"), small);
    const exp = new Float64Array(4);
    for (let i = 0; i < 4; i++) {
      exp[i] = ((small.high[i]! - small.low[i]!) / small.close[i]!) * 100;
    }
    const cmp = approxEqual(r.values as Float64Array, exp);
    expect(cmp.ok).toBe(true);
  });

  test("SMA of expression", () => {
    const r = evaluate(parse("SMA(H - L, 14)"), sample);
    const hl = new Float64Array(sample.length);
    for (let i = 0; i < sample.length; i++) hl[i] = sample.high[i]! - sample.low[i]!;
    const cmp = approxEqual(r.values as Float64Array, refSMA(hl, 14));
    expect(cmp.ok).toBe(true);
  });

  test("EMA composition (MACD-like)", () => {
    const r = evaluate(parse("EMA(C, 12) - EMA(C, 26)"), sample);
    const e12 = refEMA(sample.close, 12);
    const e26 = refEMA(sample.close, 26);
    const exp = new Float64Array(sample.length);
    for (let i = 0; i < sample.length; i++) exp[i] = e12[i]! - e26[i]!;
    const cmp = approxEqual(r.values as Float64Array, exp);
    expect(cmp.ok).toBe(true);
  });

  test("case insensitivity", () => {
    const a = evaluate(parse("c"), small).values;
    const b = evaluate(parse("C"), small).values;
    const c = evaluate(parse("close"), small).values;
    const d = evaluate(parse("CLOSE"), small).values;
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(Array.from(b)).toEqual(Array.from(c));
    expect(Array.from(c)).toEqual(Array.from(d));
  });

  test("full names mixed with shorthand", () => {
    const r = evaluate(
      parse("CLOSE / CLOSE.21 > 1.2 AND VOLUME > SMA(V, 20)"),
      sample,
    );
    expect(r.dtype).toBe("bool");
    expect(r.values.length).toBe(sample.length);
  });
});

// ---------------------------------------------------------------------------
// §11.3 Error handling
// ---------------------------------------------------------------------------

describe("error handling", () => {
  test("unknown field", () => {
    expect(() => parse("PRICE > 100")).toThrow(/not a recognised field/);
  });

  test("unknown function with suggestion", () => {
    try {
      parse("RSN(C, 14)");
      expect.fail("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(FormulaError);
      expect((e as FormulaError).userMessage).toMatch(/not a registered function/);
    }
  });

  test("syntax error includes position", () => {
    try {
      parse("C >> 100");
      expect.fail("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(FormulaError);
      expect((e as FormulaError).position).toBeGreaterThan(0);
    }
  });

  test("wrong argument count", () => {
    expect(() => parse("SMA(C)")).toThrow(/requires 2 arguments/);
  });

  test("empty formula", () => {
    expect(() => parse("")).toThrow(/cannot be empty/);
  });

  test("whitespace-only formula", () => {
    expect(() => parse("   ")).toThrow(/cannot be empty/);
  });

  test("shift of 0", () => {
    expect(() => parse("C.0")).toThrow(/Shift of 0/);
  });

  test("unclosed paren", () => {
    expect(() => parse("(C + H")).toThrow(FormulaError);
  });
});

// ---------------------------------------------------------------------------
// Edge cases
// ---------------------------------------------------------------------------

describe("edge cases", () => {
  test("division by zero → inf or NaN", () => {
    const df: OhlcvView = {
      length: 4,
      open: new Float64Array([100, 105, 110, 108]),
      high: new Float64Array([105, 112, 115, 120]),
      low: new Float64Array([95, 100, 105, 105]),
      close: new Float64Array([0, 108, 112, 115]),
      volume: new Float64Array([1000, 1100, 1200, 1500]),
    };
    const r = evaluate(parse("H / C"), df);
    expect(Number.isFinite(r.values[0]!)).toBe(false);
  });

  test("single-row OHLCV", () => {
    const df: OhlcvView = {
      length: 1,
      open: new Float64Array([100]),
      high: new Float64Array([105]),
      low: new Float64Array([95]),
      close: new Float64Array([103]),
      volume: new Float64Array([1000]),
    };
    const r = evaluate(parse("C > O"), df);
    expect(r.values.length).toBe(1);
    expect(r.values[0]).toBe(1);
  });

  test("empty OHLCV", () => {
    const df: OhlcvView = {
      length: 0,
      open: new Float64Array(0),
      high: new Float64Array(0),
      low: new Float64Array(0),
      close: new Float64Array(0),
      volume: new Float64Array(0),
    };
    const r = evaluate(parse("C > O"), df);
    expect(r.values.length).toBe(0);
  });

  test("AST is reusable", () => {
    const small = smallOhlcv();
    const ast = parse("C > SMA(C, 2)");
    const r1 = evaluate(ast, small).values;
    const r2 = evaluate(ast, small).values;
    expect(Array.from(r1)).toEqual(Array.from(r2));
  });

  test("NaN in boolean context is false", () => {
    const small = smallOhlcv();
    const r = evaluate(parse("C > 100 AND C.3 > 100"), small);
    // first 3 rows: shift C.3 is NaN → false
    expect(r.values[0]).toBe(0);
    expect(r.values[1]).toBe(0);
    expect(r.values[2]).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Lexer
// ---------------------------------------------------------------------------

describe("lexer", () => {
  test("basic tokens", () => {
    const toks = tokenize("C > 100");
    expect(toks.length).toBe(4);
    expect(toks[0]!.value).toBe("C");
    expect(toks[1]!.value).toBe(">");
    expect(toks[2]!.value).toBe("100");
  });

  test("two-char operators", () => {
    const values = tokenize("C >= 100 AND C != 200").map((t) => t.value);
    expect(values).toContain(">=");
    expect(values).toContain("!=");
    expect(values).toContain("AND");
  });

  test("unexpected character", () => {
    expect(() => tokenize("C @ 100")).toThrow(/Unexpected character/);
  });
});

// ---------------------------------------------------------------------------
// Shorthand function syntax
// ---------------------------------------------------------------------------

describe("shorthand function syntax", () => {
  const cases = ["SMAC50", "SMAV20", "EMAC12", "EMAH126", "SMAL10", "SMAO30"];
  for (const f of cases) {
    test(`parses ${f}`, () => {
      expect(parse(f)).toBeDefined();
    });
  }

  test("SMAC20 equals SMA(C, 20)", () => {
    const sample = sampleOhlcv();
    const a = evaluate(parse("SMAC20"), sample).values as Float64Array;
    const b = evaluate(parse("SMA(C, 20)"), sample).values as Float64Array;
    expect(approxEqual(a, b).ok).toBe(true);
  });

  test("EMAC12 equals EMA(C, 12)", () => {
    const sample = sampleOhlcv();
    const a = evaluate(parse("EMAC12"), sample).values as Float64Array;
    const b = evaluate(parse("EMA(C, 12)"), sample).values as Float64Array;
    expect(approxEqual(a, b).ok).toBe(true);
  });

  test("shorthand inside comparison", () => {
    const sample = sampleOhlcv();
    const a = evaluate(parse("C > SMAC50"), sample).values as Uint8Array;
    const b = evaluate(parse("C > SMA(C, 50)"), sample).values as Uint8Array;
    expect(Array.from(a)).toEqual(Array.from(b));
  });

  test("shorthand in compound expression", () => {
    const sample = sampleOhlcv();
    const a = evaluate(
      parse("EMAC20 > EMAC50 AND V > SMAV20 * 1.5"),
      sample,
    ).values as Uint8Array;
    const b = evaluate(
      parse("EMA(C, 20) > EMA(C, 50) AND V > SMA(V, 20) * 1.5"),
      sample,
    ).values as Uint8Array;
    expect(Array.from(a)).toEqual(Array.from(b));
  });

  test("SMAV20 equals SMA(V, 20)", () => {
    const sample = sampleOhlcv();
    const a = evaluate(parse("SMAV20"), sample).values as Float64Array;
    const b = evaluate(parse("SMA(V, 20)"), sample).values as Float64Array;
    expect(approxEqual(a, b).ok).toBe(true);
  });

  test("SMAC without a period raises", () => {
    expect(() => parse("SMAC")).toThrow(/missing the period number/);
  });

  test("SMAC0 raises", () => {
    expect(() => parse("SMAC0")).toThrow(/Period must be a positive integer/);
  });

  test("smac50 (lowercase) parses", () => {
    expect(parse("smac50")).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// Shifts on expressions
// ---------------------------------------------------------------------------

describe("shifts on expressions", () => {
  test("SMAC20.5 equals SMA(C,20) shifted 5", () => {
    const sample = sampleOhlcv();
    const r = evaluate(parse("SMAC20.5"), sample).values as Float64Array;
    const exp = refShift(refSMA(sample.close, 20), 5);
    expect(approxEqual(r, exp).ok).toBe(true);
  });

  test("SMA(C, 20).5 equals SMA(C,20) shifted 5", () => {
    const sample = sampleOhlcv();
    const r = evaluate(parse("SMA(C, 20).5"), sample).values as Float64Array;
    const exp = refShift(refSMA(sample.close, 20), 5);
    expect(approxEqual(r, exp).ok).toBe(true);
  });

  test("(H - L).3", () => {
    const sample = sampleOhlcv();
    const hl = new Float64Array(sample.length);
    for (let i = 0; i < sample.length; i++) hl[i] = sample.high[i]! - sample.low[i]!;
    const r = evaluate(parse("(H - L).3"), sample).values as Float64Array;
    expect(approxEqual(r, refShift(hl, 3)).ok).toBe(true);
  });

  test("C > SMA(C, 20).1", () => {
    const sample = sampleOhlcv();
    const r = evaluate(parse("C > SMA(C, 20).1"), sample).values as Uint8Array;
    const smaShift = refShift(refSMA(sample.close, 20), 1);
    const exp = cmpArray(sample.close, smaShift, (a, b) => a > b);
    expect(boolsMatchFloats(r, exp).ok).toBe(true);
  });

  test("SMAC50.3 equals SMA(C, 50).3", () => {
    const sample = sampleOhlcv();
    const a = evaluate(parse("SMAC50.3"), sample).values as Float64Array;
    const b = evaluate(parse("SMA(C, 50).3"), sample).values as Float64Array;
    expect(approxEqual(a, b).ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Derived fields
// ---------------------------------------------------------------------------

describe("derived fields", () => {
  test("HLC3 = (H+L+C)/3", () => {
    const small = smallOhlcv();
    const r = evaluate(parse("HLC3"), small).values as Float64Array;
    const exp = new Float64Array(4);
    for (let i = 0; i < 4; i++) {
      exp[i] = (small.high[i]! + small.low[i]! + small.close[i]!) / 3;
    }
    expect(approxEqual(r, exp).ok).toBe(true);
  });

  test("HL2 = (H+L)/2", () => {
    const small = smallOhlcv();
    const r = evaluate(parse("HL2"), small).values as Float64Array;
    const exp = new Float64Array(4);
    for (let i = 0; i < 4; i++) exp[i] = (small.high[i]! + small.low[i]!) / 2;
    expect(approxEqual(r, exp).ok).toBe(true);
  });

  test("OHLC4 = (O+H+L+C)/4", () => {
    const small = smallOhlcv();
    const r = evaluate(parse("OHLC4"), small).values as Float64Array;
    const exp = new Float64Array(4);
    for (let i = 0; i < 4; i++) {
      exp[i] =
        (small.open[i]! + small.high[i]! + small.low[i]! + small.close[i]!) / 4;
    }
    expect(approxEqual(r, exp).ok).toBe(true);
  });

  test("HLC3.5 shifts derived field", () => {
    const sample = sampleOhlcv();
    const hlc3 = new Float64Array(sample.length);
    for (let i = 0; i < sample.length; i++) {
      hlc3[i] = (sample.high[i]! + sample.low[i]! + sample.close[i]!) / 3;
    }
    const r = evaluate(parse("HLC3.5"), sample).values as Float64Array;
    expect(approxEqual(r, refShift(hlc3, 5)).ok).toBe(true);
  });

  test("SMA(HLC3, 20)", () => {
    const sample = sampleOhlcv();
    const hlc3 = new Float64Array(sample.length);
    for (let i = 0; i < sample.length; i++) {
      hlc3[i] = (sample.high[i]! + sample.low[i]! + sample.close[i]!) / 3;
    }
    const r = evaluate(parse("SMA(HLC3, 20)"), sample).values as Float64Array;
    expect(approxEqual(r, refSMA(hlc3, 20)).ok).toBe(true);
  });

  test("hlc3 lowercase parses", () => {
    expect(parse("hlc3")).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// Params (preprocess)
// ---------------------------------------------------------------------------

describe("params preprocess", () => {
  test("basic extraction", () => {
    const { body, params } = preprocess("param d = 10\nC / SMA(C, d)");
    expect(body).toBe("C / SMA(C, d)");
    expect(params).toEqual({ D: 10 });
  });

  test("multiple params", () => {
    const { body, params } = preprocess(
      "param d = 10\nparam th = 1.2\nC / SMA(C, d) > th",
    );
    expect(body).toBe("C / SMA(C, d) > th");
    expect(params).toEqual({ D: 10, TH: 1.2 });
  });

  test("float value", () => {
    const { params } = preprocess("param x = 1.5\nC * x");
    expect(params).toEqual({ X: 1.5 });
  });

  test("no params", () => {
    const { body, params } = preprocess("C > SMA(C, 50)");
    expect(body).toBe("C > SMA(C, 50)");
    expect(params).toEqual({});
  });

  test("duplicate raises", () => {
    expect(() => preprocess("param d = 10\nparam d = 20\nC")).toThrow(
      /defined more than once/,
    );
  });

  test("reserved name raises", () => {
    expect(() => preprocess("param AND = 5\nC")).toThrow(/reserved keyword/);
  });

  test("field collision raises", () => {
    expect(() => preprocess("param C = 5\nC")).toThrow(/already a field name/);
  });

  test("function collision raises", () => {
    expect(() => preprocess("param SMA = 5\nC")).toThrow(
      /already a function name/,
    );
  });

  test("invalid syntax raises", () => {
    expect(() => preprocess("param d = \nC")).toThrow(/Invalid param syntax/);
  });

  test("param in parse", () => {
    const small = smallOhlcv();
    const ast = parse("C / SMA(C, d)", { params: { D: 10 } });
    const r = evaluate(ast, small).values as Float64Array;
    const exp = evaluate(parse("C / SMA(C, 10)"), small).values as Float64Array;
    expect(approxEqual(r, exp).ok).toBe(true);
  });

  test("full pipeline", () => {
    const sample = sampleOhlcv();
    const { body, params } = preprocess(
      "param period = 50\nparam threshold = 1.0\nC / SMA(C, period) > threshold",
    );
    const ast = parse(body, { params });
    const r = evaluate(ast, sample).values as Uint8Array;
    const exp = evaluate(
      parse("C / SMA(C, 50) > 1.0"),
      sample,
    ).values as Uint8Array;
    expect(Array.from(r)).toEqual(Array.from(exp));
  });

  test("case-insensitive param names", () => {
    const small = smallOhlcv();
    const { body, params } = preprocess("param MyPeriod = 10\nSMA(C, myperiod)");
    const ast = parse(body, { params });
    const r = evaluate(ast, small).values as Float64Array;
    const exp = evaluate(parse("SMA(C, 10)"), small).values as Float64Array;
    expect(approxEqual(r, exp).ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// User-defined functions
// ---------------------------------------------------------------------------

describe("user-defined functions", () => {
  test("basic UDF", () => {
    const sample = sampleOhlcv();
    const udf: UserFuncDef = { body: "C / SMA(C, d)", defaults: { D: 50 } };
    const ast = parse("MYFUNC", { userFunctions: { MYFUNC: udf } });
    const r = evaluate(ast, sample).values as Float64Array;
    const exp = evaluate(parse("C / SMA(C, 50)"), sample).values as Float64Array;
    expect(approxEqual(r, exp).ok).toBe(true);
  });

  test("UDF with #key#value override", () => {
    const sample = sampleOhlcv();
    const udf: UserFuncDef = { body: "SMA(C, d)", defaults: { D: 50 } };
    const ast = parse("MYFUNC#D#20", { userFunctions: { MYFUNC: udf } });
    const r = evaluate(ast, sample).values as Float64Array;
    const exp = evaluate(parse("SMA(C, 20)"), sample).values as Float64Array;
    expect(approxEqual(r, exp).ok).toBe(true);
  });

  test("UDF with multiple overrides", () => {
    const sample = sampleOhlcv();
    const udf: UserFuncDef = {
      body: "C / SMA(C, d) > threshold",
      defaults: { D: 50, THRESHOLD: 1.2 },
    };
    const ast = parse("MYFUNC#D#20#THRESHOLD#1.0", {
      userFunctions: { MYFUNC: udf },
    });
    const r = evaluate(ast, sample).values as Uint8Array;
    const exp = evaluate(
      parse("C / SMA(C, 20) > 1.0"),
      sample,
    ).values as Uint8Array;
    expect(Array.from(r)).toEqual(Array.from(exp));
  });

  test("UDF.N shift", () => {
    const sample = sampleOhlcv();
    const udf: UserFuncDef = { body: "SMA(C, d)", defaults: { D: 50 } };
    const ast = parse("MYFUNC.1", { userFunctions: { MYFUNC: udf } });
    const r = evaluate(ast, sample).values as Float64Array;
    const exp = evaluate(parse("SMA(C, 50).1"), sample).values as Float64Array;
    expect(approxEqual(r, exp).ok).toBe(true);
  });

  test("UDF in compound", () => {
    const sample = sampleOhlcv();
    const udf: UserFuncDef = { body: "SMA(C, d)", defaults: { D: 20 } };
    const ast = parse("C > MYFUNC AND V > 100", {
      userFunctions: { MYFUNC: udf },
    });
    const r = evaluate(ast, sample).values as Uint8Array;
    const exp = evaluate(
      parse("C > SMA(C, 20) AND V > 100"),
      sample,
    ).values as Uint8Array;
    expect(Array.from(r)).toEqual(Array.from(exp));
  });

  test("UDF unknown param raises", () => {
    const udf: UserFuncDef = { body: "SMA(C, d)", defaults: { D: 50 } };
    expect(() =>
      parse("MYFUNC#NOPE#10", { userFunctions: { MYFUNC: udf } }),
    ).toThrow(/not a parameter/);
  });

  test("UDF references another UDF", () => {
    const sample = sampleOhlcv();
    const inner: UserFuncDef = { body: "SMA(C, d)", defaults: { D: 20 } };
    const outer: UserFuncDef = { body: "C > INNER", defaults: {} };
    const ast = parse("OUTER", {
      userFunctions: { INNER: inner, OUTER: outer },
    });
    const r = evaluate(ast, sample).values as Uint8Array;
    const exp = evaluate(
      parse("C > SMA(C, 20)"),
      sample,
    ).values as Uint8Array;
    expect(Array.from(r)).toEqual(Array.from(exp));
  });
});

// ---------------------------------------------------------------------------
// Alert primitives: CROSSOVER / CROSSUNDER / CROSS / CHANGE / ROC / ATR
// ---------------------------------------------------------------------------

function viewFromClose(close: number[], spread = 1): OhlcvView {
  const n = close.length;
  const c = Float64Array.from(close);
  return {
    length: n,
    open: c.slice(),
    high: c.map((v) => v + spread),
    low: c.map((v) => v - spread),
    close: c,
    volume: new Float64Array(n).fill(1000),
  };
}

function run(formula: string, v: OhlcvView): number[] {
  const r = evaluate(parse(formula), v);
  return Array.from(r.values as ArrayLike<number>);
}

describe("alert primitives", () => {
  const v = viewFromClose([10, 9, 8, 9, 11, 12, 10, 8]);

  test("CROSSOVER fires only on the upward cross bar", () => {
    expect(run("CROSSOVER(C, 10)", v)).toEqual([0, 0, 0, 0, 1, 0, 0, 0]);
  });

  test("CROSSUNDER fires only on the downward cross bar", () => {
    expect(run("CROSSUNDER(C, 10)", v)).toEqual([0, 1, 0, 0, 0, 0, 0, 1]);
  });

  test("CROSS fires in both directions", () => {
    expect(run("CROSS(C, 10)", v)).toEqual([0, 1, 0, 0, 1, 0, 0, 1]);
  });

  test("CROSSOVER of two moving averages", () => {
    const close = [...Array(30).fill(10), ...Array.from({ length: 30 }, (_, i) => 10 + i)];
    const out = run("CROSSOVER(EMA(C, 3), EMA(C, 10))", viewFromClose(close));
    expect(out.reduce((a, b) => a + b, 0)).toBe(1);
  });

  test("CROSSOVER treats NaN as no-cross", () => {
    const out = run("CROSSOVER(SMA(C, 3), 9)", v);
    expect(out[0]).toBe(0);
    expect(out[1]).toBe(0);
  });

  test("CHANGE and ROC", () => {
    const ch = run("CHANGE(C, 1)", v);
    expect(ch[0]).toBeNaN();
    expect(ch.slice(1)).toEqual([-1, -1, 1, 2, 1, -2, -2]);
    const r = run("ROC(C, 2)", v);
    expect(r[1]).toBeNaN();
    expect(r[2]).toBeCloseTo(((8 - 10) / 10) * 100, 10);
  });

  test("ROC is NaN when the previous value is 0", () => {
    const z = viewFromClose([0, 5, 5]);
    expect(run("ROC(C, 1)", z)[1]).toBeNaN();
  });

  test("ATR uses Wilder smoothing seeded with SMA of TR", () => {
    const view = viewFromClose([10, 14, 14, 14, 14, 14], 1); // TR = 2, 5 (gap), then 2
    const out = run("ATR(3)", view);
    expect(out[0]).toBeNaN();
    expect(out[1]).toBeNaN();
    const tr = [2, 5, 2, 2, 2, 2];
    const seed = (tr[0]! + tr[1]! + tr[2]!) / 3;
    expect(out[2]).toBeCloseTo(seed, 10);
    expect(out[3]).toBeCloseTo((seed * 2 + 2) / 3, 10);
  });

  test("conditions compose with AND and work as a last-bar boolean", () => {
    const out = run("CROSSOVER(C, 10) AND V > 500", v);
    expect(out[4]).toBe(1);
  });
});
