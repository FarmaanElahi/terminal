import type { CustomStudy, PineJSRuntime } from "./types.js";

/**
 * Terminal Smart Candles — High-precision momentum, candle ratio & trend bar colorer.
 */
export function createTerminalSmartCandlesStudy(PineJS?: PineJSRuntime): CustomStudy {
  // Populate self/window globals for main-thread (e.g. Zerodha Kite injection)
  if (typeof self !== "undefined" && PineJS) {
    (self as any).PineJS = PineJS;
    (self as any).Std = PineJS.Std;
  }

  return {
    name: "Terminal Smart Candles",
    metainfo: {
      _metainfoVersion: 51,
      id: "TerminalSmartCandles@tv-basicstudies-1",
      name: "Terminal Smart Candles",
      description: "Terminal Smart Candles",
      shortDescription: "Terminal Smart Candles",
      is_price_study: true,
      linkedToSeries: true,
      isCustomIndicator: true,
      format: { type: "inherit" },
      precision: 2,
      plots: [
        { id: "plot_bar", type: "bar_colorer", palette: "barPalette" },
      ],
      palettes: {
        barPalette: {
          colors: [
            { name: "High CB" },
            { name: "Low CB" },
            { name: "DC2" },
            { name: "DC" },
          ],
          valToIndex: {
            0: 0,
            1: 1,
            2: 2,
            3: 3,
          },
        },
      },
      styles: {},
      defaults: {
        palettes: {
          barPalette: {
            colors: [
              { color: "#0c3299", width: 1, style: 0 },
              { color: "#2196f3", width: 1, style: 0 },
              { color: "#089981", width: 1, style: 0 },
              { color: "#4CAF50", width: 1, style: 0 },
            ],
          },
        },
        styles: {},
        inputs: {
          in_min_change: 4.8,
          in_strong_body_ratio: 0.8,
          in_acceptable_body_ratio: 0.7,
          in_override_change: 9.5,
          in_dc_tolerance: 5.0,
          in_ema_fast: 20,
          in_ema_slow: 50,
        },
      },
      inputs: [
        { id: "in_min_change", name: "Min Change %", type: "float", defval: 4.8, min: 0.1, max: 100, step: 0.1, group: "CB Settings" },
        { id: "in_strong_body_ratio", name: "Strong Body Ratio", type: "float", defval: 0.8, min: 0.1, max: 1.0, step: 0.05, group: "CB Settings" },
        { id: "in_acceptable_body_ratio", name: "Acceptable Body Ratio", type: "float", defval: 0.7, min: 0.1, max: 1.0, step: 0.05, group: "CB Settings" },
        { id: "in_override_change", name: "High CB Override Change %", type: "float", defval: 9.5, min: 0.1, max: 100, step: 0.1, group: "CB Settings" },
        { id: "in_dc_tolerance", name: "DC Open-Low Max % of Body", type: "float", defval: 5.0, min: 0.1, max: 50.0, step: 0.5, group: "DC / Trend Settings" },
        { id: "in_ema_fast", name: "DC2 EMA Fast Length", type: "integer", defval: 20, min: 1, max: 500, step: 1, group: "DC / Trend Settings" },
        { id: "in_ema_slow", name: "DC2 EMA Slow Length", type: "integer", defval: 50, min: 1, max: 500, step: 1, group: "DC / Trend Settings" },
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

        const open = Std.open(this._context);
        const high = Std.high(this._context);
        const low = Std.low(this._context);
        const close = Std.close(this._context);

        const closeS = this._context.new_var(close);
        const prevClose = Number(closeS.get(1));

        // CB & DC Inputs
        const minChange = Number(this._input(0));
        const strongBodyRatio = Number(this._input(1));
        const acceptableBodyRatio = Number(this._input(2));
        const overrideChange = Number(this._input(3));
        const dcTolerancePct = Number(this._input(4));
        const emaFastLen = Math.max(1, Math.floor(Number(this._input(5))));
        const emaSlowLen = Math.max(1, Math.floor(Number(this._input(6))));

        // Standard Change % computation from previous close using Std.change
        const priceChange =
          typeof Std.change === "function"
            ? Std.change(closeS, this._context)
            : (close - prevClose);

        const chg =
          Number.isFinite(prevClose) && prevClose !== 0
            ? (priceChange / prevClose) * 100
            : NaN;

        const body = Math.abs(close - open);
        const totalRange = high - low;
        const bodyRatio = totalRange > 0 ? body / totalRange : 0;
        const isBullish = close >= open && chg > 0;
        const openLowDiff = Math.abs(open - low);

        const emaFast = Std.ema(closeS, emaFastLen, this._context);
        const emaSlow = Std.ema(closeS, emaSlowLen, this._context);

        const isHighCB =
          chg >= overrideChange ||
          (chg >= minChange && bodyRatio >= strongBodyRatio && isBullish) ||
          (chg >= minChange && bodyRatio >= acceptableBodyRatio && open === low && isBullish);
        const isLowCB =
          chg >= minChange && isBullish;
        const isDC2 =
          open === low &&
          chg > 0 &&
          Number.isFinite(emaFast) &&
          Number.isFinite(emaSlow) &&
          emaFast > emaSlow;
        const isDC =
          body > 0 &&
          openLowDiff <= body * (dcTolerancePct / 100) &&
          isBullish;

        const IDX_HIGH_CB = 0;
        const IDX_LOW_CB = 1;
        const IDX_DC2 = 2;
        const IDX_DC = 3;

        let barColor = NaN;
        if (isHighCB) {
          barColor = IDX_HIGH_CB;
        } else if (isLowCB) {
          barColor = IDX_LOW_CB;
        } else if (isDC2) {
          barColor = IDX_DC2;
        } else if (isDC) {
          barColor = IDX_DC;
        }

        return [
          barColor,
        ];
      };
    } as any,
  };
}
