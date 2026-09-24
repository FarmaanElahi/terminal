import React, { useEffect, useMemo, useState } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { oneDark } from "@codemirror/theme-one-dark";
import {
  AlertCircle,
  CheckCircle2,
  Code2,
  FileCode,
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  Save,
  Terminal,
  Trash2,
} from "lucide-react";

import {
  deleteUserPineScript,
  getActiveScriptId,
  loadUserPineScripts,
  saveUserPineScript,
} from "../storage.js";
import { validatePineScript } from "../transpiler/compiler.js";
import type { UserPineScript, ValidationError } from "../types.js";

const DEFAULT_BLANK_SCRIPT = `//@version=6
indicator("My Custom Indicator", overlay=true)

plot(close, "Close")
`;

const TEMPLATES: { name: string; code: string }[] = [
  {
    name: "Multi-EMA Cross",
    code: `//@version=6
indicator("Multi-EMA Cross", overlay=true)

fast = ta.ema(close, 9)
medium = ta.ema(close, 21)
slow = ta.ema(close, 50)

plot(fast, color=color.blue, title="EMA 9", linewidth=2)
plot(medium, color=color.green, title="EMA 21", linewidth=2)
plot(slow, color=color.red, title="EMA 50", linewidth=2)
`,
  },
  {
    name: "Bollinger Bands",
    code: `//@version=6
indicator("Bollinger Bands Custom", overlay=true)

length = 20
mult = 2.0
basis = ta.sma(close, length)
dev = mult * ta.stdev(close, length)
upper = basis + dev
lower = basis - dev

plot(basis, "Basis", color=color.orange)
plot(upper, "Upper", color=color.blue)
plot(lower, "Lower", color=color.blue)
`,
  },
];

function extractIndicatorName(code: string, fallback: string): string {
  const match = code.match(/indicator\s*\(\s*["']([^"']+)["']/);
  return match?.[1] ? match[1].trim() : fallback;
}

function sanitizeIndicatorId(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 40) || "custom_indicator";
}

