/** CodeMirror Pine editor surface. */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { autocompletion } from "@codemirror/autocomplete";
import { indentUnit } from "@codemirror/language";
import { lintGutter, setDiagnostics, type Diagnostic } from "@codemirror/lint";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { pineLanguage } from "./editor/pine-language";
import { pineTheme, type PineThemeMode } from "./editor/pine-theme";
import { pineCompletionSource } from "./editor/pine-completions";

export interface PineCodeEditorHandle {
  goTo(line: number, column?: number): void;
  focus(): void;
}

export interface PineCodeEditorProps {
  mode: PineThemeMode;
  value: string;
  onChange(value: string): void;
  diagnostics: Diagnostic[];
  onCursorChange?(line: number, column: number): void;
  onSave(): void;
  onRun(): void;
  onFormat(): void;
}

export const PineCodeEditor = forwardRef<PineCodeEditorHandle, PineCodeEditorProps>(
  function PineCodeEditor(
    { mode, value, onChange, diagnostics, onCursorChange, onSave, onRun, onFormat },
    ref,
  ) {
    const viewRef = useRef<EditorView | null>(null);
    const callbacks = useRef({ onChange, onCursorChange, onSave, onRun, onFormat });
    callbacks.current = { onChange, onCursorChange, onSave, onRun, onFormat };
    const stableOnChange = useCallback((next: string) => callbacks.current.onChange(next), []);

    useImperativeHandle(ref, () => ({
      goTo(line, column = 1) {
        const view = viewRef.current;
        if (!view) return;
        const lineInfo = view.state.doc.line(Math.min(Math.max(1, line), view.state.doc.lines));
        view.dispatch({
          selection: { anchor: lineInfo.from + Math.min(Math.max(0, column - 1), lineInfo.length) },
          scrollIntoView: true,
        });
        view.focus();
      },
      focus() {
        viewRef.current?.focus();
      },
    }));

    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch(setDiagnostics(view.state, diagnostics));
    }, [diagnostics]);

    const extensions = useMemo(
      () => [
        pineLanguage,
        ...pineTheme(mode),
        indentUnit.of("    "),
        EditorState.tabSize.of(4),
        autocompletion({ override: [pineCompletionSource] }),
        lintGutter(),
        keymap.of([
          {
            key: "Mod-s",
            preventDefault: true,
            run: () => {
              callbacks.current.onSave();
              return true;
            },
          },
          {
            key: "Mod-Enter",
            preventDefault: true,
            run: () => {
              callbacks.current.onRun();
              return true;
            },
          },
          {
            key: "Shift-Alt-f",
            preventDefault: true,
            run: () => {
              callbacks.current.onFormat();
              return true;
            },
          },
        ]),
        EditorView.updateListener.of((update) => {
          if (!update.selectionSet && !update.docChanged) return;
          const head = update.state.selection.main.head;
          const line = update.state.doc.lineAt(head);
          callbacks.current.onCursorChange?.(line.number, head - line.from + 1);
        }),
      ],
      [mode],
    );

    return (
      <CodeMirror
        value={value}
        onChange={stableOnChange}
        height="100%"
        theme="none"
        style={{ height: "100%" }}
        extensions={extensions}
        onCreateEditor={(view) => {
          viewRef.current = view;
          view.dispatch(setDiagnostics(view.state, diagnostics));
        }}
        basicSetup={{
          lineNumbers: true,
          highlightActiveLineGutter: true,
          highlightSpecialChars: true,
          foldGutter: true,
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
          foldKeymap: true,
          completionKeymap: true,
          lintKeymap: false,
        }}
      />
    );
  },
);
