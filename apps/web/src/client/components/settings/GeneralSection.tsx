/**
 * GeneralSection — General app settings inside the Common Settings Dialog.
 * Theme, workspace layout reset, and screener preferences.
 * Zero non-null assertions (!).
 */

import React from "react";
import { Bug, Moon, RotateCcw, Sun, SlidersHorizontal } from "lucide-react";
import { useLayoutStore } from "../../stores/layout-store.js";
import { usePrefsStore } from "../../stores/prefs-store.js";
import { useSettingsDialogStore } from "../../stores/settings-dialog-store.js";
import type { LayoutNode } from "../../types/layout.js";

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

        {/* Upstox Feed Diagnostics & Telemetry */}
        <div className="rounded-md border border-border bg-card/60 p-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h4 className="text-xs font-semibold text-foreground mb-1 flex items-center gap-1.5">
                <Bug className="h-3.5 w-3.5 text-primary" />
                Upstox Feed Diagnostics & Telemetry
              </h4>
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                Stream connection events, JWT expiry status, REST auth failures, and WebSocket close codes (e.g. 1006 abnormal termination, 1008 policy violation) for this session to pinpoint why the feed disconnects or fails to connect.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(settings.feedDebugEventsEnabled)}
              onClick={() =>
                updateSettings({
                  feedDebugEventsEnabled: !settings.feedDebugEventsEnabled,
                })
              }
              className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                settings.feedDebugEventsEnabled ? "bg-primary" : "bg-muted"
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-background shadow-lg ring-0 transition duration-200 ease-in-out ${
                  settings.feedDebugEventsEnabled ? "translate-x-4" : "translate-x-0"
                }`}
              />
            </button>
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-border/40 pt-2">
            <span className="text-[11px] text-muted-foreground">
              {settings.feedDebugEventsEnabled
                ? "Telemetry enabled: debug frames are streaming to this connection."
                : "Telemetry disabled: server suppresses debug frames for this connection."}
            </span>
            <button
              type="button"
              onClick={() => {
                const store = useLayoutStore.getState();
                const layout = store.getActiveLayout();
                if (layout !== null) {
                  const paneId = findFirstPaneId(layout.root);
                  if (paneId !== null) {
                    store.addTab(paneId, "feed-debug");
                  }
                }
                useSettingsDialogStore.getState().hide();
              }}
              className="flex items-center gap-1.5 rounded-sm border border-border bg-input px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted transition-colors shrink-0 cursor-pointer"
            >
              <Bug className="h-3.5 w-3.5 text-primary" />
              Open Diagnostics Widget
            </button>
          </div>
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

function findFirstPaneId(node: LayoutNode): string | null {
  if (node.type === "pane") return node.id;
  for (const child of node.children) {
    const id = findFirstPaneId(child);
    if (id !== null) return id;
  }
  return null;
}
