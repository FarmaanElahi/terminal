/**
 * PineStudio — Complete Split-Pane Pine Script Engine & TradingView Chart
 *
 * Integrates:
 * - DynamicPineChart (Advanced Charts with State-Preserving Re-initialization)
 * - PineEditor (CodeMirror Pine Script editor with Ctrl/Cmd+S)
 * - PineConsole (Diagnostics and compilation error logging)
 * - DynamicIndicatorRegistry (Multi-indicator management & LocalStorage persistence)
 */
import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  DynamicPineChart,
  type DynamicPineChartHandle,
} from "./DynamicPineChart";
import { PineEditor } from "./PineEditor";
import { PineConsole, type ConsoleLogEntry } from "./PineConsole";
import {
  indicatorRegistry,
  type CustomIndicatorRecord,
} from "./indicator-registry";
import {
  DEFAULT_PINE_TEMPLATE,
  extractIndicatorName,
  sanitizeIndicatorId,
  compilePineScript,
  type CompilationError,
} from "./pine-transpiler-service";
import {
  Maximize2,
  Minimize2,
  ChevronDown,
  ChevronUp,
  Terminal,
  RotateCcw,
} from "lucide-react";

export interface PineStudioProps {
  initialSymbol?: string;
  initialInterval?: string;
  theme?: "dark" | "light";
}

