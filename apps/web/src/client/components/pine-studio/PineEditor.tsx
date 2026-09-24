/**
 * PineEditor — On-screen Pine Script Editor Panel
 *
 * Provides syntax editing with CodeMirror, script selection,
 * hotkey shortcut support (Cmd/Ctrl + S), and compilation actions.
 */
import React, { useEffect, useRef } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { oneDark } from "@codemirror/theme-one-dark";
import {
  Play,
  Plus,
  Trash2,
  FileCode,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  Sparkles,
  Save,
} from "lucide-react";
import { type CustomIndicatorRecord } from "./indicator-registry";

export interface PineEditorProps {
  currentScript: CustomIndicatorRecord | null;
  scripts: CustomIndicatorRecord[];
  code: string;
  onChangeCode: (code: string) => void;
  onSelectScript: (id: string) => void;
  onNewScript: () => void;
  onDeleteScript: (id: string) => void;
  onSaveScript?: () => void;
  onApplyToChart: () => void;
  isCompiling: boolean;
  status: "idle" | "success" | "error" | "saved";
  statusMessage?: string;
}

export function PineEditor({
  currentScript,
  scripts,
  code,
  onChangeCode,
  onSelectScript,
  onNewScript,
  onDeleteScript,
  onSaveScript,
  onApplyToChart,
  isCompiling,
  status,
  statusMessage,
}: PineEditorProps): React.ReactElement {
  const containerRef = useRef<HTMLDivElement>(null);

  // Global & container hotkey support (Cmd+S / Ctrl+S)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (onSaveScript) {
          onSaveScript();
        } else {
          onApplyToChart();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onSaveScript, onApplyToChart]);

  return (
    <div
      ref={containerRef}
      className="flex flex-col h-full w-full bg-[#111114] text-foreground border-t border-border overflow-hidden select-none font-sans"
    >
      {/* Top Toolbar */}
      <div className="flex items-center justify-between px-3 py-2 bg-[#17171c] border-b border-border text-xs gap-3 flex-wrap">
        {/* Left Section: Title & Script Selector */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 font-semibold text-foreground/90">
            <FileCode className="h-4 w-4 text-primary" />
            <span>Pine Editor</span>
            <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-primary/20 text-primary border border-primary/30">
              v5/v6
            </span>
          </div>

          <div className="h-4 w-px bg-border mx-1" />

          {/* Script Selector Dropdown */}
          <div className="flex items-center gap-1.5">
            <select
              value={currentScript?.id || ""}
              onChange={(e) => onSelectScript(e.target.value)}
              className="bg-[#202028] text-foreground text-xs rounded border border-border px-2 py-1 outline-none hover:border-primary/50 focus:border-primary transition-colors cursor-pointer"
            >
              {scripts.map((script) => (
                <option key={script.id} value={script.id}>
                  {script.name} {script.isActive ? "(Active)" : ""}
                </option>
              ))}
            </select>

            {/* New Script Button */}
            <button
              type="button"
              onClick={onNewScript}
              title="Create new Pine Script indicator"
              className="flex items-center gap-1 px-2 py-1 rounded bg-[#202028] hover:bg-muted text-xs text-foreground/80 hover:text-foreground border border-border transition-colors cursor-pointer"
            >
              <Plus className="h-3 w-3" />
              <span>New Script</span>
            </button>

            {/* Delete Script Button */}
            {scripts.length > 1 && currentScript && (
              <button
                type="button"
                onClick={() => onDeleteScript(currentScript.id)}
                title="Delete current script"
                className="p-1 rounded hover:bg-destructive/20 text-muted-foreground hover:text-destructive transition-colors cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Right Section: Status Indicator & Action Buttons */}
        <div className="flex items-center gap-2.5">
          {/* Status Badge */}
          <div className="flex items-center gap-1.5 text-xs font-mono">
            {status === "success" && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-green-500/15 text-green-400 border border-green-500/30 text-[11px]">
                <CheckCircle2 className="h-3 w-3" />
                <span>Compiled successfully</span>
              </span>
            )}
            {status === "error" && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-destructive/15 text-destructive border border-destructive/30 text-[11px]">
                <AlertCircle className="h-3 w-3" />
                <span>Compilation error</span>
              </span>
            )}
            {status === "saved" && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-400 border border-blue-500/30 text-[11px]">
                <CheckCircle2 className="h-3 w-3" />
                <span>Saved</span>
              </span>
            )}
            {status === "idle" && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-muted/40 text-muted-foreground border border-border text-[11px]">
                <span>Ready</span>
              </span>
            )}
          </div>

          {/* Save Script Button */}
          <button
            type="button"
            onClick={onSaveScript || onApplyToChart}
            title="Save script to local storage (Cmd/Ctrl+S)"
            className="flex items-center gap-1.5 px-2.5 py-1.2 rounded bg-[#202028] hover:bg-[#2b2b36] text-xs text-foreground/90 hover:text-foreground border border-border hover:border-blue-500/50 transition-colors cursor-pointer"
          >
            <Save className="h-3.5 w-3.5 text-blue-400" />
            <span>Save</span>
            <kbd className="hidden sm:inline-block ml-0.5 px-1 py-0.2 text-[9px] rounded bg-white/10 font-mono text-muted-foreground">
              ⌘S
            </kbd>
          </button>

          {/* Add to Chart / Update Button */}
          <button
            type="button"
            onClick={onApplyToChart}
            disabled={isCompiling}
            className={`flex items-center gap-1.5 px-3 py-1.2 rounded font-medium text-xs shadow-sm transition-all cursor-pointer ${
              isCompiling
                ? "bg-primary/50 text-white cursor-wait"
                : "bg-blue-600 hover:bg-blue-500 active:bg-blue-700 text-white hover:shadow"
            }`}
          >
            <Play className={`h-3 w-3 fill-current ${isCompiling ? "animate-spin" : ""}`} />
            <span>{currentScript?.isActive ? "Update on Chart" : "Add to Chart"}</span>
          </button>
        </div>
      </div>

      {/* Editor Body */}
      <div className="flex-1 min-h-0 relative select-text">
        <CodeMirror
          value={code}
          height="100%"
          theme={oneDark}
          onChange={onChangeCode}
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
            autocompletion: true,
            rectangularSelection: true,
            crosshairCursor: true,
            highlightActiveLine: true,
            highlightSelectionMatches: true,
            closeBracketsKeymap: true,
            defaultKeymap: true,
            searchKeymap: true,
            historyKeymap: true,
            foldKeymap: true,
            completionKeymap: true,
            lintKeymap: true,
          }}
          style={{ height: "100%", fontSize: "13px", fontFamily: "var(--font-mono, monospace)" }}
        />
      </div>
    </div>
  );
}
