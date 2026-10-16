/**
 * Formula Editor with CodeMirror and Autocomplete for TA functions, fields, and snippets.
 */

import React, { useMemo } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { oneDark } from "@codemirror/theme-one-dark";
import {
  autocompletion,
  snippetCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";

export interface FormulaCompletionItem {
  readonly label: string;
  readonly type: "function" | "variable" | "snippet";
  readonly detail?: string;
  readonly info?: string;
}

export const TA_FUNCTION_COMPLETIONS: readonly FormulaCompletionItem[] = [
  { label: "SMA", type: "function", detail: "(source, length)", info: "Simple Moving Average over specified length." },
  { label: "EMA", type: "function", detail: "(source, length)", info: "Exponential Moving Average with smoothing multiplier 2/(length + 1)." },
  { label: "RMA", type: "function", detail: "(source, length)", info: "Running Moving Average (Wilder smoothing) with alpha = 1/length." },
  { label: "WMA", type: "function", detail: "(source, length)", info: "Weighted Moving Average with linearly decreasing weights." },
  { label: "VWMA", type: "function", detail: "(source, length)", info: "Volume-Weighted Moving Average." },
  { label: "HMA", type: "function", detail: "(source, length)", info: "Hull Moving Average, reduces lag while retaining smoothness." },
  { label: "DEMA", type: "function", detail: "(source, length)", info: "Double Exponential Moving Average: 2*EMA - EMA(EMA)." },
  { label: "STDEV", type: "function", detail: "(source, length)", info: "Standard deviation of source over length bars." },
  { label: "VARIANCE", type: "function", detail: "(source, length)", info: "Sample variance of source over length bars." },
  { label: "TR", type: "function", detail: "()", info: "True Range: max(H - L, abs(H - C1), abs(L - C1))." },
  { label: "ATR", type: "function", detail: "(length)", info: "Average True Range: RMA of True Range over length bars." },
  { label: "BB_UPPER", type: "function", detail: "(source, length, mult)", info: "Bollinger Bands Upper: SMA + mult * STDEV." },
  { label: "BB_LOWER", type: "function", detail: "(source, length, mult)", info: "Bollinger Bands Lower: SMA - mult * STDEV." },
  { label: "BBW", type: "function", detail: "(source, length, mult)", info: "Bollinger Bandwidth: (BB_UPPER - BB_LOWER) / SMA * 100." },
  { label: "KC_UPPER", type: "function", detail: "(source, length, mult)", info: "Keltner Channels Upper: EMA + mult * ATR." },
  { label: "KC_LOWER", type: "function", detail: "(source, length, mult)", info: "Keltner Channels Lower: EMA - mult * ATR." },
  { label: "KCW", type: "function", detail: "(source, length, mult)", info: "Keltner Channel Width: (KC_UPPER - KC_LOWER) / EMA * 100." },
  { label: "PIVOTHIGH", type: "function", detail: "(source, leftBars, rightBars)", info: "High pivot price point if bar is higher than neighboring bars." },
  { label: "PIVOTLOW", type: "function", detail: "(source, leftBars, rightBars)", info: "Low pivot price point if bar is lower than neighboring bars." },
  { label: "VALUEWHEN", type: "function", detail: "(condition, source, occurrence)", info: "Value of source when condition was true occurrence bars ago." },
  { label: "BARSSINCE", type: "function", detail: "(condition)", info: "Number of bars since condition was true." },
  { label: "HIGHEST", type: "function", detail: "(source, length)", info: "Highest value of source over length bars." },
  { label: "LOWEST", type: "function", detail: "(source, length)", info: "Lowest value of source over length bars." },
  { label: "HIGHESTBARS", type: "function", detail: "(source, length)", info: "Number of bars back to highest value over length bars." },
  { label: "LOWESTBARS", type: "function", detail: "(source, length)", info: "Number of bars back to lowest value over length bars." },
  { label: "CROSSOVER", type: "function", detail: "(source1, source2)", info: "True when source1 crosses above source2 on current bar." },
  { label: "CROSSUNDER", type: "function", detail: "(source1, source2)", info: "True when source1 crosses below source2 on current bar." },
  { label: "CROSS", type: "function", detail: "(source1, source2)", info: "True when source1 crosses source2 in either direction." },
  { label: "CHANGE", type: "function", detail: "(source, length)", info: "Difference between current source and source length bars ago." },
  { label: "ROC", type: "function", detail: "(source, length)", info: "Rate of Change percentage: ((source - source[length]) / source[length]) * 100." },
  { label: "RSI", type: "function", detail: "(source, length)", info: "Relative Strength Index oscillator (0-100)." },
  { label: "STOCH", type: "function", detail: "(source, high, low, length)", info: "Stochastic oscillator percentage (0-100)." },
  { label: "CCI", type: "function", detail: "(source, length)", info: "Commodity Channel Index." },
  { label: "MOM", type: "function", detail: "(source, length)", info: "Momentum: difference between current price and price length bars ago." },
  { label: "CMO", type: "function", detail: "(source, length)", info: "Chande Momentum Oscillator." },
  { label: "MACD_LINE", type: "function", detail: "(source, fast, slow)", info: "MACD Line: fast EMA - slow EMA." },
  { label: "MACD_SIGNAL", type: "function", detail: "(source, fast, slow, signal)", info: "MACD Signal Line: EMA of MACD Line." },
  { label: "MACD_HIST", type: "function", detail: "(source, fast, slow, signal)", info: "MACD Histogram: MACD Line - Signal Line." },
  { label: "ABS", type: "function", detail: "(source)", info: "Absolute value of source." },
  { label: "SQRT", type: "function", detail: "(source)", info: "Square root of source." },
  { label: "ROUND", type: "function", detail: "(source, decimals)", info: "Round source to specified decimal places." },
  { label: "NZ", type: "function", detail: "(source, replacement)", info: "Replaces NaN values with replacement value (default 0)." },
  { label: "NA", type: "function", detail: "()", info: "Returns NaN / null value." },
  { label: "FIXNAN", type: "function", detail: "(source)", info: "Replaces NaN values with previous non-NaN value." },
  { label: "IFF", type: "function", detail: "(condition, thenVal, elseVal)", info: "If condition is true returns thenVal, else elseVal." },
  { label: "alertcondition", type: "function", detail: '(condition, title, message, freq="once_per_bar")', info: "Defines a named alert condition event." },
  { label: "alert", type: "function", detail: '(message, freq="once_per_bar")', info: "Emits a dynamic alert trigger with a message." },
];

export const FIELD_COMPLETIONS: readonly FormulaCompletionItem[] = [
  { label: "C", type: "variable", detail: "field", info: "Close price of current bar." },
  { label: "O", type: "variable", detail: "field", info: "Open price of current bar." },
  { label: "H", type: "variable", detail: "field", info: "High price of current bar." },
  { label: "L", type: "variable", detail: "field", info: "Low price of current bar." },
  { label: "V", type: "variable", detail: "field", info: "Volume of current bar." },
  { label: "close", type: "variable", detail: "field alias", info: "Close price alias." },
  { label: "open", type: "variable", detail: "field alias", info: "Open price alias." },
  { label: "high", type: "variable", detail: "field alias", info: "High price alias." },
  { label: "low", type: "variable", detail: "field alias", info: "Low price alias." },
  { label: "volume", type: "variable", detail: "field alias", info: "Volume alias." },
  { label: "C1", type: "variable", detail: "field (1-bar lag)", info: "Close price 1 bar ago." },
  { label: "O1", type: "variable", detail: "field (1-bar lag)", info: "Open price 1 bar ago." },
  { label: "H1", type: "variable", detail: "field (1-bar lag)", info: "High price 1 bar ago." },
  { label: "L1", type: "variable", detail: "field (1-bar lag)", info: "Low price 1 bar ago." },
  { label: "V1", type: "variable", detail: "field (1-bar lag)", info: "Volume 1 bar ago." },
];

export const SNIPPET_COMPLETIONS: readonly Completion[] = [
  snippetCompletion('alertcondition(${condition}, "${Title}", "${Message}", freq="once_per_bar")', {
    label: "alertcondition",
    detail: "snippet",
    type: "snippet",
    info: 'alertcondition(condition, "Title", "Message", freq="once_per_bar")',
    boost: 2,
  }),
  snippetCompletion("CROSSOVER(${source1}, ${source2})", {
    label: "CROSSOVER",
    detail: "snippet",
    type: "snippet",
    info: "CROSSOVER(source1, source2)",
    boost: 2,
  }),
  snippetCompletion("PIVOTHIGH(${H}, ${5}, ${5})", {
    label: "PIVOTHIGH",
    detail: "snippet",
    type: "snippet",
    info: "PIVOTHIGH(H, 5, 5)",
    boost: 2,
  }),
];

export const ALL_COMPLETIONS: readonly Completion[] = [
  ...SNIPPET_COMPLETIONS,
  ...TA_FUNCTION_COMPLETIONS.map((item) => ({
    label: item.label,
    type: item.type,
    detail: item.detail,
    info: item.info,
  })),
  ...FIELD_COMPLETIONS.map((item) => ({
    label: item.label,
    type: item.type,
    detail: item.detail,
    info: item.info,
  })),
];

export function formulaCompletionSource(context: CompletionContext): CompletionResult | null {
  const word = context.matchBefore(/[A-Za-z0-9_.]*/);
  if (!word || (word.from === word.to && !context.explicit)) {
    return null;
  }
  return {
    from: word.from,
    options: ALL_COMPLETIONS,
    validFor: /^[A-Za-z0-9_.]*$/,
  };
}

export interface FormulaEditorProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  readOnly?: boolean;
  minHeight?: string;
  maxHeight?: string;
  height?: string;
  onBlur?: () => void;
}

