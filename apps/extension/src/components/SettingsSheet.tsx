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
  Check,
  Download,
  Eye,
  EyeOff,
  RefreshCw,
  Send,
  Trash2,
  Upload,
} from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";

import { SYNC_PRESETS } from "../lib/bars-sync.js";
import { useEodStatus, type EodStatus } from "../lib/eod-status-store.js";
import { clearStore, STORE_CANDLES, STORE_SYMBOLS } from "../lib/storage/idb.js";
import {
  exportPreferencesAsFile,
  importPreferencesFromFile,
} from "../lib/storage/prefs.js";
import { sendTestAlertMessage } from "../lib/telegram.js";
import { usePrefsStore } from "../stores/prefs-store.js";
import {
  useTelegramConfigStore,
} from "../stores/telegram-config-store.js";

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

          {/* ─── Telegram ──────────────────────────────────────────── */}
          <TelegramSection />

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

const DEFAULT_EOD_MARKET_IDS = SYNC_PRESETS.map((p) => p.id);

function ScreenerSection(): React.ReactElement {
  const eodEnabled = usePrefsStore((s) => s.settings.enableEodRefresh);
  const tvEarningsOverlay = usePrefsStore(
    (s) => s.settings.tvEarningsOverlay ?? true,
  );
  const eodHour = usePrefsStore((s) => s.settings.eodRefreshHourLocal);
  const eodMarketsSetting = usePrefsStore(
    (s) => s.settings.eodRefreshMarkets,
  );
  const eodMarkets = eodMarketsSetting ?? DEFAULT_EOD_MARKET_IDS;
  const snapshotRefreshSeconds = usePrefsStore(
    (s) => s.settings.screenerSnapshotRefreshSeconds,
  );
  const updateSettings = usePrefsStore((s) => s.updateSettings);

  const toggleMarket = (id: string): void => {
    const set = new Set(eodMarkets);
    if (set.has(id)) set.delete(id);
    else set.add(id);
    // Preserve preset order so the persisted array stays canonical
    // rather than being insertion-ordered after a few toggles.
    const next = SYNC_PRESETS.filter((p) => set.has(p.id)).map((p) => p.id);
    updateSettings({ eodRefreshMarkets: next });
  };
  return (
    <Section
      title="Screener"
      description="Live filter and live sort are now per-widget — toggle them from the status bar at the bottom of each screener."
    >
      <div className="flex flex-col gap-1.5">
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
            checked={tvEarningsOverlay}
            onChange={(e) =>
              updateSettings({ tvEarningsOverlay: e.target.checked })
            }
            className="h-3.5 w-3.5 accent-primary"
          />
          Show earnings date on TradingView charts
        </label>
        <p className="text-[10px] leading-snug text-muted-foreground">
          Writes the current symbol&apos;s NSE-filed results date in the
          top-right of the chart on tradingview.com. Only dates companies
          have actually filed with the exchange — nothing appears for a
          symbol with no upcoming filing.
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
        <div className="flex flex-col gap-1 rounded-sm border border-border/40 bg-background/30 p-2">
          <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
            Markets to auto-refresh
          </div>
          {SYNC_PRESETS.map((preset) => (
            <label
              key={preset.id}
              className="flex cursor-pointer items-center gap-2 text-[11px] text-foreground"
            >
              <input
                type="checkbox"
                checked={eodMarkets.includes(preset.id)}
                onChange={() => toggleMarket(preset.id)}
                disabled={!eodEnabled}
                className="h-3.5 w-3.5 accent-primary"
              />
              {preset.label}
            </label>
          ))}
          <p className="text-[10px] leading-snug text-muted-foreground">
            Separate from the manual <em>Sync market data</em> dialog —
            this is what the hourly background job covers.
          </p>
        </div>
        <EodStatusBlock />
      </div>
    </Section>
  );
}

