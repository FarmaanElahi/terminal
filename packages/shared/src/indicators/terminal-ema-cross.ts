import type { CustomStudy, PineJSRuntime } from "./types.js";

/**
 * Terminal EMA Cross (EMA Terminal EMA Cross)
 *
 * Plots Fast EMA and Slow EMA lines with individual visibility toggles,
 * and a Bullish EMA Cross circle indicator marking golden crossovers.
 */
export function createTerminalEmaCrossStudy(PineJS?: PineJSRuntime): CustomStudy {
  // Populate self/window globals for main-thread (e.g. Zerodha Kite injection)
  if (typeof self !== "undefined" && PineJS) {
    (self as any).PineJS = PineJS;
    (self as any).Std = PineJS.Std;
  }

  return {
    name: "Terminal EMA Cross",
    metainfo: {
      _metainfoVersion: 51,
      id: "TerminalEmaCross@tv-basicstudies-1",
      name: "Terminal EMA Cross",
      description: "Terminal EMA Cross",
      shortDescription: "Terminal EMA Cross",
      is_price_study: true,
      linkedToSeries: true,
      isCustomIndicator: true,
      format: { type: "inherit" },
      precision: 2,
      plots: [
        { id: "plot_fast_ema", type: "line" },
        { id: "plot_slow_ema", type: "line" },
        { id: "plot_ema_cross", type: "shapes" },
      ],
      styles: {
        plot_fast_ema: {
          title: "Fast EMA",
          histogramBase: 0,
        },
        plot_slow_ema: {
          title: "Slow EMA",
          histogramBase: 0,
        },
        plot_ema_cross: {
          title: "Bullish EMA Cross",
          location: "Absolute",
          plottype: "shape_circle",
        },
      },
      defaults: {
        styles: {
          plot_fast_ema: {
            color: "#ff9800",
            linewidth: 1,
            linestyle: 0,
            visible: true,
            trackPrice: false,
            transparency: 0,
          },
          plot_slow_ema: {
            color: "#4caf50",
            linewidth: 1,
            linestyle: 0,
            visible: true,
            trackPrice: false,
            transparency: 0,
          },
          plot_ema_cross: {
            color: "#000000",
            textColor: "#000000",
            plottype: "shape_circle",
            location: "Absolute",
            visible: true,
            size: "tiny",
          },
        },
        inputs: {
          in_fast_show: true,
          in_fast_len: 10,
          in_slow_show: true,
          in_slow_len: 20,
          in_cross_show: true,
        },
      },
      inputs: [
        { id: "in_fast_show", name: "Show Fast EMA", type: "bool", defval: true, group: "Fast EMA" },
        { id: "in_fast_len", name: "Fast EMA Length", type: "integer", defval: 10, min: 1, max: 2000, step: 1, group: "Fast EMA" },
        { id: "in_slow_show", name: "Show Slow EMA", type: "bool", defval: true, group: "Slow EMA" },
        { id: "in_slow_len", name: "Slow EMA Length", type: "integer", defval: 20, min: 1, max: 2000, step: 1, group: "Slow EMA" },
        { id: "in_cross_show", name: "Show Bullish EMA Cross Circle", type: "bool", defval: true, group: "EMA Cross" },
      ],
    },
    constructor: function (this: any) {
      this.init = function (this: any, context: any, inputCallback: any) {
        this._context = context;
        this._input = inputCallback;
      };

      this.main = function (this: any, context: any, inputCallback: any) {
        this._context = context;
        this._input = inputCallback;

        /**
         * WHY self.Std / self.PineJS.Std:
         * In TradingView Charting Library with workers enabled, TradingView serializes `constructor.toString()`
         * and evaluates it inside a Web Worker via importScripts().
         * In production builds, bundlers minify lexical parameter names (e.g. `PineJS` -> `t`), severing closures.
         * TradingView's Web Worker explicitly defines `self.PineJS = { Std: St }` and `self.Std = St`.
         * Resolving from `self.Std` / `self.PineJS.Std` bypasses lexical minification because property accesses
         * on `self` are never mangled by the bundler.
         */
        const g: any = typeof self !== "undefined" ? self : typeof globalThis !== "undefined" ? globalThis : {};
        const Std = g.Std || g.PineJS?.Std || PineJS?.Std;

        const close = Std.close(this._context);
        const closeS = this._context.new_var(close);

        // Inputs
        const showFast = Boolean(this._input(0));
        const fastLen = Math.max(1, Math.floor(Number(this._input(1))));
        const showSlow = Boolean(this._input(2));
        const slowLen = Math.max(1, Math.floor(Number(this._input(3))));
        const showCross = Boolean(this._input(4));

        // Fast & Slow EMAs
        const fastEma = Std.ema(closeS, fastLen, this._context);
        const slowEma = Std.ema(closeS, slowLen, this._context);

        // EMA Cross Up (Bullish Golden Cross: Fast EMA crossing above Slow EMA, no cross down)
        const fastEmaS = this._context.new_var(fastEma);
        const slowEmaS = this._context.new_var(slowEma);
        const fastPrev = Number(fastEmaS.get(1));
        const slowPrev = Number(slowEmaS.get(1));
        const hasCrossData =
          Number.isFinite(fastEma) &&
          Number.isFinite(slowEma) &&
          Number.isFinite(fastPrev) &&
          Number.isFinite(slowPrev);

        let isCrossUp = false;
        if (typeof Std.crossover === "function") {
          try {
            isCrossUp = Boolean(Std.crossover(fastEma, slowEma, this._context));
          } catch (_e) {
            try {
              isCrossUp = Boolean((Std.crossover as any)(fastEmaS, slowEmaS, this._context));
            } catch (_e2) {
              isCrossUp = hasCrossData && fastPrev <= slowPrev && fastEma > slowEma;
            }
          }
        } else {
          isCrossUp = hasCrossData && fastPrev <= slowPrev && fastEma > slowEma;
        }

        const fastVal = showFast ? fastEma : NaN;
        const slowVal = showSlow ? slowEma : NaN;
        const crossVal = showCross && isCrossUp ? fastEma : NaN;

        return [
          fastVal,
          slowVal,
          crossVal,
        ];
      };
    } as any,
  };
}
