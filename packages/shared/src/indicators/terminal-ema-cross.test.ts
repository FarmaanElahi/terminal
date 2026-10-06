import { describe, expect, it } from "vitest";
import { createTerminalEmaCrossStudy } from "./terminal-ema-cross.js";
import type { PineJSContext, PineJSRuntime } from "./types.js";

function createMockPineJS(): PineJSRuntime {
  return {
    Std: {
      open: (ctx: any) => ctx._bar.open,
      high: (ctx: any) => ctx._bar.high,
      low: (ctx: any) => ctx._bar.low,
      close: (ctx: any) => ctx._bar.close,
      volume: (ctx: any) => ctx._bar.volume ?? 1000,
      ema: (source: any, length: number, ctx: any) => {
        if (ctx._mockEmaValues && ctx._mockEmaValues[length] !== undefined) {
          return ctx._mockEmaValues[length];
        }
        const val = typeof source === "object" && source?.get ? source.get(0) : source;
        if (!ctx._emaMockState) ctx._emaMockState = {};
        const k = 2 / (length + 1);
        if (ctx._emaMockState[length] === undefined) {
          ctx._emaMockState[length] = val;
        } else {
          ctx._emaMockState[length] = k * val + (1 - k) * ctx._emaMockState[length];
        }
        return ctx._emaMockState[length];
      },
      sma: (source: any) => (typeof source === "object" && source?.get ? source.get(0) : source),
      change: (source: any) => {
        const current = typeof source === "object" && source?.get ? source.get(0) : source;
        const prev = typeof source === "object" && source?.get ? source.get(1) : current;
        return current - prev;
      },
      cross: () => false,
    },
  };
}

function createMockContext(
  bar: { open: number; high: number; low: number; close: number; volume?: number }
): PineJSContext & {
  _bar: any;
  _mockEmaValues?: Record<number, number>;
  nextBar: (newBar: any, mockEmaValues?: Record<number, number>) => void;
  resetCallIndex: () => void;
} {
  const varStore = new Map<number, { current: any; prev: any }>();
  let callIndex = 0;

  const ctx: any = {
    _bar: bar,
    _mockEmaValues: undefined,
    symbol: {
      period: "D",
      info: {
        type: "stock",
      },
    },
    nextBar: (newBar: any, mockEmaValues?: Record<number, number>) => {
      ctx._bar = newBar;
      ctx._mockEmaValues = mockEmaValues;
      callIndex = 0;
      for (const entry of varStore.values()) {
        entry.prev = entry.current;
      }
    },
    resetCallIndex: () => {
      callIndex = 0;
    },
    new_var: (initVal: any) => {
      const idx = callIndex++;
      let entry = varStore.get(idx);
      if (!entry) {
        entry = { current: initVal, prev: initVal };
        varStore.set(idx, entry);
      } else {
        entry.current = initVal;
      }
      return {
        get: (lookback: number = 0) => (lookback === 1 ? entry.prev : entry.current),
        set: (val: any) => {
          entry.current = val;
        },
      };
    },
  };

  return ctx;
}

