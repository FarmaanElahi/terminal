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

describe("Terminal Smart Candles Indicator (Pure Candle Colorer)", () => {
  it("has correct metainfo structure with 1 plot (bar colorer) and 7 inputs", () => {
    const PineJS = createMockPineJS();
    const study = createTerminalSmartCandlesStudy(PineJS);

    expect(study.name).toBe("Terminal Smart Candles");
    expect(study.metainfo.id).toBe("TerminalSmartCandles@tv-basicstudies-1");

    // 1 plot: bar colorer only
    expect(study.metainfo.plots).toHaveLength(1);
    expect(study.metainfo.plots[0]?.id).toBe("plot_bar");
    expect(study.metainfo.plots[0]?.type).toBe("bar_colorer");

    // Check palettes
    expect(study.metainfo.palettes?.barPalette?.colors).toHaveLength(4);

    // 7 inputs total: 4 (CB) + 3 (DC/Trend)
    expect(study.metainfo.inputs).toHaveLength(7);
    expect(study.metainfo.inputs?.map((i) => i.id)).toEqual([
      "in_min_change",
      "in_strong_body_ratio",
      "in_acceptable_body_ratio",
      "in_override_change",
      "in_dc_tolerance",
      "in_ema_fast",
      "in_ema_slow",
    ]);

    // Check defaults
    const defaults = study.metainfo.defaults?.inputs as any;
    expect(defaults.in_min_change).toBe(4.8);
    expect(defaults.in_strong_body_ratio).toBe(0.8);
    expect(defaults.in_override_change).toBe(9.5);
    expect(defaults.in_dc_tolerance).toBe(5.0);
    expect(defaults.in_ema_fast).toBe(20);
    expect(defaults.in_ema_slow).toBe(50);
  });

  it("calculates candle coloring and returns 1-element array [barColor]", () => {
    const PineJS = createMockPineJS();
    const study = createTerminalSmartCandlesStudy(PineJS);
    const instance = new (study.constructor as any)();

    const inputValues: Record<number, any> = {
      0: 4.8, 1: 0.8, 2: 0.7, 3: 9.5, 4: 5.0, 5: 20, 6: 50,
    };
    const inputCb = (index: number) => inputValues[index];

    // Bar 1: Base bar (close: 100)
    const ctx = createMockContext({
      open: 100, high: 100, low: 100, close: 100,
    });
    instance.init(ctx, inputCb);
    const res1 = instance.main(ctx, inputCb);
    expect(res1).toHaveLength(1);

    // Bar 2: Strong High CB (+10% move, body ratio 0.8+)
    // Prev close: 100. Open: 101, Low: 100.5, High: 110.5, Close: 110 (+10%)
    ctx.nextBar({
      open: 101, high: 110.5, low: 100.5, close: 110,
    });
    const res2 = instance.main(ctx, inputCb);
    expect(res2).toHaveLength(1);
    // Index 0 is High CB (palette index 0)
    expect(res2[0]).toBe(0);
  });
});
