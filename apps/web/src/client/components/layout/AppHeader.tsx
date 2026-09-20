import React from "react";
import { Settings } from "lucide-react";
import { useFeedStatus } from "../../lib/use-feed-status.js";
import { useSettingsDialogStore } from "../../stores/settings-dialog-store.js";
import { LayoutTabsList } from "../dashboard/layout-tabs-bar.js";
import { SettingsDialog } from "../settings/SettingsDialog.js";

export function AppHeader(): React.ReactElement {
  const { dotColorClass, tooltip } = useFeedStatus();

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

        {/* Right Section: Settings only */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => useSettingsDialogStore.getState().show()}
            className="h-6 w-6 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors cursor-pointer"
            title="Settings (Data, Accounts, Preferences)"
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      <SettingsDialog />
    </>
  );
}
