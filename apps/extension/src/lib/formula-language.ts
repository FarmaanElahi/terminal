/**
 * Monaco language registration for the screener formula DSL.
 *
 * Two pieces:
 *
 *   1. **Tokenizer** (Monarch). Highlights field names (C/O/H/L/V),
 *      function names (SMA, EMA, RSI, …), shift-operators (`.5`),
 *      keywords (AND/OR/NOT), numbers, parens, and comparators.
 *
 *   2. **Completion provider**. Suggests fields, functions, shorthand
 *      forms (SMAC50 = SMA(C, 50)), and the AND/OR/NOT keywords. Triggers
 *      on word characters; ranks by prefix match.
 *
 * Registration is **idempotent and lazy** — `registerFormulaLanguage(monaco)`
 * is called once on the first FormulaEditor mount. Re-mounts are free.
 */

import type { Monaco } from "@monaco-editor/react";
import type * as MonacoNS from "monaco-editor";

const LANG_ID = "screener-formula";

const FIELDS = [
  "C",
  "O",
  "H",
  "L",
  "V",
  "CLOSE",
  "OPEN",
  "HIGH",
  "LOW",
  "VOLUME",
] as const;

interface FuncSuggestion {
  name: string;
  signature: string;
  doc: string;
  /** What inserts when the user picks this — defaults to `${name}(${defaults})` */
  insertText?: string;
}

const FUNCTIONS: ReadonlyArray<FuncSuggestion> = [
  {
    name: "SMA",
    signature: "SMA(source, length)",
    doc: "Simple moving average. e.g. `SMA(C, 50)`.",
    insertText: "SMA(${1:C}, ${2:50})",
  },
  {
    name: "EMA",
    signature: "EMA(source, length)",
    doc: "Exponential moving average. e.g. `EMA(C, 20)`.",
    insertText: "EMA(${1:C}, ${2:20})",
  },
  {
    name: "MIN",
    signature: "MIN(source, length)",
    doc: "Rolling minimum over the last `length` bars.",
    insertText: "MIN(${1:C}, ${2:20})",
  },
  {
    name: "MAX",
    signature: "MAX(source, length)",
    doc: "Rolling maximum over the last `length` bars.",
    insertText: "MAX(${1:C}, ${2:20})",
  },
  {
    name: "HIGHEST",
    signature: "HIGHEST(source, length)",
    doc: "Alias for MAX — rolling maximum.",
    insertText: "HIGHEST(${1:C}, ${2:20})",
  },
  {
    name: "LOWEST",
    signature: "LOWEST(source, length)",
    doc: "Alias for MIN — rolling minimum.",
    insertText: "LOWEST(${1:C}, ${2:20})",
  },
  {
    name: "RSI",
    signature: "RSI(source, length)",
    doc: "Relative strength index. Default length 14.",
    insertText: "RSI(${1:C}, ${2:14})",
  },
  {
    name: "RMV",
    signature: "RMV(source, length)",
    doc: "Range moving variance.",
    insertText: "RMV(${1:C}, ${2:14})",
  },
];

const KEYWORDS = ["AND", "OR", "NOT"] as const;

/**
 * Common shorthand pattern `<FUNC>C<N>` (e.g. SMAC50 → SMA(C, 50)). We
 * surface a few prebaked completions so users discover the shorthand
 * without trial-and-error. The real parser accepts arbitrary `N`.
 */
const SHORTHAND_COMPLETIONS: ReadonlyArray<{
  label: string;
  insertText: string;
  doc: string;
}> = [
  { label: "SMAC10", insertText: "SMAC10", doc: "= SMA(C, 10)" },
  { label: "SMAC20", insertText: "SMAC20", doc: "= SMA(C, 20)" },
  { label: "SMAC50", insertText: "SMAC50", doc: "= SMA(C, 50)" },
  { label: "SMAC200", insertText: "SMAC200", doc: "= SMA(C, 200)" },
  { label: "EMAC10", insertText: "EMAC10", doc: "= EMA(C, 10)" },
  { label: "EMAC20", insertText: "EMAC20", doc: "= EMA(C, 20)" },
  { label: "EMAC50", insertText: "EMAC50", doc: "= EMA(C, 50)" },
  { label: "EMAC200", insertText: "EMAC200", doc: "= EMA(C, 200)" },
  { label: "MINC20", insertText: "MINC20", doc: "= MIN(C, 20)" },
  { label: "MAXC20", insertText: "MAXC20", doc: "= MAX(C, 20)" },
];