export function FormulaEditor({
  value,
  onChange,
  placeholder,
  className,
  readOnly = false,
  minHeight = "120px",
  maxHeight = "280px",
  height = "160px",
  onBlur,
}: FormulaEditorProps): React.ReactElement {
  const extensions = useMemo(
    () => [
      autocompletion({
        override: [formulaCompletionSource],
        defaultKeymap: true,
      }),
    ],
    [],
  );

  return (
    <div className={`overflow-hidden rounded-md border border-border/80 bg-[#111114] font-mono text-xs ${className ?? ""}`}>
      <CodeMirror
        value={value}
        height={height}
        minHeight={minHeight}
        maxHeight={maxHeight}
        theme={oneDark}
        placeholder={placeholder ?? "// Enter formula or alertcondition script..."}
        readOnly={readOnly}
        onChange={onChange}
        onBlur={onBlur}
        extensions={extensions}
        basicSetup={{
          lineNumbers: true,
          highlightActiveLineGutter: true,
          highlightSpecialChars: true,
          foldGutter: false,
          drawSelection: true,
          dropCursor: true,
          allowMultipleSelections: true,
          indentOnInput: true,
          bracketMatching: true,
          closeBrackets: true,
          autocompletion: false,
          rectangularSelection: true,
          crosshairCursor: false,
          highlightActiveLine: true,
          highlightSelectionMatches: true,
          closeBracketsKeymap: true,
          defaultKeymap: true,
          searchKeymap: true,
          historyKeymap: true,
          foldKeymap: false,
          completionKeymap: true,
          lintKeymap: false,
        }}
        style={{
          height: "100%",
          fontSize: "12px",
          fontFamily: "var(--font-mono, monospace)",
        }}
      />
    </div>
  );
}
