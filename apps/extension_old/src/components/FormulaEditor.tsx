/**
 * Monaco-backed formula editor for the screener DSL.
 *
 * Drop-in replacement for the `<textarea>` we used in the column-properties
 * and create-alert dialogs:
 *
 *   - Syntax highlighting via the Monarch tokenizer in
 *     `lib/formula-language.ts`.
 *   - Autocomplete on field tokens (C/O/H/L/V), function names (SMA, EMA,
 *     RSI, …) with snippets that pre-fill `(C, 50)`-style arguments,
 *     shorthand forms (SMAC50, EMAC20, …), and AND/OR/NOT keywords.
 *   - Inline validation — runs `parse()` on every change; on failure
 *     places a single Error marker at the reported position so the user
 *     sees the squiggly + a hover with the message.
 *   - Stripped chrome — no minimap, no line numbers, no glyph margin.
 *     Looks like a textarea, behaves like a smart editor.
 *
 * Lazy-load this component (`React.lazy(() => import("./FormulaEditor"))`)
 * — it pulls in ~3 MB of Monaco. Suspense fallback should be a plain
 * textarea so the dialog is usable while Monaco resolves over the
 * network/CDN on first open.
 */

import Editor, {
  loader,
  type Monaco,
  type OnChange,
  type OnMount,
} from "@monaco-editor/react";
import { FormulaError, parse } from "@terminal/shared";
import * as monaco from "monaco-editor";
import type * as MonacoNS from "monaco-editor";
import type React from "react";
import { useEffect, useRef, useState } from "react";

import {
  FORMULA_LANG_ID,
  registerFormulaLanguage,
} from "../lib/formula-language.js";

// Tell `@monaco-editor/react` to use the locally-bundled Monaco rather
// than fetching from the jsdelivr CDN — Chrome MV3's default CSP blocks
// remote script loads, so without this the editor never initialises in
// the sidepanel. The bundling cost (~3 MB) lands in this very chunk
// because FormulaEditor itself is lazy-loaded by every call site.
loader.config({ monaco });

interface FormulaEditorProps {
  value: string;
  onChange: (next: string) => void;
  /** Pixel height of the editor. Default 96 — about 5–6 lines at 12 px font. */
  height?: number;
  placeholder?: string;
  /** Disable typing (keeps highlighting). */
  readOnly?: boolean;
  /** Auto-focus on mount (e.g. dialog open). */
  autoFocus?: boolean;
}

export default function FormulaEditor({
  value,
  onChange,
  height = 96,
  placeholder,
  readOnly = false,
  autoFocus = false,
}: FormulaEditorProps): React.ReactElement {
  const editorRef = useRef<MonacoNS.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<Monaco | null>(null);
  const [showPlaceholder, setShowPlaceholder] = useState(value.length === 0);

  const handleMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;
    registerFormulaLanguage(monaco);
    monaco.editor.setModelLanguage(editor.getModel()!, FORMULA_LANG_ID);

    if (autoFocus) {
      // Defer to next frame — ensures the dialog's focus trap has settled.
      requestAnimationFrame(() => editor.focus());
    }

    // Re-validate the initial value once the language is registered.
    validate(value, editor, monaco);
  };

  const handleChange: OnChange = (next) => {
    const v = next ?? "";
    setShowPlaceholder(v.length === 0);
    onChange(v);
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (editor !== null && monaco !== null) {
      validate(v, editor, monaco);
    }
  };

  // External `value` writes (e.g. dialog re-opens, parent resets) need to
  // re-validate too — Monaco's `onChange` only fires on user edits.
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (editor === null || monaco === null) return;
    setShowPlaceholder(value.length === 0);
    validate(value, editor, monaco);
  }, [value]);

  return (
    <div
      className="relative rounded-sm border border-border bg-input focus-within:border-primary"
      style={{ height }}
    >
      <Editor
        height="100%"
        language={FORMULA_LANG_ID}
        theme="screener-dark"
        value={value}
        onChange={handleChange}
        onMount={handleMount}
        options={{
          readOnly,
          minimap: { enabled: false },
          lineNumbers: "off",
          glyphMargin: false,
          folding: false,
          lineDecorationsWidth: 0,
          lineNumbersMinChars: 0,
          scrollBeyondLastLine: false,
          renderLineHighlight: "none",
          overviewRulerLanes: 0,
          overviewRulerBorder: false,
          hideCursorInOverviewRuler: true,
          padding: { top: 6, bottom: 6 },
          fontFamily:
            "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
          fontSize: 12,
          fontLigatures: false,
          wordWrap: "on",
          scrollbar: {
            vertical: "auto",
            horizontal: "hidden",
            verticalScrollbarSize: 6,
            verticalSliderSize: 6,
            useShadows: false,
          },
          contextmenu: false,
          quickSuggestions: { other: true, comments: false, strings: false },
          suggestOnTriggerCharacters: true,
          tabCompletion: "on",
          fixedOverflowWidgets: true,
          automaticLayout: true,
        }}
      />
      {showPlaceholder && placeholder !== undefined ? (
        // Monaco doesn't have a native placeholder; overlay a static
        // span at the editor's content origin. `pointer-events-none`
        // so it doesn't intercept clicks; cleared on first keystroke.
        <span
          className="pointer-events-none absolute left-2 top-1.5 select-none font-mono text-[12px] text-muted-foreground/50"
          aria-hidden
        >
          {placeholder}
        </span>
      ) : null}
    </div>
  );
}

// ─── Validation ────────────────────────────────────────────────────

/**
 * Run `parse(value)` and turn the result into a model marker. Empty input
 * clears markers. Successful parse clears markers. Any FormulaError gets
 * a single inline error marker at the reported character offset.
 */
function validate(
  value: string,
  editor: MonacoNS.editor.IStandaloneCodeEditor,
  monaco: Monaco,
): void {
  const model = editor.getModel();
  if (model === null) return;

  const trimmed = value.trim();
  if (trimmed.length === 0) {
    monaco.editor.setModelMarkers(model, FORMULA_LANG_ID, []);
    return;
  }

  try {
    parse(value);
    monaco.editor.setModelMarkers(model, FORMULA_LANG_ID, []);
  } catch (err) {
    const message =
      err instanceof FormulaError ? err.userMessage : String(err);
    const offset =
      err instanceof FormulaError && typeof err.position === "number"
        ? err.position
        : 0;
    const { lineNumber, column } = offsetToPosition(value, offset);
    monaco.editor.setModelMarkers(model, FORMULA_LANG_ID, [
      {
        severity: monaco.MarkerSeverity.Error,
        message,
        startLineNumber: lineNumber,
        startColumn: column,
        endLineNumber: lineNumber,
        endColumn: column + 1,
      },
    ]);
  }
}

/** 0-based offset → 1-based `{ lineNumber, column }` (Monaco's model). */
function offsetToPosition(
  text: string,
  offset: number,
): { lineNumber: number; column: number } {
  let lineNumber = 1;
  let column = 1;
  const stop = Math.min(offset, text.length);
  for (let i = 0; i < stop; i++) {
    if (text[i] === "\n") {
      lineNumber++;
      column = 1;
    } else {
      column++;
    }
  }
  return { lineNumber, column };
}
