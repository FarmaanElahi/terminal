import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import CodeMirror from "@uiw/react-codemirror";
import type { WidgetContext, SidePanelHeader } from "@luxalgo/vela/plugin";
import type { IndicatorHandle } from "@luxalgo/vela";
import { pineScriptStore, type PineScript } from "./pine-script-store.js";
import { pineAutocomplete } from "./pine-completions.js";

export interface PineStudioPanelProps {
  ctx: WidgetContext;
  header: SidePanelHeader;
}

export interface LogEntry {
  id: number;
  kind: "success" | "error" | "info";
  message: string;
  time: string;
}

const btnStyle: React.CSSProperties = {
  background: "none",
  border: "none",
  color: "inherit",
  cursor: "pointer",
  padding: "4px 8px",
  borderRadius: "3px",
  fontSize: "12px",
  whiteSpace: "nowrap",
};

const runBtnStyle: React.CSSProperties = {
  ...btnStyle,
  background: "rgba(255, 255, 255, 0.1)",
};

export function PineStudioPanel({ ctx, header }: PineStudioPanelProps): React.ReactElement {
  const [scripts, setScripts] = useState<PineScript[]>(() => {
    let initial = pineScriptStore.getAll();
    if (initial.length === 0) {
      const created = pineScriptStore.create();
      initial = [created];
    }
    return initial;
  });

  const [activeScriptId, setActiveScriptId] = useState<string | null>(() => {
    const all = pineScriptStore.getAll();
    return all[0]?.id ?? null;
  });

  const [editorCode, setEditorCode] = useState<string>(() => {
    const all = pineScriptStore.getAll();
    return all[0]?.source ?? "";
  });

  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [dropdownOpen, setDropdownOpen] = useState<boolean>(false);

  const handleMap = useRef<Map<string, IndicatorHandle>>(new Map());
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const dropdownButtonRef = useRef<HTMLButtonElement | null>(null);
  const consoleEndRef = useRef<HTMLDivElement | null>(null);
  const nextLogId = useRef<number>(1);
  const extensions = useMemo(() => [pineAutocomplete()], []);

  const addLog = useCallback((kind: "success" | "error" | "info", message: string) => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const time = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    setLogs((prev) => [...prev, { id: nextLogId.current++, kind, message, time }]);
  }, []);

  useEffect(() => {
    const unsubscribe = pineScriptStore.subscribe(() => {
      const updated = pineScriptStore.getAll();
      setScripts(updated);
      setActiveScriptId((currentId) => {
        if (!currentId || !updated.some((s) => s.id === currentId)) {
          const fallback = updated[0];
          if (fallback) {
            setEditorCode(fallback.source);
            return fallback.id;
          }
          return null;
        }
        return currentId;
      });
    });

    return () => {
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!dropdownOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(target) &&
        dropdownButtonRef.current &&
        !dropdownButtonRef.current.contains(target)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [dropdownOpen]);

  useEffect(() => {
    consoleEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs]);

  const activeScript = scripts.find((s) => s.id === activeScriptId);

  const handleRun = useCallback(async () => {
    const script = scripts.find((s) => s.id === activeScriptId);
    if (!script) return;
    const code = editorCode;
    const existingHandle = handleMap.current.get(script.id);

    if (existingHandle) {
      const result = await existingHandle.updateCode(code);
      if (result.ok) {
        addLog("success", `Updated "${script.name}" on chart`);
        ctx.toast(`Updated "${script.name}"`, "success");
      } else {
        addLog("error", result.error?.message || "Update failed");
        ctx.toast("Script error", "error");
      }
    } else {
      ctx.addIndicator({
        id: script.id,
        name: script.name,
        script: code,
        language: "pine",
      });
      const handle = ctx.chart.indicators().find((h) => h.id === script.id);
      if (handle) {
        handleMap.current.set(script.id, handle);
        addLog("success", `Added "${script.name}" to chart`);
        ctx.toast(`Added "${script.name}"`, "success");
      }
    }
    pineScriptStore.save(script.id, { source: code });
  }, [activeScriptId, editorCode, scripts, ctx, addLog]);

  const handleCopy = useCallback(() => {
    if (!activeScriptId) return;
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(editorCode);
    }
    const copy = pineScriptStore.duplicate(activeScriptId);
    setActiveScriptId(copy.id);
    setEditorCode(copy.source);
    ctx.toast('Copied to clipboard and saved as "' + copy.name + '"', "info");
    addLog("info", `Copied to clipboard and saved as "${copy.name}"`);
  }, [activeScriptId, editorCode, ctx, addLog]);

  const handleSave = useCallback(() => {
    if (!activeScriptId) return;
    const script = scripts.find((s) => s.id === activeScriptId);
    if (!script) return;
    pineScriptStore.save(script.id, { source: editorCode });
    addLog("info", `Saved "${script.name}"`);
    ctx.toast(`Saved "${script.name}"`, "info");
  }, [activeScriptId, editorCode, scripts, ctx, addLog]);

  const handleRevert = useCallback(() => {
    if (!activeScriptId) return;
    const saved = pineScriptStore.get(activeScriptId);
    if (saved) {
      setEditorCode(saved.source);
      addLog("info", `Reverted "${saved.name}" to saved version`);
      ctx.toast(`Reverted "${saved.name}"`, "info");
    }
  }, [activeScriptId, ctx, addLog]);

  const selectScript = useCallback(
    (id: string) => {
      if (id === activeScriptId) {
        setDropdownOpen(false);
        return;
      }
      if (activeScriptId) {
        const current = pineScriptStore.get(activeScriptId);
        if (current && current.source !== editorCode) {
          pineScriptStore.save(activeScriptId, { source: editorCode });
        }
      }
      const target = pineScriptStore.get(id);
      if (target) {
        setActiveScriptId(target.id);
        setEditorCode(target.source);
      }
      setDropdownOpen(false);
    },
    [activeScriptId, editorCode]
  );

  const handleNewScript = useCallback(() => {
    if (activeScriptId) {
      const current = pineScriptStore.get(activeScriptId);
      if (current && current.source !== editorCode) {
        pineScriptStore.save(activeScriptId, { source: editorCode });
      }
    }
    const created = pineScriptStore.create();
    setActiveScriptId(created.id);
    setEditorCode(created.source);
    setDropdownOpen(false);
    addLog("info", `Created "${created.name}"`);
    ctx.toast(`Created "${created.name}"`, "info");
  }, [activeScriptId, editorCode, ctx, addLog]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        handleSave();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [handleSave]);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        fontFamily: "inherit",
        fontSize: "13px",
        position: "relative",
      }}
    >
      {/* Toolbar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "4px",
          padding: "6px 8px",
          borderBottom: "1px solid rgba(255, 255, 255, 0.1)",
        }}
      >
        {/* Script dropdown button */}
        <button
          ref={dropdownButtonRef}
          type="button"
          style={btnStyle}
          onClick={() => setDropdownOpen((prev) => !prev)}
        >
          {activeScript?.name || "Untitled"} &#x25BE;
        </button>

        {/* Run button */}
        <button type="button" style={runBtnStyle} onClick={handleRun}>
          Run
        </button>

        {/* Separator */}
        <div style={{ width: "1px", height: "16px", background: "rgba(255, 255, 255, 0.1)" }} />

        {/* Copy, Save, Revert buttons */}
        <button type="button" style={btnStyle} onClick={handleCopy}>
          Copy
        </button>
        <button type="button" style={btnStyle} onClick={handleSave}>
          Save
        </button>
        <button type="button" style={btnStyle} onClick={handleRevert}>
          Revert
        </button>
      </div>

      {/* Script dropdown menu */}
      {dropdownOpen && (
        <div
          ref={dropdownRef}
          style={{
            position: "absolute",
            top: "36px",
            left: "8px",
            zIndex: 100,
            minWidth: "180px",
            background: "var(--vela-surface-dropdown, #181a20)",
            border: "1px solid rgba(255, 255, 255, 0.15)",
            borderRadius: "3px",
            boxShadow: "0 4px 12px rgba(0, 0, 0, 0.5)",
            display: "flex",
            flexDirection: "column",
          }}
        >
          <div
            style={{
              padding: "8px",
              fontSize: "11px",
              color: "rgba(255, 255, 255, 0.5)",
              textTransform: "uppercase",
            }}
          >
            Scripts
          </div>
          <div style={{ maxHeight: "200px", overflowY: "auto" }}>
            {scripts.map((s) => (
              <div
                key={s.id}
                onClick={() => selectScript(s.id)}
                style={{
                  padding: "6px 12px",
                  cursor: "pointer",
                  fontSize: "12px",
                  background: s.id === activeScriptId ? "rgba(255, 255, 255, 0.1)" : "transparent",
                  color: "inherit",
                }}
              >
                {s.name}
              </div>
            ))}
          </div>
          <div
            onClick={handleNewScript}
            style={{
              padding: "6px 12px",
              cursor: "pointer",
              fontSize: "12px",
              borderTop: "1px solid rgba(255, 255, 255, 0.1)",
              color: "inherit",
            }}
          >
            + New script
          </div>
        </div>
      )}

      {/* Editor */}
      <div style={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
        <CodeMirror
          value={editorCode}
          height="100%"
          theme="dark"
          basicSetup={{ lineNumbers: true, foldGutter: false }}
          extensions={extensions}
          onChange={(val) => setEditorCode(val)}
          style={{ height: "100%", width: "100%", fontSize: "13px" }}
        />
      </div>

      {/* Console */}
      <div
        style={{
          borderTop: "1px solid rgba(255, 255, 255, 0.1)",
          maxHeight: "120px",
          minHeight: "48px",
          overflow: "auto",
          padding: "6px 8px",
          fontSize: "12px",
          display: "flex",
          flexDirection: "column",
          gap: "4px",
        }}
      >
        {logs.length === 0 ? (
          <div style={{ color: "rgba(255, 255, 255, 0.4)", fontStyle: "italic" }}>
            Console ready
          </div>
        ) : (
          logs.map((log) => (
            <div key={log.id} style={{ display: "flex", gap: "8px", lineHeight: "1.4" }}>
              <span style={{ color: "rgba(255, 255, 255, 0.4)", flexShrink: 0 }}>[{log.time}]</span>
              <span
                style={{
                  color:
                    log.kind === "error"
                      ? "#f87171"
                      : log.kind === "success"
                      ? "#4ade80"
                      : "inherit",
                  wordBreak: "break-word",
                }}
              >
                {log.message}
              </span>
            </div>
          ))
        )}
        <div ref={consoleEndRef} />
      </div>
    </div>
  );
}

export default PineStudioPanel;
