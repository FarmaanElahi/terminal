/**
 * Pine Editor side panel. All panel state is local to this component; the only
 * external seam is the mount bridge in register.tsx (onChart/onOpen).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { IndicatorHandle, Vela, WidgetContext } from "@luxalgo/vela";
import type { Diagnostic } from "@codemirror/lint";
import {
  FileCode2,
  Loader2,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Save,
  Star,
  Trash2,
  Wand2,
} from "lucide-react";
import { useLayoutStore } from "../../../../stores/layout-store";
import { Button } from "../../../ui/button";
import { Input } from "../../../ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "../../../ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger } from "../../../ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../../ui/dialog";
import {
  createScript,
  deleteScript,
  fetchScript,
  loadManifest,
  updateScript,
} from "./api";
import type { ScriptEntry, ScriptRecord } from "./types";
import { PineCodeEditor, type PineCodeEditorHandle } from "./PineCodeEditor";
import { PineLogs, type PineLog } from "./PineLogs";
import { DEFAULT_PINE_TEMPLATE } from "./editor/pine-templates";
import { formatPineSource } from "./editor/pine-formatter";
import {
  declarationTitle,
  errorDiagnostic,
  lintPineSource,
  parsePineErrorPosition,
  versionOf,
} from "./editor/pine-diagnostics";

export interface PineEditorPanelProps {
  ctx: WidgetContext;
  chart: Vela | null;
}

type SaveDialogState = {
  mode: "create" | "rename";
  value: string;
  error: string | null;
  /** Rename target; defaults to the active script. */
  id?: string;
  after?: () => void;
};

type UnsavedState = { action: () => void };

function sortEntries(entries: ScriptEntry[]): ScriptEntry[] {
  return [...entries].sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite) || b.updatedAt - a.updatedAt);
}

function entryFromRecord(record: ScriptRecord): ScriptEntry {
  return {
    id: record.id,
    name: record.name,
    language: record.language,
    version: record.version,
    isFavorite: record.isFavorite,
    updatedAt: record.updatedAt,
    addable: true,
  };
}

function resolveChart(ctx: WidgetContext, chart: Vela | null): Vela | null {
  if (chart) return chart;
  try {
    return ctx.chart;
  } catch {
    return null;
  }
}

