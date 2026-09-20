/**
 * DataSection — Unified Data Management inside the Settings Dialog.
 *
 * Sections:
 * 1. Download Market Data: Sync daily candles for selected markets from TradingView into IndexedDB.
 * 2. Preferences Backup & Restore: Import / Export watchlists, columns, formulas, alerts, and layouts.
 * 3. Clear Cached Data: Purge historical candles and symbol metadata from IndexedDB.
 */

import {
  AlertTriangle,
  Check,
  Database,
  Download,
  FolderArchive,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  syncAllBars,
  SYNC_PRESETS,
  type SyncController,
  type SyncProgress,
  type SyncScope,
} from "../../lib/bars-sync.js";
import { clearStore, STORE_CANDLES, STORE_SYMBOLS } from "../../lib/storage/idb.js";
import { loadPreferences, savePreferences } from "../../lib/storage/prefs.js";
import { useLayoutStore } from "../../stores/layout-store.js";
import { usePrefsStore } from "../../stores/prefs-store.js";
import type { Preferences } from "@terminal/shared";

const STORAGE_KEY_PRESETS = "terminal:sync-presets";
const CONCURRENCY_KEY = "terminal:sync-concurrency";
const CONCURRENCY_MIN = 1;
const CONCURRENCY_MAX = 16;
const CONCURRENCY_DEFAULT = 8;

