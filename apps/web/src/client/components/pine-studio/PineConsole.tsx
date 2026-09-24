/**
 * PineConsole — Output Console for Pine Script Transpilation & Compiler Logs
 */
import React from "react";
import { Terminal, CheckCircle2, AlertCircle, XCircle, Trash2, ChevronDown, ChevronUp } from "lucide-react";
import { type CompilationError } from "./pine-transpiler-service";

export interface ConsoleLogEntry {
  id: string;
  type: "success" | "error" | "info";
  message: string;
  error?: CompilationError;
  timestamp: number;
}

export interface PineConsoleProps {
  logs: ConsoleLogEntry[];
  onClear: () => void;
  isOpen: boolean;
  onToggle: () => void;
  onSelectPosition?: (line?: number, column?: number) => void;
}

export function PineConsole({
  logs,
  onClear,
  isOpen,
  onToggle,
  onSelectPosition,
}: PineConsoleProps): React.ReactElement {
  const formatTime = (ts: number): string => {
    const d = new Date(ts);
    return `${d.toLocaleTimeString()}.${String(d.getMilliseconds()).padStart(3, "0")}`;
  };

  const errorCount = logs.filter((l) => l.type === "error").length;

  return (
    <div className="flex flex-col bg-[#0f0f12] border-t border-border text-xs font-mono select-none">
      {/* Console Header Bar */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#141418] border-b border-border/50 text-muted-foreground">
        <button
          type="button"
          onClick={onToggle}
          className="flex items-center gap-2 font-medium hover:text-foreground transition-colors cursor-pointer"
        >
          <Terminal className="h-3.5 w-3.5 text-primary" />
          <span>Compiler Output Console</span>
          {errorCount > 0 ? (
            <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-destructive/20 text-destructive border border-destructive/30 font-semibold">
              {errorCount} {errorCount === 1 ? "error" : "errors"}
            </span>
          ) : (
            <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-green-500/10 text-green-400 border border-green-500/20">
              OK
            </span>
          )}
          {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
        </button>

        <div className="flex items-center gap-2">
          {logs.length > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onClear();
              }}
              title="Clear output"
              className="p-1 hover:text-foreground text-muted-foreground/80 hover:bg-muted/30 rounded transition-colors cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Console Log Body */}
      {isOpen && (
        <div className="h-36 overflow-y-auto p-2.5 space-y-1.5 select-text bg-[#0c0c0e]">
          {logs.length === 0 ? (
            <div className="text-muted-foreground/60 italic py-2 px-1">
              Console ready. Compile or add a script to see transpiler output.
            </div>
          ) : (
            logs.map((log) => (
              <div
                key={log.id}
                className={`flex items-start gap-2 p-1.5 rounded text-xs transition-colors ${
                  log.type === "error"
                    ? "bg-destructive/10 text-red-300 border-l-2 border-destructive"
                    : log.type === "success"
                    ? "bg-green-500/10 text-green-300 border-l-2 border-green-500"
                    : "text-muted-foreground"
                }`}
              >
                <div className="mt-0.5 shrink-0">
                  {log.type === "error" ? (
                    <XCircle className="h-3.5 w-3.5 text-destructive" />
                  ) : log.type === "success" ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-green-400" />
                  ) : (
                    <AlertCircle className="h-3.5 w-3.5 text-blue-400" />
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground/60 text-[10px]">
                      [{formatTime(log.timestamp)}]
                    </span>
                    <span className="font-semibold break-all">{log.message}</span>
                  </div>

                  {log.error && (log.error.line !== undefined || log.error.column !== undefined) && (
                    <div className="mt-1 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectPosition?.(log.error?.line, log.error?.column)}
                        className="inline-flex items-center px-1.5 py-0.5 rounded bg-destructive/20 text-destructive text-[11px] font-mono hover:bg-destructive/30 transition-colors cursor-pointer"
                      >
                        Line {log.error.line ?? "?"}
                        {log.error.column !== undefined ? `:${log.error.column}` : ""}
                      </button>
                      <span className="text-[11px] text-muted-foreground">Click to inspect</span>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
