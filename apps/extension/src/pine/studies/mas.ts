/**
 * MAs — Minimal Multi-EMA Study (10, 20, 50, 200)
 *
 * Implements a lightweight multi-EMA indicator for TradingView Charting Library.
 */

import type { CustomStudy, PineJSContext, PineJSRuntime } from "../types.js";

export function createMAsStudy(PineJS: PineJSRuntime): CustomStudy {
  return {
    name: "MAs",
    metainfo: {
      _metainfoVersion: 51,
      id: "MAs@tv-basicstudies-1",
      name: "MAs",
      description: "MAs",
      shortDescription: "MAs",
      is_price_study: true,
      linkedToSeries: true,
      isCustomIndicator: true,
      format: {
        type: "inherit",
      },
      precision: 2,
      plots: [
        { id: "plot_ema10", type: "line" },
        { id: "plot_ema20", type: "line" },
        { id: "plot_ema50", type: "line" },
        { id: "plot_ema200", type: "line" },
      ],
      styles: {
        plot_ema10: { title: "EMA 10", histogramBase: 0 },
        plot_ema20: { title: "EMA 20", histogramBase: 0 },
        plot_ema50: { title: "EMA 50", histogramBase: 0 },
        plot_ema200: { title: "EMA 200", histogramBase: 0 },
      },
      defaults: {
        styles: {
          plot_ema10: {
            linestyle: 0,
            visible: true,
            linewidth: 2,
            plottype: 0,
            trackPrice: false,
            color: "#2962FF", // Blue
          },
          plot_ema20: {
            linestyle: 0,
            visible: true,
            linewidth: 2,
            plottype: 0,
            trackPrice: false,
            color: "#10B981", // Green
          },
          plot_ema50: {
            linestyle: 0,
            visible: true,
            linewidth: 2,
            plottype: 0,
            trackPrice: false,
            color: "#EF4444", // Red
          },
          plot_ema200: {
            linestyle: 0,
            visible: true,
            linewidth: 2,
            plottype: 0,
            trackPrice: false,
            color: "#F59E0B", // Amber / Gold
          },
        },
        inputs: {
          in_0: 10,
          in_1: 20,
          in_2: 50,
          in_3: 200,
        },
      },
      inputs: [
        { id: "in_0", name: "EMA 1 Length", defval: 10, type: "integer", min: 1, max: 2000 },
        { id: "in_1", name: "EMA 2 Length", defval: 20, type: "integer", min: 1, max: 2000 },
        { id: "in_2", name: "EMA 3 Length", defval: 50, type: "integer", min: 1, max: 2000 },
        { id: "in_3", name: "EMA 4 Length", defval: 200, type: "integer", min: 1, max: 2000 },
      ],
    },
    constructor: function (this: {
      _context?: PineJSContext;
      _input?: (index: number) => unknown;
      main: (ctx: PineJSContext, inputCallback: (index: number) => unknown) => unknown[];
    }) {
      this.main = function (ctx: PineJSContext, inputCallback: (index: number) => unknown) {
        this._context = ctx;
        this._input = inputCallback;

        const len1 = Number(this._input(0)) || 10;
        const len2 = Number(this._input(1)) || 20;
        const len3 = Number(this._input(2)) || 50;
        const len4 = Number(this._input(3)) || 200;

        const Std = PineJS.Std;
        const close = Std.close(this._context);
        const closeSeries = this._context.new_var(close);

        const ema10 = Std.ema(closeSeries, len1, this._context);
        const ema20 = Std.ema(closeSeries, len2, this._context);
        const ema50 = Std.ema(closeSeries, len3, this._context);
        const ema200 = Std.ema(closeSeries, len4, this._context);

        return [ema10, ema20, ema50, ema200];
      };
    } as unknown as CustomStudy["constructor"],
  };
}
