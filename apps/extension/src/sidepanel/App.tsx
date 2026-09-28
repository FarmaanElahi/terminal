import {
  ExternalLink,
  Layers,
  RefreshCw,
  Settings as SettingsIcon,
} from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";

import { SettingsDialog } from "../components/SettingsDialog.js";
import {
  exportPreferencesAsFile,
} from "../lib/backup-restore.js";
import {
  DEFAULT_SETTINGS,
  getActiveUrl,
  loadExtensionSettings,
  saveExtensionSettings,
  type Environment,
  type ExtensionSettings,
} from "../lib/settings.js";

export function App(): React.ReactElement {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [iframeKey, setIframeKey] = useState(0);
  const [isReady, setIsReady] = useState(false);
  const lastTvBroadcastRef = useRef<{ symbol: string; time: number }>({ symbol: "", time: 0 });
  const lastKiteBroadcastRef = useRef<{ key: string; time: number }>({ key: "", time: 0 });

  // Load persisted settings on mount
  useEffect(() => {
    void loadExtensionSettings().then((s) => {
      setSettings(s);
      setIsReady(true);
    });
  }, []);

  const activeUrl = useMemo(() => getActiveUrl(settings), [settings]);

  // Derive host display string for header
  const hostDisplay = useMemo(() => {
    try {
      const u = new URL(activeUrl);
      return u.host;
    } catch {
      return activeUrl;
    }
  }, [activeUrl]);

  // Environment badge colors
  const envBadgeColor = {
    prod: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
    staging: "bg-purple-500/15 text-purple-400 border-purple-500/30",
    local: "bg-blue-500/15 text-blue-400 border-blue-500/30",
    custom: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  }[settings.activeEnv];

  // ─── Bridge: Iframe <-> TradingView Tabs ──────────────────────────
  useEffect(() => {
    // 1. Inbound messages from the webapp iframe
    const handleWindowMessage = (event: MessageEvent): void => {
      if (!event.data || typeof event.data !== "object") return;
      const data = event.data as {
        type?: string;
        source?: string;
        payload?: any;
      };

      // Outgoing symbol selection: webapp -> extension -> TradingView & Kite
      if (
        data.type === "symbolChanged" ||
        data.type === "changeSymbol" ||
        data.type === "tv-change-symbol"
      ) {
        const payload = data.payload as
          | { symbol?: string; external_kite_symbol?: string }
          | string
          | undefined;
        const symbol =
          (payload && typeof payload === "object" ? payload.symbol : undefined) ??
          (typeof payload === "string" ? payload : undefined) ??
          (data as any).symbol;

        const external_kite_symbol =
          (payload && typeof payload === "object" ? payload.external_kite_symbol : undefined) ??
          (data as any).external_kite_symbol;

        if (symbol && typeof symbol === "string") {
          const now = Date.now();
          if (settings.syncTradingView) {
            if (lastTvBroadcastRef.current.symbol !== symbol || now - lastTvBroadcastRef.current.time > 300) {
              lastTvBroadcastRef.current = { symbol, time: now };
              console.log("[extension] symbol changed in iframe -> broadcasting tv-change-symbol:", symbol);
              void chrome.runtime.sendMessage({
                type: "tv-change-symbol",
                symbol,
              });
            }
          }

          if (settings.syncKite) {
            if (external_kite_symbol && typeof external_kite_symbol === "string") {
              const kiteKey = `${symbol}|${external_kite_symbol}`;
              if (lastKiteBroadcastRef.current.key !== kiteKey || now - lastKiteBroadcastRef.current.time > 300) {
                lastKiteBroadcastRef.current = { key: kiteKey, time: now };
                console.log(
                  "[extension] symbol changed in iframe -> broadcasting kite-change-symbol:",
                  external_kite_symbol,
                );
                void chrome.runtime.sendMessage({
                  type: "kite-change-symbol",
                  symbol,
                  external_kite_symbol,
                });
              }
            } else {
              console.warn(
                `[extension] Kite sync is enabled, but external_kite_symbol was not provided for symbol "${symbol}"`,
              );
            }
          }
        }
      }

      // Export response: webapp responded with current Preferences snapshot
      if (data.type === "preferencesResponse" && data.payload?.prefs) {
        exportPreferencesAsFile(data.payload.prefs);
      }
    };

    window.addEventListener("message", handleWindowMessage);

    return () => {
      window.removeEventListener("message", handleWindowMessage);
    };
  }, [settings.syncTradingView, settings.syncKite]);

  const handleReload = (): void => {
    setIframeKey((k) => k + 1);
  };

  const handleOpenTab = (): void => {
    if (typeof chrome !== "undefined" && chrome.runtime?.getURL && chrome.tabs?.create) {
      chrome.tabs.create({ url: chrome.runtime.getURL("src/tab/index.html") });
    } else {
      window.open(activeUrl, "_blank");
    }
  };

  const handleEnvChange = (env: Environment): void => {
    const updated = { ...settings, activeEnv: env };
    setSettings(updated);
    void saveExtensionSettings({ activeEnv: env });
  };

  const handleRestoreBackup = (prefs: any): void => {
    if (iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.postMessage(
        {
          type: "restorePreferences",
          payload: prefs,
        },
        "*",
      );
    }
  };

  const handleRequestExport = (): void => {
    if (iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.postMessage(
        {
          type: "requestPreferences",
        },
        "*",
      );
    }
  };

  if (!isReady) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-background text-xs text-muted-foreground">
        Loading Terminal…
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground select-none">
      {/* ─── Header Toolbar ────────────────────────────────────── */}
      <header className="flex h-8 shrink-0 items-center justify-between border-b border-border/70 bg-card/70 px-2 text-xs">
        {/* Left: Brand & Env Switcher */}
        <div className="flex items-center gap-2">
          <span className="font-semibold text-[11px] tracking-wider text-foreground">
            TERMINAL
          </span>

          <div className="flex items-center gap-1">
            <select
              value={settings.activeEnv}
              onChange={(e) => handleEnvChange(e.target.value as Environment)}
              className={`h-5 rounded-xs border px-1.5 text-[10px] font-medium transition-colors cursor-pointer capitalize focus:outline-none ${envBadgeColor}`}
              title={`Target: ${activeUrl}`}
            >
              <option value="prod" className="bg-background text-foreground">Production</option>
              <option value="staging" className="bg-background text-foreground">Staging</option>
              <option value="local" className="bg-background text-foreground">Local Dev</option>
              <option value="custom" className="bg-background text-foreground">Custom</option>
            </select>

            <span
              className="max-w-[130px] truncate text-[10px] text-muted-foreground/80 font-mono"
              title={activeUrl}
            >
              {hostDisplay}
            </span>
          </div>
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-1 text-muted-foreground">
          <button
            type="button"
            onClick={handleReload}
            title="Reload Workspace"
            className="flex h-6 w-6 items-center justify-center rounded-sm hover:bg-muted/60 hover:text-foreground transition-colors cursor-pointer"
          >
            <RefreshCw className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={handleOpenTab}
            title="Open in Browser Tab"
            className="flex h-6 w-6 items-center justify-center rounded-sm hover:bg-muted/60 hover:text-foreground transition-colors cursor-pointer"
          >
            <ExternalLink className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title="Settings (Backup & Environments)"
            className="flex h-6 w-6 items-center justify-center rounded-sm hover:bg-muted/60 hover:text-foreground transition-colors cursor-pointer"
          >
            <SettingsIcon className="h-3 w-3" />
          </button>
        </div>
      </header>

      {/* ─── Main Iframe ───────────────────────────────────────── */}
      <main className="flex-1 relative overflow-hidden bg-background">
        <iframe
          ref={iframeRef}
          key={iframeKey}
          src={activeUrl}
          className="h-full w-full border-0"
          allow="clipboard-read; clipboard-write; microphone; camera; publickey-credentials-get; publickey-credentials-create"
          title="Terminal Workspace"
        />
      </main>

      {/* ─── Standard Settings Modal ───────────────────────────── */}
      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onSettingsChanged={(newSettings) => setSettings(newSettings)}
        onRestoreBackup={handleRestoreBackup}
        onRequestExport={handleRequestExport}
      />
    </div>
  );
}
