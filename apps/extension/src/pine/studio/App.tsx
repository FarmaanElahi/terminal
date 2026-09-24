import React, { useEffect, useMemo, useState } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { oneDark } from "@codemirror/theme-one-dark";
import {
  AlertCircle,
  CheckCircle2,
  FileCode,
  Play,
  Plus,
  Save,
  Trash2,
} from "lucide-react";

import {
  deleteUserPineScript,
  getActiveScriptId,
  loadUserPineScripts,
  saveUserPineScript,
} from "../storage.js";
import {
  extractIndicatorName,
  sanitizeIndicatorId,
  validateAndCompilePineScript,
} from "../transpiler/compiler.js";
import type { UserPineScript, ValidationError } from "../types.js";

const DEFAULT_BLANK_SCRIPT = `//@version=5
indicator("My Custom Indicator", overlay=true)

plot(close, "Close Price")
`;

export function App(): React.ReactElement {
  const [scripts, setScripts] = useState<UserPineScript[]>([]);
  const [activeScriptId, setActiveScriptId] = useState<string>("");
  const [code, setCode] = useState<string>(DEFAULT_BLANK_SCRIPT);
  const [validationErrors, setValidationErrors] = useState<ValidationError[]>([]);
  const [statusMessage, setStatusMessage] = useState<string>("Ready");
  const [statusKind, setStatusKind] = useState<"idle" | "success" | "error" | "saved">("idle");
  const [isUpdating, setIsUpdating] = useState<boolean>(false);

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
        // Initialize with bare starter script
        const initialName = extractIndicatorName(DEFAULT_BLANK_SCRIPT, "My Custom Indicator");
        const initial: UserPineScript = {
          id: sanitizeIndicatorId(initialName),
          name: initialName,
          code: DEFAULT_BLANK_SCRIPT,
          updatedAt: Date.now(),
        };
        const saved = await saveUserPineScript(initial);
        setScripts(saved);
        setActiveScriptId(initial.id);
        setCode(initial.code);
      }
    })();
  }, []);

  // Current active script object
  const currentScript = useMemo(() => {
    return scripts.find((s) => s.id === activeScriptId) || null;
  }, [scripts, activeScriptId]);

  // Handle script selection
  const handleSelectScript = (id: string) => {
    const selected = scripts.find((s) => s.id === id);
    if (!selected) return;
    setActiveScriptId(id);
    setCode(selected.code);
    setValidationErrors([]);
    setStatusMessage("Script loaded");
    setStatusKind("idle");
  };

  // Create new script
  const handleNewScript = async () => {
    const id = "script_" + Date.now();
    const newCode = `//@version=5
indicator("New Indicator ${scripts.length + 1}", overlay=true)

plot(close, "Close")
`;
    const newScript: UserPineScript = {
      id,
      name: extractIndicatorName(newCode, `New Indicator ${scripts.length + 1}`),
      code: newCode,
      updatedAt: Date.now(),
    };

    const updated = await saveUserPineScript(newScript);
    setScripts(updated);
    setActiveScriptId(id);
    setCode(newCode);
    setValidationErrors([]);
    setStatusMessage("Created new script");
    setStatusKind("saved");
  };

  // Delete script
  const handleDeleteScript = async () => {
    if (!currentScript) return;
    if (scripts.length <= 1) {
      setStatusMessage("Cannot delete the only script.");
      setStatusKind("error");
      return;
    }

    const updated = await deleteUserPineScript(currentScript.id);
    setScripts(updated);
    const nextScript = updated[0];
    if (nextScript) {
      setActiveScriptId(nextScript.id);
      setCode(nextScript.code);
    }
    setStatusMessage("Script deleted");
    setStatusKind("idle");
  };

  // Validate script using language server / compiler
  const handleValidate = (): boolean => {
    const result = validateAndCompilePineScript(code);
    if (!result.valid) {
      setValidationErrors(result.errors);
      const firstErr = result.errors[0];
      setStatusMessage(firstErr ? `Line ${firstErr.line ?? 1}: ${firstErr.message}` : "Validation failed");
      setStatusKind("error");
      return false;
    }

    setValidationErrors([]);
    setStatusMessage(`Valid: "${result.name}"`);
    setStatusKind("success");
    return true;
  };

  // Save script
  const handleSave = async () => {
    const isValid = handleValidate();
    if (!isValid) return;

    const validation = validateAndCompilePineScript(code);
    const name = validation.name;
    const scriptToSave: UserPineScript = {
      id: currentScript?.id || validation.id,
      name,
      code,
      compiledJs: validation.compiledJs,
      updatedAt: Date.now(),
    };

    const updated = await saveUserPineScript(scriptToSave);
    setScripts(updated);
    setStatusMessage(`Saved "${name}"`);
    setStatusKind("saved");
  };

  // Update on chart (transpiles, saves, and pushes to broker chart)
  const handleUpdateOnChart = async () => {
    setIsUpdating(true);
    try {
      const validation = validateAndCompilePineScript(code);
      if (!validation.valid || !validation.compiledJs) {
        setValidationErrors(validation.errors);
        const firstErr = validation.errors[0];
        setStatusMessage(firstErr ? `Error at line ${firstErr.line ?? 1}: ${firstErr.message}` : "Validation failed");
        setStatusKind("error");
        return;
      }

      setValidationErrors([]);
      const name = validation.name;

      // 1. Save locally with compiled JS bundle
      const scriptToSave: UserPineScript = {
        id: currentScript?.id || validation.id,
        name,
        code,
        compiledJs: validation.compiledJs,
        updatedAt: Date.now(),
      };
      const updated = await saveUserPineScript(scriptToSave);
      setScripts(updated);

      // 2. Dispatch to broker chart tab
      const messagePayload = {
        type: "PINE_UPDATE_CHART",
        payload: {
          id: scriptToSave.id,
          name,
          compiledJs: validation.compiledJs,
          code,
        },
      };

      if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
        chrome.runtime.sendMessage(messagePayload, () => {
          // Handled asynchronously
        });
      }

      // Also dispatch postMessage to parent frame (broker tab host)
      if (typeof window !== "undefined" && window.parent) {
        window.parent.postMessage(messagePayload, "*");
      }

      setStatusMessage(`Applied "${name}" to chart`);
      setStatusKind("success");
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : String(err));
      setStatusKind("error");
    } finally {
      setIsUpdating(false);
    }
  };

  // Hotkey support: Cmd+S / Ctrl+S to save, Cmd+Enter / Ctrl+Enter to update chart
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void handleSave();
      } else if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        void handleUpdateOnChart();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  });

  return (
    <div className="flex flex-col h-full w-full bg-[#111114] text-[#d1d4dc] font-sans overflow-hidden select-none border border-border">
      {/* ─── Top Toolbar ───────────────────────────────────────── */}
      <div className="flex items-center justify-between px-3 py-2 bg-[#17171c] border-b border-border text-xs gap-2">
        {/* Left: Indicator Title & Script Selector */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 font-semibold text-foreground">
            <FileCode className="h-4 w-4 text-primary" />
            <span className="tracking-tight">Pine Studio</span>
            <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-primary/20 text-primary border border-primary/30">
              v5/v6
            </span>
          </div>

          <div className="h-4 w-px bg-border/60 mx-1" />

          {/* Script dropdown */}
          <select
            value={activeScriptId}
            onChange={(e) => handleSelectScript(e.target.value)}
            className="bg-[#202028] text-foreground text-xs rounded-sm border border-border px-2 py-1 outline-none hover:border-primary/50 focus:border-primary transition-colors cursor-pointer max-w-[160px] truncate"
          >
            {scripts.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleNewScript}
            title="New Script"
            className="flex h-6 w-6 items-center justify-center rounded-sm bg-secondary/40 hover:bg-secondary text-secondary-foreground border border-border transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleDeleteScript}
            title="Delete Script"
            className="flex h-6 w-6 items-center justify-center rounded-sm bg-secondary/40 hover:bg-rose-500/20 hover:text-rose-400 text-muted-foreground border border-border transition-colors cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleValidate}
            className="flex items-center gap-1 px-2.5 py-1 text-xs rounded-sm border border-border bg-secondary/50 hover:bg-secondary text-secondary-foreground transition-colors cursor-pointer"
          >
            <span>Validate</span>
          </button>

          <button
            type="button"
            onClick={handleSave}
            className="flex items-center gap-1 px-2.5 py-1 text-xs rounded-sm border border-border bg-secondary/50 hover:bg-secondary text-secondary-foreground transition-colors cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            <span>Save</span>
          </button>

          <button
            type="button"
            onClick={handleUpdateOnChart}
            disabled={isUpdating}
            className="flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-sm bg-primary text-primary-foreground hover:bg-primary/90 transition-colors cursor-pointer shadow-xs disabled:opacity-50"
          >
            <Play className="h-3 w-3 fill-current" />
            <span>Update on Chart</span>
          </button>
        </div>
      </div>

      {/* ─── CodeMirror Editor ─────────────────────────────────── */}
      <div className="flex-1 relative overflow-hidden bg-[#0d0d11]">
        <CodeMirror
          value={code}
          height="100%"
          theme={oneDark}
          onChange={(val) => {
            setCode(val);
            if (statusKind !== "idle") setStatusKind("idle");
          }}
          className="h-full text-xs font-mono"
          basicSetup={{
            lineNumbers: true,
            highlightActiveLineGutter: true,
            highlightSpecialChars: true,
            foldGutter: true,
            bracketMatching: true,
            closeBrackets: true,
            autocompletion: true,
            highlightActiveLine: true,
          }}
        />
      </div>

      {/* ─── Bottom Status Bar (VS Code Style) ─────────────────── */}
      <div className="flex items-center justify-between px-3 py-1 bg-[#141419] border-t border-border text-[11px] text-muted-foreground">
        <div className="flex items-center gap-2">
          {statusKind === "error" ? (
            <AlertCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
          ) : statusKind === "success" || statusKind === "saved" ? (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
          ) : (
            <span className="h-2 w-2 rounded-full bg-muted-foreground/50 shrink-0" />
          )}
          <span
            className={
              statusKind === "error"
                ? "text-rose-400 font-mono text-[11px]"
                : statusKind === "success"
                ? "text-emerald-400"
                : "text-muted-foreground"
            }
          >
            {statusMessage}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <span>{currentScript?.name || "Pine Script"}</span>
          <span className="text-border">|</span>
          <span className="text-emerald-400/90">Zerodha Kite Connected</span>
        </div>
      </div>
    </div>
  );
}