let registered = false;

/**
 * Register the language with Monaco — tokenizer, theme rules, and the
 * completion provider. Safe to call repeatedly; the work runs once.
 */
export function registerFormulaLanguage(monaco: Monaco): void {
  if (registered) return;
  registered = true;

  monaco.languages.register({ id: LANG_ID });

  monaco.languages.setLanguageConfiguration(LANG_ID, {
    autoClosingPairs: [
      { open: "(", close: ")" },
      { open: "[", close: "]" },
    ],
    surroundingPairs: [
      { open: "(", close: ")" },
      { open: "[", close: "]" },
    ],
    brackets: [["(", ")"], ["[", "]"]],
  });

  monaco.languages.setMonarchTokensProvider(LANG_ID, {
    ignoreCase: true,
    fields: FIELDS as unknown as string[],
    keywords: KEYWORDS as unknown as string[],
    functions: FUNCTIONS.map((f) => f.name),
    operators: ["+", "-", "*", "/", "<", ">", "<=", ">=", "=", "!="],
    tokenizer: {
      root: [
        // Numbers (incl. decimals).
        [/-?\d+(\.\d+)?/, "number"],
        // `param x = 10` preprocessing — multiline param lines.
        [/^\s*param\b/, "keyword"],
        // Bar-shift suffix: `.5` after an identifier or `)`.
        [/\.\d+/, "number.shift"],
        // Identifiers — disambiguate fields / functions / keywords.
        [
          /[a-zA-Z_][a-zA-Z0-9_]*/,
          {
            cases: {
              "@fields": "variable.field",
              "@functions": "support.function",
              "@keywords": "keyword",
              "@default": "identifier",
            },
          },
        ],
        // Comparators / operators.
        [/<=|>=|!=|<|>|=/, "operator.compare"],
        [/[+\-*/]/, "operator"],
        // Delimiters.
        [/[(),]/, "delimiter"],
        // Whitespace.
        [/\s+/, "white"],
      ],
    },
  });

  // Theme tuned to match the sidepanel's shadcn dark palette (see
  // `globals.css`). Token colours are pulled from Tailwind's *-400 swatches
  // so they read clearly against the muted oklch background without
  // looking like a Dracula-style terminal.
  //
  // Background is transparent — the wrapping `<div class="bg-input">` in
  // FormulaEditor supplies the surface, so the editor inherits the same
  // tone as our `<input>` primitive everywhere else in the UI.
  monaco.editor.defineTheme("screener-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [
      // OHLCV fields — sky-400, the same hue as the screener's primary
      // accent. Bold so the user can spot field references at a glance.
      { token: "variable.field", foreground: "38bdf8", fontStyle: "bold" },
      // Functions — violet-400. Distinct from fields, calmer than red.
      { token: "support.function", foreground: "a78bfa" },
      // Keywords (AND/OR/NOT/param) — red-400, matches the destructive
      // hue in the rest of the UI without being shouty.
      { token: "keyword", foreground: "f87171" },
      // Numbers — amber-400. Slightly warm against the cool blue/violet.
      { token: "number", foreground: "fbbf24" },
      // Bar-shift offset (`.5`) — same hue as numbers but italic so the
      // reader can tell `C.5` from `C` plus a literal.
      { token: "number.shift", foreground: "fbbf24", fontStyle: "italic" },
      // Comparators (>, <, =) — emerald-400, picks up the screener's
      // success palette so the "this row passes" semantics carry over.
      { token: "operator.compare", foreground: "34d399" },
      // Arithmetic — muted, since the eye should follow the operands.
      { token: "operator", foreground: "94a3b8" },
      { token: "delimiter", foreground: "64748b" },
      // Default identifier (e.g. unknown symbol) — light, slightly faded.
      { token: "identifier", foreground: "cbd5e1" },
    ],
    colors: {
      // Surface — transparent so the wrapper's `bg-input` shows through.
      "editor.background": "#00000000",
      "editor.foreground": "#e7e9ec",
      "editorCursor.foreground": "#e7e9ec",
      "editor.selectionBackground": "#3b82f655",
      "editor.inactiveSelectionBackground": "#3b82f622",
      "editor.lineHighlightBackground": "#00000000",
      "editorLineNumber.foreground": "#3a3e46",
      "editorIndentGuide.background1": "#2c303744",
      "editorBracketMatch.background": "#3b82f622",
      "editorBracketMatch.border": "#3b82f6aa",
      // Suggestion widget — match dropdown / popover styling.
      "editorWidget.background": "#22252b",
      "editorWidget.border": "#3a3e46",
      "editorSuggestWidget.background": "#22252b",
      "editorSuggestWidget.border": "#3a3e46",
      "editorSuggestWidget.foreground": "#cbd5e1",
      "editorSuggestWidget.highlightForeground": "#38bdf8",
      "editorSuggestWidget.selectedBackground": "#3b82f633",
      "editorSuggestWidget.selectedForeground": "#e7e9ec",
      // Hover (used by error markers).
      "editorHoverWidget.background": "#22252b",
      "editorHoverWidget.border": "#3a3e46",
      "editorHoverWidget.foreground": "#cbd5e1",
      // Error markers — destructive red, at lower opacity for the squiggle.
      "editorError.foreground": "#f87171",
      "editorError.border": "#00000000",
      // Scrollbar — barely visible until hovered.
      "scrollbar.shadow": "#00000000",
      "scrollbarSlider.background": "#3a3e4666",
      "scrollbarSlider.hoverBackground": "#3a3e46aa",
      "scrollbarSlider.activeBackground": "#3a3e46cc",
    },
  });

  monaco.languages.registerCompletionItemProvider(LANG_ID, {
    triggerCharacters: ["(", ",", " "],
    provideCompletionItems(
      model: MonacoNS.editor.ITextModel,
      position: MonacoNS.Position,
    ) {
      const word = model.getWordUntilPosition(position);
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };
      const Kind = monaco.languages.CompletionItemKind;
      const InsertRule = monaco.languages.CompletionItemInsertTextRule;
      const suggestions: import("monaco-editor").languages.CompletionItem[] = [];

      for (const f of FIELDS) {
        suggestions.push({
          label: f,
          kind: Kind.Variable,
          insertText: f,
          detail: "OHLCV field",
          range,
          sortText: `0_${f}`,
        });
      }

      for (const fn of FUNCTIONS) {
        suggestions.push({
          label: { label: fn.name, detail: fn.signature.slice(fn.name.length) },
          kind: Kind.Function,
          insertText: fn.insertText ?? `${fn.name}($0)`,
          insertTextRules: InsertRule.InsertAsSnippet,
          documentation: { value: fn.doc },
          detail: fn.signature,
          range,
          sortText: `1_${fn.name}`,
        });
      }

      for (const sh of SHORTHAND_COMPLETIONS) {
        suggestions.push({
          label: sh.label,
          kind: Kind.Snippet,
          insertText: sh.insertText,
          documentation: sh.doc,
          detail: "shorthand",
          range,
          sortText: `2_${sh.label}`,
        });
      }

      for (const kw of KEYWORDS) {
        suggestions.push({
          label: kw,
          kind: Kind.Keyword,
          insertText: kw,
          range,
          sortText: `3_${kw}`,
        });
      }

      return { suggestions };
    },
  });
}

/** Exported so the FormulaEditor and its theme stay in sync. */
export { LANG_ID as FORMULA_LANG_ID };
