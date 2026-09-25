import type { CustomStudy, PineJSRuntime } from "../types.js";

/**
 * Terminal Smart Candles — High-precision momentum, candle ratio & trend bar colorer
 */
export function createTerminalSmartCandlesStudy(PineJS: PineJSRuntime): CustomStudy {
  const IDX_HIGH_CB = 0;
  const IDX_LOW_CB = 1;
  const IDX_DC2 = 2;
  const IDX_DC = 3;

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
        { id: "plot_ema_1", type: "line" },
        { id: "plot_ema_2", type: "line" },
        { id: "plot_ema_3", type: "line" },
        { id: "plot_ema_4", type: "line" },
        { id: "plot_ema_cross", type: "shapes" },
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
            [IDX_HIGH_CB]: IDX_HIGH_CB,
            [IDX_LOW_CB]: IDX_LOW_CB,
            [IDX_DC2]: IDX_DC2,
            [IDX_DC]: IDX_DC,
          },
        },
      },
      styles: {
        plot_ema_1: {
          title: "EMA 1",
          histogramBase: 0,
        },
        plot_ema_2: {
          title: "EMA 2",
          histogramBase: 0,
        },
        plot_ema_3: {
          title: "EMA 3",
          histogramBase: 0,
        },
        plot_ema_4: {
          title: "EMA 4",
          histogramBase: 0,
        },
        plot_ema_cross: {
          title: "EMA 1/2 Cross",
          location: "Absolute",
          plottype: "shape_circle",
        },
      },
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
        styles: {
          plot_ema_1: {
            color: "#ff9800",
            linewidth: 1,
            linestyle: 0,
            visible: true,
            trackPrice: false,
            transparency: 0,
          },
          plot_ema_2: {
            color: "#4caf50",
            linewidth: 1,
            linestyle: 0,
            visible: true,
            trackPrice: false,
            transparency: 0,
          },
          plot_ema_3: {
            color: "#f23645",
            linewidth: 1,
            linestyle: 0,
            visible: true,
            trackPrice: false,
            transparency: 0,
          },
          plot_ema_4: {
            color: "#2962ff",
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
          in_min_change: 4.8,
          in_strong_body_ratio: 0.8,
          in_acceptable_body_ratio: 0.7,
          in_override_change: 9.5,
          in_dc_tolerance: 5.0,
          in_ema_fast: 20,
          in_ema_slow: 50,
          in_ema1_show: true,
          in_ema1_len: 10,
          in_ema2_show: true,
          in_ema2_len: 20,
          in_ema3_show: true,
          in_ema3_len: 50,
          in_ema4_show: true,
          in_ema4_len: 200,
          in_cross_show: true,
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
        { id: "in_ema1_show", name: "Show EMA 1", type: "bool", defval: true, group: "EMA 1 (#ff9800)" },
        { id: "in_ema1_len", name: "EMA 1 Length", type: "integer", defval: 10, min: 1, max: 2000, step: 1, group: "EMA 1 (#ff9800)" },
        { id: "in_ema2_show", name: "Show EMA 2", type: "bool", defval: true, group: "EMA 2 (#4caf50)" },
        { id: "in_ema2_len", name: "EMA 2 Length", type: "integer", defval: 20, min: 1, max: 2000, step: 1, group: "EMA 2 (#4caf50)" },
        { id: "in_ema3_show", name: "Show EMA 3", type: "bool", defval: true, group: "EMA 3 (#f23645)" },
        { id: "in_ema3_len", name: "EMA 3 Length", type: "integer", defval: 50, min: 1, max: 2000, step: 1, group: "EMA 3 (#f23645)" },
        { id: "in_ema4_show", name: "Show EMA 4", type: "bool", defval: true, group: "EMA 4 (#2962ff)" },
        { id: "in_ema4_len", name: "EMA 4 Length", type: "integer", defval: 200, min: 1, max: 2000, step: 1, group: "EMA 4 (#2962ff)" },
        { id: "in_cross_show", name: "Show EMA 1/2 Cross Circle", type: "bool", defval: true, group: "EMA Cross" },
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

        const open = PineJS.Std.open(this._context);
        const high = PineJS.Std.high(this._context);
        const low = PineJS.Std.low(this._context);
        const close = PineJS.Std.close(this._context);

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

        // EMA Inputs (Chart Timeframe)
        const showEma1 = Boolean(this._input(7));
        const ema1Len = Math.max(1, Math.floor(Number(this._input(8))));
        const showEma2 = Boolean(this._input(9));
        const ema2Len = Math.max(1, Math.floor(Number(this._input(10))));
        const showEma3 = Boolean(this._input(11));
        const ema3Len = Math.max(1, Math.floor(Number(this._input(12))));
        const showEma4 = Boolean(this._input(13));
        const ema4Len = Math.max(1, Math.floor(Number(this._input(14))));
        const showCross = Boolean(this._input(15));

        // 4 EMAs computed on chart timeframe
        const ema1 = PineJS.Std.ema(closeS, ema1Len, this._context);
        const ema2 = PineJS.Std.ema(closeS, ema2Len, this._context);
        const ema3 = PineJS.Std.ema(closeS, ema3Len, this._context);
        const ema4 = PineJS.Std.ema(closeS, ema4Len, this._context);

        // EMA Cross (EMA 1 crossing EMA 2) using PineJS.Std.cross
        const ema1S = this._context.new_var(ema1);
        const ema2S = this._context.new_var(ema2);

        let isCross = false;
        if (typeof PineJS.Std.cross === "function") {
          try {
            isCross = Boolean(PineJS.Std.cross(ema1, ema2, this._context));
          } catch (_e) {
            isCross = Boolean((PineJS.Std.cross as any)(ema1S, ema2S, this._context));
          }
        } else {
          const ema1Prev = Number(ema1S.get(1));
          const ema2Prev = Number(ema2S.get(1));
          const hasCrossData =
            Number.isFinite(ema1) &&
            Number.isFinite(ema2) &&
            Number.isFinite(ema1Prev) &&
            Number.isFinite(ema2Prev);
          isCross =
            hasCrossData &&
            ((ema1Prev <= ema2Prev && ema1 > ema2) ||
             (ema1Prev >= ema2Prev && ema1 < ema2));
        }

        const emaCrossVal = showCross && isCross ? ema1 : NaN;

        // Standard Change % computation from previous close using PineJS.Std.change
        const priceChange =
          typeof PineJS.Std.change === "function"
            ? PineJS.Std.change(closeS, this._context)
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

        const emaFast = emaFastLen === ema2Len ? ema2 : PineJS.Std.ema(closeS, emaFastLen, this._context);
        const emaSlow = emaSlowLen === ema3Len ? ema3 : PineJS.Std.ema(closeS, emaSlowLen, this._context);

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
          showEma1 ? ema1 : NaN,
          showEma2 ? ema2 : NaN,
          showEma3 ? ema3 : NaN,
          showEma4 ? ema4 : NaN,
          emaCrossVal,
        ];
      };
    } as any,
  };
}
