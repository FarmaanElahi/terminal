/** Pine completion source: namespaces, globals, snippets and document variables. */
import {
  snippetCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { PINE_NAMESPACE_BUILTINS } from "./pine-builtins.generated";

const NAMESPACES = [
  "array", "barstate", "box", "chart", "color", "input", "label", "line", "linefill",
  "map", "math", "matrix", "plot", "polyline", "request", "runtime", "session", "str",
  "strategy", "syminfo", "ta", "table", "ticker", "time", "timeframe",
];

const GLOBALS = [
  "open", "high", "low", "close", "volume", "time", "bar_index", "last_bar_index",
  "hl2", "hlc3", "ohlc4", "na", "true", "false", "syminfo", "timeframe",
];

const CONSTANTS: Record<string, string[]> = {
  color: [
    "aqua", "black", "blue", "fuchsia", "gray", "green", "lime", "maroon", "navy",
    "olive", "orange", "purple", "red", "silver", "teal", "white", "yellow",
  ],
  plot: [
    "style_line", "style_stepline", "style_histogram", "style_cross", "style_area",
    "style_columns", "style_circles", "style_linebr", "style_areabr",
  ],
  shape: ["circle", "cross", "diamond", "flag", "label_down", "label_up", "square", "triangle_down", "triangle_up", "xcross"],
  location: ["abovebar", "belowbar", "top", "bottom", "absolute"],
  size: ["auto", "tiny", "small", "normal", "large", "huge"],
  yloc: ["abovebar", "belowbar", "price"],
  alert: ["freq_once_per_bar", "freq_once_per_bar_close", "freq_all"],
};

const DETAILS: Record<string, string> = {
  "ta.sma": "(source, length)",
  "ta.ema": "(source, length)",
  "ta.rsi": "(source, length)",
  "ta.atr": "(length)",
  "ta.crossover": "(source1, source2)",
  "ta.crossunder": "(source1, source2)",
  "ta.highest": "(source, length)",
  "ta.lowest": "(source, length)",
  "ta.change": "(source, length)",
  "input.int": "(defval, title, minval, maxval, step)",
  "input.float": "(defval, title, minval, maxval, step)",
  "input.bool": "(defval, title)",
  "input.source": "(defval, title)",
  "request.security": "(symbol, timeframe, expression)",
};

const SNIPPETS: Completion[] = [
  snippetCompletion('indicator("${name}", overlay=true)', {
    label: "indicator",
    detail: "declaration",
    type: "snippet",
    boost: 5,
  }),
  snippetCompletion('strategy("${name}", overlay=true)', {
    label: "strategy",
    detail: "declaration",
    type: "snippet",
    boost: 4,
  }),
  snippetCompletion('input.int(${14}, "Length")', {
    label: "input.int",
    detail: "snippet",
    type: "snippet",
    boost: 3,
  }),
  snippetCompletion("plot(ta.ema(close, ${20}), color=color.orange)", {
    label: "plot",
    detail: "snippet",
    type: "snippet",
    boost: 2,
  }),
];

function documentVariables(text: string): string[] {
  const names = new Set<string>();
  const re = /^\s*([A-Za-z_]\w*)\s*=/gm;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    if (match[1]) names.add(match[1]);
  }
  return [...names];
}

function namespaceOptions(ns: string, from: number): CompletionResult | null {
  const builtins = PINE_NAMESPACE_BUILTINS[ns];
  if (builtins) {
    return {
      from,
      options: builtins.map((item) => ({
        label: item.label,
        detail: DETAILS[`${ns}.${item.label}`] ?? "function",
        type: "function",
        apply: `${item.label}(`,
      })),
      validFor: /^\w*$/,
    };
  }
  const constants = CONSTANTS[ns];
  if (constants) {
    return {
      from,
      options: constants.map((label) => ({ label, type: "constant", apply: label })),
      validFor: /^\w*$/,
    };
  }
  return null;
}

export function pineCompletionSource(context: CompletionContext): CompletionResult | null {
  const word = context.matchBefore(/[A-Za-z_][\w.]*/);
  if (!word && !context.explicit) return null;
  const text = word?.text ?? "";
  const from = word?.from ?? context.pos;

  const dot = text.lastIndexOf(".");
  if (dot >= 0) {
    const ns = text.slice(0, dot);
    const prefix = text.slice(dot + 1);
    const result = namespaceOptions(ns, from + dot + 1);
    if (!result) return null;
    if (prefix) {
      result.options = result.options.filter((option) =>
        option.label.toLowerCase().startsWith(prefix.toLowerCase()),
      );
    }
    return result;
  }

  const variables = documentVariables(context.state.doc.toString());
  const options: Completion[] = [
    ...SNIPPETS,
    ...NAMESPACES.map((label) => ({
      label,
      type: "namespace",
      detail: "namespace",
      apply: `${label}.`,
    })),
    ...GLOBALS.map((label) => ({ label, type: "variable", detail: "global", apply: label })),
    ...variables.map((label) => ({ label, type: "variable", detail: "script", apply: label })),
  ];

  return { from, options, validFor: /^\w*$/ };
}