export function PineEditorPanel({ ctx, chart }: PineEditorPanelProps): React.ReactElement {
  const mode = useLayoutStore((state) => state.theme);
  const [entries, setEntries] = useState<ScriptEntry[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [draftId, setDraftId] = useState(() => crypto.randomUUID());
  const [name, setName] = useState("");
  const [source, setSource] = useState(DEFAULT_PINE_TEMPLATE);
  const [savedSource, setSavedSource] = useState("");
  const [version, setVersion] = useState(0);
  const [language, setLanguage] = useState("pine");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [live, setLive] = useState(false);
  const [logs, setLogs] = useState<PineLog[]>([]);
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const [runDiagnostic, setRunDiagnostic] = useState<Diagnostic | null>(null);
  const [saveDialog, setSaveDialog] = useState<SaveDialogState | null>(null);
  const [unsaved, setUnsaved] = useState<UnsavedState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ScriptEntry | null>(null);

  const editorRef = useRef<PineCodeEditorHandle | null>(null);
  const loadSeq = useRef(0);
  const logSeq = useRef(0);
  const handles = useRef(new WeakMap<Vela, Map<string, IndicatorHandle>>());
  const disposers = useRef<Array<() => void>>([]);

  const dirty = source !== savedSource;
  const staticDiagnostics = useMemo(() => lintPineSource(source), [source]);
  const diagnostics = useMemo(
    () => (runDiagnostic ? [...staticDiagnostics, runDiagnostic] : staticDiagnostics),
    [runDiagnostic, staticDiagnostics],
  );
  const activeEntry = useMemo(() => entries.find((entry) => entry.id === activeId) ?? null, [activeId, entries]);
  const indicatorId = activeId ? `pine:${activeId}` : `pine:draft:${draftId}`;
  const pineVersion = versionOf(source);

  const log = useCallback((level: PineLog["level"], message: string, line?: number, column?: number) => {
    const id = `log-${++logSeq.current}`;
    setLogs((prev) => [...prev, { id, at: Date.now(), level, message, line, column }].slice(-100));
  }, []);

  const handleMap = useCallback((target: Vela): Map<string, IndicatorHandle> => {
    let map = handles.current.get(target);
    if (!map) {
      map = new Map();
      handles.current.set(target, map);
    }
    return map;
  }, []);

  const loadScript = useCallback(
    async (id: string) => {
      const seq = ++loadSeq.current;
      setLoading(true);
      try {
        const record = await fetchScript(id);
        if (seq !== loadSeq.current) return;
        setActiveId(record.id);
        setName(record.name);
        setSource(record.source);
        setSavedSource(record.source);
        setVersion(record.version);
        setLanguage(record.language);
        setRunDiagnostic(null);
        localStorage.setItem("pine-editor:last", record.id);
        log("info", `Opened "${record.name}" v${record.version}.`);
      } catch (err) {
        if (seq === loadSeq.current) log("error", err instanceof Error ? err.message : "Could not open script.");
      } finally {
        if (seq === loadSeq.current) setLoading(false);
      }
    },
    [log],
  );

  const startDraft = useCallback(() => {
    ++loadSeq.current;
    setActiveId(null);
    setDraftId(crypto.randomUUID());
    setName("");
    setLanguage("pine");
    setVersion(0);
    setSource(DEFAULT_PINE_TEMPLATE);
    setSavedSource("");
    setRunDiagnostic(null);
    setLoading(false);
    localStorage.removeItem("pine-editor:last");
    log("info", "New script. Save it to add it to your account.");
  }, [log]);

  useEffect(() => {
    let alive = true;
    void loadManifest()
      .then((next) => {
        if (!alive) return;
        setEntries(sortEntries(next));
        const last = localStorage.getItem("pine-editor:last");
        const first = next.find((entry) => entry.id === last) ?? next[0];
        if (first) void loadScript(first.id);
        else startDraft();
      })
      .catch((err) => {
        if (!alive) return;
        setLoading(false);
        log("error", err instanceof Error ? err.message : "Could not load scripts.");
        startDraft();
      });
    return () => {
      alive = false;
    };
  }, [loadScript, log, startDraft]);

  useEffect(() => {
    setRunDiagnostic(null);
  }, [source]);

  useEffect(() => {
    const list = disposers.current;
    return () => {
      for (const dispose of list) dispose();
      list.length = 0;
    };
  }, []);

  useEffect(() => {
    const target = resolveChart(ctx, chart);
    const update = () => setLive(Boolean(target?.indicators().some((handle) => handle.id === indicatorId)));
    update();
    if (!target) return;
    const offAdd = target.on("indicator:added", update);
    const offRemove = target.on("indicator:removed", update);
    return () => {
      offAdd();
      offRemove();
    };
  }, [chart, ctx, indicatorId]);

  const updateEntry = useCallback((record: ScriptRecord) => {
    setEntries((prev) => sortEntries(prev.map((entry) => (entry.id === record.id ? entryFromRecord(record) : entry))));
  }, []);

  const persistExisting = useCallback(async (): Promise<boolean> => {
    if (!activeId) return false;
    setSaving(true);
    try {
      const record = await updateScript(activeId, { source });
      setSavedSource(source);
      setVersion(record.version);
      setName(record.name);
      updateEntry(record);
      log("success", `Saved "${record.name}" v${record.version}.`);
      return true;
    } catch (err) {
      log("error", err instanceof Error ? err.message : "Save failed.");
      return false;
    } finally {
      setSaving(false);
    }
  }, [activeId, log, source, updateEntry]);

  const handleSave = useCallback(async () => {
    if (activeId) {
      await persistExisting();
      return;
    }
    setSaveDialog({
      mode: "create",
      value: declarationTitle(source) ?? "My script",
      error: null,
    });
  }, [activeId, persistExisting, source]);

  const attachHandle = useCallback(
    (handle: IndicatorHandle) => {
      const offError = handle.on("error", ({ error }) => {
        const position = parsePineErrorPosition(error.message, error);
        const valid = position && position.line <= source.split("\n").length ? position : null;
        log("error", error.message, valid?.line, valid?.column);
      });
      const offAlert = handle.on("alert", ({ message, title }) => {
        log("info", `${title ? `${title}: ` : ""}${message}`);
      });
      disposers.current.push(offError, offAlert);
    },
    [log, source],
  );

  const handleRun = useCallback(async () => {
    if (running) return;
    const target = resolveChart(ctx, chart);
    if (!target) {
      log("error", "Chart is not ready yet.");
      return;
    }
    setRunning(true);
    const map = handleMap(target);
    const existing = map.get(indicatorId);
    const alive = existing ? target.indicators().some((handle) => handle.id === indicatorId) : false;

    try {
      const title = declarationTitle(source) ?? name ?? "script";
      if (existing && alive) {
        const result = await existing.updateCode(source);
        if (result.ok) {
          log("success", `Updated "${title}" on the chart.`);
        } else if (result.error) {
          const position = parsePineErrorPosition(result.error.message, result.error);
          const valid = position && position.line <= source.split("\n").length ? position : null;
          setRunDiagnostic(errorDiagnostic(source, result.error));
          log("error", result.error.message, valid?.line, valid?.column);
        }
        return;
      }

      const result = await target.runIndicator(source, { id: indicatorId, language: "pine" });
      if (result.ok && result.handle) {
        map.set(indicatorId, result.handle);
        attachHandle(result.handle);
        setRunDiagnostic(null);
        setLive(true);
        log("success", `Added "${title}" to the chart.`);
      } else if (result.error) {
        const position = parsePineErrorPosition(result.error.message, result.error);
        const valid = position && position.line <= source.split("\n").length ? position : null;
        setRunDiagnostic(errorDiagnostic(source, result.error));
        setLive(false);
        log("error", result.error.message, valid?.line, valid?.column);
      }
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      setRunDiagnostic(errorDiagnostic(source, error));
      log("error", error.message);
    } finally {
      setRunning(false);
    }
  }, [attachHandle, chart, ctx, handleMap, indicatorId, log, name, running, source]);

  const handleFormat = useCallback(() => {
    const formatted = formatPineSource(source);
    if (formatted === source) {
      log("info", "Already formatted.");
      return;
    }
    setSource(formatted);
    log("info", "Formatted document.");
  }, [log, source]);

  const requestNew = useCallback(() => {
    if (dirty) {
      setUnsaved({ action: startDraft });
      return;
    }
    startDraft();
  }, [dirty, startDraft]);

  const requestSelect = useCallback(
    (id: string) => {
      if (dirty) {
          setUnsaved({ action: () => void loadScript(id) });
        return;
      }
      void loadScript(id);
    },
    [dirty, loadScript],
  );

  const submitSaveDialog = useCallback(async () => {
    const dialog = saveDialog;
    if (!dialog) return;
    const trimmed = dialog.value.trim();
    if (!trimmed) {
      setSaveDialog({ ...dialog, error: "Enter a script name." });
      return;
    }

    setSaving(true);
    try {
      if (dialog.mode === "rename") {
        const renameId = dialog.id ?? activeId;
        if (!renameId) {
          setSaveDialog({ ...dialog, error: "No script selected." });
          return;
        }
        const record = await updateScript(renameId, { name: trimmed });
        if (renameId === activeId) setName(record.name);
        setVersion((current) => (renameId === activeId ? record.version : current));
        updateEntry(record);
          log("success", `Renamed to "${record.name}".`);
      } else {
        const record = await createScript({ name: trimmed, source });
        setActiveId(record.id);
        setName(record.name);
        setSavedSource(source);
        setVersion(record.version);
        setLanguage(record.language);
        setEntries((prev) => sortEntries([...prev.filter((entry) => entry.id !== record.id), entryFromRecord(record)]));
        localStorage.setItem("pine-editor:last", record.id);
          log("success", `Saved "${record.name}" v${record.version}.`);

        const draftHandleId = `pine:draft:${draftId}`;
        const target = resolveChart(ctx, chart);
        const draftMap = target ? handleMap(target) : null;
        const draftHandle = draftMap?.get(draftHandleId);
        if (draftHandle && target && draftMap) {
          draftHandle.remove();
          draftMap.delete(draftHandleId);
          const rerun = await target.runIndicator(source, { id: `pine:${record.id}`, language: "pine" });
          if (rerun.ok && rerun.handle) {
            draftMap.set(`pine:${record.id}`, rerun.handle);
            attachHandle(rerun.handle);
            log("success", `Re-registered on chart as "${record.name}".`);
          }
        }
      }

      const after = dialog.after;
      setSaveDialog(null);
      after?.();
    } catch (err) {
      setSaveDialog({ ...dialog, error: err instanceof Error ? err.message : "Save failed." });
    } finally {
      setSaving(false);
    }
  }, [activeId, attachHandle, chart, ctx, draftId, handleMap, log, saveDialog, source, updateEntry]);

  const handleUnsavedSave = useCallback(async () => {
    const action = unsaved?.action;
    setUnsaved(null);
    if (!action) return;
    if (activeId) {
      const ok = await persistExisting();
      if (ok) action();
      return;
    }
    setSaveDialog({
      mode: "create",
      value: declarationTitle(source) ?? "My script",
      error: null,
      after: action,
    });
  }, [activeId, persistExisting, source, unsaved]);

  const handleDelete = useCallback(async () => {
    const target = deleteTarget;
    if (!target) return;
    try {
      await deleteScript(target.id);
      const chartTarget = resolveChart(ctx, chart);
      const handle = chartTarget ? handleMap(chartTarget).get(`pine:${target.id}`) : undefined;
      if (handle && chartTarget) {
        handle.remove();
        handleMap(chartTarget).delete(`pine:${target.id}`);
      }
      const remaining = entries.filter((entry) => entry.id !== target.id);
      setEntries(remaining);
      setDeleteTarget(null);
      log("success", `Deleted "${target.name}".`);
      if (activeId === target.id) {
        if (remaining[0]) await loadScript(remaining[0].id);
        else startDraft();
      }
    } catch (err) {
      log("error", err instanceof Error ? err.message : "Delete failed.");
      setDeleteTarget(null);
    }
  }, [activeId, chart, ctx, deleteTarget, entries, handleMap, loadScript, log, startDraft]);

  const toggleFavorite = useCallback(
    async (entry: ScriptEntry) => {
      try {
        const record = await updateScript(entry.id, { isFavorite: !entry.isFavorite });
        updateEntry(record);
        } catch (err) {
        log("error", err instanceof Error ? err.message : "Could not update favorite.");
      }
    },
    [log, updateEntry],
  );

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.defaultPrevented) return;
    if (event.key === "Escape") {
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      void handleSave();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      void handleRun();
    }
  };

  const saveState = activeId ? (dirty ? "Unsaved" : "Saved") : "New";

  return (
    <div
      className="relative flex h-full w-full select-none flex-col overflow-hidden bg-background font-sans text-foreground"
      onKeyDown={onKeyDown}
    >
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-border px-2">
        <div className="flex min-w-0 shrink-0 items-center" style={{ width: "28%", minWidth: 110, maxWidth: 180 }}>
          <Select
            value={activeId ?? "__draft__"}
            onValueChange={(value) => {
              if (value === "__draft__") {
                if (activeId) requestNew();
                return;
              }
              requestSelect(value);
            }}
          >
            <SelectTrigger className="h-6 w-full border-0 bg-transparent px-1.5 text-[11px] font-medium hover:bg-muted focus:border-0 focus:bg-muted">
              <span className="flex min-w-0 items-center gap-1.5 overflow-hidden">
                <FileCode2 className="h-3.5 w-3.5 shrink-0 text-primary" />
                <span className="truncate">{name || "My script"}</span>
                {dirty ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning" /> : null}
              </span>
            </SelectTrigger>
            <SelectContent className="w-[190px]">
              {entries.map((entry) => (
                <SelectItem key={entry.id} value={entry.id} className="pr-1 text-[11px] [&>span]:flex [&>span]:min-w-0 [&>span]:flex-1 [&>span]:items-center [&>span]:gap-2">
                  <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                  <span className="shrink-0 font-mono text-[9px] text-muted-foreground/70">v{entry.version}</span>
                  <button
                    type="button"
                    aria-label={entry.isFavorite ? "Remove favorite" : "Add favorite"}
                    className={`ml-4 flex h-5 w-5 shrink-0 items-center justify-center rounded-sm hover:bg-muted ${
                      entry.isFavorite ? "text-warning" : "text-muted-foreground/40 hover:text-foreground"
                    }`}
                    onPointerDown={(event) => event.stopPropagation()}
                    onPointerUp={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      void toggleFavorite(entry);
                    }}
                  >
                    <Star className={`h-4 w-4 ${entry.isFavorite ? "fill-current" : ""}`} />
                  </button>
                </SelectItem>
              ))}
              {!activeId ? (
                <SelectItem value="__draft__" className="text-[11px]">
                  My script
                </SelectItem>
              ) : null}
            </SelectContent>
          </Select>
        </div>

        <button
          type="button"
          onClick={() => void handleRun()}
          disabled={running || loading}
          className="flex h-6 shrink-0 items-center gap-1 rounded-sm bg-primary px-2 text-[11px] font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          title={live ? "Update on chart" : "Run on chart"}
        >
          {running ? <Loader2 className="h-3 w-3 animate-spin" /> : live ? <RefreshCw className="h-3 w-3" /> : <Play className="h-3 w-3 fill-current" />}
          {live ? "Update" : "Run"}
        </button>
        <div className="ml-auto flex items-center gap-1">
        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={saving || loading}
          className="rounded-sm p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
          title="Save (⌘S)"
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={handleFormat}
          className="rounded-sm p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          title="Format (Shift+Alt+F)"
        >
          <Wand2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={requestNew}
          className="rounded-sm p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          title="New script"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="rounded-sm p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="More actions"
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem
              disabled={!activeId}
              onSelect={() => {
                if (activeId) setSaveDialog({ mode: "rename", value: name, error: null });
              }}
            >
              <Pencil className="h-3 w-3" /> Rename
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={!activeEntry}
              onSelect={() => {
                if (activeEntry) void toggleFavorite(activeEntry);
              }}
            >
              <Star className="h-3 w-3" /> {activeEntry?.isFavorite ? "Remove favorite" : "Add to favorites"}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={!activeEntry}
              className="text-destructive focus:text-destructive"
              onSelect={() => {
                if (activeEntry) setDeleteTarget(activeEntry);
              }}
            >
              <Trash2 className="h-3 w-3" /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
        {loading ? (
          <div className="flex h-full items-center justify-center gap-2 text-[11px] text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading script…
          </div>
        ) : (
          <PineCodeEditor
            ref={editorRef}
            mode={mode}
            value={source}
            onChange={setSource}
            diagnostics={diagnostics}
            onCursorChange={(line, column) => setCursor({ line, column })}
            onSave={() => void handleSave()}
            onRun={() => void handleRun()}
            onFormat={handleFormat}
          />
        )}
      </div>

      <div className="flex h-6 shrink-0 items-center justify-between border-t border-border px-2 font-mono text-[9px] text-muted-foreground">
        <div className="flex items-center gap-3">
          <span>Ln {cursor.line}, Col {cursor.column}</span>
          <span>{pineVersion ? `Pine v${pineVersion}` : "Pine"}</span>
          {version > 0 ? <span>v{version}</span> : null}
        </div>
        <div className="flex items-center gap-3">
          <span className={dirty ? "text-warning" : "text-success"}>{saveState}</span>
          <span>PineTS</span>
          <span className="uppercase">{language}</span>
        </div>
      </div>

      <PineLogs
        logs={logs}
        onClear={() => setLogs([])}
        onSelect={(line, column) => editorRef.current?.goTo(line, column)}
      />

      <Dialog open={saveDialog !== null} onOpenChange={(next) => !next && setSaveDialog(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{saveDialog?.mode === "rename" ? "Rename script" : "Save script"}</DialogTitle>
            <DialogDescription className="text-muted-foreground">
              {saveDialog?.mode === "rename" ? "Choose a new name for this script." : "Give the script a name to save it to your account."}
            </DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            value={saveDialog?.value ?? ""}
            onChange={(event) => setSaveDialog((dialog) => (dialog ? { ...dialog, value: event.target.value, error: null } : dialog))}
            onKeyDown={(event) => {
              if (event.key === "Enter") void submitSaveDialog();
            }}
            placeholder="Script name"
          />
          {saveDialog?.error ? <div className="text-[11px] text-destructive">{saveDialog.error}</div> : null}
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setSaveDialog(null)}>Cancel</Button>
            <Button size="sm" disabled={saving} onClick={() => void submitSaveDialog()}>
              {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : null} Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={unsaved !== null} onOpenChange={(next) => !next && setUnsaved(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Unsaved changes</DialogTitle>
            <DialogDescription className="text-muted-foreground">Save your changes before leaving this script?</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setUnsaved(null)}>Cancel</Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const action = unsaved?.action;
                setUnsaved(null);
                action?.();
              }}
            >
              Discard
            </Button>
            <Button size="sm" onClick={() => void handleUnsavedSave()}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteTarget !== null} onOpenChange={(next) => !next && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete script</DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Delete “{deleteTarget?.name}”? This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button variant="destructive" size="sm" onClick={() => void handleDelete()}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
