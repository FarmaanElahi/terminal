import React, { useEffect, useMemo, useState } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { oneDark } from "@codemirror/theme-one-dark";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FileCode,
  Play,
  Plus,
  RotateCw,
  Save,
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

const DEFAULT_BLANK_SCRIPT = `//@version=5
indicator("My Custom Indicator", overlay=true)

// Plot moving averages
plot(ta.ema(close, 20), color=color.green, title="EMA 20")
plot(ta.ema(close, 50), color=color.red, title="EMA 50")
`;

function extractIndicatorName(code: string, fallback: string): string {
  const match = code.match(/indicator\s*\(\s*["']([^"']+)["']/);
  return match?.[1] ? match[1].trim() : fallback;
}

function sanitizeIndicatorId(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 40) || "custom_indicator";
}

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

  const currentScript = useMemo(() => {
    return scripts.find((s) => s.id === activeScriptId) || null;
  }, [scripts, activeScriptId]);

  const handleSelectScript = (id: string) => {
    const selected = scripts.find((s) => s.id === id);
    if (!selected) return;
    setActiveScriptId(id);
    setCode(selected.code);
    setValidationErrors([]);
    setStatusMessage("Script loaded");
    setStatusKind("idle");
  };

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
    setStatusMessage(`Valid: "${result.name}"`);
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

      if (autoReload && typeof chrome !== "undefined" && chrome.tabs) {
        setStatusMessage(`Saved "${name}"! Reloading chart...`);
        setStatusKind("success");

        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
          const tab = tabs[0];
          if (tab && tab.id) {
            chrome.tabs.reload(tab.id);
          }
        });
      } else {
        setStatusMessage(`Saved "${name}"`);
        setStatusKind("saved");
      }
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : String(err));
      setStatusKind("error");
    } finally {
      setIsUpdating(false);
    }
  };

  const openInNewTab = () => {
    if (typeof chrome !== "undefined" && chrome.tabs) {
      chrome.tabs.create({ url: chrome.runtime.getURL("index.html") });
    }
  };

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
    <div className="flex flex-col h-screen w-screen bg-[#111114] text-[#d1d4dc] font-sans overflow-hidden select-none">
      {/* ─── Top Toolbar ───────────────────────────────────────── */}
      <div className="flex items-center justify-between px-3 py-2 bg-[#17171c] border-b border-[#2a2e39] text-xs gap-2 shrink-0">
        {/* Left: Indicator Title & Script Selector */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 font-semibold text-white">
            <FileCode className="h-4 w-4 text-emerald-400" />
            <span className="tracking-tight">Pine Studio</span>
            <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
              v5/v6
            </span>
          </div>

          <div className="h-4 w-px bg-[#2a2e39] mx-1" />

          {/* Script dropdown */}
          <select
            value={activeScriptId}
            onChange={(e) => handleSelectScript(e.target.value)}
            className="bg-[#202028] text-white text-xs rounded-sm border border-[#2a2e39] px-2 py-1 outline-none hover:border-emerald-500/50 focus:border-emerald-500 transition-colors cursor-pointer max-w-[160px] truncate"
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
            className="p-1 hover:bg-[#2a2e39] text-gray-400 hover:text-white rounded transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleDeleteScript}
            title="Delete Script"
            disabled={scripts.length <= 1}
            className="p-1 hover:bg-[#2a2e39] text-gray-400 hover:text-rose-400 disabled:opacity-30 rounded transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleValidate}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#202028] hover:bg-[#2a2e39] text-gray-300 hover:text-white border border-[#2a2e39] transition-colors"
            title="Validate Pine Script syntax"
          >
            <Play className="h-3 w-3 text-emerald-400" />
            <span>Validate</span>
          </button>

          <button
            type="button"
            onClick={() => handleSave(false)}
            disabled={isUpdating}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#202028] hover:bg-[#2a2e39] text-gray-300 hover:text-white border border-[#2a2e39] transition-colors"
            title="Save script"
          >
            <Save className="h-3 w-3 text-blue-400" />
            <span>Save</span>
          </button>

          <button
            type="button"
            onClick={() => handleSave(true)}
            disabled={isUpdating}
            className="flex items-center gap-1.5 px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium shadow-sm transition-colors"
            title="Save script and reload the chart (Cmd+S / Ctrl+S)"
          >
            <RotateCw className={`h-3 w-3 ${isUpdating ? "animate-spin" : ""}`} />
            <span>Save & Apply (Reload)</span>
          </button>

          <button
            type="button"
            onClick={openInNewTab}
            title="Open Pine Studio in Full Tab"
            className="p-1 hover:bg-[#2a2e39] text-gray-400 hover:text-white rounded transition-colors"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* ─── CodeMirror Editor ─────────────────────────────────── */}
      <div className="flex-1 min-h-0 relative overflow-hidden bg-[#111114]">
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

      {/* ─── Bottom Status Bar ──────────────────────────────────── */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#17171c] border-t border-[#2a2e39] text-[11px] text-gray-400 shrink-0">
        <div className="flex items-center gap-2 truncate">
          {statusKind === "error" && <AlertCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />}
          {statusKind === "success" && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />}
          {statusKind === "saved" && <Save className="h-3.5 w-3.5 text-blue-400 shrink-0" />}
          <span
            className={`truncate ${
              statusKind === "error"
                ? "text-rose-400"
                : statusKind === "success"
                ? "text-emerald-400"
                : statusKind === "saved"
                ? "text-blue-400"
                : "text-gray-400"
            }`}
          >
            {statusMessage}
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0 text-gray-500 font-mono text-[10px]">
          {validationErrors.length > 0 && (
            <span className="text-rose-400 font-semibold">
              {validationErrors.length} error{validationErrors.length > 1 ? "s" : ""}
            </span>
          )}
          <span>Cmd+S to Save & Apply</span>
        </div>
      </div>
    </div>
  );
}
