import type { CustomStudy, PineJSRuntime } from "./types.js";

/**
 * Turnover (Cr) — Formatted to 2 decimal places, calculated at (hlc3 * volume) / 1e7.
 * Configured with display: 8 (status line only) and transparency: 100 so it appears
 * in the chart status line / legend without rendering a line on the canvas.
 */
export function createTurnoverStudy(PineJS?: PineJSRuntime): CustomStudy {
  // Populate self/window globals for main-thread (e.g. Zerodha Kite injection)
  if (typeof self !== "undefined" && PineJS) {
    (self as any).PineJS = PineJS;
    (self as any).Std = PineJS.Std;
  }

  return {
    name: "Turnover",
    metainfo: {
      _metainfoVersion: 51,
      id: "Turnover@tv-basicstudies-1",
      name: "Turnover",
      description: "Turnover (Cr)",
      shortDescription: "Turnover",
      is_price_study: true,
      linkedToSeries: true,
      isCustomIndicator: true,
      format: {
        type: "price",
        precision: 2,
      },
      precision: 2,
      plots: [
        {
          id: "plot_turnover",
          type: "line",
          // DISPLAY_STATUS_LINE = 8
          display: 8,
        },
      ],
      styles: {
        plot_turnover: {
          title: "Turnover (Cr)",
          histogramBase: 0,
        },
      },
      defaults: {
        styles: {
          plot_turnover: {
            color: "rgba(0, 0, 0, 0)",
            transparency: 100,
            linewidth: 1,
            linestyle: 0,
            visible: true,
            trackPrice: false,
            display: 8,
          },
        },
        inputs: {},
      },
      inputs: [],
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

        const high = Std.high(this._context);
        const low = Std.low(this._context);
        const close = Std.close(this._context);
        const volume = Std.volume(this._context);

        const hlc3 = (high + low + close) / 3;

        // 1 Crore = 10,000,000 (1e7)
        const turnoverCr = (hlc3 * volume) / 10000000;

        return [turnoverCr];
      };
    } as any,
  };
}
