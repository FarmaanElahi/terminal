/**
 * Settings dialog — currently hosts the prefs export / import flow plus
 * a "Clear cached data" affordance. Mounted from the AppHeader's gear
 * button.
 *
 * Why a dialog rather than a dedicated tab? Settings is a thin surface —
 * a few one-off admin actions that don't deserve persistent screen real
 * estate. A modal is the cheapest surface that scales as we add knobs.
 */

import {
  AlertTriangle,
  Download,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";
import type React from "react";
import { useRef, useState } from "react";

import { clearStore, STORE_CANDLES, STORE_SYMBOLS } from "../lib/storage/idb.js";
import {
  exportPreferencesAsFile,
  importPreferencesFromFile,
} from "../lib/storage/prefs.js";
import { usePrefsStore } from "../stores/prefs-store.js";

import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog.js";

interface SettingsSheetProps {
  open: boolean;
  onClose: () => void;
}

export function SettingsSheet({
  open,
  onClose,
}: SettingsSheetProps): React.ReactElement {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<
    "export" | "import" | "clear-candles" | "clear-symbols" | null
  >(null);
  const [status, setStatus] = useState<{
    kind: "ok" | "err";
    message: string;
  } | null>(null);

  const handleExport = async (): Promise<void> => {
    setBusy("export");
    setStatus(null);
    try {
      await exportPreferencesAsFile();
      setStatus({ kind: "ok", message: "Preferences downloaded." });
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
    e.target.value = ""; // allow re-selecting the same file later
    if (file === undefined) return;
    setBusy("import");
    setStatus(null);
    try {
      await importPreferencesFromFile(file);
      setStatus({
        kind: "ok",
        message: "Preferences imported. Reload to apply.",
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

  const handleClear = async (
    target: "candles" | "symbols",
  ): Promise<void> => {
    setBusy(target === "candles" ? "clear-candles" : "clear-symbols");
    setStatus(null);
    try {
      await clearStore(target === "candles" ? STORE_CANDLES : STORE_SYMBOLS);
      setStatus({
        kind: "ok",
        message: `${target === "candles" ? "Candle cache" : "Symbol cache"} cleared.`,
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

  return (
    <Dialog open={open} onOpenChange={(io) => !io && onClose()}>
      <DialogContent className="flex w-full max-w-[480px] flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b border-border px-5 py-3">
          <DialogTitle>Settings</DialogTitle>
        </DialogHeader>

        <div className="space-y-5 p-5">
          {/* ─── Preferences ────────────────────────────────────── */}
          <Section
            title="Preferences"
            description="Lists, columns, alerts, and layout. Stored locally in chrome.storage; export to share between machines or back up before a risky edit."
          >
            <div className="flex items-center gap-2">
              <ActionButton
                icon={<Download className="h-3 w-3" />}
                label="Export…"
                disabled={busy !== null}
                loading={busy === "export"}
                onClick={handleExport}
              />
              <ActionButton
                icon={<Upload className="h-3 w-3" />}
                label="Import…"
                disabled={busy !== null}
                loading={busy === "import"}
                onClick={handleImportClick}
              />
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={handleImportChange}
              />
            </div>
          </Section>

          {/* ─── Screener ──────────────────────────────────────────── */}
          <ScreenerSection />

          {/* ─── Cached data ────────────────────────────────────── */}
          <Section
            title="Cached data"
            description="Bars and symbol metadata live in IndexedDB. Clearing forces a full re-fetch on the next sync — useful if a partial sync left junk."
          >
            <div className="flex items-center gap-2">
              <ActionButton
                icon={<Trash2 className="h-3 w-3" />}
                label="Clear candles"
                disabled={busy !== null}
                loading={busy === "clear-candles"}
                onClick={() => void handleClear("candles")}
                tone="destructive"
              />
              <ActionButton
                icon={<Trash2 className="h-3 w-3" />}
                label="Clear symbols"
                disabled={busy !== null}
                loading={busy === "clear-symbols"}
                onClick={() => void handleClear("symbols")}
                tone="destructive"
              />
            </div>
          </Section>

          {status !== null ? (
            <div
              className={`flex items-center gap-2 rounded-sm border px-2 py-1.5 text-[11px] ${
                status.kind === "ok"
                  ? "border-success/30 bg-success/10 text-success"
                  : "border-destructive/30 bg-destructive/10 text-destructive"
              }`}
            >
              {status.kind === "err" ? (
                <AlertTriangle className="h-3 w-3 shrink-0" />
              ) : null}
              <span className="flex-1">{status.message}</span>
              {status.message.includes("Reload") ? (
                <button
                  type="button"
                  onClick={() => location.reload()}
                  className="flex items-center gap-1 rounded-sm border border-success/40 bg-success/15 px-1.5 py-0.5 text-[10px] font-medium text-success hover:bg-success/25"
                >
                  <RefreshCw className="h-2.5 w-2.5" />
                  Reload now
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        <DialogFooter className="border-t border-border bg-muted/20 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-sm bg-secondary px-3 py-1 text-xs text-secondary-foreground hover:opacity-90"
          >
            Done
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Screener-specific knobs.
 *
 * **Auto-sort** controls whether the active sort re-applies on every
 * quote tick (rows continuously reshuffle as data changes — the
 * "live-sorted" feel) or runs as a one-shot per click (default — the
 * user clicks a header, the rows sort once, the indicator clears, and
 * subsequent ticks leave the order alone). Manual is the default
 * because the live-sort behaviour made it impossible to keep track of
 * where any given symbol went between ticks.
 */
function ScreenerSection(): React.ReactElement {
  const autoSort = usePrefsStore((s) => s.settings.screenerAutoSort);
  const eodEnabled = usePrefsStore((s) => s.settings.enableEodRefresh);
  const eodHour = usePrefsStore((s) => s.settings.eodRefreshHourLocal);
  const snapshotRefreshSeconds = usePrefsStore(
    (s) => s.settings.screenerSnapshotRefreshSeconds,
  );
  const updateSettings = usePrefsStore((s) => s.updateSettings);
  return (
    <Section
      title="Screener"
      description="Auto-sort re-runs your sort on every tick — rows reshuffle as data changes. Off (default) means a header click sorts once, the captured order stays, and the sort indicator fades."
    >
      <label className="flex items-center gap-2 text-[11px] text-foreground">
        <input
          type="checkbox"
          checked={autoSort}
          onChange={(e) =>
            updateSettings({ screenerAutoSort: e.target.checked })
          }
          className="h-3.5 w-3.5 accent-primary"
        />
        Auto-sort on data updates
      </label>
      <div className="mt-3 flex flex-col gap-1.5 border-t border-border/40 pt-3">
        <label className="flex items-center gap-2 text-[11px] text-foreground">
          Snapshot refresh
          <input
            type="number"
            min={5}
            max={300}
            step={1}
            value={snapshotRefreshSeconds}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isFinite(n) && n >= 5 && n <= 300) {
                updateSettings({
                  screenerSnapshotRefreshSeconds: Math.round(n),
                });
              }
            }}
            className="h-7 w-16 rounded-sm border border-border/60 bg-background/40 px-2 text-[11px] tabular-nums focus:border-primary focus:outline-none"
          />
          seconds
        </label>
        <p className="text-[10px] leading-snug text-muted-foreground">
          How often the screener polls <code>/scan</code> to refresh
          today&apos;s OHLCV bar for formula columns. Lower = fresher
          formulas, more requests. Range 5–300 s.
        </p>
      </div>
      <div className="mt-3 flex flex-col gap-1.5 border-t border-border/40 pt-3">
        <label className="flex items-center gap-2 text-[11px] text-foreground">
          <input
            type="checkbox"
            checked={eodEnabled}
            onChange={(e) =>
              updateSettings({ enableEodRefresh: e.target.checked })
            }
            className="h-3.5 w-3.5 accent-primary"
          />
          Auto-refresh candles after market close
        </label>
        <p className="text-[10px] leading-snug text-muted-foreground">
          The service worker checks once an hour and pulls fresh history
          for every cached symbol once the local time crosses the
          configured hour. Runs at most once per ~12 h.
        </p>
        <label className="flex items-center gap-2 text-[11px] text-foreground">
          Refresh after (24 h, local time)
          <input
            type="number"
            min={0}
            max={23}
            step={1}
            value={eodHour}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isFinite(n) && n >= 0 && n <= 23) {
                updateSettings({ eodRefreshHourLocal: Math.round(n) });
              }
            }}
            disabled={!eodEnabled}
            className="h-7 w-16 rounded-sm border border-border/60 bg-background/40 px-2 text-[11px] tabular-nums focus:border-primary focus:outline-none disabled:opacity-50"
          />
        </label>
      </div>
    </Section>
  );
}

// ─── Sub-components ────────────────────────────────────────────────────

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <h4 className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
          {title}
        </h4>
        <div className="h-px flex-1 bg-border/50" />
      </div>
      <p className="text-[11px] leading-snug text-muted-foreground">
        {description}
      </p>
      {children}
    </div>
  );
}

function ActionButton({
  icon,
  label,
  disabled,
  loading,
  onClick,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  disabled: boolean;
  loading: boolean;
  onClick: () => void;
  tone?: "destructive";
}): React.ReactElement {
  const base =
    "flex h-7 items-center gap-1.5 rounded-sm border px-2 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50";
  const variant =
    tone === "destructive"
      ? "border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/15"
      : "border-border/60 bg-background/40 text-foreground hover:bg-background/80";
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`${base} ${variant}`}
    >
      {loading ? <RefreshCw className="h-3 w-3 animate-spin" /> : icon}
      {label}
    </button>
  );
}
