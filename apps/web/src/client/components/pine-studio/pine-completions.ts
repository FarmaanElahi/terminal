import {
  type Completion,
  type CompletionContext,
  type CompletionResult,
  autocompletion,
} from "@codemirror/autocomplete";
import type { Extension } from "@codemirror/state";

export const pineCompletions: Completion[] = [
  // --- Script Declarations & Annotations ---
  {
    label: "//@version=6",
    type: "keyword",
    detail: "Compiler directive",
    info: "Specifies Pine Script version 6 compiler.",
  },
  {
    label: "//@version=5",
    type: "keyword",
    detail: "Compiler directive",
    info: "Specifies Pine Script version 5 compiler.",
  },
  {
    label: "indicator",
    type: "function",
    detail: "(title, shorttitle, overlay, ...)",
    info: "Declares a script indicator and its display properties.",
  },
  {
    label: "strategy",
    type: "function",
    detail: "(title, shorttitle, overlay, ...)",
    info: "Declares a strategy script and its backtesting properties.",
  },
  {
    label: "library",
    type: "function",
    detail: "(title, overlay)",
    info: "Declares a custom Pine Script library.",
  },

  // --- Plotting & Visuals ---
  {
    label: "plot",
    type: "function",
    detail: "(series, title, color, linewidth, style, ...)",
    info: "Plots a series of data on the chart.",
  },
  {
    label: "plotshape",
    type: "function",
    detail: "(series, title, style, location, color, offset, ...)",
    info: "Plots visual shapes on the chart based on conditions.",
  },
  {
    label: "plotchar",
    type: "function",
    detail: "(series, title, char, location, color, offset, ...)",
    info: "Plots characters on the chart based on conditions.",
  },
  {
    label: "plotcandle",
    type: "function",
    detail: "(open, high, low, close, title, color, wickcolor, ...)",
    info: "Plots custom candlestick bars on the chart.",
  },
  {
    label: "plotbar",
    type: "function",
    detail: "(open, high, low, close, title, color)",
    info: "Plots custom bar chart bars on the chart.",
  },
  {
    label: "plotarrow",
    type: "function",
    detail: "(series, title, colorup, colordown, offset, minheight, maxheight)",
    info: "Plots up and down arrows on the chart.",
  },
  {
    label: "fill",
    type: "function",
    detail: "(plot1, plot2, color, title, editable, fillgaps)",
    info: "Fills the area between two plots or horizontal lines with color.",
  },
  {
    label: "hline",
    type: "function",
    detail: "(price, title, color, linestyle, linewidth, editable)",
    info: "Renders a horizontal line at a given price level.",
  },
  {
    label: "bgcolor",
    type: "function",
    detail: "(color, offset, editable, show_last, title)",
    info: "Fills the chart background with a specified color.",
  },
  {
    label: "barcolor",
    type: "function",
    detail: "(color, offset, editable, show_last, title)",
    info: "Sets the color of the current bar.",
  },
  {
    label: "alert",
    type: "function",
    detail: "(message, freq)",
    info: "Triggers a script alert event.",
  },
  {
    label: "alertcondition",
    type: "function",
    detail: "(condition, title, message)",
    info: "Creates an alert condition that can be configured in the chart alerts dialog.",
  },

  // --- Technical Analysis (ta.*) ---
  {
    label: "ta.sma",
    type: "function",
    detail: "(source, length) -> series float",
    info: "Simple Moving Average.",
  },
  {
    label: "ta.ema",
    type: "function",
    detail: "(source, length) -> series float",
    info: "Exponential Moving Average.",
  },
  {
    label: "ta.rma",
    type: "function",
    detail: "(source, length) -> series float",
    info: "Exponentially weighted moving average used in RSI.",
  },
  {
    label: "ta.wma",
    type: "function",
    detail: "(source, length) -> series float",
    info: "Weighted Moving Average.",
  },
  {
    label: "ta.vwma",
    type: "function",
    detail: "(source, length) -> series float",
    info: "Volume-Weighted Moving Average.",
  },
  {
    label: "ta.swma",
    type: "function",
    detail: "(source) -> series float",
    info: "Symmetrically Weighted Moving Average.",
  },
  {
    label: "ta.alma",
    type: "function",
    detail: "(source, length, offset, sigma) -> series float",
    info: "Arnaud Legoux Moving Average.",
  },
  {
    label: "ta.rsi",
    type: "function",
    detail: "(source, length) -> series float",
    info: "Relative Strength Index.",
  },
  {
    label: "ta.macd",
    type: "function",
    detail: "(source, fast, slow, signal) -> [series float, series float, series float]",
    info: "Moving Average Convergence/Divergence: returns [macdLine, signalLine, histLine].",
  },
  {
    label: "ta.stoch",
    type: "function",
    detail: "(close, high, low, length) -> series float",
    info: "Stochastic oscillator.",
  },
  {
    label: "ta.atr",
    type: "function",
    detail: "(length) -> series float",
    info: "Average True Range.",
  },
  {
    label: "ta.tr",
    type: "function",
    detail: "(handle_na) -> series float",
    info: "True Range.",
  },
  {
    label: "ta.bb",
    type: "function",
    detail: "(series, length, mult) -> [series float, series float, series float]",
    info: "Bollinger Bands: returns [middle, upper, lower].",
  },
  {
    label: "ta.bbw",
    type: "function",
    detail: "(series, length, mult) -> series float",
    info: "Bollinger Bands Width.",
  },
  {
    label: "ta.kc",
    type: "function",
    detail: "(series, length, mult, useTrueRange) -> [series float, series float, series float]",
    info: "Keltner Channels: returns [middle, upper, lower].",
  },
  {
    label: "ta.kcw",
    type: "function",
    detail: "(series, length, mult, useTrueRange) -> series float",
    info: "Keltner Channels Width.",
  },
  {
    label: "ta.supertrend",
    type: "function",
    detail: "(factor, atrPeriod) -> [series float, series float]",
    info: "Supertrend indicator: returns [supertrendValue, direction].",
  },
  {
    label: "ta.crossover",
    type: "function",
    detail: "(source1, source2) -> series bool",
    info: "True if source1 crossed over source2 on current bar.",
  },
  {
    label: "ta.crossunder",
    type: "function",
    detail: "(source1, source2) -> series bool",
    info: "True if source1 crossed under source2 on current bar.",
  },
  {
    label: "ta.cross",
    type: "function",
    detail: "(source1, source2) -> series bool",
    info: "True if source1 and source2 crossed each other on current bar.",
  },
  {
    label: "ta.change",
    type: "function",
    detail: "(source, length) -> series float",
    info: "Difference between current value and value length bars ago.",
  },
  {
    label: "ta.highest",
    type: "function",
    detail: "(source, length) -> series float",
    info: "Highest value over the last length bars.",
  },
  {
    label: "ta.lowest",
    type: "function",
    detail: "(source, length) -> series float",
    info: "Lowest value over the last length bars.",
  },
  {
    label: "ta.highestbars",
    type: "function",
    detail: "(source, length) -> series int",
    info: "Bar offset of highest value over the last length bars.",
  },
  {
    label: "ta.lowestbars",
    type: "function",
    detail: "(source, length) -> series int",
    info: "Bar offset of lowest value over the last length bars.",
  },
  {
    label: "ta.barssince",
    type: "function",
    detail: "(condition) -> series int",
    info: "Count of bars since condition was last true.",
  },
  {
    label: "ta.valuewhen",
    type: "function",
    detail: "(condition, source, occurrence) -> series",
    info: "Source value when condition was true occurrence times ago.",
  },
  {
    label: "ta.cum",
    type: "function",
    detail: "(source) -> series float",
    info: "Cumulative total of source across all historical bars.",
  },
  {
    label: "ta.tsi",
    type: "function",
    detail: "(source, short, long) -> series float",
    info: "True Strength Index.",
  },
  {
    label: "ta.cci",
    type: "function",
    detail: "(source, length) -> series float",
    info: "Commodity Channel Index.",
  },
  {
    label: "ta.mfi",
    type: "function",
    detail: "(series, length) -> series float",
    info: "Money Flow Index.",
  },
  {
    label: "ta.wpr",
    type: "function",
    detail: "(length) -> series float",
    info: "Williams %R.",
  },
  {
    label: "ta.sar",
    type: "function",
    detail: "(start, inc, max) -> series float",
    info: "Parabolic SAR.",
  },
  {
    label: "ta.pivothigh",
    type: "function",
    detail: "(source, left, right) -> series float",
    info: "Returns price of high pivot point or na if none exists.",
  },
  {
    label: "ta.pivotlow",
    type: "function",
    detail: "(source, left, right) -> series float",
    info: "Returns price of low pivot point or na if none exists.",
  },
  {
    label: "ta.correlation",
    type: "function",
    detail: "(source1, source2, length) -> series float",
    info: "Pearson correlation coefficient between source1 and source2.",
  },
  {
    label: "ta.stdev",
    type: "function",
    detail: "(source, length) -> series float",
    info: "Standard deviation.",
  },
  {
    label: "ta.variance",
    type: "function",
    detail: "(source, length) -> series float",
    info: "Variance of source over length bars.",
  },
  {
    label: "ta.median",
    type: "function",
    detail: "(source, length) -> series float",
    info: "Median value over length bars.",
  },
  {
    label: "ta.mode",
    type: "function",
    detail: "(source, length) -> series float",
    info: "Mode value over length bars.",
  },
  {
    label: "ta.linreg",
    type: "function",
    detail: "(source, length, offset) -> series float",
    info: "Linear regression curve value.",
  },
  {
    label: "ta.percentrank",
    type: "function",
    detail: "(source, length) -> series float",
    info: "Percentile rank of current value compared to previous length values.",
  },

  // --- Inputs (input.*) ---
  {
    label: "input",
    type: "function",
    detail: "(defval, title, tooltip)",
    info: "Adds a user configurable input to script settings.",
  },
  {
    label: "input.int",
    type: "function",
    detail: "(defval, title, minval, maxval, step, tooltip)",
    info: "Integer input field.",
  },
  {
    label: "input.float",
    type: "function",
    detail: "(defval, title, minval, maxval, step, tooltip)",
    info: "Floating point input field.",
  },
  {
    label: "input.bool",
    type: "function",
    detail: "(defval, title, tooltip)",
    info: "Boolean checkbox input field.",
  },
  {
    label: "input.string",
    type: "function",
    detail: "(defval, title, options, tooltip)",
    info: "String input field or dropdown selection.",
  },
  {
    label: "input.color",
    type: "function",
    detail: "(defval, title, tooltip)",
    info: "Color picker input field.",
  },
  {
    label: "input.source",
    type: "function",
    detail: "(defval, title, tooltip)",
    info: "Price source selector (close, open, hl2, etc.).",
  },
  {
    label: "input.timeframe",
    type: "function",
    detail: "(defval, title, options, tooltip)",
    info: "Resolution / timeframe picker input field.",
  },
  {
    label: "input.symbol",
    type: "function",
    detail: "(defval, title, tooltip)",
    info: "Symbol search input field.",
  },
  {
    label: "input.time",
    type: "function",
    detail: "(defval, title, tooltip)",
    info: "Date / time picker input field.",
  },

  // --- Strategy (strategy.*) ---
  {
    label: "strategy.entry",
    type: "function",
    detail: "(id, direction, qty, limit, stop, when, comment)",
    info: "Places an order to enter a position.",
  },
  {
    label: "strategy.order",
    type: "function",
    detail: "(id, direction, qty, limit, stop, when, comment)",
    info: "Places a raw order regardless of current position.",
  },
  {
    label: "strategy.exit",
    type: "function",
    detail: "(id, from_entry, qty, profit, loss, limit, stop, comment)",
    info: "Places an exit order for a previously opened entry.",
  },
  {
    label: "strategy.close",
    type: "function",
    detail: "(id, when, comment, qty, qty_percent)",
    info: "Closes an open position by order ID.",
  },
  {
    label: "strategy.close_all",
    type: "function",
    detail: "(when, comment)",
    info: "Closes all open positions.",
  },
  {
    label: "strategy.cancel",
    type: "function",
    detail: "(id, when)",
    info: "Cancels a pending order by ID.",
  },
  {
    label: "strategy.cancel_all",
    type: "function",
    detail: "(when)",
    info: "Cancels all pending orders.",
  },
  {
    label: "strategy.position_size",
    type: "variable",
    detail: "series float",
    info: "Current position direction and size (>0 long, <0 short, 0 flat).",
  },
  {
    label: "strategy.position_avg_price",
    type: "variable",
    detail: "series float",
    info: "Average entry price of current open position.",
  },
  {
    label: "strategy.equity",
    type: "variable",
    detail: "series float",
    info: "Current strategy capital plus open P&L.",
  },
  {
    label: "strategy.netprofit",
    type: "variable",
    detail: "series float",
    info: "Total realized profit and loss.",
  },
  {
    label: "strategy.openprofit",
    type: "variable",
    detail: "series float",
    info: "Current unrealized profit and loss of open trades.",
  },
  {
    label: "strategy.initial_capital",
    type: "variable",
    detail: "simple float",
    info: "Initial capital configured in strategy declaration.",
  },
  {
    label: "strategy.long",
    type: "constant",
    detail: "strategy.direction",
    info: "Long position direction constant.",
  },
  {
    label: "strategy.short",
    type: "constant",
    detail: "strategy.direction",
    info: "Short position direction constant.",
  },

  // --- Requests (request.*) ---
  {
    label: "request.security",
    type: "function",
    detail: "(symbol, timeframe, expression, gaps, lookahead)",
    info: "Requests data from another symbol or timeframe.",
  },
  {
    label: "request.financial",
    type: "function",
    detail: "(symbol, financial_id, period, gaps)",
    info: "Requests financial statement metrics.",
  },
  {
    label: "request.economic",
    type: "function",
    detail: "(country_code, field, gaps)",
    info: "Requests macroeconomic data.",
  },

  // --- Colors (color.*) ---
  {
    label: "color.new",
    type: "function",
    detail: "(color, transp) -> color",
    info: "Applies transparency (0..100) to a color.",
  },
  {
    label: "color.rgb",
    type: "function",
    detail: "(red, green, blue, transp) -> color",
    info: "Creates an RGB color with optional transparency.",
  },
  {
    label: "color.from_gradient",
    type: "function",
    detail: "(value, bottom_value, top_value, bottom_color, top_color) -> color",
    info: "Interpolates a color between two values.",
  },
  { label: "color.red", type: "constant", detail: "color" },
  { label: "color.green", type: "constant", detail: "color" },
  { label: "color.blue", type: "constant", detail: "color" },
  { label: "color.white", type: "constant", detail: "color" },
  { label: "color.black", type: "constant", detail: "color" },
  { label: "color.gray", type: "constant", detail: "color" },
  { label: "color.yellow", type: "constant", detail: "color" },
  { label: "color.orange", type: "constant", detail: "color" },
  { label: "color.purple", type: "constant", detail: "color" },
  { label: "color.teal", type: "constant", detail: "color" },
  { label: "color.navy", type: "constant", detail: "color" },
  { label: "color.maroon", type: "constant", detail: "color" },
  { label: "color.lime", type: "constant", detail: "color" },
  { label: "color.silver", type: "constant", detail: "color" },
  { label: "color.aqua", type: "constant", detail: "color" },

  // --- Math (math.*) ---
  { label: "math.abs", type: "function", detail: "(x) -> float", info: "Absolute value." },
  { label: "math.max", type: "function", detail: "(x1, x2, ...) -> float", info: "Maximum value." },
  { label: "math.min", type: "function", detail: "(x1, x2, ...) -> float", info: "Minimum value." },
  { label: "math.round", type: "function", detail: "(x, precision) -> float", info: "Rounds value to precision." },
  { label: "math.ceil", type: "function", detail: "(x) -> int", info: "Smallest integer greater than or equal to x." },
  { label: "math.floor", type: "function", detail: "(x) -> int", info: "Largest integer less than or equal to x." },
  { label: "math.sqrt", type: "function", detail: "(x) -> float", info: "Square root." },
  { label: "math.pow", type: "function", detail: "(base, exp) -> float", info: "Base raised to exponent." },
  { label: "math.log", type: "function", detail: "(x) -> float", info: "Natural logarithm." },
  { label: "math.log10", type: "function", detail: "(x) -> float", info: "Base-10 logarithm." },
  { label: "math.exp", type: "function", detail: "(x) -> float", info: "Exponential function e^x." },
  { label: "math.sign", type: "function", detail: "(x) -> int", info: "Sign of x (1 if positive, -1 if negative, 0)." },
  { label: "math.avg", type: "function", detail: "(x1, x2, ...) -> float", info: "Average of arguments." },

  // --- Strings (str.*) ---
  { label: "str.tostring", type: "function", detail: "(value, format) -> string", info: "Converts value to string representation." },
  { label: "str.format", type: "function", detail: "(format_string, ...) -> string", info: "Formats string with arguments." },
  { label: "str.length", type: "function", detail: "(string) -> int", info: "Character length of string." },
  { label: "str.contains", type: "function", detail: "(source, str) -> bool", info: "Checks if source contains substring." },

  // --- Arrays (array.*) ---
  { label: "array.new_float", type: "function", detail: "(size, initial_value) -> array<float>", info: "Allocates a new float array." },
  { label: "array.new_int", type: "function", detail: "(size, initial_value) -> array<int>", info: "Allocates a new int array." },
  { label: "array.new_bool", type: "function", detail: "(size, initial_value) -> array<bool>", info: "Allocates a new bool array." },
  { label: "array.new_string", type: "function", detail: "(size, initial_value) -> array<string>", info: "Allocates a new string array." },
  { label: "array.new_color", type: "function", detail: "(size, initial_value) -> array<color>", info: "Allocates a new color array." },
  { label: "array.push", type: "function", detail: "(id, value)", info: "Appends value to array." },
  { label: "array.get", type: "function", detail: "(id, index) -> value", info: "Reads element at array index." },
  { label: "array.set", type: "function", detail: "(id, index, value)", info: "Overwrites element at array index." },
  { label: "array.size", type: "function", detail: "(id) -> int", info: "Returns array length." },
  { label: "array.clear", type: "function", detail: "(id)", info: "Removes all elements from array." },

  // --- Built-in Market Series Variables ---
  { label: "open", type: "variable", detail: "series float", info: "Bar open price." },
  { label: "high", type: "variable", detail: "series float", info: "Bar high price." },
  { label: "low", type: "variable", detail: "series float", info: "Bar low price." },
  { label: "close", type: "variable", detail: "series float", info: "Bar close price." },
  { label: "volume", type: "variable", detail: "series float", info: "Bar volume." },
  { label: "hl2", type: "variable", detail: "series float", info: "(high + low) / 2" },
  { label: "hlc3", type: "variable", detail: "series float", info: "(high + low + close) / 3" },
  { label: "ohlc4", type: "variable", detail: "series float", info: "(open + high + low + close) / 4" },
  { label: "bar_index", type: "variable", detail: "series int", info: "Current bar index (0 on first bar)." },
  { label: "last_bar_index", type: "variable", detail: "simple int", info: "Index of the last bar in the dataset." },
  { label: "time", type: "variable", detail: "series int", info: "Bar opening time in UNIX epoch milliseconds." },
  { label: "time_close", type: "variable", detail: "series int", info: "Bar closing time in UNIX epoch milliseconds." },

  // --- Bar States (barstate.*) ---
  { label: "barstate.isfirst", type: "variable", detail: "simple bool", info: "True on the first historical bar." },
  { label: "barstate.islast", type: "variable", detail: "simple bool", info: "True on the last bar of the dataset." },
  { label: "barstate.ishistory", type: "variable", detail: "simple bool", info: "True on historical bars." },
  { label: "barstate.isrealtime", type: "variable", detail: "simple bool", info: "True on forming realtime bars." },
  { label: "barstate.isnew", type: "variable", detail: "series bool", info: "True on first tick of a new bar." },
  { label: "barstate.isconfirmed", type: "variable", detail: "series bool", info: "True on the final tick of a bar." },

  // --- Timeframe (timeframe.*) ---
  { label: "timeframe.period", type: "variable", detail: "simple string", info: "Current chart timeframe string (e.g. '1D', '60')." },
  { label: "timeframe.multiplier", type: "variable", detail: "simple int", info: "Timeframe multiplier." },
  { label: "timeframe.isintraday", type: "variable", detail: "simple bool", info: "True if chart resolution is intraday." },
  { label: "timeframe.isdaily", type: "variable", detail: "simple bool", info: "True if chart resolution is 1D." },
  { label: "timeframe.isweekly", type: "variable", detail: "simple bool", info: "True if chart resolution is 1W." },
  { label: "timeframe.ismonthly", type: "variable", detail: "simple bool", info: "True if chart resolution is 1M." },

  // --- Symbol Info (syminfo.*) ---
  { label: "syminfo.ticker", type: "variable", detail: "simple string", info: "Symbol ticker name without exchange." },
  { label: "syminfo.tickerid", type: "variable", detail: "simple string", info: "Full exchange-prefixed symbol (e.g. 'NSE:NIFTY')." },
  { label: "syminfo.prefix", type: "variable", detail: "simple string", info: "Exchange prefix (e.g. 'NSE')." },
  { label: "syminfo.description", type: "variable", detail: "simple string", info: "Full human-readable symbol description." },
  { label: "syminfo.currency", type: "variable", detail: "simple string", info: "Base currency code (e.g. 'INR', 'USD')." },
  { label: "syminfo.mintick", type: "variable", detail: "simple float", info: "Minimum price increment." },

  // --- Constants & Keywords ---
  { label: "na", type: "constant", detail: "na", info: "Special value for missing or undefined data." },
  { label: "true", type: "constant", detail: "bool" },
  { label: "false", type: "constant", detail: "bool" },
  { label: "if", type: "keyword", detail: "Conditional branch" },
  { label: "else", type: "keyword", detail: "Alternative branch" },
  { label: "for", type: "keyword", detail: "For loop" },
  { label: "while", type: "keyword", detail: "While loop" },
  { label: "var", type: "keyword", detail: "Persistent variable declaration across bars" },
  { label: "varip", type: "keyword", detail: "Intra-bar persistent variable declaration" },
  { label: "switch", type: "keyword", detail: "Switch condition" },
  { label: "type", type: "keyword", detail: "Custom user-defined type declaration" },
  { label: "method", type: "keyword", detail: "Custom type method declaration" },
  { label: "export", type: "keyword", detail: "Library function export" },
  { label: "import", type: "keyword", detail: "Library import directive" },
];

/**
 * Autocompletion source for Pine Script v5/v6.
 * Matches identifiers including dotted namespace access (e.g. `ta.`, `strategy.`, `request.`).
 */
export function pineCompletionSource(
  context: CompletionContext
): CompletionResult | null {
  const word = context.matchBefore(/([a-zA-Z_@][a-zA-Z0-9_.]*)/);
  if (!word || (word.from === word.to && !context.explicit)) {
    return null;
  }

  const query = word.text.toLowerCase();
  const filtered = pineCompletions.filter((item) =>
    item.label.toLowerCase().includes(query)
  );

  if (filtered.length === 0) {
    return null;
  }

  return {
    from: word.from,
    options: filtered,
    validFor: /^[a-zA-Z_@][a-zA-Z0-9_.]*$/,
  };
}

/**
 * Pre-configured CodeMirror extension for Pine Script autocomplete.
 */
export function pineAutocomplete(): Extension {
  return autocompletion({
    override: [pineCompletionSource],
    defaultKeymap: true,
  });
}
