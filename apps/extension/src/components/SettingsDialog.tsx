/**
 * Standard Settings dialog for @terminal/extension.
 *
 * Provides:
 * 1. Preferences Backup & Restore:
 *    - Export preferences JSON snapshot.
 *    - Import / Restore existing backups from the legacy @terminal/extension-old.
 * 2. Environment Targets:
 *    - Separate URLs for Production, Staging, Local Dev, and Custom.
 *    - Environment switcher.
 * 3. TradingView Bridge:
 *    - Toggle 2-way symbol synchronization.
 */

import {
  AlertTriangle,
  Check,
  Download,
  FileCode,
  Globe,
  Radio,
  RefreshCw,
  Upload,
} from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";

import {
  exportPreferencesAsFile,
  parseBackupFile,
} from "../lib/backup-restore.js";
import {
  DEFAULT_SETTINGS,
  loadExtensionSettings,
  saveExtensionSettings,
  type Environment,
  type ExtensionSettings,
} from "../lib/settings.js";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog.js";

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
  onSettingsChanged?: (settings: ExtensionSettings) => void;
  onRestoreBackup?: (prefs: any) => void;
  onRequestExport?: () => void;
}

export function SettingsDialog({
  open,
  onClose,
  onSettingsChanged,
  onRestoreBackup,
  onRequestExport,
}: SettingsDialogProps): React.ReactElement {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [busy, setBusy] = useState<"export" | "import" | "save" | null>(null);
  const [status, setStatus] = useState<{
    kind: "ok" | "err";
    message: string;
  } | null>(null);

  useEffect(() => {
    if (open) {
      void loadExtensionSettings().then((s) => {
        setSettings(s);
      });
      setStatus(null);
    }
  }, [open]);

  const updateSetting = <K extends keyof ExtensionSettings>(
    key: K,
    val: ExtensionSettings[K],
  ): void => {
    const updated = { ...settings, [key]: val };
    setSettings(updated);
    void saveExtensionSettings({ [key]: val }).then((saved) => {
      onSettingsChanged?.(saved);
    });
  };

  const handleExport = (): void => {
    setBusy("export");
    setStatus(null);
    try {
      if (onRequestExport) {
        onRequestExport();
        setStatus({ kind: "ok", message: "Export requested from workspace." });
      } else {
        setStatus({ kind: "err", message: "Cannot export while disconnected from workspace." });
      }
    } catch (err) {
      setStatus({
        kind: "err",
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(null);
    }
  };

  const handleImportClick = (): void => {
    fileInputRef.current?.click();
  };

  const handleImportChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ): Promise<void> => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file === undefined) return;

    setBusy("import");
    setStatus(null);
    try {
      const prefs = await parseBackupFile(file);
      onRestoreBackup?.(prefs);
      setStatus({
        kind: "ok",
        message: "Preferences backup restored successfully into workspace.",
      });
    } catch (err) {
      setStatus({
        kind: "err",
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(null);
    }
  };

  const handleTogglePineStudio = (): void => {
    if (typeof chrome === "undefined" || !chrome.tabs?.query) {
      setStatus({ kind: "err", message: "Chrome tabs API not available." });
      return;
    }
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const activeTab = tabs[0];
      if (!activeTab?.id) {
        setStatus({ kind: "err", message: "No active browser tab found." });
        return;
      }
      chrome.tabs.sendMessage(activeTab.id, { type: "TOGGLE_PINE_STUDIO" }, () => {
        if (chrome.runtime.lastError) {
          setStatus({
            kind: "err",
            message: "Open a Zerodha Kite chart tab to view Pine Studio.",
          });
        } else {
          setStatus({
            kind: "ok",
            message: "Toggled Pine Studio on active Kite chart.",
          });
        }
      });
    });
  };

  return (
    <Dialog open={open} onOpenChange={(io) => !io && onClose()}>
      <DialogContent className="flex w-full max-w-[500px] flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b border-border px-5 py-3">
          <DialogTitle className="text-sm font-semibold tracking-wide uppercase text-foreground">
            Settings
          </DialogTitle>
        </DialogHeader>

        <div className="max-h-[75vh] overflow-y-auto space-y-5 p-5">
          {/* ─── Preferences Backup & Restore ─────────────────────── */}
          <Section
            title="Preferences"
            description="Watchlists, columns, formulas, and layouts. Stored locally; export to back up or restore existing backups from the original extension."
          >
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExport}
                disabled={busy !== null}
                className="flex items-center gap-1.5 rounded-sm border border-border bg-secondary/50 px-2.5 py-1 text-xs font-medium text-secondary-foreground hover:bg-secondary transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export…</span>
              </button>
              <button
                type="button"
                onClick={handleImportClick}
                disabled={busy !== null}
                className="flex items-center gap-1.5 rounded-sm border border-border bg-secondary/50 px-2.5 py-1 text-xs font-medium text-secondary-foreground hover:bg-secondary transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Import…</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={handleImportChange}
              />
            </div>
          </Section>

          {/* ─── Target Environment ─────────────────────────────── */}
          <Section
            title="Target Environment"
            description="Switch between staging and production endpoints, or configure custom URLs."
          >
            <div className="grid grid-cols-4 gap-1.5 rounded-sm border border-border/60 bg-background/50 p-1">
              {(["prod", "staging", "local", "custom"] as const).map((env) => (
                <button
                  key={env}
                  type="button"
                  onClick={() => updateSetting("activeEnv", env)}
                  className={`rounded-sm px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer capitalize ${
                    settings.activeEnv === env
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted/40"
                  }`}
                >
                  {env === "prod"
                    ? "Production"
                    : env === "staging"
                    ? "Staging"
                    : env === "local"
                    ? "Local Dev"
                    : "Custom"}
                </button>
              ))}
            </div>

            <div className="mt-3 space-y-2.5">
              <div>
                <label className="block text-[11px] font-medium text-foreground mb-1">
                  Production URL
                </label>
                <input
                  type="url"
                  value={settings.prodUrl}
                  onChange={(e) => updateSetting("prodUrl", e.target.value)}
                  placeholder="https://terminal-web.devfarmaan.workers.dev"
                  className="h-7 w-full rounded-sm border border-border/80 bg-background/60 px-2 text-[11px] text-foreground focus:border-primary focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-foreground mb-1">
                  Staging URL
                </label>
                <input
                  type="url"
                  value={settings.stagingUrl}
                  onChange={(e) => updateSetting("stagingUrl", e.target.value)}
                  placeholder="https://staging-terminal-web.devfarmaan.workers.dev"
                  className="h-7 w-full rounded-sm border border-border/80 bg-background/60 px-2 text-[11px] text-foreground focus:border-primary focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-foreground mb-1">
                  Local Dev URL
                </label>
                <input
                  type="url"
                  value={settings.localUrl}
                  onChange={(e) => updateSetting("localUrl", e.target.value)}
                  placeholder="http://localhost:5173"
                  className="h-7 w-full rounded-sm border border-border/80 bg-background/60 px-2 text-[11px] text-foreground focus:border-primary focus:outline-none"
                />
              </div>

              {settings.activeEnv === "custom" && (
                <div>
                  <label className="block text-[11px] font-medium text-foreground mb-1">
                    Custom URL
                  </label>
                  <input
                    type="url"
                    value={settings.customUrl}
                    onChange={(e) => updateSetting("customUrl", e.target.value)}
                    placeholder="https://my-custom-endpoint.example.com"
                    className="h-7 w-full rounded-sm border border-border/80 bg-background/60 px-2 text-[11px] text-foreground focus:border-primary focus:outline-none"
                  />
                </div>
              )}
            </div>
          </Section>

          {/* ─── TradingView Integration ─────────────────────────── */}
          <Section
            title="TradingView Synchronization"
            description="Automatically synchronize active symbol between the terminal workspace and open TradingView charts."
          >
            <label className="flex items-center gap-2 text-[11px] text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={settings.syncTradingView}
                onChange={(e) =>
                  updateSetting("syncTradingView", e.target.checked)
                }
                className="rounded-xs border-border text-primary focus:ring-primary h-3.5 w-3.5"
              />
              <span>Enable two-way symbol sync with *.tradingview.com</span>
            </label>
          </Section>

          {/* ─── Pine Studio (Broker Overlay) ────────────────────── */}
          <Section
            title="Pine Studio (Broker Chart Overlay)"
            description="Open the floating Pine Script editor directly on Zerodha Kite charts to compile, validate, and update custom indicators on the live chart."
          >
            <button
              type="button"
              onClick={handleTogglePineStudio}
              className="flex items-center gap-1.5 rounded-sm border border-primary/40 bg-primary/20 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/30 transition-colors cursor-pointer"
            >
              <FileCode className="h-3.5 w-3.5" />
              <span>Toggle Pine Studio on Active Chart</span>
            </button>
          </Section>

          {status !== null ? (
            <div
              className={`flex items-center gap-2 rounded-sm border px-2.5 py-2 text-[11px] ${
                status.kind === "ok"
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                  : "border-rose-500/30 bg-rose-500/10 text-rose-400"
              }`}
            >
              {status.kind === "ok" ? (
                <Check className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="flex-1">{status.message}</span>
            </div>
          ) : null}
        </div>

        <DialogFooter className="border-t border-border bg-muted/20 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-sm bg-secondary px-3 py-1 text-xs font-medium text-secondary-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
          >
            Done
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="space-y-1.5 border-b border-border/50 pb-4 last:border-b-0 last:pb-0">
      <h3 className="text-xs font-semibold text-foreground tracking-tight">
        {title}
      </h3>
      {description ? (
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          {description}
        </p>
      ) : null}
      <div className="pt-1">{children}</div>
    </div>
  );
}