export function App(): React.ReactElement {
  const [scripts, setScripts] = useState<UserPineScript[]>([]);
  const [activeScriptId, setActiveScriptId] = useState<string | null>(null);
  const [code, setCode] = useState<string>(DEFAULT_BLANK_SCRIPT);
  const [validationErrors, setValidationErrors] = useState<ValidationError[]>([]);
  const [statusMessage, setStatusMessage] = useState<string>("Compiler ready. Write or edit Pine Script and click Save & Apply.");
  const [statusKind, setStatusKind] = useState<"idle" | "success" | "error" | "saved">("idle");
  const [isUpdating, setIsUpdating] = useState<boolean>(false);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);

  // Load scripts on mount
  useEffect(() => {
    void (async () => {
      const stored = await loadUserPineScripts();
      const activeId = await getActiveScriptId();

      if (stored.length > 0) {
        setScripts(stored);
        const selected = stored.find((s) => s.id === activeId) || stored[0];
        if (selected) {
          setActiveScriptId(selected.id);
          setCode(selected.code);
        }
      } else {
        // Start fresh with no auto-saved indicators
        setScripts([]);
        setActiveScriptId(null);
        setCode(DEFAULT_BLANK_SCRIPT);
      }
    })();
  }, []);

  const currentScript = useMemo(() => {
    return scripts.find((s) => s.id === activeScriptId) || null;
  }, [scripts, activeScriptId]);

  const handleSelectScript = (id: string) => {
    const selected = scripts.find((s) => s.id === id);
    if (!selected) return;
    setActiveScriptId(id);
    setCode(selected.code);
    setValidationErrors([]);
    setStatusMessage(`Loaded "${selected.name}"`);
    setStatusKind("idle");
  };

  const handleNewScript = async (templateCode = DEFAULT_BLANK_SCRIPT) => {
    const id = "script_" + Date.now();
    const name = extractIndicatorName(templateCode, `Custom Indicator ${scripts.length + 1}`);
    const newScript: UserPineScript = {
      id,
      name,
      code: templateCode,
      updatedAt: Date.now(),
    };

    const updated = await saveUserPineScript(newScript);
    setScripts(updated);
    setActiveScriptId(id);
    setCode(templateCode);
    setValidationErrors([]);
    setStatusMessage(`Created new script: "${name}"`);
    setStatusKind("saved");
  };

  const handleDeleteScript = async (idToDelete: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const updated = await deleteUserPineScript(idToDelete);
    setScripts(updated);
    if (updated.length > 0) {
      if (activeScriptId === idToDelete) {
        const nextScript = updated[0];
        if (nextScript) {
          setActiveScriptId(nextScript.id);
          setCode(nextScript.code);
        }
      }
    } else {
      setActiveScriptId(null);
      setCode(DEFAULT_BLANK_SCRIPT);
    }

    // Sync deletion across window and parent overlay
    if (typeof window !== "undefined") {
      window.postMessage(
        {
          type: "PINE_SYNC_STUDIES",
          payload: updated,
        },
        "*"
      );
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(
          {
            type: "PINE_SYNC_STUDIES",
            payload: updated,
          },
          "*"
        );
      }
    }

    setStatusMessage("Script deleted.");
    setStatusKind("idle");
  };

  const handleValidate = (): boolean => {
    const result = validatePineScript(code);
    if (!result.valid) {
      setValidationErrors(result.errors);
      const firstErr = result.errors[0];
      setStatusMessage(firstErr ? `Line ${firstErr.line ?? 1}: ${firstErr.message}` : "Validation failed");
      setStatusKind("error");
      return false;
    }

    setValidationErrors([]);
    setStatusMessage(`Syntax valid: "${result.name}"`);
    setStatusKind("success");
    return true;
  };

  const handleSave = async (autoReload = false) => {
    setIsUpdating(true);
    try {
      const validation = validatePineScript(code);
      if (!validation.valid) {
        setValidationErrors(validation.errors);
        const firstErr = validation.errors[0];
        setStatusMessage(
          firstErr ? `Error at line ${firstErr.line ?? 1}: ${firstErr.message}` : "Validation failed"
        );
        setStatusKind("error");
        return;
      }

      setValidationErrors([]);
      const name = validation.name;
      const scriptToSave: UserPineScript = {
        id: currentScript?.id || validation.id,
        name,
        code,
        updatedAt: Date.now(),
      };

      const updated = await saveUserPineScript(scriptToSave);
      setScripts(updated);
      setActiveScriptId(scriptToSave.id);

      // Forward to parent window (if running in floating overlay on Kite)
      if (typeof window !== "undefined" && window.parent && window.parent !== window) {
        window.parent.postMessage(
          {
            type: autoReload ? "PINE_SAVE_AND_RELOAD" : "PINE_SAVE_SCRIPT",
            payload: {
              id: scriptToSave.id,
              name,
              code,
            },
          },
          "*"
        );
      }

      if (autoReload && typeof chrome !== "undefined" && chrome.tabs) {
        // Find Zerodha Kite or TV tabs to reload
        chrome.tabs.query({}, (tabs) => {
          const chartTabs = tabs.filter(
            (t) =>
              t.id &&
              t.url &&
              (t.url.includes("kite.zerodha.com") || t.url.includes("tv.zerodha.com"))
          );

          if (chartTabs.length > 0) {
            chartTabs.forEach((t) => {
              if (t.id) chrome.tabs.reload(t.id);
            });
            setStatusMessage(`Saved "${name}"! Applying & reloading chart...`);
          } else {
            setStatusMessage(`Saved "${name}"! Open a Zerodha Kite chart tab to view your indicator.`);
          }
          setStatusKind("success");
        });
      } else {
        setStatusMessage(`Saved "${name}" to extension storage.`);
        setStatusKind("saved");
      }
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : String(err));
      setStatusKind("error");
    } finally {
      setIsUpdating(false);
    }
  };

  // Keyboard shortcut: Cmd+S or Ctrl+S to Save & Apply
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key.toLowerCase() === "s" || e.key === "Enter")) {
        e.preventDefault();
        void handleSave(true);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  });

  return (
    <div className="flex flex-col h-screen w-screen bg-[var(--background)] text-[var(--foreground)] font-sans overflow-hidden select-none">
      {/* ─── Topbar (Matching @terminal/web) ───────────────────── */}
      <header className="flex h-11 items-center justify-between border-b border-[var(--border)] bg-[var(--topbar)] px-4 shrink-0 text-xs">
        {/* Brand & Title */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            title={sidebarOpen ? "Collapse Sidebar" : "Expand Sidebar"}
            className="flex h-7 w-7 items-center justify-center rounded-sm text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] transition-colors cursor-pointer"
          >
            {sidebarOpen ? <PanelLeftClose className="h-4 w-4" /> : <PanelLeftOpen className="h-4 w-4" />}
          </button>

          <div className="flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded-sm bg-primary/20 text-primary border border-primary/30">
              <Terminal className="h-3.5 w-3.5" />
            </div>
            <span className="font-semibold text-sm tracking-tight text-[var(--foreground)]">Terminal</span>
            <span className="text-[var(--muted-foreground)]">/</span>
            <span className="font-medium text-xs text-[var(--foreground)]">Pine Studio</span>
            <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              v6
            </span>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleValidate}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-sm border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--muted)] text-[var(--foreground)] transition-colors cursor-pointer"
            title="Check Pine Script syntax"
          >
            <Play className="h-3.5 w-3.5 text-emerald-400" />
            <span>Validate</span>
          </button>

          <button
            type="button"
            onClick={() => handleSave(false)}
            disabled={isUpdating}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-sm border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--muted)] text-[var(--foreground)] transition-colors cursor-pointer"
            title="Save script to storage"
          >
            <Save className="h-3.5 w-3.5 text-blue-400" />
            <span>Save</span>
          </button>

          <button
            type="button"
            onClick={() => handleSave(true)}
            disabled={isUpdating}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-sm bg-primary hover:opacity-90 text-[var(--primary-foreground)] font-medium transition-opacity shadow-sm cursor-pointer"
            title="Save script and reload Kite chart tab (Cmd+S / Ctrl+S)"
          >
            <RotateCw className={`h-3.5 w-3.5 ${isUpdating ? "animate-spin" : ""}`} />
            <span>Save & Apply (Reload Chart)</span>
          </button>
        </div>
      </header>

      {/* ─── Main Workspace ────────────────────────────────────── */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left Sidebar (Scripts List) */}
        {sidebarOpen && (
          <aside className="w-64 border-r border-[var(--border)] bg-[var(--sidebar)] flex flex-col shrink-0 select-none">
            <div className="flex items-center justify-between px-3 py-2.5 border-b border-[var(--border)] text-xs">
              <span className="font-semibold uppercase tracking-wider text-[11px] text-[var(--muted-foreground)]">
                Indicators ({scripts.length})
              </span>
              <button
                type="button"
                onClick={() => handleNewScript()}
                className="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] bg-[var(--card)] hover:bg-[var(--muted)] border border-[var(--border)] text-[var(--foreground)] transition-colors cursor-pointer"
                title="Create New Script"
              >
                <Plus className="h-3 w-3" />
                <span>New</span>
              </button>
            </div>

            {/* Scripts List */}
            <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
              {scripts.length === 0 ? (
                <div className="px-3 py-6 text-center text-xs text-[var(--muted-foreground)]">
                  No saved indicators.
                  <br />
                  <span className="text-[10px] opacity-75">Click Save or New to create one.</span>
                </div>
              ) : (
                scripts.map((s) => {
                  const isActive = s.id === activeScriptId;
                  return (
                    <div
                      key={s.id}
                      onClick={() => handleSelectScript(s.id)}
                      className={`group flex items-center justify-between px-2.5 py-2 rounded-sm text-xs cursor-pointer transition-colors ${
                        isActive
                          ? "bg-primary/15 text-primary font-medium border border-primary/30"
                          : "text-[var(--foreground)] hover:bg-[var(--muted)]"
                      }`}
                    >
                      <div className="flex items-center gap-2 truncate">
                        <FileCode className={`h-3.5 w-3.5 shrink-0 ${isActive ? "text-primary" : "text-[var(--muted-foreground)]"}`} />
                        <span className="truncate">{s.name}</span>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => handleDeleteScript(s.id, e)}
                        title="Delete script"
                        className="opacity-0 group-hover:opacity-100 p-1 hover:bg-rose-500/20 hover:text-rose-400 rounded text-[var(--muted-foreground)] transition-all cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            {/* Templates Section */}
            <div className="border-t border-[var(--border)] p-2 bg-[var(--background)]/40">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--muted-foreground)] px-1 mb-1.5">
                Templates
              </div>
              <div className="space-y-1">
                {TEMPLATES.map((tmpl) => (
                  <button
                    key={tmpl.name}
                    type="button"
                    onClick={() => handleNewScript(tmpl.code)}
                    className="w-full text-left px-2 py-1 rounded text-[11px] text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--muted)] transition-colors truncate"
                  >
                    + {tmpl.name}
                  </button>
                ))}
              </div>
            </div>
          </aside>
        )}

        {/* Center: CodeMirror Editor */}
        <main className="flex-1 flex flex-col min-w-0 bg-[var(--background)]">
          {/* Active Tab Bar */}
          <div className="flex items-center h-8 bg-[var(--card)] border-b border-[var(--border)] px-3 text-xs">
            <div className="flex items-center gap-2 text-[var(--foreground)] font-mono text-[11px]">
              <Code2 className="h-3.5 w-3.5 text-primary" />
              <span>{currentScript?.name || "script.pine"}</span>
            </div>
          </div>

          {/* Editor Container */}
          <div className="flex-1 min-h-0 relative overflow-hidden">
            <CodeMirror
              value={code}
              height="100%"
              theme={oneDark}
              onChange={(val) => {
                setCode(val);
                if (statusKind !== "idle") setStatusKind("idle");
              }}
              basicSetup={{
                lineNumbers: true,
                highlightActiveLineGutter: true,
                highlightSpecialChars: true,
                history: true,
                foldGutter: true,
                drawSelection: true,
                dropCursor: true,
                allowMultipleSelections: true,
                indentOnInput: true,
                syntaxHighlighting: true,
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
              className="h-full text-xs font-mono"
            />
          </div>
        </main>
      </div>

      {/* ─── Bottom Status Bar ─────────────────────────────────── */}
      <footer className="flex h-7 items-center justify-between border-t border-[var(--border)] bg-[var(--card)] px-3 text-[11px] text-[var(--muted-foreground)] shrink-0">
        <div className="flex items-center gap-2 truncate">
          {statusKind === "error" && <AlertCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />}
          {statusKind === "success" && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />}
          {statusKind === "saved" && <Save className="h-3.5 w-3.5 text-blue-400 shrink-0" />}
          <span
            className={`truncate ${
              statusKind === "error"
                ? "text-rose-400 font-medium"
                : statusKind === "success"
                ? "text-emerald-400 font-medium"
                : statusKind === "saved"
                ? "text-blue-400"
                : "text-[var(--muted-foreground)]"
            }`}
          >
            {statusMessage}
          </span>
        </div>

        <div className="flex items-center gap-4 shrink-0 font-mono text-[10px]">
          {validationErrors.length > 0 && (
            <span className="text-rose-400 font-semibold">
              {validationErrors.length} error{validationErrors.length > 1 ? "s" : ""}
            </span>
          )}
          <span>Shortcut: Cmd+S to Save & Apply</span>
        </div>
      </footer>
    </div>
  );
}