function EodStatusBlock(): React.ReactElement {
  const status = useEodStatus();
  const [busy, setBusy] = useState(false);
  const isRunning =
    status !== undefined &&
    (status.state === "discovering" || status.state === "fetching");

  const handleRunNow = async (): Promise<void> => {
    setBusy(true);
    try {
      await chrome.runtime.sendMessage({ type: "eod-trigger" });
    } catch (err) {
      console.warn("[terminal:settings] eod-trigger failed:", err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-1 flex items-center justify-between gap-2 rounded-sm border border-border/40 bg-background/30 px-2 py-1.5">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
          Auto-refresh status
        </div>
        <div className="truncate text-[11px] text-foreground">
          {summarizeEodStatus(status)}
        </div>
        {status?.state === "idle" && status.lastError !== undefined ? (
          <div className="truncate text-[10px] text-destructive">
            {status.lastError}
          </div>
        ) : null}
      </div>
      <button
        type="button"
        onClick={() => void handleRunNow()}
        disabled={busy || isRunning}
        className="shrink-0 rounded-sm bg-secondary px-2 py-1 text-[10px] font-medium text-secondary-foreground hover:opacity-90 disabled:opacity-40"
      >
        {isRunning ? "Running…" : "Run now"}
      </button>
    </div>
  );
}

function summarizeEodStatus(status: EodStatus | undefined): string {
  if (status === undefined) return "Loading…";
  if (status.state === "discovering") return "Discovering symbols…";
  if (status.state === "fetching") {
    return `Refreshing ${status.done}/${status.total}`;
  }
  if (status.lastRunAt === undefined) return "Never run yet";
  const ago = relativeAgo(status.lastRunAt);
  const ok = status.lastOk ?? 0;
  const failed = status.lastFailed ?? 0;
  const skipped = status.lastSkipped ?? 0;
  return `Last run: ${ago} · ${ok} ok / ${failed} failed${skipped > 0 ? ` / ${skipped} skipped` : ""}`;
}

function relativeAgo(ts: number): string {
  const deltaSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (deltaSec < 60) return `${deltaSec}s ago`;
  const min = Math.round(deltaSec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.round(min / 60);
  if (hr < 48) return `${hr}h ago`;
  return `${Math.round(hr / 24)}d ago`;
}

function TelegramSection(): React.ReactElement {
  const config = useTelegramConfigStore((s) => s.config);
  const setConfig = useTelegramConfigStore((s) => s.setConfig);

  // Draft state for the inputs — only committed when the user clicks
  // Save. Keeps the persisted store decoupled from keystrokes (the
  // store is what the alert-runner reads on every fire).
  const [tokenDraft, setTokenDraft] = useState(config?.botToken ?? "");
  const [chatDraft, setChatDraft] = useState(config?.chatId ?? "");
  const [showToken, setShowToken] = useState(false);
  const [busy, setBusy] = useState<"save" | "clear" | "test" | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(
    null,
  );

  // Re-seed draft inputs whenever the persisted config changes (e.g.
  // another window edited it, or initial hydration completed).
  useEffect(() => {
    setTokenDraft(config?.botToken ?? "");
    setChatDraft(config?.chatId ?? "");
  }, [config]);

  const tokenLooksValid = /^[0-9]{6,}:[A-Za-z0-9_-]{30,}$/.test(
    tokenDraft.trim(),
  );
  const chatLooksValid = chatDraft.trim().length > 0;
  const canSave = tokenLooksValid && chatLooksValid;
  const canTest = canSave;
  const persistedConfigured = config !== null;

  const handleSave = async (): Promise<void> => {
    if (!canSave) return;
    setBusy("save");
    setStatus(null);
    try {
      await setConfig({
        botToken: tokenDraft.trim(),
        chatId: chatDraft.trim(),
      });
      setStatus({ ok: true, message: "Saved." });
    } catch (err) {
      setStatus({
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(null);
    }
  };

  const handleClear = async (): Promise<void> => {
    setBusy("clear");
    setStatus(null);
    try {
      await setConfig(null);
      setTokenDraft("");
      setChatDraft("");
      setStatus({ ok: true, message: "Telegram disabled." });
    } catch (err) {
      setStatus({
        ok: false,
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(null);
    }
  };

  const handleTest = async (): Promise<void> => {
    if (!canTest) return;
    setBusy("test");
    setStatus(null);
    const res = await sendTestAlertMessage({
      botToken: tokenDraft.trim(),
      chatId: chatDraft.trim(),
    });
    setBusy(null);
    setStatus({
      ok: res.ok,
      message: res.ok ? "Sent — check your Telegram." : res.error,
    });
  };

  return (
    <Section
      title="Telegram"
      description="Optional. When configured, alerts also deliver to a Telegram chat via a bot you control. Bot tokens come from @BotFather; the chat id is the numeric id of the chat / group / channel you want to receive alerts in (negative for groups / channels)."
    >
      <div className="space-y-2">
        <label className="flex flex-col gap-1 text-[11px] text-foreground">
          <span className="text-muted-foreground">Bot token</span>
          <div className="flex items-center gap-1">
            <input
              type={showToken ? "text" : "password"}
              value={tokenDraft}
              onChange={(e) => setTokenDraft(e.target.value)}
              placeholder="123456789:ABCDEF..."
              className="h-7 flex-1 rounded-sm border border-border/60 bg-background/40 px-2 font-mono text-[11px] focus:border-primary focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowToken((v) => !v)}
              title={showToken ? "Hide token" : "Show token"}
              className="flex h-7 w-7 items-center justify-center rounded-sm border border-border/60 bg-background/40 text-muted-foreground hover:text-foreground"
            >
              {showToken ? (
                <EyeOff className="h-3 w-3" />
              ) : (
                <Eye className="h-3 w-3" />
              )}
            </button>
          </div>
        </label>
        <label className="flex flex-col gap-1 text-[11px] text-foreground">
          <span className="text-muted-foreground">Chat id</span>
          <input
            type="text"
            value={chatDraft}
            onChange={(e) => setChatDraft(e.target.value)}
            placeholder="e.g. -1001234567890 or 987654321"
            className="h-7 rounded-sm border border-border/60 bg-background/40 px-2 font-mono text-[11px] focus:border-primary focus:outline-none"
          />
        </label>
        <div className="flex items-center gap-2 pt-1">
          <ActionButton
            icon={<Check className="h-3 w-3" />}
            label="Save"
            disabled={!canSave || busy !== null}
            loading={busy === "save"}
            onClick={() => void handleSave()}
          />
          <ActionButton
            icon={<Send className="h-3 w-3" />}
            label="Send test alert"
            disabled={!canTest || busy !== null}
            loading={busy === "test"}
            onClick={() => void handleTest()}
          />
          {persistedConfigured ? (
            <ActionButton
              icon={<Trash2 className="h-3 w-3" />}
              label="Clear"
              disabled={busy !== null}
              loading={busy === "clear"}
              onClick={() => void handleClear()}
              tone="destructive"
            />
          ) : null}
        </div>
        {status !== null ? (
          <div
            className={`flex items-center gap-1.5 rounded-sm border px-2 py-1 text-[10px] ${
              status.ok
                ? "border-success/30 bg-success/10 text-success"
                : "border-destructive/30 bg-destructive/10 text-destructive"
            }`}
          >
            {status.ok ? null : <AlertTriangle className="h-3 w-3 shrink-0" />}
            <span className="truncate">{status.message}</span>
          </div>
        ) : null}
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
