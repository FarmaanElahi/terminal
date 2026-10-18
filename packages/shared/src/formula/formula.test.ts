/**
 * Ported test corpus — mirrors terminal-data/tests/formula/test_formula.py.
 *
 * Each test section maps 1:1 to its Python counterpart to make divergences
 * easy to spot if/when the parent engine evolves.
 */

import { describe, expect, test } from "vitest";

import { FormulaError } from "./errors.js";
import {
  evaluate,
  evaluateScript,
  evaluateLast,
  type OhlcvView,
} from "./evaluator.js";
import { tokenize } from "./lexer.js";
import {
  parse,
  validateScreenerFormula,
  validateAlertFormula,
  validateScriptAlertFormula,
  validatePlotFormula,
  type UserFuncDef,
} from "./parser.js";
import {
  str,
  variable,
  assign,
  ternary,
  alertCondition,
  alertCall,
  script,
  num,
  field,
  shift,
  binop,
  func,
} from "./ast.js";
import { computeLookback } from "./lookback.js";
import { getFunc, canonicalName } from "./functions.js";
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
      (small.high[0] ?? 0) - (small.low[0] ?? 0),
      (small.high[1] ?? 0) - (small.low[1] ?? 0),
      (small.high[2] ?? 0) - (small.low[2] ?? 0),
      (small.high[3] ?? 0) - (small.low[3] ?? 0),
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
    expect(Number.isNaN(r.values[0] ?? NaN)).toBe(true);
    expect(Array.from(r.values as Float64Array).slice(1)).toEqual([103, 108, 112]);
  });

  test("C / C.1 ratio", () => {
    const r = evaluate(parse("C / C.1"), small);
    expect(Number.isNaN(r.values[0] ?? NaN)).toBe(true);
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
      exp[i] = (((small.high[i] ?? 0) - (small.low[i] ?? 0)) / (small.close[i] ?? 0)) * 100;
    }
    const cmp = approxEqual(r.values as Float64Array, exp);
    expect(cmp.ok).toBe(true);
  });

  test("SMA of expression", () => {
    const r = evaluate(parse("SMA(H - L, 14)"), sample);
    const hl = new Float64Array(sample.length);
    for (let i = 0; i < sample.length; i++) hl[i] = (sample.high[i] ?? 0) - (sample.low[i] ?? 0);
    const cmp = approxEqual(r.values as Float64Array, refSMA(hl, 14));
    expect(cmp.ok).toBe(true);
  });

  test("EMA composition (MACD-like)", () => {
    const r = evaluate(parse("EMA(C, 12) - EMA(C, 26)"), sample);
    const e12 = refEMA(sample.close, 12);
    const e26 = refEMA(sample.close, 26);
    const exp = new Float64Array(sample.length);
    for (let i = 0; i < sample.length; i++) exp[i] = (e12[i] ?? 0) - (e26[i] ?? 0);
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
    expect(Number.isFinite(r.values[0] ?? NaN)).toBe(false);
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
    expect(toks[0]?.value).toBe("C");
    expect(toks[1]?.value).toBe(">");
    expect(toks[2]?.value).toBe("100");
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
    for (let i = 0; i < sample.length; i++) hl[i] = (sample.high[i] ?? 0) - (sample.low[i] ?? 0);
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
      exp[i] = ((small.high[i] ?? 0) + (small.low[i] ?? 0) + (small.close[i] ?? 0)) / 3;
    }
    expect(approxEqual(r, exp).ok).toBe(true);
  });

  test("HL2 = (H+L)/2", () => {
    const small = smallOhlcv();
    const r = evaluate(parse("HL2"), small).values as Float64Array;
    const exp = new Float64Array(4);
    for (let i = 0; i < 4; i++) exp[i] = ((small.high[i] ?? 0) + (small.low[i] ?? 0)) / 2;
    expect(approxEqual(r, exp).ok).toBe(true);
  });

  test("OHLC4 = (O+H+L+C)/4", () => {
    const small = smallOhlcv();
    const r = evaluate(parse("OHLC4"), small).values as Float64Array;
    const exp = new Float64Array(4);
    for (let i = 0; i < 4; i++) {
      exp[i] =
        ((small.open[i] ?? 0) + (small.high[i] ?? 0) + (small.low[i] ?? 0) + (small.close[i] ?? 0)) / 4;
    }
    expect(approxEqual(r, exp).ok).toBe(true);
  });

  test("HLC3.5 shifts derived field", () => {
    const sample = sampleOhlcv();
    const hlc3 = new Float64Array(sample.length);
    for (let i = 0; i < sample.length; i++) {
      hlc3[i] = ((sample.high[i] ?? 0) + (sample.low[i] ?? 0) + (sample.close[i] ?? 0)) / 3;
    }
    const r = evaluate(parse("HLC3.5"), sample).values as Float64Array;
    expect(approxEqual(r, refShift(hlc3, 5)).ok).toBe(true);
  });

  test("SMA(HLC3, 20)", () => {
    const sample = sampleOhlcv();
    const hlc3 = new Float64Array(sample.length);
    for (let i = 0; i < sample.length; i++) {
      hlc3[i] = ((sample.high[i] ?? 0) + (sample.low[i] ?? 0) + (sample.close[i] ?? 0)) / 3;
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
    const seed = ((tr[0] ?? 0) + (tr[1] ?? 0) + (tr[2] ?? 0)) / 3;
    expect(out[2]).toBeCloseTo(seed, 10);
    expect(out[3]).toBeCloseTo((seed * 2 + 2) / 3, 10);
  });

  test("conditions compose with AND and work as a last-bar boolean", () => {
    const out = run("CROSSOVER(C, 10) AND V > 500", v);
    expect(out[4]).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Phase 1: AST Constructors & Node Types
// ---------------------------------------------------------------------------

describe("Phase 1: AST constructors", () => {
  test("convenience constructor functions produce expected node shapes", () => {
    expect(str("hello")).toEqual({ kind: "str", value: "hello" });
    expect(variable("fast1")).toEqual({ kind: "var", name: "fast1" });
    expect(assign("x", num(10))).toEqual({
      kind: "assign",
      name: "x",
      expr: { kind: "num", value: 10 },
    });
    expect(assign("x", num(10), true)).toEqual({
      kind: "assign",
      name: "x",
      expr: { kind: "num", value: 10 },
      isReassign: true,
    });
    expect(ternary(field("C"), num(1), num(0))).toEqual({
      kind: "ternary",
      cond: { kind: "field", name: "C" },
      trueExpr: { kind: "num", value: 1 },
      falseExpr: { kind: "num", value: 0 },
    });
    expect(
      alertCondition(binop(">", field("C"), num(100)), "Buy", "Close high", "once_per_bar"),
    ).toEqual({
      kind: "alert",
      condition: {
        kind: "binop",
        op: ">",
        left: { kind: "field", name: "C" },
        right: { kind: "num", value: 100 },
      },
      title: "Buy",
      message: "Close high",
      freq: "once_per_bar",
    });
    expect(alertCall("Take profit", "once_per_bar_close")).toEqual({
      kind: "alert",
      message: "Take profit",
      freq: "once_per_bar_close",
    });
    expect(script([assign("x", num(1))], variable("x"))).toEqual({
      kind: "script",
      statements: [{ kind: "assign", name: "x", expr: { kind: "num", value: 1 } }],
      returns: { kind: "var", name: "x" },
    });
  });
});

// ---------------------------------------------------------------------------
// Phase 1: Lexer Additions
// ---------------------------------------------------------------------------

describe("Phase 1: Lexer additions", () => {
  test("skips single-line comments cleanly", () => {
    const tokens = tokenize("// this is a comment\nC > 100 // trailing comment");
    const types = tokens.map((t) => t.type);
    expect(types).toContain("IDENT");
    expect(types).toContain("OP_GT");
    expect(types).toContain("NUMBER");
  });

  test("skips block comments cleanly", () => {
    const tokens = tokenize("/* block comment */ C /* inside */ > 50");
    const types = tokens.map((t) => t.type);
    expect(types).toEqual(["IDENT", "OP_GT", "NUMBER", "EOF"]);
  });

  test("tokenizes string literals with escapes", () => {
    const tokens = tokenize('"hello world" \'single quoted\' "line\\nbreak"');
    expect(tokens[0]?.type).toBe("STRING");
    expect(tokens[0]?.value).toBe("hello world");
    expect(tokens[1]?.type).toBe("STRING");
    expect(tokens[1]?.value).toBe("single quoted");
    expect(tokens[2]?.type).toBe("STRING");
    expect(tokens[2]?.value).toBe("line\nbreak");
  });

  test("tokenizes new operators: :=, =, [, ], ?, :, ;, \\n", () => {
    const tokens = tokenize("x = 1;\ny := x ? [2] : 3");
    const types = tokens.map((t) => t.type);
    expect(types).toContain("OP_ASSIGN");
    expect(types).toContain("SEMICOLON");
    expect(types).toContain("NEWLINE");
    expect(types).toContain("QUESTION");
    expect(types).toContain("LBRACKET");
    expect(types).toContain("RBRACKET");
    expect(types).toContain("COLON");
  });

  test("tokenizes dotted identifiers as single words", () => {
    const tokens = tokenize("ta.sma(C, 20) + math.round(C)");
    expect(tokens[0]?.type).toBe("IDENT");
    expect(tokens[0]?.value).toBe("TA.SMA");
    expect(tokens[7]?.type).toBe("IDENT");
    expect(tokens[7]?.value).toBe("MATH.ROUND");
  });

  test("consumes suffix shift C.1 as IDENT, DOT, NUMBER", () => {
    const tokens = tokenize("C.1");
    expect(tokens.map((t) => t.type)).toEqual(["IDENT", "DOT", "NUMBER", "EOF"]);
    expect(tokens[0]?.value).toBe("C");
    expect(tokens[1]?.value).toBe(".");
    expect(tokens[2]?.value).toBe("1");
  });
});

// ---------------------------------------------------------------------------
// Phase 1: Shift Shorthand Rules
// ---------------------------------------------------------------------------

describe("Phase 1: Shift shorthand rules", () => {
  test("C1, C21, O1, H1, L1, V1 exclusively shift key OHLCV fields", () => {
    expect(parse("C1")).toEqual(shift(field("C"), 1));
    expect(parse("C21")).toEqual(shift(field("C"), 21));
    expect(parse("O1")).toEqual(shift(field("O"), 1));
    expect(parse("H1")).toEqual(shift(field("H"), 1));
    expect(parse("L1")).toEqual(shift(field("L"), 1));
    expect(parse("V1")).toEqual(shift(field("V"), 1));
  });

  test("non-OHLCV identifiers with digits remain regular variable identifiers", () => {
    const scriptAst = parse("fast1 = 10\nfast1 > 0");
    expect(scriptAst.kind).toBe("script");
    if (scriptAst.kind === "script") {
      expect(scriptAst.statements[0]).toEqual(assign("FAST1", num(10)));
      expect(scriptAst.returns).toEqual(binop(">", variable("FAST1"), num(0)));
    }

    const scriptAst2 = parse("len2 = 20\nlen2 == 20");
    if (scriptAst2.kind === "script") {
      expect(scriptAst2.statements[0]).toEqual(assign("LEN2", num(20)));
      expect(scriptAst2.returns).toEqual(binop("==", variable("LEN2"), num(20)));
    }
  });

  test("dot shift and bracket indexing work on expressions and variables", () => {
    expect(parse("C.1")).toEqual(shift(field("C"), 1));
    expect(parse("close[1]")).toEqual(shift(field("C"), 1));
    expect(parse("(H - L).1")).toEqual(shift(binop("-", field("H"), field("L")), 1));
    expect(parse("(H - L)[2]")).toEqual(shift(binop("-", field("H"), field("L")), 2));

    const varShift = parse("myVar = C\nmyVar.1 > myVar[2]");
    if (varShift.kind === "script") {
      expect(varShift.statements[0]).toEqual(assign("MYVAR", field("C")));
      expect(varShift.returns).toEqual(
        binop(">", shift(variable("MYVAR"), 1), shift(variable("MYVAR"), 2)),
      );
    }
  });

  test("evaluates bracket shifts against sample OHLCV", () => {
    const sample = sampleOhlcv();
    const r1 = evaluate(parse("close[1]"), sample);
    const r2 = evaluate(parse("C.1"), sample);
    const r3 = evaluate(parse("C1"), sample);
    expect(approxEqual(r1.values as Float64Array, r2.values as Float64Array).ok).toBe(true);
    expect(approxEqual(r1.values as Float64Array, r3.values as Float64Array).ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Phase 1: Multi-line Statements & Series Variables
// ---------------------------------------------------------------------------

describe("Phase 1: Multi-line statements and series variables", () => {
  test("parses multi-line statements separated by newline and semicolon", () => {
    const f1 = "fast = EMA(C, 12)\nslow = EMA(C, 26)\nfast > slow";
    const ast1 = parse(f1);
    expect(ast1.kind).toBe("script");
    if (ast1.kind === "script") {
      expect(ast1.statements.length).toBe(2);
      expect(ast1.returns).toBeDefined();
    }

    const f2 = "fast = EMA(C, 12); slow = EMA(C, 26); fast > slow";
    const ast2 = parse(f2);
    expect(ast2.kind).toBe("script");
    if (ast2.kind === "script") {
      expect(ast2.statements.length).toBe(2);
      expect(ast2.returns).toBeDefined();
    }
  });

  test("evaluates script with series variable environment over Float64Array", () => {
    const sample = sampleOhlcv();
    const formula = `
      fast = EMA(C, 12)
      slow = EMA(C, 26)
      diff = fast - slow
      diff > 0
    `;
    const { result } = evaluateScript(parse(formula), sample);
    expect(result).toBeDefined();
    expect(result?.dtype).toBe("bool");

    const direct = evaluate(parse("EMA(C, 12) - EMA(C, 26) > 0"), sample);
    expect(Array.from(result?.values ?? [])).toEqual(Array.from(direct.values));
  });

  test("reassignment := updates the series variable", () => {
    const sample = sampleOhlcv();
    const formula = `
      x = C
      x := x + 10
      x
    `;
    const { result } = evaluateScript(parse(formula), sample);
    expect(result).toBeDefined();
    const expected = evaluate(parse("C + 10"), sample);
    expect(approxEqual(result?.values as Float64Array, expected.values as Float64Array).ok).toBe(
      true,
    );
  });

  test("evaluateLast works on ScriptNode", () => {
    const sample = sampleOhlcv();
    const formula = `
      fast = EMA(C, 10)
      slow = EMA(C, 50)
      fast > slow
    `;
    const val = evaluateLast(parse(formula), sample);
    const directVal = evaluateLast(parse("EMA(C, 10) > EMA(C, 50)"), sample);
    expect(val).toBe(directVal);
  });
});

// ---------------------------------------------------------------------------
// Phase 1: Ternary Operator
// ---------------------------------------------------------------------------

describe("Phase 1: Ternary operator", () => {
  test("parses simple and chained ternaries", () => {
    const ast = parse("C > O ? H : L");
    expect(ast).toEqual(ternary(binop(">", field("C"), field("O")), field("H"), field("L")));

    const chained = parse("C > O ? 1 : C < O ? -1 : 0");
    expect(chained.kind).toBe("ternary");
  });

  test("evaluates ternary vectorised across bars", () => {
    const sample = sampleOhlcv();
    const r = evaluate(parse("C > O ? H : L"), sample);
    expect(r.dtype).toBe("float");
    const arr = r.values as Float64Array;
    for (let i = 0; i < sample.length; i++) {
      const c = sample.close[i] ?? 0;
      const o = sample.open[i] ?? 0;
      const h = sample.high[i] ?? 0;
      const l = sample.low[i] ?? 0;
      const expected = c > o ? h : l;
      expect(arr[i]).toBeCloseTo(expected, 10);
    }
  });
});

// ---------------------------------------------------------------------------
// Phase 1: Alert Handling & Validation
// ---------------------------------------------------------------------------

describe("Phase 1: Alert handling and validation", () => {
  test("parses alertcondition and alert calls with positional and named args", () => {
    const f1 = 'alertcondition(C > 100, "High Price", "Price above 100", "once_per_bar")';
    const ast1 = parse(f1);
    expect(ast1.kind).toBe("script");
    if (ast1.kind === "script") {
      const stmt = ast1.statements[0];
      expect(stmt?.kind).toBe("alert");
      if (stmt?.kind === "alert") {
        expect(stmt.title).toBe("High Price");
        expect(stmt.message).toBe("Price above 100");
        expect(stmt.freq).toBe("once_per_bar");
      }
    }

    const f2 = 'alert("Take Profit", "once_per_bar_close")';
    const ast2 = parse(f2);
    if (ast2.kind === "script") {
      const stmt = ast2.statements[0];
      expect(stmt?.kind).toBe("alert");
      if (stmt?.kind === "alert") {
        expect(stmt.message).toBe("Take Profit");
        expect(stmt.freq).toBe("once_per_bar_close");
      }
    }
  });

  test("evaluateScript extracts fired alerts on latest bar", () => {
    const sample = sampleOhlcv();
    const formula = `
      sig = C > 0
      alertcondition(sig, "Always True", "This will fire")
    `;
    const { events } = evaluateScript(parse(formula), sample);
    expect(events.length).toBe(1);
    expect(events[0]?.title).toBe("Always True");
    expect(events[0]?.message).toBe("This will fire");
    expect(events[0]?.barIndex).toBe(sample.length - 1);
  });

  test("validateScreenerFormula rejects alertcondition and alert", () => {
    expect(() =>
      validateScreenerFormula('alertcondition(C > 100, "Title", "Msg")'),
    ).toThrow(FormulaError);
    expect(() =>
      validateScreenerFormula('alertcondition(C > 100, "Title", "Msg")'),
    ).toThrow(/^FormulaError: alertcondition\(\) and alert\(\) cannot be used in screener filters or columns/);

    expect(() =>
      validateScreenerFormula('alert("Alert message")'),
    ).toThrow(/^FormulaError: alertcondition\(\) and alert\(\) cannot be used in screener filters or columns/);
  });

  test("validateScreenerFormula rejects script with only assignments and no return expression", () => {
    expect(() => validateScreenerFormula("a = 1\nb = 2")).toThrow(FormulaError);
  });

  test("validateScreenerFormula succeeds on valid formula with return expression", () => {
    const ast = validateScreenerFormula("a = EMA(C, 10)\nb = EMA(C, 20)\na > b");
    expect(ast.kind).toBe("script");
  });

  test("validateAlertFormula extracts event definitions", () => {
    const res = validateAlertFormula(`
      buy = CROSSOVER(C, SMA(C, 20))
      alertcondition(buy, "Buy Signal", "Close crossed above SMA 20")
    `);
    expect(res.events.length).toBe(1);
    expect(res.events[0]?.title).toBe("Buy Signal");
    expect(res.events[0]?.message).toBe("Close crossed above SMA 20");
  });

  test("validateAlertFormula throws if formula has only assignments and no condition", () => {
    expect(() => validateAlertFormula("x = 10\ny = 20")).toThrow(FormulaError);
    expect(() => validateAlertFormula("x = 10\ny = 20")).toThrow(
      /^FormulaError: Alert formula has no condition to trigger on/,
    );
  });

  test("validateAlertFormula succeeds on standalone condition", () => {
    const res = validateAlertFormula("CROSSOVER(C, SMA(C, 20))");
    expect(res.events.length).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Phase 1: Comprehensive TA Library & Prefix Stripping
// ---------------------------------------------------------------------------

describe("Phase 1: Comprehensive TA library & prefix stripping", () => {
  const sample = sampleOhlcv();

  test("strips TA. and MATH. prefixes", () => {
    expect(canonicalName("TA.SMA")).toBe("SMA");
    expect(canonicalName("MATH.ROUND")).toBe("ROUND");
    expect(canonicalName("ta.rsi")).toBe("RSI");

    const ast1 = parse("TA.SMA(C, 20)");
    expect(ast1).toEqual(func("SMA", [field("C"), num(20)]));

    const ast2 = parse("MATH.ROUND(C)");
    expect(ast2).toEqual(func("ROUND", [field("C"), num(0)]));
  });

  test("flexible argument count: RSI(14) vs RSI(C, 14)", () => {
    const r1 = evaluate(parse("RSI(14)"), sample);
    const r2 = evaluate(parse("RSI(C, 14)"), sample);
    expect(approxEqual(r1.values as Float64Array, r2.values as Float64Array).ok).toBe(true);
  });

  test("flexible argument count: PIVOTHIGH(5, 5) vs PIVOTHIGH(H, 5, 5)", () => {
    const r1 = evaluate(parse("PIVOTHIGH(5, 5)"), sample);
    const r2 = evaluate(parse("PIVOTHIGH(H, 5, 5)"), sample);
    expect(approxEqual(r1.values as Float64Array, r2.values as Float64Array).ok).toBe(true);
  });

  test("flexible argument count: PIVOTLOW(5, 5) vs PIVOTLOW(L, 5, 5)", () => {
    const r1 = evaluate(parse("PIVOTLOW(5, 5)"), sample);
    const r2 = evaluate(parse("PIVOTLOW(L, 5, 5)"), sample);
    expect(approxEqual(r1.values as Float64Array, r2.values as Float64Array).ok).toBe(true);
  });

  test("moving averages: RMA, WMA, VWMA, HMA, DEMA", () => {
    for (const fn of ["RMA", "WMA", "VWMA", "HMA", "DEMA"]) {
      const res = evaluate(parse(`${fn}(C, 10)`), sample);
      expect(res.dtype).toBe("float");
      const arr = res.values as Float64Array;
      expect(arr.length).toBe(sample.length);
      expect(Number.isNaN(arr[sample.length - 1])).toBe(false);
    }
  });

  test("volatility and bands: STDEV, VARIANCE, TR, ATR, BB_UPPER, BB_LOWER, BBW, KC_UPPER, KC_LOWER, KCW", () => {
    const stdevRes = evaluate(parse("STDEV(C, 20)"), sample);
    const varRes = evaluate(parse("VARIANCE(C, 20)"), sample);
    const trRes = evaluate(parse("TR"), sample);
    const atrRes = evaluate(parse("ATR(14)"), sample);

    expect(stdevRes.dtype).toBe("float");
    expect(varRes.dtype).toBe("float");
    expect(trRes.dtype).toBe("float");
    expect(atrRes.dtype).toBe("float");

    const bbU = evaluate(parse("BB_UPPER(C, 20, 2.0)"), sample);
    const bbL = evaluate(parse("BB_LOWER(C, 20, 2.0)"), sample);
    const bbw = evaluate(parse("BBW(C, 20, 2.0)"), sample);
    expect(bbU.dtype).toBe("float");
    expect(bbL.dtype).toBe("float");
    expect(bbw.dtype).toBe("float");

    const kcU = evaluate(parse("KC_UPPER(C, 20, 1.5)"), sample);
    const kcL = evaluate(parse("KC_LOWER(C, 20, 1.5)"), sample);
    const kcw = evaluate(parse("KCW(C, 20, 1.5)"), sample);
    expect(kcU.dtype).toBe("float");
    expect(kcL.dtype).toBe("float");
    expect(kcw.dtype).toBe("float");
  });

  test("oscillators and momentum: STOCH, CCI, MOM, CMO", () => {
    const stochRes = evaluate(parse("STOCH(14)"), sample);
    const cciRes = evaluate(parse("CCI(20)"), sample);
    const momRes = evaluate(parse("MOM(10)"), sample);
    const cmoRes = evaluate(parse("CMO(14)"), sample);

    expect(stochRes.dtype).toBe("float");
    expect(cciRes.dtype).toBe("float");
    expect(momRes.dtype).toBe("float");
    expect(cmoRes.dtype).toBe("float");
  });

  test("MACD: MACD_LINE, MACD_SIGNAL, MACD_HIST", () => {
    const line = evaluate(parse("MACD_LINE(12, 26)"), sample);
    const signal = evaluate(parse("MACD_SIGNAL(12, 26, 9)"), sample);
    const hist = evaluate(parse("MACD_HIST(12, 26, 9)"), sample);

    expect(line.dtype).toBe("float");
    expect(signal.dtype).toBe("float");
    expect(hist.dtype).toBe("float");

    const lineArr = line.values as Float64Array;
    const sigArr = signal.values as Float64Array;
    const histArr = hist.values as Float64Array;
    const last = sample.length - 1;
    expect(histArr[last]).toBeCloseTo((lineArr[last] ?? 0) - (sigArr[last] ?? 0), 10);
  });

  test("math and utility: CUM, ABS, SQRT, ROUND, NZ, NA, FIXNAN, IFF", () => {
    const cumRes = evaluate(parse("CUM(1)"), sample);
    const cumArr = cumRes.values as Float64Array;
    expect(cumArr[0]).toBe(1);
    expect(cumArr[sample.length - 1]).toBe(sample.length);

    const absRes = evaluate(parse("ABS(-5)"), sample);
    expect((absRes.values as Float64Array)[0]).toBe(5);

    const sqrtRes = evaluate(parse("SQRT(16)"), sample);
    expect((sqrtRes.values as Float64Array)[0]).toBe(4);

    const roundRes = evaluate(parse("ROUND(3.14159, 2)"), sample);
    expect((roundRes.values as Float64Array)[0]).toBe(3.14);

    const nzRes = evaluate(parse("NZ(C.500, 42)"), sample);
    expect((nzRes.values as Float64Array)[0]).toBe(42);

    const naRes = evaluate(parse("NA()"), sample);
    expect(Number.isNaN((naRes.values as Float64Array)[0])).toBe(true);

    const iffRes = evaluate(parse("IFF(C > O, 100, 200)"), sample);
    expect(iffRes.dtype).toBe("float");
  });

  test("bar-count models: zero timestamps or wall-clock dependencies", () => {
    const barView: OhlcvView = {
      length: 10,
      open: new Float64Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]),
      high: new Float64Array([2, 3, 4, 5, 6, 7, 8, 9, 10, 11]),
      low: new Float64Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]),
      close: new Float64Array([1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, 9.5, 10.5]),
      volume: new Float64Array(10).fill(100),
    };
    const res = evaluate(parse("BARSSINCE(C > 5)"), barView);
    const arr = res.values as Float64Array;
    expect(Number.isNaN(arr[0])).toBe(true);
    expect(arr[4]).toBe(0); // bar 4 is 5.5 > 5
    expect(arr[5]).toBe(0); // bar 5 is 6.5 > 5
  });
});

// ---------------------------------------------------------------------------
// Phase 1: Real-world TTM Squeeze and BOS Scripts
// ---------------------------------------------------------------------------

describe("Phase 1: Real-world TTM Squeeze and BOS scripts", () => {
  const sample = sampleOhlcv(200);

  test("evaluates full TTM Squeeze indicator script", () => {
    const ttmScript = `
      // TTM Squeeze indicator in Pine script series syntax
      length = 20
      multBB = 2.0
      multKC = 1.5

      upperBB = BB_UPPER(C, length, multBB)
      lowerBB = BB_LOWER(C, length, multBB)
      upperKC = KC_UPPER(C, length, multKC)
      lowerKC = KC_LOWER(C, length, multKC)

      // Bollinger Bands inside Keltner Channels
      squeezeOn = (lowerBB > lowerKC) AND (upperBB < upperKC)
      squeezeOff = (lowerBB < lowerKC) AND (upperBB > upperKC)

      // Momentum oscillator
      mom = MOM(C, 12)

      squeezeOn
    `;

    const validated = validateScreenerFormula(ttmScript);
    expect(validated.kind).toBe("script");

    const evalResult = evaluate(validated, sample);
    expect(evalResult.dtype).toBe("bool");
    const arr = evalResult.values as Uint8Array;
    expect(arr.length).toBe(200);
    // Verified valid execution with bool values
    expect([0, 1]).toContain(arr[199]);
  });

  test("evaluates Break of Structure (BOS) script with alertcondition", () => {
    const bosScript = `
      // Break of Structure (BOS) alert formula
      leftBars = 5
      rightBars = 5
      ph = PIVOTHIGH(H, leftBars, rightBars)
      pl = PIVOTLOW(L, leftBars, rightBars)

      lastHigh = VALUEWHEN(NOT (ph == 0), ph, 0)
      lastLow = VALUEWHEN(NOT (pl == 0), pl, 0)

      bullishBOS = CROSSOVER(C, lastHigh)
      bearishBOS = CROSSUNDER(C, lastLow)

      alertcondition(bullishBOS, "Bullish BOS", "Price broke swing high structure")
      alertcondition(bearishBOS, "Bearish BOS", "Price broke swing low structure")
    `;

    const validated = validateAlertFormula(bosScript);
    expect(validated.events.length).toBe(2);
    expect(validated.events[0]?.title).toBe("Bullish BOS");
    expect(validated.events[1]?.title).toBe("Bearish BOS");

    const { events } = evaluateScript(validated.ast, sample);
    expect(Array.isArray(events)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Phase 1: Lookback Analysis
// ---------------------------------------------------------------------------

describe("Phase 1: Lookback analysis", () => {
  test("computes lookback on new AST node types and scripts", () => {
    expect(computeLookback(parse("C1"))).toBe(2);
    expect(computeLookback(parse("close[5]"))).toBe(6);
    expect(computeLookback(parse("C > O ? H : L"))).toBe(1);

    const scriptAst = parse(`
      fast = EMA(C, 20)
      slow = EMA(C, 50)
      fast > slow
    `);
    const lb = computeLookback(scriptAst);
    expect(lb).toBeGreaterThanOrEqual(150);
  });

  test("preserves multi-line scripts with inline comments", () => {
    const raw = `
      // Calculate fast and slow EMAs
      fast = EMA(C, 9) // 9 period fast line
      slow = EMA(C, 21) // 21 period slow line
      alertcondition(CROSSOVER(fast, slow), "EMA Cross", "Bullish cross")
    `;
    const { body, params } = preprocess(raw);
    const ast = parse(body, { params });
    expect(ast.kind).toBe("script");
    if (ast.kind === "script") {
      expect(ast.statements.length).toBe(3);
      expect(ast.statements[0]?.kind).toBe("assign");
      expect(ast.statements[1]?.kind).toBe("assign");
      expect(ast.statements[2]?.kind).toBe("alert");
    }
  });
});

describe("Unified Alerts Architecture: Formula Engine Validation & Execution", () => {
  describe("validatePlotFormula", () => {
    test("accepts standard numeric indicator formulas", () => {
      expect(() => validatePlotFormula("RSI(14)")).not.toThrow();
      expect(() => validatePlotFormula("SMA(C, 20)")).not.toThrow();
      expect(() => validatePlotFormula("EMA(C, 9) - EMA(C, 21)")).not.toThrow();
      expect(() => validatePlotFormula("MACD_HIST(C, 12, 26, 9)")).not.toThrow();
      expect(() => validatePlotFormula("ATR(14)")).not.toThrow();
    });

    test("accepts multi-line script returning numeric series", () => {
      const script = `
        fast = EMA(C, 12)
        slow = EMA(C, 26)
        fast - slow
      `;
      expect(() => validatePlotFormula(script)).not.toThrow();
    });

    test("rejects boolean condition expressions", () => {
      expect(() => validatePlotFormula("C > 100")).toThrow(FormulaError);
      expect(() => validatePlotFormula("C > 100")).toThrow(
        /Plot formula must return a numeric value, not a boolean condition/,
      );
      expect(() => validatePlotFormula("CROSSOVER(EMA(C, 9), EMA(C, 21))")).toThrow(
        /Plot formula must return a numeric value, not a boolean condition/,
      );
      expect(() => validatePlotFormula("RSI(14) > 70")).toThrow(
        /Plot formula must return a numeric value, not a boolean condition/,
      );
    });

    test("rejects scripts with alert() calls", () => {
      expect(() => validatePlotFormula('alert("test")')).toThrow(FormulaError);
      expect(() => validatePlotFormula('alert("test")')).toThrow(
        /alert\(\) cannot be used in plot formula/,
      );
      expect(() => validatePlotFormula('alertcondition(C > 100, "T", "M")')).toThrow(
        /alert\(\) cannot be used in plot formula/,
      );
    });

    test("rejects scripts without return expressions", () => {
      expect(() => validatePlotFormula("x = SMA(C, 20)\ny = EMA(C, 50)")).toThrow(
        FormulaError,
      );
      expect(() => validatePlotFormula("x = SMA(C, 20)\ny = EMA(C, 50)")).toThrow(
        /Plot formula has no return expression/,
      );
    });
  });

  describe("validateScriptAlertFormula", () => {
    test("accepts script with alert(condition, message, freq)", () => {
      const script = `
        fast = EMA(C, 9)
        slow = EMA(C, 21)
        alert(CROSSOVER(fast, slow), "Bullish Cross", "once_per_bar")
      `;
      const res = validateScriptAlertFormula(script);
      expect(res.events.length).toBe(1);
      expect(res.events[0]?.message).toBe("Bullish Cross");
      expect(res.events[0]?.freq).toBe("once_per_bar");
    });

    test("accepts script with multiple alert() calls", () => {
      const script = `
        alert(C > H1, "New High", freq="once_per_bar")
        alert(C < L1, "New Low", freq="once_per_bar")
      `;
      const res = validateScriptAlertFormula(script);
      expect(res.events.length).toBe(2);
      expect(res.events[0]?.message).toBe("New High");
      expect(res.events[1]?.message).toBe("New Low");
    });

    test("accepts legacy alertcondition() seamlessly as alert()", () => {
      const script = `
        alertcondition(CROSSOVER(C, 100), "Level 100", "Price crossed above 100", freq="once_per_bar")
      `;
      const res = validateScriptAlertFormula(script);
      expect(res.events.length).toBe(1);
      expect(res.events[0]?.title).toBe("Level 100");
      expect(res.events[0]?.message).toBe("Price crossed above 100");
    });

    test("rejects scripts with zero alert() calls", () => {
      expect(() => validateScriptAlertFormula("x = 10\ny = 20")).toThrow(FormulaError);
      expect(() => validateScriptAlertFormula("x = 10\ny = 20")).toThrow(
        /Script alert must contain at least one alert\(\) call/,
      );
      expect(() => validateScriptAlertFormula("CROSSOVER(C, 100)")).toThrow(
        /Script alert must contain at least one alert\(\) call/,
      );
    });
  });

  describe("evaluateScript with alert() conditions", () => {
    test("fires alert only when condition is true on latest bar", () => {
      const sample = smallOhlcv(); // last bar: close is 115
      const scriptTrue = `
        alert(C > 100, "High Close", "once_per_bar")
      `;
      const resTrue = evaluateScript(parse(scriptTrue), sample);
      expect(resTrue.events.length).toBe(1);
      expect(resTrue.events[0]?.message).toBe("High Close");

      const scriptFalse = `
        alert(C > 500, "Impossible Close", "once_per_bar")
      `;
      const resFalse = evaluateScript(parse(scriptFalse), sample);
      expect(resFalse.events.length).toBe(0);
    });

    test("supports multiple alerts with independent firing", () => {
      const sample = smallOhlcv();
      const script = `
        alert(C > 100, "High Close", "once_per_bar")
        alert(C > 500, "Impossible Close", "once_per_bar")
        alert(V > 0, "Volume Active", "every_time")
      `;
      const res = evaluateScript(parse(script), sample);
      expect(res.events.length).toBe(2);
      expect(res.events[0]?.message).toBe("High Close");
      expect(res.events[1]?.message).toBe("Volume Active");
    });

    test("handles multiline formula with line-continuing operators (AND/OR)", () => {
      const formula = `C/C.1 > 1.03 AND
V / EMAV20 > 1.5 AND 
EMAV30 > 15000 AND
C > 10 AND
(
    EMA(HLC3,20) * SMAV20 > 100000000 OR
    HLC3 * V > 100000000
)`;
      const parsed = parse(formula);
      expect(parsed).toBeDefined();
    });
  });
});


