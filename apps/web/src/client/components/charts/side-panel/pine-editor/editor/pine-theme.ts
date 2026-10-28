/** CodeMirror chrome uses the app theme tokens; syntax follows VS Code. */
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";

export type PineThemeMode = "dark" | "light";

const darkHighlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.controlKeyword, tags.moduleKeyword], color: "#c586c0" },
  { tag: [tags.operatorKeyword, tags.operator], color: "#d4d4d4" },
  { tag: [tags.string, tags.special(tags.string)], color: "#ce9178" },
  { tag: [tags.number, tags.bool, tags.null], color: "#b5cea8" },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: "#6a9955", fontStyle: "italic" },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: "#dcdcaa" },
  { tag: [tags.variableName, tags.propertyName, tags.attributeName], color: "#9cdcfe" },
  { tag: [tags.typeName, tags.className, tags.namespace], color: "#4ec9b0" },
  { tag: [tags.bracket, tags.punctuation], color: "#d4d4d4" },
  { tag: tags.invalid, color: "#f23645" },
]);

const lightHighlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.controlKeyword, tags.moduleKeyword], color: "#af00db" },
  { tag: [tags.operatorKeyword, tags.operator], color: "#000000" },
  { tag: [tags.string, tags.special(tags.string)], color: "#a31515" },
  { tag: [tags.number, tags.bool, tags.null], color: "#098658" },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: "#008000", fontStyle: "italic" },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: "#795e26" },
  { tag: [tags.variableName, tags.propertyName, tags.attributeName], color: "#001080" },
  { tag: [tags.typeName, tags.className, tags.namespace], color: "#267f99" },
  { tag: [tags.bracket, tags.punctuation], color: "#1e293b" },
  { tag: tags.invalid, color: "#cd3131" },
]);

export function pineTheme(mode: PineThemeMode) {
  return [
    EditorView.theme(
      {
        "&": {
          backgroundColor: "var(--card)",
          color: "var(--card-foreground)",
          height: "100%",
        },
        ".cm-scroller": {
          fontFamily: '"JetBrains Mono", ui-monospace, monospace',
          fontSize: "12px",
          lineHeight: "1.65",
          scrollbarWidth: "thin",
          scrollbarColor: "var(--muted) transparent",
        },
        ".cm-scroller::-webkit-scrollbar": {
          width: "6px",
          height: "6px",
        },
        ".cm-scroller::-webkit-scrollbar-track": {
          background: "transparent",
        },
        ".cm-scroller::-webkit-scrollbar-thumb": {
          background: "var(--muted)",
          borderRadius: "3px",
        },
        ".cm-scroller::-webkit-scrollbar-corner": {
          background: "transparent",
        },
        ".cm-content": { caretColor: "var(--foreground)", padding: "8px 0" },
        ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--foreground)" },
        ".cm-gutters": {
          backgroundColor: "var(--card)",
          color: "var(--muted-foreground)",
          border: "none",
          paddingRight: "4px",
        },
        ".cm-activeLineGutter": {
          backgroundColor: "transparent",
          color: "var(--foreground)",
        },
        ".cm-activeLine": {
          backgroundColor: "color-mix(in oklch, var(--foreground) 5%, transparent)",
        },
        ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": {
          backgroundColor: "color-mix(in oklch, var(--primary) 35%, transparent)",
        },
        ".cm-matchingBracket, &.cm-focused .cm-matchingBracket": {
          backgroundColor: "color-mix(in oklch, var(--primary) 20%, transparent)",
          outline: "1px solid var(--primary)",
        },
        ".cm-tooltip": {
          backgroundColor: "var(--popover)",
          border: "1px solid var(--border)",
          color: "var(--popover-foreground)",
        },
        ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
          backgroundColor: "var(--primary)",
          color: "var(--primary-foreground)",
        },
        ".cm-panels": {
          backgroundColor: "var(--card)",
          color: "var(--card-foreground)",
        },
        ".cm-searchMatch": {
          backgroundColor: "color-mix(in oklch, var(--warning) 35%, transparent)",
        },
        ".cm-lintRange-error": { textDecorationColor: "var(--destructive)" },
        ".cm-lintRange-warning": { textDecorationColor: "var(--warning)" },
        ".cm-diagnostic-error": { borderLeftColor: "var(--destructive)" },
        ".cm-diagnostic-warning": { borderLeftColor: "var(--warning)" },
      },
      { dark: mode === "dark" },
    ),
    syntaxHighlighting(mode === "dark" ? darkHighlight : lightHighlight),
  ];
}
