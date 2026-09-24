/**
 * Zerodha Kite — TradingView Charting Library Interceptor (MAIN world)
 *
 * Runs at document_start in the MAIN page execution context.
 * Traps window.TradingView and TradingView.widget before Zerodha's initialization scripts execute,
 * chaining Zerodha's custom indicators getter with the Smart Candle Classifier indicator.
 */

(function () {
  "use strict";

  if (window.__kiteTvInterceptorInstalled) {
    return;
  }
  window.__kiteTvInterceptorInstalled = true;

  console.log("%c[KiteIndicatorEngine]%c Interceptor loaded at document_start in MAIN world.", "color: #3b82f6; font-weight: bold;", "");

  const CONFIG_KEY = "kite_indicator_engine_config_v1";

  // Classification indices
  const IDX = {
    HIGH_CB: 0,
    CB: 1,
    DEMAND_CANDLE: 2,
    RMV_CONTRACTION: 3,
    POOR_CONTRACTION: 4,
  };

  // Color constants
  const DEF_COLOR_HIGH_CB = "#0000FF";
  const DEF_COLOR_CB = "#2196F3";
  const DEF_COLOR_DEMAND_CANDLE = "#4D9650";
  const DEF_COLOR_RMV_CONTRACTION = "#787B86";
  const DEF_COLOR_POOR_CONTRACTION = "#550E0E";
  const DEF_COLOR_EMA_CROSS = "#000000";

  /**
   * RMV (Range Multiverse Volatility) Score Calculation
   */
  function computeRmvScore(PineJS, context, highS, lowS, closeS, loopback) {
    const high2 = PineJS.Std.highest(highS, 2, context);
    const lowOfHigh2 = PineJS.Std.lowest(highS, 2, context);
    const close2 = PineJS.Std.highest(closeS, 2, context);
    const lowClose2 = PineJS.Std.lowest(closeS, 2, context);
    const highOfLow2 = PineJS.Std.highest(lowS, 2, context);
    const low2 = PineJS.Std.lowest(lowS, 2, context);

    const invalid2p =
      !Number.isFinite(lowClose2) ||
      lowClose2 === 0 ||
      !Number.isFinite(low2) ||
      low2 === 0;
    const term1_2p = invalid2p ? NaN : ((high2 - lowOfHigh2) / lowClose2) * 100;
    const term2_2p = invalid2p ? NaN : ((close2 - lowClose2) / lowClose2) * 100;
    const term3_2p = invalid2p ? NaN : ((highOfLow2 - low2) / low2) * 100;
    const avg2p = (term1_2p + 1.5 * term2_2p + term3_2p) / 3;

    const high3 = PineJS.Std.highest(highS, 3, context);
    const lowOfHigh3 = PineJS.Std.lowest(highS, 3, context);
    const close3 = PineJS.Std.highest(closeS, 3, context);
    const lowClose3 = PineJS.Std.lowest(closeS, 3, context);

    const invalid3p = !Number.isFinite(lowClose3) || lowClose3 === 0;
    const term1_3p = invalid3p ? NaN : ((high3 - lowOfHigh3) / lowClose3) * 100;
    const term2_3p = invalid3p
      ? NaN
      : 1.5 * ((close3 - lowClose3) / lowClose3) * 100;
    const avg3p = (term1_3p + term2_3p) / 2;

    const combinedAvg = (3 * avg2p + avg3p) / 4;
    const combinedS = context.new_var(combinedAvg);
    const highestCombined = PineJS.Std.highest(combinedS, loopback, context);
    const lowestCombined = PineJS.Std.lowest(combinedS, loopback, context);

    const denom = highestCombined - lowestCombined;
    if (!Number.isFinite(denom) || denom === 0) return NaN;
    return ((combinedAvg - lowestCombined) / denom) * 100;
  }

  /**
   * Convert timeframe unit + value to minutes
   */
  function tfToMinutes(unit, value) {
    const n = Number.isFinite(value) ? Math.max(1, Math.floor(value)) : 1;
    switch (String(unit)) {
      case "Minute":
        return n;
      case "Hour":
        return n * 60;
      case "Day":
        return n * 60 * 24;
      case "Week":
        return n * 60 * 24 * 7;
      case "Month":
        return n * 60 * 24 * 30;
      default:
        return NaN;
    }
  }

  /**
   * Bucket key for higher-timeframe alignment
   */
  function htfBucketKey(barTimeMs, maTfMin) {
    if (
      !Number.isFinite(barTimeMs) ||
      !Number.isFinite(maTfMin) ||
      maTfMin <= 0
    ) {
      return null;
    }
    if (maTfMin % 1440 === 0) {
      const days = maTfMin / 1440;
      return Math.floor(barTimeMs / (days * 86_400_000));
    }
    if (maTfMin % 10080 === 0) {
      const weeks = maTfMin / 10080;
      return Math.floor((barTimeMs + 3 * 86_400_000) / (weeks * 7 * 86_400_000));
    }
    if (maTfMin % 43200 === 0) {
      const months = maTfMin / 43200;
      const d = new Date(barTimeMs);
      return Math.floor((d.getUTCFullYear() * 12 + d.getUTCMonth()) / months);
    }
    return Math.floor(barTimeMs / (maTfMin * 60_000));
  }

  function smaArray(values, length) {
    if (!values || values.length < length) return NaN;
    let sum = 0;
    for (let i = values.length - length; i < values.length; i++) sum += values[i];
    return sum / length;
  }

  function emaArray(values, length) {
    if (!values || values.length < length) return NaN;
    const k = 2 / (length + 1);
    let sum = 0;
    for (let i = 0; i < length; i++) sum += values[i];
    let ema = sum / length;
    for (let i = length; i < values.length; i++) {
      ema = values[i] * k + ema * (1 - k);
    }
    return ema;
  }

  function emaArrayLive(closes, current, length) {
    if (!Number.isFinite(current)) return emaArray(closes, length);
    const closed = emaArray(closes, length);
    if (!Number.isFinite(closed)) return NaN;
    const k = 2 / (length + 1);
    return k * current + (1 - k) * closed;
  }

  function smaArrayLive(closes, current, length) {
    if (!Number.isFinite(current)) return smaArray(closes, length);
    if (!closes || closes.length + 1 < length) return NaN;
    let sum = current;
    const start = closes.length - (length - 1);
    for (let i = start; i < closes.length; i++) sum += closes[i];
    return sum / length;
  }

  function chartPeriodToMinutes(period) {
    const p = String(period || "").toUpperCase().trim();
    if (!p) return NaN;
    if (/^\d+$/.test(p)) return parseInt(p, 10);
    const m = p.match(/^(\d+)?([SHDWM])$/);
    if (!m) return NaN;
    const num = m[1] ? parseInt(m[1], 10) : 1;
    switch (m[2]) {
      case "S":
        return num / 60;
      case "H":
        return num * 60;
      case "D":
        return num * 60 * 24;
      case "W":
        return num * 60 * 24 * 7;
      case "M":
        return num * 60 * 24 * 30;
      default:
        return NaN;
    }
  }

  function isFridayBar(PineJS, ctx, barTimeMs) {
    try {
      const v = PineJS.Std.dayofweek(ctx);
      if (v >= 1 && v <= 7) return v === 6;
    } catch (_e) {}
    try {
      const v = PineJS.Std.dayofweek(barTimeMs, ctx);
      if (v >= 1 && v <= 7) return v === 6;
    } catch (_e) {}
    try {
      return new Date(barTimeMs).getUTCDay() === 5;
    } catch (_e) {}
    return false;
  }

  function isLastBarInHtfBucket(PineJS, ctx, barTimeMs, maTfMin) {
    if (!Number.isFinite(maTfMin) || maTfMin <= 0) return false;
    if (maTfMin % 10080 === 0) return isFridayBar(PineJS, ctx, barTimeMs);
    return false;
  }

  /**
   * Smart Candle Classifier Study Definition
   * Direct port from apps/web/src/client/chart/indicators/custom-indicators.ts
   */
  function buildCandleClassifier(PineJS) {
    const TF_OPTIONS = ["Current", "Minute", "Hour", "Day", "Week", "Month"];
    const TF_RANGE_OPTIONS = ["Minute", "Hour", "Day", "Week", "Month"];
    const TYPE_OPTIONS = ["EMA", "SMA"];
    const VIS_OPTIONS = ["All", "Specific"];
    const MA_DEFAULTS = [
      { length: 10, color: "#F59E0B", defaultEnabled: true },
      { length: 20, color: "#10B981", defaultEnabled: true },
      { length: 50, color: "#EF4444", defaultEnabled: true },
      { length: 200, color: "#2196F3", defaultEnabled: true },
      { length: 5, color: "#FCD34D", defaultEnabled: false },
      { length: 9, color: "#6EE7B7", defaultEnabled: false },
      { length: 21, color: "#FCA5A5", defaultEnabled: false },
      { length: 100, color: "#93C5FD", defaultEnabled: false },
      { length: 150, color: "#C4B5FD", defaultEnabled: false },
      { length: 300, color: "#F9A8D4", defaultEnabled: false },
    ];

    const maInputs = [];
    const maInputDefaults = {};
    const maPlots = [];
    const maDefaultStyles = {};
    const maStyles = {};

    for (let i = 0; i < MA_DEFAULTS.length; i++) {
      const n = i + 1;
      const d = MA_DEFAULTS[i];
      const group = "MA " + n;
      const plotId = "plot_ma" + n;
      maPlots.push({ id: plotId, type: "line" });
      maDefaultStyles[plotId] = {
        color: d.color,
        linewidth: 2,
        plottype: 0,
        visible: true,
        trackPrice: false,
        transparency: 0,
      };
      maStyles[plotId] = { title: "MA " + n, histogramBase: 0 };
      maInputs.push(
        { id: "ma" + n + "_enabled", name: "MA " + n, defval: d.defaultEnabled, type: "bool", group },
        { id: "ma" + n + "_length", name: "Length", defval: d.length, type: "integer", min: 1, max: 5000, group },
        { id: "ma" + n + "_type", name: "Type", defval: "EMA", type: "text", options: TYPE_OPTIONS, group },
        { id: "ma" + n + "_tf_unit", name: "Calc Timeframe", defval: "Current", type: "text", options: TF_OPTIONS, group },
        { id: "ma" + n + "_tf_value", name: "Calc Timeframe Value", defval: 1, type: "integer", min: 1, max: 1000, group },
        { id: "ma" + n + "_visibility", name: "Visibility", defval: "All", type: "text", options: VIS_OPTIONS, group },
        { id: "ma" + n + "_min_tf_unit", name: "Min Visible TF", defval: "Minute", type: "text", options: TF_RANGE_OPTIONS, group },
        { id: "ma" + n + "_min_tf_value", name: "Min Visible Value", defval: 1, type: "integer", min: 1, max: 1000, group },
        { id: "ma" + n + "_max_tf_unit", name: "Max Visible TF", defval: "Month", type: "text", options: TF_RANGE_OPTIONS, group },
        { id: "ma" + n + "_max_tf_value", name: "Max Visible Value", defval: 12, type: "integer", min: 1, max: 1000, group }
      );
      maInputDefaults["ma" + n + "_enabled"] = d.defaultEnabled;
      maInputDefaults["ma" + n + "_length"] = d.length;
      maInputDefaults["ma" + n + "_type"] = "EMA";
      maInputDefaults["ma" + n + "_tf_unit"] = "Current";
      maInputDefaults["ma" + n + "_tf_value"] = 1;
      maInputDefaults["ma" + n + "_visibility"] = "All";
      maInputDefaults["ma" + n + "_min_tf_unit"] = "Minute";
      maInputDefaults["ma" + n + "_min_tf_value"] = 1;
      maInputDefaults["ma" + n + "_max_tf_unit"] = "Month";
      maInputDefaults["ma" + n + "_max_tf_value"] = 12;
    }

    return {
      name: "Smart Candle Classifier",
      metainfo: {
        _metainfoVersion: 51,
        id: "SmartCandleClassifier@tv-basicstudies-1",
        name: "Smart Candle Classifier",
        description: "Smart Candle Classifier",
        shortDescription: "Smart Candle",
        is_price_study: true,
        linkedToSeries: true,
        isCustomIndicator: true,
        format: { type: "inherit" },
        precision: 2,
        plots: [
          { id: "plot_bar", type: "bar_colorer", palette: "barPalette" },
          ...maPlots,
          { id: "plot_ema_cross", type: "shapes" },
        ],
        palettes: {
          barPalette: {
            colors: [
              { name: "High CB" },
              { name: "CB" },
              { name: "Demand Candle" },
              { name: "RMV Contraction" },
              { name: "Poor Contraction" },
            ],
            valToIndex: {
              [IDX.HIGH_CB]: IDX.HIGH_CB,
              [IDX.CB]: IDX.CB,
              [IDX.DEMAND_CANDLE]: IDX.DEMAND_CANDLE,
              [IDX.RMV_CONTRACTION]: IDX.RMV_CONTRACTION,
              [IDX.POOR_CONTRACTION]: IDX.POOR_CONTRACTION,
            },
          },
        },
        defaults: {
          palettes: {
            barPalette: {
              colors: [
                { color: DEF_COLOR_HIGH_CB, width: 1, style: 0 },
                { color: DEF_COLOR_CB, width: 1, style: 0 },
                { color: DEF_COLOR_DEMAND_CANDLE, width: 1, style: 0 },
                { color: DEF_COLOR_RMV_CONTRACTION, width: 1, style: 0 },
                { color: DEF_COLOR_POOR_CONTRACTION, width: 1, style: 0 },
              ],
            },
          },
          styles: Object.assign({}, maDefaultStyles, {
            plot_ema_cross: {
              color: DEF_COLOR_EMA_CROSS,
              textColor: DEF_COLOR_EMA_CROSS,
              plottype: "shape_circle",
              location: "Absolute",
              visible: true,
              size: "tiny",
            },
          }),
          inputs: Object.assign(
            {},
            maInputDefaults,
            {
              ema_cross_enabled: true,
              ema_cross_length1: 10,
              ema_cross_length2: 20,
            },
            {
              price_action_color_contraction_enable: true,
              rmv_loopback: 14,
              rmv_min: 0,
              rmv_enable_indices: false,
              enable_high_cb: true,
              enable_cb: true,
              enable_contraction: true,
              enable_ema_bounce: true,
              demand_ema1_length: 10,
              demand_ema2_length: 20,
              demand_ema3_length: 50,
              atr_length: 14,
              avg_vol_length: 20,
              cb_atr_mult: 1.0,
              cb_daily_chg_threshold: 3,
              high_cb_atr_mult: 1.0,
              high_cb_closing_rng_threshold: 66,
              high_cb_daily_chg_threshold: 9.5,
              good_quality_open_threshold: -5,
              poor_contraction_atr_mult: 1.1,
            }
          ),
        },
        styles: Object.assign({}, maStyles, {
          plot_ema_cross: {
            title: "EMA Cross",
            text: "",
            location: "Absolute",
            plottype: "shape_circle",
          },
        }),
        inputs: [
          ...maInputs,
          { id: "ema_cross_enabled", name: "EMA Cross", defval: true, type: "bool", group: "EMA Cross" },
          { id: "ema_cross_length1", name: "Short Length", defval: 10, type: "integer", min: 1, max: 5000, group: "EMA Cross" },
          { id: "ema_cross_length2", name: "Long Length", defval: 20, type: "integer", min: 1, max: 5000, group: "EMA Cross" },
          { id: "price_action_color_contraction_enable", name: "Tightness", defval: true, type: "bool", group: "Candle Coloring" },
          { id: "rmv_loopback", name: "Contraction Check Loopback", defval: 14, type: "integer", min: 2, max: 500, group: "Candle Coloring" },
          { id: "rmv_min", name: "Contraction Check Threshold", defval: 0, type: "float", min: -100.0, max: 100.0, step: 0.1, group: "Candle Coloring" },
          { id: "rmv_enable_indices", name: "Contraction enabled for indices", defval: false, type: "bool", group: "Candle Coloring" },
          { id: "enable_high_cb", name: "High CB", defval: true, type: "bool", group: "Candle Coloring" },
          { id: "enable_cb", name: "CB", defval: true, type: "bool", group: "Candle Coloring" },
          { id: "enable_contraction", name: "Contraction", defval: true, type: "bool", group: "Candle Coloring" },
          { id: "enable_ema_bounce", name: "Demand Candle", defval: true, type: "bool", group: "Candle Coloring" },
          { id: "demand_ema1_length", name: "Demand Candle EMA 1 Length", defval: 10, type: "integer", min: 1, max: 5000, group: "Candle Coloring" },
          { id: "demand_ema2_length", name: "Demand Candle EMA 2 Length", defval: 20, type: "integer", min: 1, max: 5000, group: "Candle Coloring" },
          { id: "demand_ema3_length", name: "Demand Candle EMA 3 Length", defval: 50, type: "integer", min: 1, max: 5000, group: "Candle Coloring" },
          { id: "atr_length", name: "ATR Length", defval: 14, type: "integer", min: 1, max: 500, group: "Candle Coloring" },
          { id: "avg_vol_length", name: "Avg Volume Length", defval: 20, type: "integer", min: 1, max: 500, group: "Candle Coloring" },
          { id: "cb_atr_mult", name: "CB ATR Multiplier", defval: 1.0, type: "float", min: 0.1, max: 10.0, step: 0.1, group: "Candle Coloring" },
          { id: "cb_daily_chg_threshold", name: "CB Daily Change %", defval: 3, type: "float", min: 0.0, max: 100.0, step: 0.1, group: "Candle Coloring" },
          { id: "high_cb_atr_mult", name: "High CB ATR Multiplier", defval: 1.0, type: "float", min: 0.1, max: 10.0, step: 0.1, group: "Candle Coloring" },
          { id: "high_cb_closing_rng_threshold", name: "High CB Closing Range %", defval: 66, type: "float", min: 0.0, max: 100.0, step: 1.0, group: "Candle Coloring" },
          { id: "high_cb_daily_chg_threshold", name: "High CB Daily Big Move %", defval: 9.5, type: "float", min: 0.0, max: 100.0, step: 0.1, group: "Candle Coloring" },
          { id: "good_quality_open_threshold", name: "Good Open Threshold %", defval: -5, type: "float", min: -100.0, max: 0.0, step: 0.1, group: "Candle Coloring" },
          { id: "poor_contraction_atr_mult", name: "Poor Contraction ATR Mult", defval: 1.1, type: "float", min: 0.1, max: 10.0, step: 0.1, group: "Candle Coloring" },
        ],
      },
      constructor: function () {
        this.main = function (ctx, inputs) {
          this._context = ctx;
          this._input = inputs;

          // Candle coloring inputs (103-122).
          const tightnessEnabled = this._input(103);
          const rmvLoopback = this._input(104);
          const rmvMin = this._input(105);
          const rmvEnableIndices = this._input(106);
          const enableHighCB = this._input(107);
          const enableCB = this._input(108);
          const enableContraction = this._input(109);
          const enableEmaBounce = this._input(110);
          const demandLen1 = Math.max(1, Math.floor(this._input(111)));
          const demandLen2 = Math.max(1, Math.floor(this._input(112)));
          const demandLen3 = Math.max(1, Math.floor(this._input(113)));
          const atrLength = Math.max(1, Math.floor(this._input(114)));
          const avgVolLength = Math.max(1, Math.floor(this._input(115)));
          const cbAtrMult = this._input(116);
          const cbDailyChgThreshold = this._input(117);
          const highCbAtrMult = this._input(118);
          const highCbClosingRngThreshold = this._input(119);
          const highCbDailyChgThreshold = this._input(120);
          const goodQualityOpenThreshold = this._input(121);
          const poorContractionAtrMult = this._input(122);

          const close = PineJS.Std.close(this._context);
          const open = PineJS.Std.open(this._context);
          const high = PineJS.Std.high(this._context);
          const low = PineJS.Std.low(this._context);
          const vol = PineJS.Std.volume(this._context);

          const highS = this._context.new_var(high);
          const lowS = this._context.new_var(low);
          const closeS = this._context.new_var(close);
          const volS = this._context.new_var(vol);
          const prevClose = closeS.get(1);
          const chg =
            Number.isFinite(prevClose) && prevClose !== 0
              ? ((close - prevClose) / prevClose) * 100
              : NaN;

          // Demand Candle EMAs
          const demandEma1 = PineJS.Std.ema(closeS, demandLen1, this._context);
          const demandEma2 = PineJS.Std.ema(closeS, demandLen2, this._context);
          const demandEma3 = PineJS.Std.ema(closeS, demandLen3, this._context);
          const demandEma1S = this._context.new_var(demandEma1);
          const demandEma2S = this._context.new_var(demandEma2);
          const demandEma3S = this._context.new_var(demandEma3);

          const atr = PineJS.Std.atr(atrLength, this._context);
          const atrPct =
            Number.isFinite(atr) && close !== 0 ? (atr / close) * 100 : NaN;
          const avgVol = PineJS.Std.sma(volS, avgVolLength, this._context);
          const aboveAvgVol = Number.isFinite(avgVol) && vol > avgVol;

          const period = String(this._context?.symbol?.period ?? "").toUpperCase();
          const isDailyTimeframe = period === "D" || period === "1D";

          const hlRange = high - low;
          const closingRng =
            Number.isFinite(hlRange) && hlRange !== 0
              ? ((close - low) / hlRange) * 100
              : NaN;
          const goodQualityOpen =
            Number.isFinite(low) && low !== 0
              ? (open / low - 1) * 100 > goodQualityOpenThreshold
              : false;

          const isCB =
            Number.isFinite(chg) &&
            ((Number.isFinite(atrPct) && chg > atrPct * cbAtrMult) ||
              (isDailyTimeframe && chg > cbDailyChgThreshold)) &&
            goodQualityOpen;
          const isHighCB =
            (Number.isFinite(atrPct) &&
              Number.isFinite(chg) &&
              chg > atrPct * highCbAtrMult &&
              Number.isFinite(closingRng) &&
              closingRng > highCbClosingRngThreshold &&
              goodQualityOpen) ||
            (isDailyTimeframe &&
              Number.isFinite(chg) &&
              chg > highCbDailyChgThreshold);
          const isPoorContraction =
            Number.isFinite(chg) &&
            Number.isFinite(atrPct) &&
            chg < 0 &&
            Math.abs(chg) > atrPct * poorContractionAtrMult &&
            aboveAvgVol;

          const lowPrev = lowS.get(1);
          const demandEma1Prev = demandEma1S.get(1);
          const demandEma2Prev = demandEma2S.get(1);
          const demandEma3Prev = demandEma3S.get(1);
          const bounce1 =
            Number.isFinite(lowPrev) && Number.isFinite(demandEma1Prev) && Number.isFinite(demandEma1) &&
            lowPrev < demandEma1Prev && low <= demandEma1 && close > demandEma1 && close > open;
          const bounce2 =
            Number.isFinite(lowPrev) && Number.isFinite(demandEma2Prev) && Number.isFinite(demandEma2) &&
            lowPrev < demandEma2Prev && low <= demandEma2 && close > demandEma2 && close > open;
          const bounce3 =
            Number.isFinite(lowPrev) && Number.isFinite(demandEma3Prev) && Number.isFinite(demandEma3) &&
            lowPrev < demandEma3Prev && low <= demandEma3 && close > demandEma3 && close > open;

          const rmvEval = computeRmvScore(PineJS, this._context, highS, lowS, closeS, rmvLoopback);

          const symbolType = String(this._context?.symbol?.info?.type ?? "").toLowerCase();
          const contractionAllowedForSymbol = symbolType === "index" ? rmvEnableIndices : true;

          let barColor = NaN;
          if (enableHighCB && isHighCB) {
            barColor = IDX.HIGH_CB;
          } else if (enableCB && isCB) {
            barColor = IDX.CB;
          } else if (enableEmaBounce && (bounce1 || bounce2 || bounce3) && aboveAvgVol) {
            barColor = IDX.DEMAND_CANDLE;
          } else if (
            contractionAllowedForSymbol &&
            tightnessEnabled &&
            Number.isFinite(rmvEval) &&
            rmvEval <= rmvMin
          ) {
            barColor = IDX.RMV_CONTRACTION;
          } else if (enableContraction && isPoorContraction) {
            barColor = IDX.POOR_CONTRACTION;
          }

          // EMA cross (chart timeframe)
          const crossEnabled = this._input(100);
          const crossLen1 = Math.max(1, Math.floor(this._input(101)));
          const crossLen2 = Math.max(1, Math.floor(this._input(102)));
          const crossEma1 = PineJS.Std.ema(closeS, crossLen1, this._context);
          const crossEma2 = PineJS.Std.ema(closeS, crossLen2, this._context);
          const crossEma1S = this._context.new_var(crossEma1);
          const crossEma2S = this._context.new_var(crossEma2);
          const crossEma1Prev = crossEma1S.get(1);
          const crossEma2Prev = crossEma2S.get(1);
          const goldenCross =
            Number.isFinite(crossEma1) && Number.isFinite(crossEma2) &&
            Number.isFinite(crossEma1Prev) && Number.isFinite(crossEma2Prev) &&
            crossEma1Prev <= crossEma2Prev && crossEma1 > crossEma2;
          const emaCrossValue = crossEnabled && goldenCross ? crossEma1 : NaN;

          const chartMinutes = chartPeriodToMinutes(this._context?.symbol?.period);

          const _maTfMinutes = (base) => {
            const tfUnit = this._input(base + 3);
            if (tfUnit === "Current") return chartMinutes;
            return tfToMinutes(tfUnit, this._input(base + 4));
          };

          const _pickMa = (base, ema, sma) => {
            if (!this._input(base + 0)) return NaN;
            const maTfM = _maTfMinutes(base);
            if (
              Number.isFinite(chartMinutes) &&
              Number.isFinite(maTfM) &&
              chartMinutes > maTfM
            ) {
              return NaN;
            }
            if (this._input(base + 5) === "Specific" && Number.isFinite(chartMinutes)) {
              const minM = tfToMinutes(this._input(base + 6), this._input(base + 7));
              const maxM = tfToMinutes(this._input(base + 8), this._input(base + 9));
              if (Number.isFinite(minM) && Number.isFinite(maxM)) {
                if (chartMinutes < minM || chartMinutes > maxM) return NaN;
              }
            }
            return this._input(base + 2) === "SMA" ? sma : ema;
          };

          if (!this._htfState) {
            this._htfState = [];
            for (let i = 0; i < 10; i++) {
              this._htfState.push({ bucket: null, lastClose: NaN, closes: [] });
            }
          }
          let barTimeMs = NaN;
          try {
            barTimeMs = PineJS.Std.time(this._context);
          } catch (_e) {}

          // MA 1 (base 0)
          const ma1Len = Math.max(1, Math.floor(this._input(1)));
          const ma1EmaStd = PineJS.Std.ema(closeS, ma1Len, this._context);
          const ma1SmaStd = PineJS.Std.sma(closeS, ma1Len, this._context);
          const ma1TfM = _maTfMinutes(0);
          let ma1Ema = ma1EmaStd, ma1Sma = ma1SmaStd;
          if (Number.isFinite(ma1TfM) && Number.isFinite(chartMinutes) && ma1TfM > chartMinutes) {
            const st = this._htfState[0];
            const bk = htfBucketKey(barTimeMs, ma1TfM);
            if (bk !== null) {
              if (st.bucket === null) st.bucket = bk;
              else if (bk !== st.bucket) {
                if (Number.isFinite(st.lastClose)) {
                  st.closes.push(st.lastClose);
                  if (st.closes.length > 2000) st.closes.shift();
                }
                st.bucket = bk;
              }
              st.lastClose = close;
            }
            const emit = isLastBarInHtfBucket(PineJS, this._context, barTimeMs, ma1TfM);
            ma1Ema = emit ? emaArrayLive(st.closes, close, ma1Len) : NaN;
            ma1Sma = emit ? smaArrayLive(st.closes, close, ma1Len) : NaN;
          }
          const ma1Val = _pickMa(0, ma1Ema, ma1Sma);

          // MA 2 (base 10)
          const ma2Len = Math.max(1, Math.floor(this._input(11)));
          const ma2EmaStd = PineJS.Std.ema(closeS, ma2Len, this._context);
          const ma2SmaStd = PineJS.Std.sma(closeS, ma2Len, this._context);
          const ma2TfM = _maTfMinutes(10);
          let ma2Ema = ma2EmaStd, ma2Sma = ma2SmaStd;
          if (Number.isFinite(ma2TfM) && Number.isFinite(chartMinutes) && ma2TfM > chartMinutes) {
            const st = this._htfState[1];
            const bk = htfBucketKey(barTimeMs, ma2TfM);
            if (bk !== null) {
              if (st.bucket === null) st.bucket = bk;
              else if (bk !== st.bucket) {
                if (Number.isFinite(st.lastClose)) {
                  st.closes.push(st.lastClose);
                  if (st.closes.length > 2000) st.closes.shift();
                }
                st.bucket = bk;
              }
              st.lastClose = close;
            }
            const emit = isLastBarInHtfBucket(PineJS, this._context, barTimeMs, ma2TfM);
            ma2Ema = emit ? emaArrayLive(st.closes, close, ma2Len) : NaN;
            ma2Sma = emit ? smaArrayLive(st.closes, close, ma2Len) : NaN;
          }
          const ma2Val = _pickMa(10, ma2Ema, ma2Sma);

          // MA 3 (base 20)
          const ma3Len = Math.max(1, Math.floor(this._input(21)));
          const ma3EmaStd = PineJS.Std.ema(closeS, ma3Len, this._context);
          const ma3SmaStd = PineJS.Std.sma(closeS, ma3Len, this._context);
          const ma3TfM = _maTfMinutes(20);
          let ma3Ema = ma3EmaStd, ma3Sma = ma3SmaStd;
          if (Number.isFinite(ma3TfM) && Number.isFinite(chartMinutes) && ma3TfM > chartMinutes) {
            const st = this._htfState[2];
            const bk = htfBucketKey(barTimeMs, ma3TfM);
            if (bk !== null) {
              if (st.bucket === null) st.bucket = bk;
              else if (bk !== st.bucket) {
                if (Number.isFinite(st.lastClose)) {
                  st.closes.push(st.lastClose);
                  if (st.closes.length > 2000) st.closes.shift();
                }
                st.bucket = bk;
              }
              st.lastClose = close;
            }
            const emit = isLastBarInHtfBucket(PineJS, this._context, barTimeMs, ma3TfM);
            ma3Ema = emit ? emaArrayLive(st.closes, close, ma3Len) : NaN;
            ma3Sma = emit ? smaArrayLive(st.closes, close, ma3Len) : NaN;
          }
          const ma3Val = _pickMa(20, ma3Ema, ma3Sma);

          // MA 4 (base 30)
          const ma4Len = Math.max(1, Math.floor(this._input(31)));
          const ma4EmaStd = PineJS.Std.ema(closeS, ma4Len, this._context);
          const ma4SmaStd = PineJS.Std.sma(closeS, ma4Len, this._context);
          const ma4TfM = _maTfMinutes(30);
          let ma4Ema = ma4EmaStd, ma4Sma = ma4SmaStd;
          if (Number.isFinite(ma4TfM) && Number.isFinite(chartMinutes) && ma4TfM > chartMinutes) {
            const st = this._htfState[3];
            const bk = htfBucketKey(barTimeMs, ma4TfM);
            if (bk !== null) {
              if (st.bucket === null) st.bucket = bk;
              else if (bk !== st.bucket) {
                if (Number.isFinite(st.lastClose)) {
                  st.closes.push(st.lastClose);
                  if (st.closes.length > 2000) st.closes.shift();
                }
                st.bucket = bk;
              }
              st.lastClose = close;
            }
            const emit = isLastBarInHtfBucket(PineJS, this._context, barTimeMs, ma4TfM);
            ma4Ema = emit ? emaArrayLive(st.closes, close, ma4Len) : NaN;
            ma4Sma = emit ? smaArrayLive(st.closes, close, ma4Len) : NaN;
          }
          const ma4Val = _pickMa(30, ma4Ema, ma4Sma);

          // MA 5 (base 40)
          const ma5Len = Math.max(1, Math.floor(this._input(41)));
          const ma5EmaStd = PineJS.Std.ema(closeS, ma5Len, this._context);
          const ma5SmaStd = PineJS.Std.sma(closeS, ma5Len, this._context);
          const ma5TfM = _maTfMinutes(40);
          let ma5Ema = ma5EmaStd, ma5Sma = ma5SmaStd;
          if (Number.isFinite(ma5TfM) && Number.isFinite(chartMinutes) && ma5TfM > chartMinutes) {
            const st = this._htfState[4];
            const bk = htfBucketKey(barTimeMs, ma5TfM);
            if (bk !== null) {
              if (st.bucket === null) st.bucket = bk;
              else if (bk !== st.bucket) {
                if (Number.isFinite(st.lastClose)) {
                  st.closes.push(st.lastClose);
                  if (st.closes.length > 2000) st.closes.shift();
                }
                st.bucket = bk;
              }
              st.lastClose = close;
            }
            const emit = isLastBarInHtfBucket(PineJS, this._context, barTimeMs, ma5TfM);
            ma5Ema = emit ? emaArrayLive(st.closes, close, ma5Len) : NaN;
            ma5Sma = emit ? smaArrayLive(st.closes, close, ma5Len) : NaN;
          }
          const ma5Val = _pickMa(40, ma5Ema, ma5Sma);

          // MA 6 (base 50)
          const ma6Len = Math.max(1, Math.floor(this._input(51)));
          const ma6EmaStd = PineJS.Std.ema(closeS, ma6Len, this._context);
          const ma6SmaStd = PineJS.Std.sma(closeS, ma6Len, this._context);
          const ma6TfM = _maTfMinutes(50);
          let ma6Ema = ma6EmaStd, ma6Sma = ma6SmaStd;
          if (Number.isFinite(ma6TfM) && Number.isFinite(chartMinutes) && ma6TfM > chartMinutes) {
            const st = this._htfState[5];
            const bk = htfBucketKey(barTimeMs, ma6TfM);
            if (bk !== null) {
              if (st.bucket === null) st.bucket = bk;
              else if (bk !== st.bucket) {
                if (Number.isFinite(st.lastClose)) {
                  st.closes.push(st.lastClose);
                  if (st.closes.length > 2000) st.closes.shift();
                }
                st.bucket = bk;
              }
              st.lastClose = close;
            }
            const emit = isLastBarInHtfBucket(PineJS, this._context, barTimeMs, ma6TfM);
            ma6Ema = emit ? emaArrayLive(st.closes, close, ma6Len) : NaN;
            ma6Sma = emit ? smaArrayLive(st.closes, close, ma6Len) : NaN;
          }
          const ma6Val = _pickMa(50, ma6Ema, ma6Sma);

          // MA 7 (base 60)
          const ma7Len = Math.max(1, Math.floor(this._input(61)));
          const ma7EmaStd = PineJS.Std.ema(closeS, ma7Len, this._context);
          const ma7SmaStd = PineJS.Std.sma(closeS, ma7Len, this._context);
          const ma7TfM = _maTfMinutes(60);
          let ma7Ema = ma7EmaStd, ma7Sma = ma7SmaStd;
          if (Number.isFinite(ma7TfM) && Number.isFinite(chartMinutes) && ma7TfM > chartMinutes) {
            const st = this._htfState[6];
            const bk = htfBucketKey(barTimeMs, ma7TfM);
            if (bk !== null) {
              if (st.bucket === null) st.bucket = bk;
              else if (bk !== st.bucket) {
                if (Number.isFinite(st.lastClose)) {
                  st.closes.push(st.lastClose);
                  if (st.closes.length > 2000) st.closes.shift();
                }
                st.bucket = bk;
              }
              st.lastClose = close;
            }
            const emit = isLastBarInHtfBucket(PineJS, this._context, barTimeMs, ma7TfM);
            ma7Ema = emit ? emaArrayLive(st.closes, close, ma7Len) : NaN;
            ma7Sma = emit ? smaArrayLive(st.closes, close, ma7Len) : NaN;
          }
          const ma7Val = _pickMa(60, ma7Ema, ma7Sma);

          // MA 8 (base 70)
          const ma8Len = Math.max(1, Math.floor(this._input(71)));
          const ma8EmaStd = PineJS.Std.ema(closeS, ma8Len, this._context);
          const ma8SmaStd = PineJS.Std.sma(closeS, ma8Len, this._context);
          const ma8TfM = _maTfMinutes(70);
          let ma8Ema = ma8EmaStd, ma8Sma = ma8SmaStd;
          if (Number.isFinite(ma8TfM) && Number.isFinite(chartMinutes) && ma8TfM > chartMinutes) {
            const st = this._htfState[7];
            const bk = htfBucketKey(barTimeMs, ma8TfM);
            if (bk !== null) {
              if (st.bucket === null) st.bucket = bk;
              else if (bk !== st.bucket) {
                if (Number.isFinite(st.lastClose)) {
                  st.closes.push(st.lastClose);
                  if (st.closes.length > 2000) st.closes.shift();
                }
                st.bucket = bk;
              }
              st.lastClose = close;
            }
            const emit = isLastBarInHtfBucket(PineJS, this._context, barTimeMs, ma8TfM);
            ma8Ema = emit ? emaArrayLive(st.closes, close, ma8Len) : NaN;
            ma8Sma = emit ? smaArrayLive(st.closes, close, ma8Len) : NaN;
          }
          const ma8Val = _pickMa(70, ma8Ema, ma8Sma);

          // MA 9 (base 80)
          const ma9Len = Math.max(1, Math.floor(this._input(81)));
          const ma9EmaStd = PineJS.Std.ema(closeS, ma9Len, this._context);
          const ma9SmaStd = PineJS.Std.sma(closeS, ma9Len, this._context);
          const ma9TfM = _maTfMinutes(80);
          let ma9Ema = ma9EmaStd, ma9Sma = ma9SmaStd;
          if (Number.isFinite(ma9TfM) && Number.isFinite(chartMinutes) && ma9TfM > chartMinutes) {
            const st = this._htfState[8];
            const bk = htfBucketKey(barTimeMs, ma9TfM);
            if (bk !== null) {
              if (st.bucket === null) st.bucket = bk;
              else if (bk !== st.bucket) {
                if (Number.isFinite(st.lastClose)) {
                  st.closes.push(st.lastClose);
                  if (st.closes.length > 2000) st.closes.shift();
                }
                st.bucket = bk;
              }
              st.lastClose = close;
            }
            const emit = isLastBarInHtfBucket(PineJS, this._context, barTimeMs, ma9TfM);
            ma9Ema = emit ? emaArrayLive(st.closes, close, ma9Len) : NaN;
            ma9Sma = emit ? smaArrayLive(st.closes, close, ma9Len) : NaN;
          }
          const ma9Val = _pickMa(80, ma9Ema, ma9Sma);

          // MA 10 (base 90)
          const ma10Len = Math.max(1, Math.floor(this._input(91)));
          const ma10EmaStd = PineJS.Std.ema(closeS, ma10Len, this._context);
          const ma10SmaStd = PineJS.Std.sma(closeS, ma10Len, this._context);
          const ma10TfM = _maTfMinutes(90);
          let ma10Ema = ma10EmaStd, ma10Sma = ma10SmaStd;
          if (Number.isFinite(ma10TfM) && Number.isFinite(chartMinutes) && ma10TfM > chartMinutes) {
            const st = this._htfState[9];
            const bk = htfBucketKey(barTimeMs, ma10TfM);
            if (bk !== null) {
              if (st.bucket === null) st.bucket = bk;
              else if (bk !== st.bucket) {
                if (Number.isFinite(st.lastClose)) {
                  st.closes.push(st.lastClose);
                  if (st.closes.length > 2000) st.closes.shift();
                }
                st.bucket = bk;
              }
              st.lastClose = close;
            }
            const emit = isLastBarInHtfBucket(PineJS, this._context, barTimeMs, ma10TfM);
            ma10Ema = emit ? emaArrayLive(st.closes, close, ma10Len) : NaN;
            ma10Sma = emit ? smaArrayLive(st.closes, close, ma10Len) : NaN;
          }
          const ma10Val = _pickMa(90, ma10Ema, ma10Sma);

          return [
            barColor,
            ma1Val,
            ma2Val,
            ma3Val,
            ma4Val,
            ma5Val,
            ma6Val,
            ma7Val,
            ma8Val,
            ma9Val,
            ma10Val,
            emaCrossValue,
          ];
        };
      },
    };
  }

  /**
   * Build Terminal Smart Candles static indicator
   */
  function buildTerminalSmartCandles(PineJS) {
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
              { color: "#0c3299", width: 1, style: 0 },
              { color: "#2196f3", width: 1, style: 0 },
              { color: "#089981", width: 1, style: 0 },
              { color: "#4CAF50", width: 1, style: 0 },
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
            in_high_body_ratio: 0.8,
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
          { id: "in_high_body_ratio", name: "High CB Min Body Ratio", type: "float", defval: 0.8, min: 0.1, max: 1.0, step: 0.05, group: "CB Settings" },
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
      constructor: function () {
        this.init = function (context, inputCallback) {
          this._context = context;
          this._input = inputCallback;
        };

        this.main = function (context, inputCallback) {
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
          const highBodyRatio = Number(this._input(1));
          const overrideChange = Number(this._input(2));
          const dcTolerancePct = Number(this._input(3));
          const emaFastLen = Math.max(1, Math.floor(Number(this._input(4))));
          const emaSlowLen = Math.max(1, Math.floor(Number(this._input(5))));

          // EMA Inputs (Chart Timeframe)
          const showEma1 = Boolean(this._input(6));
          const ema1Len = Math.max(1, Math.floor(Number(this._input(7))));
          const showEma2 = Boolean(this._input(8));
          const ema2Len = Math.max(1, Math.floor(Number(this._input(9))));
          const showEma3 = Boolean(this._input(10));
          const ema3Len = Math.max(1, Math.floor(Number(this._input(11))));
          const showEma4 = Boolean(this._input(12));
          const ema4Len = Math.max(1, Math.floor(Number(this._input(13))));
          const showCross = Boolean(this._input(14));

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
              isCross = Boolean(PineJS.Std.cross(ema1S, ema2S, this._context));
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
          const isBullish = close >= open;
          const openLowDiff = Math.abs(open - low);

          const emaFast = emaFastLen === ema2Len ? ema2 : PineJS.Std.ema(closeS, emaFastLen, this._context);
          const emaSlow = emaSlowLen === ema3Len ? ema3 : PineJS.Std.ema(closeS, emaSlowLen, this._context);

          const isHighCB =
            chg >= overrideChange ||
            (chg >= minChange && bodyRatio >= highBodyRatio && isBullish);
          const isLowCB =
            chg >= minChange && isBullish;
          const isDC2 =
            open === low &&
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
      },
    };
  }

  /**
   * Return custom indicators to inject into TradingView
   */
  function getMyCustomStudies(PineJS) {
    const studies = [];

    try {
      const smartCandlesStudy = buildTerminalSmartCandles(PineJS);
      if (smartCandlesStudy) {
        studies.push(smartCandlesStudy);
      }
    } catch (err) {
      console.error("[KiteIndicatorEngine] Error building Terminal Smart Candles:", err);
    }

    return studies;
  }

  /**
   * Wrap the TradingView.widget constructor
   */
  function wrapWidgetConstructor(OriginalWidget) {
    if (!OriginalWidget || OriginalWidget.__kiteInterceptorWrapped) {
      return OriginalWidget;
    }

    function KiteInterceptedWidget(options) {
      console.log("%c[KiteIndicatorEngine]%c Intercepting new TradingView.widget(options)", "color: #10b981; font-weight: bold;", "", options);

      if (options && typeof options === "object" && !options.__kiteHooked) {
        options.__kiteHooked = true;
        const originalGetter = options.custom_indicators_getter || options.getCustomIndicators;

        // Chain Zerodha's custom_indicators_getter with Terminal Smart Candles
        const chainedGetter = function (PineJS) {
          console.log("[KiteIndicatorEngine] custom_indicators_getter called by TradingView Chart");

          const zerodhaPromise =
            typeof originalGetter === "function"
              ? Promise.resolve().then(() => originalGetter.call(this, PineJS))
              : Promise.resolve([]);

          const myCustomPromise = Promise.resolve().then(() => getMyCustomStudies(PineJS));

          return Promise.allSettled([zerodhaPromise, myCustomPromise]).then(([zResult, myResult]) => {
            const zList = zResult.status === "fulfilled" && Array.isArray(zResult.value) ? zResult.value : [];
            const myList = myResult.status === "fulfilled" && Array.isArray(myResult.value) ? myResult.value : [];

            if (zResult.status === "rejected") {
              console.warn("[KiteIndicatorEngine] Zerodha indicators getter threw:", zResult.reason);
            }

            const seen = new Set();
            const merged = [];
            for (const s of [...myList, ...zList]) {
              if (!s) continue;
              const idKey = (s.metainfo?.id || "").toLowerCase().trim();
              const nameKey = (s.name || "").toLowerCase().trim();
              if (idKey && seen.has(idKey)) continue;
              if (nameKey && seen.has(nameKey)) continue;
              if (idKey) seen.add(idKey);
              if (nameKey) seen.add(nameKey);
              merged.push(s);
            }

            console.log(
              `%c[KiteIndicatorEngine]%c Ready with ${merged.length} studies (1x initialization):`,
              "color: #10b981; font-weight: bold;",
              "",
              merged.map((s) => s.name)
            );

            return merged;
          });
        };

        options.custom_indicators_getter = chainedGetter;
        options.getCustomIndicators = chainedGetter;
      }

      // Instantiate Zerodha's chart with augmented options
      const widgetInstance = new OriginalWidget(options);
      window.__kiteActiveWidget = widgetInstance;

      // When chart is ready, check if Smart Candle Classifier should auto-apply
      const handleChartReady = () => {
        console.log("%c[KiteIndicatorEngine]%c Chart ready! 'Smart Candle Classifier' available in 'Indicators' (fx) dialog.", "color: #3b82f6; font-weight: bold;", "");

        try {
          const chart = typeof widgetInstance.activeChart === "function" ? widgetInstance.activeChart() : null;
          if (!chart) return;

          // Check if auto-apply is enabled (defaults to true)
          const configRaw = localStorage.getItem(CONFIG_KEY);
          const config = configRaw ? JSON.parse(configRaw) : { autoApplySmartCandle: true };

          if (config.autoApplySmartCandle !== false) {
            setTimeout(() => {
              try {
                chart.createStudy("Smart Candle Classifier", false, false);
                console.log("[KiteIndicatorEngine] Auto-applied 'Smart Candle Classifier' to chart.");
              } catch (applyErr) {
                console.warn("[KiteIndicatorEngine] Auto-apply note:", applyErr);
              }
            }, 600);
          }
        } catch (e) {
          console.warn("[KiteIndicatorEngine] onChartReady hook notice:", e);
        }
      };

      if (typeof widgetInstance.onChartReady === "function") {
        widgetInstance.onChartReady(handleChartReady);
      } else if (typeof widgetInstance.chartReady === "function") {
        widgetInstance.chartReady().then(handleChartReady).catch(handleChartReady);
      }

      return widgetInstance;
    }

    // Preserve prototype chain and static functions
    KiteInterceptedWidget.prototype = OriginalWidget.prototype;
    Object.setPrototypeOf(KiteInterceptedWidget, OriginalWidget);
    KiteInterceptedWidget.__kiteInterceptorWrapped = true;

    return KiteInterceptedWidget;
  }

  /**
   * Hook window.TradingView and its widget constructor
   */
  function hookTradingView(tv) {
    if (!tv || typeof tv !== "object" || tv.__kiteHooked) {
      return;
    }
    tv.__kiteHooked = true;

    let _widget = tv.widget;

    Object.defineProperty(tv, "widget", {
      configurable: true,
      enumerable: true,
      get() {
        return _widget;
      },
      set(newWidget) {
        _widget = wrapWidgetConstructor(newWidget);
      },
    });

    if (_widget) {
      _widget = wrapWidgetConstructor(_widget);
    }

    console.log("[KiteIndicatorEngine] Hooked window.TradingView.widget property");
  }

  // 1. Trap window.TradingView using Object.defineProperty
  let _tv = window.TradingView;

  Object.defineProperty(window, "TradingView", {
    configurable: true,
    enumerable: true,
    get() {
      return _tv;
    },
    set(val) {
      _tv = val;
      if (_tv) {
        hookTradingView(_tv);
      }
    },
  });

  if (_tv) {
    hookTradingView(_tv);
  }

  /**
   * Hook Zerodha's options object (e.g. window.tradingview_eea04)
   * Zerodha names the getter getCustomIndicators: t => { ... }
   */
  function hookOptionsObject(opts) {
    if (!opts || typeof opts !== "object" || opts.__kiteHooked) {
      return;
    }
    opts.__kiteHooked = true;

    console.log(
      "%c[KiteIndicatorEngine]%c Intercepted Zerodha chart config object!",
      "color: #10b981; font-weight: bold;",
      "",
      opts
    );

    const originalGetter = opts.getCustomIndicators || opts.custom_indicators_getter;

    const chainedGetter = function (PineJS) {
      console.log(
        "%c[KiteIndicatorEngine]%c getCustomIndicators called by TradingView!",
        "color: #3b82f6; font-weight: bold;",
        ""
      );

      const zerodhaPromise =
        typeof originalGetter === "function"
          ? Promise.resolve().then(() => originalGetter.call(this, PineJS))
          : Promise.resolve([]);

      const myCustomPromise = Promise.resolve().then(() => getMyCustomStudies(PineJS));

      return Promise.allSettled([zerodhaPromise, myCustomPromise]).then(([zResult, myResult]) => {
        const zList = zResult.status === "fulfilled" && Array.isArray(zResult.value) ? zResult.value : [];
        const myList = myResult.status === "fulfilled" && Array.isArray(myResult.value) ? myResult.value : [];

        if (zResult.status === "rejected") {
          console.warn("[KiteIndicatorEngine] Zerodha indicators getter error:", zResult.reason);
        }

        console.log(
          `%c[KiteIndicatorEngine]%c Ready with ${zList.length} Zerodha studies and ${myList.length} Custom studies:`,
          "color: #10b981; font-weight: bold;",
          "",
          myList.map((s) => s.name)
        );

        return [...zList, ...myList];
      });
    };

    // Set BOTH getCustomIndicators and custom_indicators_getter so TradingView picks it up in all versions!
    opts.getCustomIndicators = chainedGetter;
    opts.custom_indicators_getter = chainedGetter;
  }

  /**
   * Trap any window.tradingview_<hash> property (e.g. window.tradingview_eea04)
   */
  function trapContainerProperty(containerId) {
    if (!containerId || window["__trapped_" + containerId]) return;
    window["__trapped_" + containerId] = true;

    let _val = window[containerId];
    if (_val && typeof _val === "object") {
      hookOptionsObject(_val);
    }

    try {
      Object.defineProperty(window, containerId, {
        configurable: true,
        enumerable: true,
        get() {
          return _val;
        },
        set(newVal) {
          _val = newVal;
          if (_val && typeof _val === "object") {
            hookOptionsObject(_val);
          }
        },
      });
    } catch (e) {}
  }

  // Scan and trap existing keys and DOM elements immediately
  function scanAndTrap() {
    // 1. Scan window properties matching tradingview_<hash>
    for (const key of Object.keys(window)) {
      if (/^tradingview_[a-zA-Z0-9]+$/.test(key)) {
        trapContainerProperty(key);
        if (window[key] && typeof window[key] === "object") {
          hookOptionsObject(window[key]);
        }
      }
    }

    // 2. Scan DOM elements with id starting with tradingview_
    if (typeof document !== "undefined" && typeof document.querySelectorAll === "function") {
      try {
        const els = document.querySelectorAll('[id^="tradingview_"]');
        for (const el of els) {
          if (el && el.id) {
            trapContainerProperty(el.id);
          }
        }
      } catch (e) {}
    }
  }

  scanAndTrap();

  // High-frequency scanner at startup to intercept the moment Zerodha defines tradingview_<hash>
  const startupScanInterval = setInterval(scanAndTrap, 50);
  setTimeout(() => clearInterval(startupScanInterval), 12000);

  // 2. Listen for messages from extension popup or companion bridge
  window.addEventListener("message", (event) => {
    if (event.source !== window || !event.data || event.data.source !== "kite-indicator-bridge") {
      return;
    }

    const { type, payload } = event.data;
    if (type === "APPLY_STUDY" && payload?.name) {
      const widget = findActiveWidget();
      if (widget && typeof widget.activeChart === "function") {
        try {
          const chart = widget.activeChart();
          // Remove existing instance first to cleanly update without duplicates
          if (typeof chart.getAllStudies === "function") {
            const allStudies = chart.getAllStudies();
            for (const s of allStudies) {
              if (s.name === payload.name || s.description === payload.name) {
                try {
                  chart.removeEntity(s.id);
                } catch (e) {}
              }
            }
          }
          chart.createStudy(payload.name, false, false);
          console.log(`[KiteIndicatorEngine] Successfully applied/updated study: "${payload.name}"`);
        } catch (err) {
          console.error(`[KiteIndicatorEngine] Failed to apply study "${payload.name}":`, err);
        }
      } else {
        console.warn("[KiteIndicatorEngine] No active widget found to apply study.");
      }
    }
  });

  /**
   * Helper to find the active chart widget on window
   * Checks window.__kiteActiveWidget, window.tradingview_eea04, or any window.tradingview_<hash>
   */
  function findActiveWidget() {
    if (window.__kiteActiveWidget && typeof window.__kiteActiveWidget.activeChart === "function") {
      return window.__kiteActiveWidget;
    }

    // Check for any window.tradingview_* instance assigned by Zerodha
    for (const key of Object.keys(window)) {
      if (/^tradingview_[a-zA-Z0-9]+$/.test(key)) {
        const candidate = window[key];
        if (candidate && (typeof candidate.activeChart === "function" || typeof candidate.chart === "function")) {
          window.__kiteActiveWidget = candidate;
          window.__kiteWidgetKey = key;
          return candidate;
        }
      }
    }

    return null;
  }

  // Periodic poll to bind window.tradingview_* widget instance as soon as Zerodha instantiates it
  const pollInterval = setInterval(() => {
    const found = findActiveWidget();
    if (found) {
      clearInterval(pollInterval);
      console.log(`%c[KiteIndicatorEngine]%c Detected active Zerodha chart widget at window.${window.__kiteWidgetKey || "tradingview_widget"}`, "color: #10b981; font-weight: bold;", "");
    }
  }, 250);

  // Stop polling after 15 seconds
  setTimeout(() => clearInterval(pollInterval), 15000);

  // Global diagnostics helper available in DevTools console
  window.__kiteIndicatorEngine = {
    version: "1.0.0",
    getWidget: findActiveWidget,
    getChart: () => {
      const w = findActiveWidget();
      return w && typeof w.activeChart === "function" ? w.activeChart() : null;
    },
    applyStudy: (name) => {
      const w = findActiveWidget();
      if (!w) {
        console.error("[KiteIndicatorEngine] Chart widget not found. Open a TradingView chart on Kite first.");
        return;
      }
      const chart = w.activeChart();
      return chart.createStudy(name || "Smart Candle Classifier", false, false);
    },
    getCustomStudies: getMyCustomStudies,
  };
})();
