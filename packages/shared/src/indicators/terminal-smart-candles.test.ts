import { describe, expect, it } from "vitest";
import { createTerminalSmartCandlesStudy } from "./terminal-smart-candles.js";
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
): PineJSContext & { _bar: any } {
  return {
    _bar: bar,
    symbol: {
      period: "D",
      info: {
        type: "stock",
      },
    },
    new_var: (initVal: any) => {
      let current = initVal;
      let prev = initVal;
      return {
        get: (lookback: number = 0) => (lookback === 1 ? prev : current),
        set: (val: any) => {
          prev = current;
          current = val;
        },
      };
    },
  };
}

describe("Terminal Smart Candles Indicator (4 EMAs)", () => {
  it("has correct metainfo structure with 4 EMAs and cross circle", () => {
    const PineJS = createMockPineJS();
    const study = createTerminalSmartCandlesStudy(PineJS);

    expect(study.name).toBe("Terminal Smart Candles");
    expect(study.metainfo.id).toBe("TerminalSmartCandles@tv-basicstudies-1");

    // 6 plots: bar colorer + 4 EMAs + EMA Cross
    expect(study.metainfo.plots).toHaveLength(6);
    expect(study.metainfo.plots.map((p) => p.id)).toEqual([
      "plot_bar",
      "plot_ema_1",
      "plot_ema_2",
      "plot_ema_3",
      "plot_ema_4",
      "plot_ema_cross",
    ]);

    // Check EMA styles
    const styles = study.metainfo.defaults?.styles;
    expect(styles?.plot_ema_1?.color).toBe("#ff9800");
    expect(styles?.plot_ema_2?.color).toBe("#4caf50");
    expect(styles?.plot_ema_3?.color).toBe("#f23645");
    expect(styles?.plot_ema_4?.color).toBe("#2962ff");

    // Check defaults
    const defaults = study.metainfo.defaults?.inputs as any;
    expect(defaults.in_ema1_show).toBe(true);
    expect(defaults.in_ema1_len).toBe(10);
    expect(defaults.in_ema2_show).toBe(true);
    expect(defaults.in_ema2_len).toBe(20);
    expect(defaults.in_ema3_show).toBe(true);
    expect(defaults.in_ema3_len).toBe(50);
    expect(defaults.in_ema4_show).toBe(true);
    expect(defaults.in_ema4_len).toBe(200);
    expect(defaults.in_cross_show).toBe(true);

    // 16 inputs total: 7 (CB/DC) + 4*2 (EMAs) + 1 (Cross)
    expect(study.metainfo.inputs).toHaveLength(16);
  });

  it("calculates 4 EMAs and returns results correctly", () => {
    const PineJS = createMockPineJS();
    const study = createTerminalSmartCandlesStudy(PineJS);
    const instance = new (study.constructor as any)();

    const inputValues: Record<number, any> = {
      0: 4.8, 1: 0.8, 2: 0.7, 3: 9.5, 4: 5.0, 5: 20, 6: 50,
      // EMA 1: show, len 10
      7: true, 8: 10,
      // EMA 2: show, len 20
      9: true, 10: 20,
      // EMA 3: show, len 50
      11: true, 12: 50,
      // EMA 4: show, len 200
      13: true, 14: 200,
      // Cross
      15: true,
    };
    const inputCb = (index: number) => inputValues[index];

    const ctx = createMockContext({
      open: 100, high: 105, low: 99, close: 104,
    });
    instance.init(ctx, inputCb);
    const res = instance.main(ctx, inputCb);

    // res: [barColor, ema1, ema2, ema3, ema4, emaCrossVal]
    expect(res).toHaveLength(6);
    expect(Number.isFinite(res[1])).toBe(true); // EMA 1
    expect(Number.isFinite(res[2])).toBe(true); // EMA 2
    expect(Number.isFinite(res[3])).toBe(true); // EMA 3
    expect(Number.isFinite(res[4])).toBe(true); // EMA 4
  });

  it("returns NaN for disabled EMAs", () => {
    const PineJS = createMockPineJS();
    const study = createTerminalSmartCandlesStudy(PineJS);
    const instance = new (study.constructor as any)();

    const inputValues: Record<number, any> = {
      0: 4.8, 1: 0.8, 2: 0.7, 3: 9.5, 4: 5.0, 5: 20, 6: 50,
      // EMA 1: disabled
      7: false, 8: 10,
      // EMA 2: enabled
      9: true, 10: 20,
      // EMA 3: disabled
      11: false, 12: 50,
      // EMA 4: disabled
      13: false, 14: 200,
      15: false,
    };
    const inputCb = (index: number) => inputValues[index];

    const ctx = createMockContext({
      open: 100, high: 105, low: 99, close: 104,
    });
    instance.init(ctx, inputCb);
    const res = instance.main(ctx, inputCb);

    expect(Number.isNaN(res[1])).toBe(true); // EMA 1 disabled -> NaN
    expect(Number.isFinite(res[2])).toBe(true); // EMA 2 enabled
    expect(Number.isNaN(res[3])).toBe(true); // EMA 3 disabled -> NaN
    expect(Number.isNaN(res[4])).toBe(true); // EMA 4 disabled -> NaN
  });
});
