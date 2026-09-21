/**
 * UpstoxSection — Upstox token configuration in the Settings dialog.
 * Zero non-null assertions (!).
 */

import React, { useCallback, useEffect, useState } from "react";
import { Eye, EyeOff, Wifi, WifiOff, Loader2, AlertTriangle } from "lucide-react";
import { usePrefsStore } from "../../stores/prefs-store.js";
import { UpstoxLocalFeed, type UpstoxLocalStatus } from "../../feeds/upstox/upstox-local-feed.js";

function StatusBadge({ status }: { status: UpstoxLocalStatus }): React.ReactElement {
  switch (status) {
    case "connected":
      return (
        <span className="flex items-center gap-1 text-xs text-green-500 font-medium">
          <Wifi className="h-3 w-3" /> Connected
        </span>
      );
    case "connecting":
      return (
        <span className="flex items-center gap-1 text-xs text-yellow-500 font-medium">
          <Loader2 className="h-3 w-3 animate-spin" /> Connecting…
        </span>
      );
    case "disconnected":
    case "error":
      return (
        <span className="flex items-center gap-1 text-xs text-red-500 font-medium">
          <WifiOff className="h-3 w-3" /> Disconnected
        </span>
      );
    case "no_token":
      return (
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          <AlertTriangle className="h-3 w-3" /> No token
        </span>
      );
  }
}

export function UpstoxSection(): React.ReactElement {
  const settings = usePrefsStore((s) => s.settings);
  const updateSettings = usePrefsStore((s) => s.updateSettings);

  const [draft, setDraft] = useState(settings.upstoxAccessToken ?? "");
  const [revealed, setRevealed] = useState(false);
  const [feedStatus, setFeedStatus] = useState<UpstoxLocalStatus>(
    UpstoxLocalFeed.getInstance().getStatus(),
  );

  // Keep status badge live
  useEffect(() => {
    return UpstoxLocalFeed.getInstance().onStatusChange(setFeedStatus);
  }, []);

  const handleSave = useCallback(() => {
    updateSettings({ upstoxAccessToken: draft.trim() });
  }, [draft, updateSettings]);

  const handleClear = useCallback(() => {
    setDraft("");
    updateSettings({ upstoxAccessToken: "" });
  }, [updateSettings]);

  const isSaved = draft.trim() === (settings.upstoxAccessToken ?? "");

  return (
    <div className="flex flex-col gap-4">
      {/* Header */}
      <div className="border-b border-border pb-3">
        <h3 className="text-sm font-semibold text-foreground">Upstox Feed</h3>
        <p className="text-xs text-muted-foreground">
          Direct browser→Upstox WebSocket for realtime LTP and CHG%. No server roundtrip.
        </p>
      </div>

      <div className="flex flex-col gap-3">
        {/* Token input */}
        <div className="rounded-md border border-border bg-card/60 p-3 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold text-foreground">Access Token</h4>
            <StatusBadge status={feedStatus} />
          </div>

          <div className="relative">
            <input
              type={revealed ? "text" : "password"}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") handleSave(); }}
              placeholder="Paste Upstox access token…"
              className="w-full rounded-md border border-border bg-background px-3 py-2 pr-10 text-xs font-mono text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            />
            <button
              type="button"
              onClick={() => setRevealed((v) => !v)}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              title={revealed ? "Hide token" : "Show token"}
            >
              {revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
          </div>

          <p className="text-xs text-muted-foreground">
            Token is long-lived (~1 year). Paste from{" "}
            <a
              href="https://account.upstox.com/developer/apps"
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary underline"
            >
              Upstox developer console
            </a>
            . Stored locally in your browser.
          </p>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaved || draft.trim() === ""}
              className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-40 hover:bg-primary/90 transition-colors"
            >
              Save & Connect
            </button>
            {(settings.upstoxAccessToken ?? "") !== "" && (
              <button
                type="button"
                onClick={handleClear}
                className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:border-foreground/40 transition-colors"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
