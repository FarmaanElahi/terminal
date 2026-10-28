/** Compact editor log drawer. */
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Info, Trash2, XCircle } from "lucide-react";

export interface PineLog {
  id: string;
  at: number;
  level: "info" | "success" | "warning" | "error";
  message: string;
  line?: number;
  column?: number;
}

const ICONS = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: XCircle,
} as const;

const COLORS = {
  info: "text-primary",
  success: "text-success",
  warning: "text-warning",
  error: "text-destructive",
} as const;

function clock(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour12: false });
}

export function PineLogs({
  logs,
  onClear,
  onSelect,
}: {
  logs: PineLog[];
  onClear(): void;
  onSelect(line: number, column?: number): void;
}): React.ReactElement {
  const [open, setOpen] = useState(true);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const errors = logs.filter((log) => log.level === "error").length;
  const warnings = logs.filter((log) => log.level === "warning").length;

  useEffect(() => {
    const body = bodyRef.current;
    if (body && open) body.scrollTop = body.scrollHeight;
  }, [logs, open]);

  return (
    <div className="shrink-0 border-t border-border bg-card">
      <div className="flex h-7 items-center justify-between px-2 text-[10px]">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="flex items-center gap-2 font-medium text-foreground hover:text-foreground"
        >
          Logs
          {errors > 0 ? <span className="rounded-sm bg-destructive/10 px-1 text-destructive">{errors}</span> : null}
          {warnings > 0 ? <span className="rounded-sm bg-warning/10 px-1 text-warning">{warnings}</span> : null}
          {open ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />}
        </button>
        <button
          type="button"
          onClick={onClear}
          className="p-1 text-muted-foreground hover:text-foreground"
          aria-label="Clear logs"
        >
          <Trash2 className="h-3 w-3" />
        </button>
      </div>
      {open ? (
        <div ref={bodyRef} role="log" className="scrollbar-thin h-24 overflow-y-auto overflow-x-hidden border-t border-border/60 px-2 py-1 font-mono text-[10px]">
          {logs.length === 0 ? (
            <div className="py-2 text-muted-foreground/70">Run a script to see compiler and runtime output.</div>
          ) : (
            logs.map((log) => {
              const Icon = ICONS[log.level];
              return (
                <div key={log.id} className="flex items-start gap-1.5 py-0.5">
                  <Icon className={`mt-0.5 h-3 w-3 shrink-0 ${COLORS[log.level]}`} />
                  <span className="shrink-0 text-muted-foreground/70">{clock(log.at)}</span>
                  <span className="min-w-0 flex-1 break-words text-foreground">{log.message}</span>
                  {log.line ? (
                    <button
                      type="button"
                      onClick={() => onSelect(log.line ?? 1, log.column)}
                      className="shrink-0 rounded-sm bg-destructive/10 px-1 text-destructive hover:bg-destructive/25"
                    >
                      L{log.line}{log.column ? `:${log.column}` : ""}
                    </button>
                  ) : null}
                </div>
              );
            })
          )}
        </div>
      ) : null}
    </div>
  );
}
