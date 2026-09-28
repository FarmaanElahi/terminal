/**
 * GeneralSection — General app settings inside the Common Settings Dialog.
 * Theme, workspace layout reset, and screener preferences.
 * Zero non-null assertions (!).
 */

import React from "react";
import { Moon, RotateCcw, Sun, SlidersHorizontal, Eye, EyeOff } from "lucide-react";
import { useLayoutStore } from "../../stores/layout-store.js";
import { usePrefsStore } from "../../stores/prefs-store.js";

export function GeneralSection(): React.ReactElement {
  const theme = useLayoutStore((s) => s.theme);
  const setTheme = useLayoutStore((s) => s.setTheme);
  const resetLayout = useLayoutStore((s) => s.resetToDefaultLayout);
  const settings = usePrefsStore((s) => s.settings);
  const updateSettings = usePrefsStore((s) => s.updateSettings);

  return (
    <div className="flex flex-col gap-4">
      {/* Header */}
      <div className="border-b border-border pb-3">
        <h3 className="text-sm font-semibold text-foreground">General Preferences</h3>
        <p className="text-xs text-muted-foreground">
          Appearance, layout configurations, and workspace defaults.
        </p>
      </div>

      <div className="flex flex-col gap-3">
        {/* Appearance */}
        <div className="rounded-md border border-border bg-card/60 p-3">
          <h4 className="text-xs font-semibold text-foreground mb-2 flex items-center gap-1.5">
            <SlidersHorizontal className="h-3.5 w-3.5 text-primary" />
            Appearance & Theme
          </h4>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTheme("dark")}
              className={`flex items-center gap-1.5 rounded-sm px-3 py-1.5 text-xs font-medium border transition-colors ${
                theme === "dark"
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border text-muted-foreground hover:text-foreground hover:bg-muted"
              }`}
            >
              <Moon className="h-3.5 w-3.5" />
              Dark Mode
            </button>
            <button
              type="button"
              onClick={() => setTheme("light")}
              className={`flex items-center gap-1.5 rounded-sm px-3 py-1.5 text-xs font-medium border transition-colors ${
                theme === "light"
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border text-muted-foreground hover:text-foreground hover:bg-muted"
              }`}
            >
              <Sun className="h-3.5 w-3.5" />
              Light Mode
            </button>
          </div>
        </div>

        {/* Screener Refresh Cadence */}
        <div className="rounded-md border border-border bg-card/60 p-3">
          <h4 className="text-xs font-semibold text-foreground mb-1">Screener Refresh Cadence</h4>
          <p className="text-[11px] text-muted-foreground mb-2">
            Time between sorting recalculations in technical screener widgets.
          </p>
          <div className="flex items-center gap-2">
            {[3000, 5000, 10000].map((ms) => (
              <button
                key={ms}
                type="button"
                onClick={() => updateSettings({ screenerSortRefreshMs: ms })}
                className={`rounded-sm px-2.5 py-1 text-xs font-medium border transition-colors ${
                  settings.screenerSortRefreshMs === ms
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border text-muted-foreground hover:text-foreground hover:bg-muted"
                }`}
              >
                {ms / 1000}s
              </button>
            ))}
          </div>
        </div>


        {/* Journal Privacy Mode */}
        <div className="rounded-md border border-border bg-card/60 p-3 flex items-center justify-between">
          <div>
            <h4 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
              {settings.journalPrivacyMode ? (
                <EyeOff className="h-3.5 w-3.5 text-primary" />
              ) : (
                <Eye className="h-3.5 w-3.5 text-muted-foreground" />
              )}
              Journal Privacy Mode
            </h4>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Mask trade quantity, net P&L, and return percentages with <span className="font-mono font-bold text-foreground">***</span> (similar to Kite privacy mode). Only applies to trades, not executions.
            </p>
          </div>
          <button
            type="button"
            onClick={() => updateSettings({ journalPrivacyMode: !settings.journalPrivacyMode })}
            className={`flex items-center gap-1.5 rounded-sm px-3 py-1.5 text-xs font-medium border transition-colors shrink-0 cursor-pointer ${
              settings.journalPrivacyMode
                ? "border-primary bg-primary/10 text-primary font-semibold"
                : "border-border text-muted-foreground hover:text-foreground hover:bg-muted"
            }`}
          >
            {settings.journalPrivacyMode ? (
              <>
                <EyeOff className="h-3.5 w-3.5" />
                <span>Hidden (***)</span>
              </>
            ) : (
              <>
                <Eye className="h-3.5 w-3.5" />
                <span>Visible</span>
              </>
            )}
          </button>
        </div>

        {/* Workspace Layout Reset */}
        <div className="rounded-md border border-border bg-card/60 p-3 flex items-center justify-between">
          <div>
            <h4 className="text-xs font-semibold text-foreground">Reset Workspace Layout</h4>
            <p className="text-[11px] text-muted-foreground">
              Restore the default multi-panel trading layout and window splits.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (window.confirm("Are you sure you want to reset workspace layout to defaults?")) {
                resetLayout();
              }
            }}
            className="flex items-center gap-1.5 rounded-sm border border-border bg-input px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted transition-colors shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Layout
          </button>
        </div>
      </div>
    </div>
  );
}

