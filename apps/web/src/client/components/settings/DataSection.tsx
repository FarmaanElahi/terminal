/**
 * DataSection — Unified Data & Preferences Management inside the Settings Dialog.
 *
 * Sections:
 * 1. Preferences Backup & Restore: Import / Export watchlists, columns, formulas, alerts, and layouts.
 * 2. Local Storage Management: Purge cached local data and symbol catalogs from IndexedDB.
 */

import {
  AlertTriangle,
  Check,
  Cloud,
  CloudCheck,
  Download,
  FolderArchive,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";
import type React from "react";
import { useRef, useState } from "react";

import { clearStore, STORE_CANDLES, STORE_SYMBOLS } from "../../lib/storage/idb.js";
import { loadPreferences, savePreferences } from "../../lib/storage/prefs.js";
import { useLayoutStore } from "../../stores/layout-store.js";
import { usePrefsStore } from "../../stores/prefs-store.js";
import { useSyncStore } from "../../stores/sync-store.js";
import { syncManager } from "../../lib/sync/sync-manager.js";
import type { Preferences } from "@terminal/shared";

export function DataSection(): React.ReactElement {
  // ─── Cloud Sync State ───
  const syncStatus = useSyncStore((s) => s.status);
  const lastSyncedAt = useSyncStore((s) => s.lastSyncedAt);
  const syncError = useSyncStore((s) => s.error);
  const [isManualSyncing, setIsManualSyncing] = useState(false);

  const handleManualSync = async () => {
    setIsManualSyncing(true);
    try {
      await syncManager.forceSyncNow();
    } finally {
      setIsManualSyncing(false);
    }
  };

  // ─── Backup & Restore State ───
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"export" | "import" | "clear-candles" | "clear-symbols" | null>(null);
  const [backupStatus, setBackupStatus] = useState<{ kind: "ok" | "err"; message: string } | null>(null);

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
          chartWorkspaces: layoutState.chartWorkspaces,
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
        useLayoutStore.getState().initializeLayout(normalized.layout as any, {
          replaceChartWorkspaces: true,
        });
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
        message: `${isCandles ? "Local cache" : "Symbol catalog cache"} cleared.`,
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
        <h3 className="text-sm font-semibold text-foreground">Data & Workspace Management</h3>
        <p className="text-xs text-muted-foreground">
          Export and import workspace backups, manage preferences, and clear local browser caches.
        </p>
      </div>

      {/* ─── 1. Cloud Synchronization & Server Persistence ─── */}
      <div className="rounded-md border border-border bg-card/60 p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
            <Cloud className="h-3.5 w-3.5 text-primary" />
            Cloud Storage & Sync
          </h4>
          <div className="flex items-center gap-2">
            {syncStatus === "synced" && (
              <span className="flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
                <Check className="h-3 w-3" />
                Cloud Synced
              </span>
            )}
            {syncStatus === "syncing" && (
              <span className="flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-400">
                <Loader2 className="h-3 w-3 animate-spin" />
                Syncing…
              </span>
            )}
            {syncStatus === "offline" && (
              <span className="flex items-center gap-1 rounded-full border border-zinc-500/30 bg-zinc-500/10 px-2 py-0.5 text-[10px] font-medium text-zinc-400">
                Offline
              </span>
            )}
            {syncStatus === "error" && (
              <span className="flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[10px] font-medium text-rose-400">
                <AlertTriangle className="h-3 w-3" />
                Sync Error
              </span>
            )}
            {syncStatus === "idle" && (
              <span className="flex items-center gap-1 rounded-full border border-zinc-500/30 bg-zinc-500/10 px-2 py-0.5 text-[10px] font-medium text-zinc-400">
                Local Only
              </span>
            )}
          </div>
        </div>

        <p className="text-[11px] text-muted-foreground leading-relaxed">
          Your watchlists, custom column sets, screener filters, formulas, alerts, and docking layouts are automatically backed up to encrypted database storage with edge caching. Broker credentials are encrypted at rest via hardware-grade AES-256-GCM.
        </p>

        {lastSyncedAt && (
          <div className="text-[11px] text-muted-foreground">
            Last backed up to cloud: <span className="text-foreground font-medium">{new Date(lastSyncedAt).toLocaleTimeString()}</span>
          </div>
        )}

        {syncError && (
          <div className="flex items-center gap-1.5 text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded px-2.5 py-1">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>{syncError}</span>
          </div>
        )}

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={handleManualSync}
            disabled={isManualSyncing || syncStatus === "syncing"}
            className="flex items-center gap-1.5 rounded-sm border border-border bg-secondary/60 px-3 py-1.5 text-xs font-medium text-secondary-foreground hover:bg-secondary transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isManualSyncing ? "animate-spin" : ""}`} />
            <span>{isManualSyncing ? "Syncing Now…" : "Sync Now"}</span>
          </button>
        </div>
      </div>

      {/* ─── 2. Preferences Backup & Restore ─── */}
      <div className="rounded-md border border-border bg-card/60 p-4 flex flex-col gap-3">
        <h4 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
          <FolderArchive className="h-3.5 w-3.5 text-primary" />
          Backup & Restore Preferences
        </h4>
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          Exports watchlists, custom screener columns, formulas, alerts, and active window layouts into a single JSON file. You can restore your configuration across browser sessions or import an existing workspace backup.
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

      {/* ─── 2. Clear Cached Data ─── */}
      <div className="rounded-md border border-border bg-card/60 p-4 flex flex-col gap-3">
        <h4 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
          <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
          Clear Local Browser Storage
        </h4>
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          Local browser cache holds cached symbol metadata and layout caches in IndexedDB. Clearing forces a clean state.
        </p>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleClearCache("candles")}
            disabled={busy !== null}
            className="flex items-center gap-1.5 rounded-sm border border-destructive/30 bg-destructive/10 px-2.5 py-1 text-xs font-medium text-destructive hover:bg-destructive/20 transition-colors cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="h-3 w-3" />
            <span>Clear Local Storage Cache</span>
          </button>

          <button
            type="button"
            onClick={() => void handleClearCache("symbols")}
            disabled={busy !== null}
            className="flex items-center gap-1.5 rounded-sm border border-destructive/30 bg-destructive/10 px-2.5 py-1 text-xs font-medium text-destructive hover:bg-destructive/20 transition-colors cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="h-3 w-3" />
            <span>Clear Symbol Metadata</span>
          </button>
        </div>
      </div>
    </div>
  );
}
