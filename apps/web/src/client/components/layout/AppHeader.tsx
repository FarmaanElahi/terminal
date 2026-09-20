import React, { useState } from "react";
import { Database, Moon, RotateCcw, Settings, Sun } from "lucide-react";
import { useLayoutStore } from "../../stores/layout-store.js";
import { useFeedStatus } from "../../lib/use-feed-status.js";
import { useSettingsDialogStore } from "../../stores/settings-dialog-store.js";
import { LayoutTabsList } from "../dashboard/layout-tabs-bar.js";
import { SyncDialog } from "../widgets/screener/sync-dialog.js";
import { SettingsDialog } from "../settings/SettingsDialog.js";

export function AppHeader(): React.ReactElement {
  const [syncOpen, setSyncOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const { dotColorClass, tooltip } = useFeedStatus();
  const theme = useLayoutStore((s) => s.theme);
  const setTheme = useLayoutStore((s) => s.setTheme);
  const resetLayout = useLayoutStore((s) => s.resetToDefaultLayout);

  const toggleTheme = () => {
    setTheme(theme === "dark" ? "light" : "dark");
  };

  return (
    <>
      <header className="h-8 shrink-0 flex items-center justify-between px-3 border-b border-border bg-card select-none text-xs gap-3">
        {/* Left Section: Brand & Workspace Tabs */}
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="flex items-center gap-1.5 font-semibold tracking-tight text-foreground shrink-0">
            <span className={`h-1.5 w-1.5 rounded-full ${dotColorClass}`} title={tooltip} />
            <span className="font-sans text-xs">Terminal</span>
          </div>

          <div className="h-3.5 w-px bg-border/60 shrink-0" />

          {/* Multi-layout switcher */}
          <div className="min-w-0 flex-1 overflow-x-auto">
            <LayoutTabsList />
          </div>
        </div>

        {/* Right Section: Sync Market Data, Reset Layout & Theme Toggle */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setSyncOpen(true)}
            className="relative h-6 w-6 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
            title="Sync market data — download daily candles for all selected markets"
          >
            <Database className="h-3.5 w-3.5" />
            {isSyncing ? (
              <span
                aria-hidden
                className="absolute right-0.5 top-0.5 h-1.5 w-1.5 animate-pulse rounded-full bg-primary ring-1 ring-background"
              />
            ) : null}
          </button>

          <button
            type="button"
            onClick={() => {
              if (window.confirm("Reset workspace to default layout?")) {
                resetLayout();
              }
            }}
            className="h-6 w-6 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
            title="Reset Workspace Layout"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => useSettingsDialogStore.getState().show("trading")}
            className="h-6 w-6 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
            title="Settings & Kite Accounts"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            className="h-6 w-6 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
            title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
          >
            {theme === "dark" ? (
              <Sun className="h-3.5 w-3.5" />
            ) : (
              <Moon className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </header>

      <SyncDialog
        open={syncOpen}
        onClose={() => setSyncOpen(false)}
        onSyncStateChange={setIsSyncing}
      />

      <SettingsDialog />
    </>
  );
}