describe("Terminal EMA Cross Indicator", () => {
  it("has correct metainfo structure with 3 plots and 5 inputs", () => {
    const PineJS = createMockPineJS();
    const study = createTerminalEmaCrossStudy(PineJS);

    expect(study.name).toBe("Terminal EMA Cross");
    expect(study.metainfo.id).toBe("TerminalEmaCross@tv-basicstudies-1");
    expect(study.metainfo.description).toBe("Terminal EMA Cross");
    expect(study.metainfo.shortDescription).toBe("Terminal EMA Cross");

    // 3 plots: Fast EMA line, Slow EMA line, EMA Cross shapes
    expect(study.metainfo.plots).toHaveLength(3);
    expect(study.metainfo.plots.map((p) => p.id)).toEqual([
      "plot_fast_ema",
      "plot_slow_ema",
      "plot_ema_cross",
    ]);

    // Plot styles & defaults
    const styles = study.metainfo.defaults?.styles;
    expect(styles?.plot_fast_ema?.color).toBe("#ff9800");
    expect(styles?.plot_slow_ema?.color).toBe("#4caf50");
    expect(styles?.plot_ema_cross?.color).toBe("#000000");
    expect(styles?.plot_ema_cross?.plottype).toBe("shape_circle");
    expect(styles?.plot_ema_cross?.visible).toBe(true);

    // 5 inputs
    expect(study.metainfo.inputs).toHaveLength(5);
    expect(study.metainfo.inputs?.map((i) => i.id)).toEqual([
      "in_fast_show",
      "in_fast_len",
      "in_slow_show",
      "in_slow_len",
      "in_cross_show",
    ]);

    // Defaults
    const defaults = study.metainfo.defaults?.inputs as any;
    expect(defaults.in_fast_show).toBe(true);
    expect(defaults.in_fast_len).toBe(10);
    expect(defaults.in_slow_show).toBe(true);
    expect(defaults.in_slow_len).toBe(20);
    expect(defaults.in_cross_show).toBe(true);
  });

  it("calculates Fast EMA and Slow EMA and respects visibility toggles", () => {
    const PineJS = createMockPineJS();
    const study = createTerminalEmaCrossStudy(PineJS);
    const instance = new (study.constructor as any)();

    // Both Fast & Slow visible
    const inputValues1: Record<number, any> = {
      0: true,  // showFast
      1: 10,    // fastLen
      2: true,  // showSlow
      3: 20,    // slowLen
      4: true,  // showCross
    };
    const ctx = createMockContext({ open: 100, high: 105, low: 99, close: 104 });
    instance.init(ctx, (i: number) => inputValues1[i]);
    const res1 = instance.main(ctx, (i: number) => inputValues1[i]);

    expect(res1).toHaveLength(3);
    expect(Number.isFinite(res1[0])).toBe(true); // Fast EMA
    expect(Number.isFinite(res1[1])).toBe(true); // Slow EMA

    // Fast EMA hidden, Slow EMA visible
    const inputValues2: Record<number, any> = {
      0: false, // showFast OFF
      1: 10,
      2: true,  // showSlow ON
      3: 20,
      4: true,
    };
    instance.init(ctx, (i: number) => inputValues2[i]);
    const res2 = instance.main(ctx, (i: number) => inputValues2[i]);
    expect(Number.isNaN(res2[0])).toBe(true);  // Fast EMA hidden -> NaN
    expect(Number.isFinite(res2[1])).toBe(true); // Slow EMA visible
  });

  it("only shows EMA cross circle on bullish crossover and returns NaN on cross down", () => {
    const PineJS = createMockPineJS();
    const study = createTerminalEmaCrossStudy(PineJS);
    const instance = new (study.constructor as any)();

    const inputValues: Record<number, any> = {
      0: true, 1: 10, 2: true, 3: 20, 4: true,
    };
    const inputCb = (index: number) => inputValues[index];

    // Bar 1: Fast (100) <= Slow (105) -> No cross
    const ctx = createMockContext({ open: 100, high: 105, low: 95, close: 100 });
    ctx._mockEmaValues = { 10: 100, 20: 105 };
    instance.init(ctx, inputCb);
    const res1 = instance.main(ctx, inputCb);
    expect(Number.isNaN(res1[2])).toBe(true); // No cross on first bar

    // Bar 2: Fast crosses above Slow: Fast = 108, Slow = 106 (Bullish Cross UP)
    ctx.nextBar({ open: 100, high: 110, low: 99, close: 108 }, { 10: 108, 20: 106 });
    const res2 = instance.main(ctx, inputCb);
    expect(Number.isFinite(res2[2])).toBe(true);
    expect(res2[2]).toBe(108); // Emits fast EMA at cross

    // Bar 3: Fast stays above Slow: Fast = 110, Slow = 107 -> No new cross
    ctx.nextBar({ open: 108, high: 112, low: 107, close: 110 }, { 10: 110, 20: 107 });
    const res3 = instance.main(ctx, inputCb);
    expect(Number.isNaN(res3[2])).toBe(true);

    // Bar 4: Fast crosses below Slow: Fast = 102, Slow = 105 (Bearish Cross DOWN)
    ctx.nextBar({ open: 110, high: 110, low: 100, close: 101 }, { 10: 102, 20: 105 });
    const res4 = instance.main(ctx, inputCb);
    // Cross down must NOT show circle -> NaN!
    expect(Number.isNaN(res4[2])).toBe(true);
  });
});