export function PineStudio({
  initialSymbol = "NSE:NIFTY",
  initialInterval = "15",
  theme = "dark",
}: PineStudioProps): React.ReactElement {
  const chartRef = useRef<DynamicPineChartHandle>(null);

  // Scripts from registry
  const [scripts, setScripts] = useState<CustomIndicatorRecord[]>(() =>
    indicatorRegistry.getAll()
  );
  const [selectedScriptId, setSelectedScriptId] = useState<string>(() => {
    const all = indicatorRegistry.getAll();
    return all[0]?.id || "dynamic_trend_ribbon";
  });
  const [currentCode, setCurrentCode] = useState<string>(() => {
    const all = indicatorRegistry.getAll();
    return all[0]?.source || DEFAULT_PINE_TEMPLATE;
  });

  // Compiler state & logs
  const [isCompiling, setIsCompiling] = useState<boolean>(false);
  const [status, setStatus] = useState<"idle" | "success" | "error" | "saved">("idle");
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [logs, setLogs] = useState<ConsoleLogEntry[]>([
    {
      id: "init",
      type: "info",
      message: "Pine Script v5/v6 Transpiler Engine initialized. Press Cmd+S or click 'Add to Chart' to compile.",
      timestamp: Date.now(),
    },
  ]);
  const [isConsoleOpen, setIsConsoleOpen] = useState<boolean>(true);

  // Split-pane layout dimensions & resizing
  const [editorHeight, setEditorHeight] = useState<number>(340);
  const [isEditorCollapsed, setIsEditorCollapsed] = useState<boolean>(false);
  const isDraggingRef = useRef<boolean>(false);
  const dragStartYRef = useRef<number>(0);
  const dragStartHeightRef = useRef<number>(0);

  // Sync with registry
  useEffect(() => {
    const unsubscribe = indicatorRegistry.subscribe(() => {
      const all = indicatorRegistry.getAll();
      setScripts(all);
    });
    return unsubscribe;
  }, []);

  // When selected script changes, update editor code
  const handleSelectScript = (id: string) => {
    setSelectedScriptId(id);
    const rec = indicatorRegistry.get(id);
    if (rec) {
      setCurrentCode(rec.source);
      setStatus("idle");
      setStatusMessage("");
    }
  };

  // Create a new script template
  const handleNewScript = () => {
    const scriptIndex = scripts.length + 1;
    const name = `Custom Indicator ${scriptIndex}`;
    const id = `custom_ind_${Date.now()}`;
    const newTemplate = `//@version=6
indicator("${name}", overlay=true)

length = input.int(14, "Length")
src = input.source(close, "Source")
ma = ta.sma(src, length)

plot(ma, "${name}", color=color.orange, linewidth=2)`;

    const saved = indicatorRegistry.save({
      id,
      name,
      source: newTemplate,
      isActive: false,
    });

    setSelectedScriptId(id);
    setCurrentCode(newTemplate);
    setStatus("idle");

    setLogs((prev) => [
      {
        id: String(Date.now()),
        type: "info",
        message: `Created new script "${name}". Edit code and click 'Add to Chart'.`,
        timestamp: Date.now(),
      },
      ...prev,
    ]);
  };

  // Delete a script
  const handleDeleteScript = (id: string) => {
    const rec = indicatorRegistry.get(id);
    const name = rec?.name || id;
    indicatorRegistry.remove(id);

    const remaining = indicatorRegistry.getAll();
    if (remaining.length > 0 && remaining[0]) {
      handleSelectScript(remaining[0].id);
    }

    setLogs((prev) => [
      {
        id: String(Date.now()),
        type: "info",
        message: `Deleted script "${name}". Chart reloading.`,
        timestamp: Date.now(),
      },
      ...prev,
    ]);

    void chartRef.current?.reloadChart();
  };

  // Apply or update Pine Script on chart (State-Preserving Re-initialization)
  const handleApplyToChart = useCallback(async () => {
    setIsCompiling(true);
    setStatus("idle");

    const currentRec = indicatorRegistry.get(selectedScriptId);
    const extractedName = extractIndicatorName(currentCode, currentRec?.name || "Custom Indicator");

    try {
      const result = await chartRef.current?.applyPineScript(
        currentCode,
        extractedName,
        selectedScriptId
      );

      if (result && result.success) {
        setStatus("success");
        setStatusMessage(`Compiled and applied "${extractedName}"`);
        setLogs((prev) => [
          {
            id: String(Date.now()),
            type: "success",
            message: `Successfully transpiled and injected "${extractedName}" via State-Preserving Re-initialization.`,
            timestamp: Date.now(),
          },
          ...prev,
        ]);
      } else if (result && result.compilation.error) {
        setStatus("error");
        const err = result.compilation.error;
        setStatusMessage(err.message);
        setIsConsoleOpen(true);
        setLogs((prev) => [
          {
            id: String(Date.now()),
            type: "error",
            message: `Transpiler Error: ${err.message}`,
            error: err,
            timestamp: Date.now(),
          },
          ...prev,
        ]);
      }
    } catch (err: any) {
      setStatus("error");
      const msg = err?.message || String(err);
      setStatusMessage(msg);
      setIsConsoleOpen(true);
      setLogs((prev) => [
        {
          id: String(Date.now()),
          type: "error",
          message: `Unexpected compilation failure: ${msg}`,
          timestamp: Date.now(),
        },
        ...prev,
      ]);
    } finally {
      setIsCompiling(false);
    }
  }, [currentCode, selectedScriptId]);

  // Save current script to registry and localStorage, and if active, update chart
  const handleSaveScript = useCallback(async () => {
    const currentRec = indicatorRegistry.get(selectedScriptId);
    const extractedName = extractIndicatorName(currentCode, currentRec?.name || "Custom Indicator");

    // 1. Verify compilation
    const comp = compilePineScript(currentCode, selectedScriptId, extractedName);
    if (!comp.success) {
      setStatus("error");
      setStatusMessage(comp.error?.message || "Compilation failed");
      setIsConsoleOpen(true);
      if (comp.error) {
        setLogs((prev) => [
          {
            id: String(Date.now()),
            type: "error",
            message: comp.error!.message,
            error: comp.error,
            timestamp: Date.now(),
          },
          ...prev,
        ]);
      }
      return;
    }

    // 2. Persist to registry & localStorage
    const wasActive = currentRec?.isActive ?? true;
    indicatorRegistry.save({
      id: selectedScriptId,
      name: extractedName,
      source: currentCode,
      isActive: wasActive,
    });

    setStatus("saved");
    setStatusMessage(`Saved "${extractedName}" to local storage`);

    setLogs((prev) => [
      {
        id: String(Date.now()),
        type: "success",
        message: `Saved script "${extractedName}" to local storage.`,
        timestamp: Date.now(),
      },
      ...prev,
    ]);

    // 3. If currently active on chart, seamlessly update on chart
    if (wasActive) {
      await handleApplyToChart();
    }
  }, [currentCode, selectedScriptId, handleApplyToChart]);

  // Handle Drag-to-Resize between Chart and Pine Editor
  const handleMouseDownResize = (e: React.MouseEvent) => {
    e.preventDefault();
    isDraggingRef.current = true;
    dragStartYRef.current = e.clientY;
    dragStartHeightRef.current = editorHeight;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      if (!isDraggingRef.current) return;
      const deltaY = dragStartYRef.current - moveEvent.clientY;
      const newHeight = Math.max(160, Math.min(window.innerHeight * 0.75, dragStartHeightRef.current + deltaY));
      setEditorHeight(newHeight);
    };

    const handleMouseUp = () => {
      isDraggingRef.current = false;
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  };

  const currentScript = indicatorRegistry.get(selectedScriptId) || null;

  return (
    <div className="flex flex-col h-full w-full bg-[#0a0a0d] overflow-hidden select-none">
      {/* Top Pane: Chart Container */}
      <div className="flex-1 min-h-[200px] relative w-full overflow-hidden">
        <DynamicPineChart
          ref={chartRef}
          symbol={initialSymbol}
          interval={initialInterval}
          theme={theme}
          onIndicatorApplied={(name) => {
            console.log(`[PineStudio] Indicator "${name}" applied to active chart.`);
          }}
          onError={(err) => {
            setStatus("error");
            setStatusMessage(err.message);
            setIsConsoleOpen(true);
            setLogs((prev) => [
              {
                id: String(Date.now()),
                type: "error",
                message: err.message,
                error: err,
                timestamp: Date.now(),
              },
              ...prev,
            ]);
          }}
        />
      </div>

      {/* Resizable Divider Bar */}
      <div
        onMouseDown={handleMouseDownResize}
        className="h-1.5 w-full bg-border/40 hover:bg-primary/60 active:bg-primary transition-colors cursor-row-resize flex items-center justify-center group z-10"
        title="Drag to resize Pine Editor"
      >
        <div className="w-12 h-0.5 rounded-full bg-muted-foreground/30 group-hover:bg-primary" />
      </div>

      {/* Bottom Pane: Pine Script Editor Panel */}
      <div
        style={{ height: isEditorCollapsed ? "36px" : `${editorHeight}px` }}
        className="flex flex-col w-full shrink-0 bg-[#111114] border-t border-border transition-[height] duration-75 relative z-10"
      >
        {/* Editor & Console Container */}
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          {!isEditorCollapsed && (
            <div className="flex-1 min-h-0">
              <PineEditor
                currentScript={currentScript}
                scripts={scripts}
                code={currentCode}
                onChangeCode={setCurrentCode}
                onSelectScript={handleSelectScript}
                onNewScript={handleNewScript}
                onDeleteScript={handleDeleteScript}
                onSaveScript={handleSaveScript}
                onApplyToChart={handleApplyToChart}
                isCompiling={isCompiling}
                status={status}
                statusMessage={statusMessage}
              />
            </div>
          )}

          {/* Bottom Diagnostics Console */}
          {!isEditorCollapsed && (
            <PineConsole
              logs={logs}
              onClear={() => setLogs([])}
              isOpen={isConsoleOpen}
              onToggle={() => setIsConsoleOpen((open) => !open)}
            />
          )}
        </div>

        {/* Collapsed state bar */}
        {isEditorCollapsed && (
          <div
            onClick={() => setIsEditorCollapsed(false)}
            className="flex items-center justify-between px-3 h-full cursor-pointer hover:bg-muted/20 text-xs text-muted-foreground"
          >
            <div className="flex items-center gap-2">
              <span className="font-semibold text-foreground">Pine Editor</span>
              <span>— {currentScript?.name || "Dynamic Trend Ribbon"}</span>
            </div>
            <div className="flex items-center gap-1 hover:text-foreground">
              <span>Expand</span>
              <ChevronUp className="h-3.5 w-3.5" />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