export function DataSection(): React.ReactElement {
  // ─── Market Data Download State ───
  const [selected, setSelected] = useState<Set<string>>(() => loadSelected());
  const [concurrency, setConcurrency] = useState<number>(() => loadConcurrency());
  const [progress, setProgress] = useState<SyncProgress | null>(null);
  const controllerRef = useRef<SyncController | null>(null);

  // ─── Backup & Restore State ───
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"export" | "import" | "clear-candles" | "clear-symbols" | null>(null);
  const [backupStatus, setBackupStatus] = useState<{ kind: "ok" | "err"; message: string } | null>(null);

  useEffect(() => {
    saveSelected(selected);
  }, [selected]);

  useEffect(() => {
    saveConcurrency(concurrency);
  }, [concurrency]);

  useEffect(() => {
    return () => {
      controllerRef.current?.cancel();
      controllerRef.current = null;
    };
  }, []);

  const isRunning =
    progress !== null &&
    (progress.phase === "discovering" ||
      progress.phase === "fetching" ||
      progress.phase === "retrying");

  const isFinished =
    progress !== null &&
    (progress.phase === "done" ||
      progress.phase === "cancelled" ||
      progress.phase === "error");

  const handleToggle = (id: string): void => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleStartSync = (): void => {
    const scopes: SyncScope[] = SYNC_PRESETS.filter((p) =>
      selected.has(p.id),
    ).map((p) => ({ market: p.market, exchanges: p.exchanges }));
    if (scopes.length === 0) return;
    setProgress({ phase: "discovering", totalSymbols: 0, done: 0, failed: 0 });
    controllerRef.current = syncAllBars(scopes, setProgress, { concurrency });
  };

  const handleCancelSync = (): void => {
    controllerRef.current?.cancel();
  };

  // ─── Export Preferences ───
  const handleExport = async (): Promise<void> => {
    setBusy("export");
    setBackupStatus(null);
    try {
      const prefs = await loadPreferences();
      const layoutState = useLayoutStore.getState();
      const prefsState = usePrefsStore.getState();

      const fullPrefs: Preferences = {
        version: 1,
        lists: prefsState.lists,
        columnSets: prefsState.columnSets,
        conditionSets: prefsState.conditionSets,
        formulas: prefsState.formulas,
        alerts: prefsState.alerts,
        settings: prefsState.settings,
        chartStorage: prefsState.chartStorage,
        layout: {
          layouts: layoutState.layouts,
          activeLayoutId: layoutState.activeLayoutId,
          maximizedPaneId: null,
          channelContexts: layoutState.channelContexts,
          globalContext: layoutState.globalContext,
          theme: layoutState.theme,
        },
      };

      const json = JSON.stringify(fullPrefs, null, 2);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const date = new Date().toISOString().slice(0, 10);
      const a = document.createElement("a");
      a.href = url;
      a.download = `terminal-prefs-${date}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);

      setBackupStatus({ kind: "ok", message: "Preferences backup exported successfully." });
    } catch (err) {
      setBackupStatus({
        kind: "err",
        message: err instanceof Error ? err.message : "Failed to export preferences.",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleImportClick = (): void => {
    fileInputRef.current?.click();
  };

  // ─── Import Preferences ───
  const handleImportChange = async (e: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setBusy("import");
    setBackupStatus(null);
    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error("Invalid JSON file. Please select a valid terminal preferences backup.");
      }

      if (typeof parsed !== "object" || parsed === null) {
        throw new Error("Backup file must contain a JSON object.");
      }

      const raw = parsed as Partial<Preferences>;
      const normalized: Preferences = {
        version: 1,
        lists: Array.isArray(raw.lists) ? raw.lists : [],
        columnSets: Array.isArray(raw.columnSets) ? raw.columnSets : [],
        conditionSets: Array.isArray(raw.conditionSets) ? raw.conditionSets : [],
        formulas: Array.isArray(raw.formulas) ? raw.formulas : [],
        alerts: Array.isArray(raw.alerts) ? raw.alerts : [],
        settings: (raw.settings && typeof raw.settings === "object" ? raw.settings : {}) as any,
        layout: raw.layout,
        chartStorage: raw.chartStorage,
      };

      await savePreferences(normalized);
      usePrefsStore.getState().initialize(normalized);

      if (normalized.layout && typeof normalized.layout === "object") {
        useLayoutStore.getState().initializeLayout(normalized.layout as any);
        try {
          if (typeof localStorage !== "undefined") {
            localStorage.setItem("@terminal/layout-state", JSON.stringify(normalized.layout));
          }
        } catch {}
      }

      setBackupStatus({
        kind: "ok",
        message: "Preferences and layouts restored successfully. Refresh to ensure all views apply.",
      });
    } catch (err) {
      setBackupStatus({
        kind: "err",
        message: err instanceof Error ? err.message : "Failed to import preferences.",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleClearCache = async (target: "candles" | "symbols"): Promise<void> => {
    const isCandles = target === "candles";
    setBusy(isCandles ? "clear-candles" : "clear-symbols");
    setBackupStatus(null);
    try {
      await clearStore(isCandles ? STORE_CANDLES : STORE_SYMBOLS);
      setBackupStatus({
        kind: "ok",
        message: `${isCandles ? "Candle cache" : "Symbol metadata catalog"} cleared.`,
      });
    } catch (err) {
      setBackupStatus({
        kind: "err",
        message: err instanceof Error ? err.message : "Failed to clear cache.",
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <div className="border-b border-border pb-3">
        <h3 className="text-sm font-semibold text-foreground">Data & Synchronization</h3>
        <p className="text-xs text-muted-foreground">
          Download market data, export/import workspace backups, and manage local caches.
        </p>
      </div>

      {/* ─── 1. Download Market Data ─── */}
      <div className="rounded-md border border-border bg-card/60 p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
            <Database className="h-3.5 w-3.5 text-primary" />
            Download Market Data
          </h4>
          {isRunning && (
            <span className="flex items-center gap-1.5 text-[11px] text-primary font-medium">
              <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
              Syncing in progress…
            </span>
          )}
        </div>

        <p className="text-[11px] text-muted-foreground leading-relaxed">
          Downloads up to 5,000 daily candles per symbol from TradingView into IndexedDB. After downloading, formula columns and screener scans calculate instantly from disk cache.
        </p>

        {/* Markets Checklist */}
        <div className="flex flex-col gap-1.5 rounded-sm border border-border bg-background/50 p-2.5">
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
            Select Markets
          </div>
          <div className="grid grid-cols-2 gap-2 mt-1">
            {SYNC_PRESETS.map((preset) => (
              <label
                key={preset.id}
                className="flex cursor-pointer items-center gap-2 text-xs text-foreground select-none"
              >
                <input
                  type="checkbox"
                  checked={selected.has(preset.id)}
                  onChange={() => handleToggle(preset.id)}
                  disabled={isRunning}
                  className="accent-primary rounded-sm h-3.5 w-3.5"
                />
                <span>{preset.label}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Concurrency slider */}
        <div className="flex flex-col gap-1.5 rounded-sm border border-border bg-background/50 p-2.5">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
            <span>Parallel Fetches</span>
            <span className="font-mono text-xs text-foreground font-normal">
              {concurrency} concurrent
            </span>
          </div>
          <input
            type="range"
            min={CONCURRENCY_MIN}
            max={CONCURRENCY_MAX}
            step={1}
            value={concurrency}
            onChange={(e) => setConcurrency(Number(e.target.value))}
            disabled={isRunning}
            className="w-full accent-primary h-1 bg-muted rounded-lg cursor-pointer"
          />
          <div className="text-[10px] text-muted-foreground">
            {concurrency <= 4
              ? "Conservative — lower server load, steady rate."
              : concurrency <= 10
              ? "Balanced — optimal speed."
              : "Aggressive — highest throughput."}
          </div>
        </div>

        {/* Live Progress Bar */}
        {progress !== null && <ProgressBlock progress={progress} />}

        {/* Download Action Controls */}
        <div className="flex items-center justify-end gap-2 pt-1">
          {isRunning ? (
            <button
              type="button"
              onClick={handleCancelSync}
              className="rounded-sm bg-destructive/80 px-3 py-1.5 text-xs font-medium text-destructive-foreground hover:bg-destructive transition-colors cursor-pointer"
            >
              Cancel Sync
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStartSync}
              disabled={selected.size === 0}
              className="flex items-center gap-1.5 rounded-sm bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-40 transition-colors cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{isFinished ? "Run Again" : "Start Download"}</span>
            </button>
          )}
        </div>
      </div>

      {/* ─── 2. Preferences Backup & Restore ─── */}
      <div className="rounded-md border border-border bg-card/60 p-4 flex flex-col gap-3">
        <h4 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
          <FolderArchive className="h-3.5 w-3.5 text-primary" />
          Backup & Restore Preferences
        </h4>
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          Exports watchlists, custom screener columns, formulas, alerts, and active window layouts into a single JSON file. You can restore any backup from the original Chrome extension or from this terminal.
        </p>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExport}
            disabled={busy !== null}
            className="flex items-center gap-1.5 rounded-sm border border-border bg-secondary/60 px-3 py-1.5 text-xs font-medium text-secondary-foreground hover:bg-secondary transition-colors cursor-pointer disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export Preferences…</span>
          </button>

          <button
            type="button"
            onClick={handleImportClick}
            disabled={busy !== null}
            className="flex items-center gap-1.5 rounded-sm border border-border bg-secondary/60 px-3 py-1.5 text-xs font-medium text-secondary-foreground hover:bg-secondary transition-colors cursor-pointer disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Import / Restore Backup…</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={handleImportChange}
          />
        </div>

        {/* Feedback Banner */}
        {backupStatus !== null && (
          <div
            className={`flex items-center gap-2 rounded-md border px-3 py-2 text-xs ${
              backupStatus.kind === "ok"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                : "border-rose-500/30 bg-rose-500/10 text-rose-400"
            }`}
          >
            {backupStatus.kind === "ok" ? (
              <Check className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            <span className="flex-1">{backupStatus.message}</span>
            {backupStatus.message.includes("Refresh") && (
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="flex items-center gap-1 rounded-sm border border-emerald-500/40 bg-emerald-500/20 px-2 py-0.5 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/30 cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" />
                Refresh Now
              </button>
            )}
          </div>
        )}
      </div>

      {/* ─── 3. Clear Cached Data ─── */}
      <div className="rounded-md border border-border bg-card/60 p-4 flex flex-col gap-3">
        <h4 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
          <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
          Clear Cached Data
        </h4>
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          Historical candles and symbol universe catalog live in browser IndexedDB. Clearing forces a fresh pull from upstream servers on next demand.
        </p>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleClearCache("candles")}
            disabled={busy !== null}
            className="flex items-center gap-1.5 rounded-sm border border-destructive/30 bg-destructive/10 px-2.5 py-1 text-xs font-medium text-destructive hover:bg-destructive/20 transition-colors cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="h-3 w-3" />
            <span>Clear Candle Cache</span>
          </button>

          <button
            type="button"
            onClick={() => void handleClearCache("symbols")}
            disabled={busy !== null}
            className="flex items-center gap-1.5 rounded-sm border border-destructive/30 bg-destructive/10 px-2.5 py-1 text-xs font-medium text-destructive hover:bg-destructive/20 transition-colors cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="h-3 w-3" />
            <span>Clear Symbol Catalog</span>
          </button>
        </div>
      </div>
    </div>
  );
}

function ProgressBlock({ progress }: { progress: SyncProgress }): React.ReactElement {
  const pct = useMemo(() => {
    if (progress.totalSymbols === 0) return 0;
    return Math.round((progress.done / progress.totalSymbols) * 100);
  }, [progress.done, progress.totalSymbols]);

  return (
    <div className="flex flex-col gap-1.5 rounded-sm border border-border bg-background/50 p-2.5">
      <div className="flex items-baseline justify-between text-xs">
        <span className="font-medium">
          {progress.phase === "discovering"
            ? "Discovering symbols…"
            : progress.phase === "fetching"
            ? `Fetching ${progress.done}/${progress.totalSymbols}`
            : progress.phase === "retrying"
            ? `Retrying ${progress.done}/${progress.totalSymbols} (attempt ${progress.retryAttempt ?? 1}/${progress.maxRetries ?? 1})`
            : progress.phase === "done"
            ? `Done — ${progress.done} ok, ${progress.failed} failed`
            : progress.phase === "cancelled"
            ? `Cancelled — ${progress.done}/${progress.totalSymbols} done`
            : progress.phase === "error"
            ? "Error"
            : ""}
        </span>
        <span className="font-mono text-[10px] text-muted-foreground">
          {progress.phase === "fetching" || progress.phase === "retrying" ? `${pct}%` : ""}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className={`h-full transition-all duration-300 ${
            progress.phase === "error" || progress.failed > 0 ? "bg-amber-500" : "bg-primary"
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
      {progress.currentSymbol !== undefined && (
        <div className="font-mono text-[10px] text-muted-foreground truncate">
          {progress.currentSymbol}
        </div>
      )}
      {progress.error !== undefined && (
        <div className="text-[10px] text-destructive">{progress.error}</div>
      )}
    </div>
  );
}

function loadSelected(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PRESETS);
    if (raw === null) return new Set(["india-nse"]);
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((x): x is string => typeof x === "string"));
    }
  } catch {}
  return new Set(["india-nse"]);
}

function saveSelected(selected: Set<string>): void {
  try {
    localStorage.setItem(STORAGE_KEY_PRESETS, JSON.stringify([...selected]));
  } catch {}
}

function loadConcurrency(): number {
  try {
    const raw = localStorage.getItem(CONCURRENCY_KEY);
    if (raw === null) return CONCURRENCY_DEFAULT;
    const n = Number(raw);
    if (!Number.isFinite(n)) return CONCURRENCY_DEFAULT;
    return Math.max(CONCURRENCY_MIN, Math.min(CONCURRENCY_MAX, Math.round(n)));
  } catch {
    return CONCURRENCY_DEFAULT;
  }
}

function saveConcurrency(n: number): void {
  try {
    localStorage.setItem(CONCURRENCY_KEY, String(n));
  } catch {}
}
