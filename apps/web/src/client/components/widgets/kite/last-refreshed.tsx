/**
 * LastRefreshed — Footer status bar for Kite widgets.
 * Shows row count, refreshed time counter, next poll countdown, and manual refresh button.
 * Zero non-null assertions (!).
 */

import React, { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";

interface Props {
  lastFetchedAt: number | null;
  refreshing: boolean;
  countSlot?: React.ReactNode;
  onRefresh?: () => void;
  pollSeconds?: number;
}

export function LastRefreshed({
  lastFetchedAt,
  refreshing,
  countSlot,
  onRefresh,
  pollSeconds = 0,
}: Props): React.ReactElement {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  let pill: React.ReactNode;
  if (refreshing) {
    pill = <span className="font-mono text-[10px]">refreshing…</span>;
  } else if (lastFetchedAt === null) {
    pill = <span className="font-mono text-[10px]">—</span>;
  } else {
    const elapsedSec = Math.max(0, Math.floor((now - lastFetchedAt) / 1000));
    const intervalMs = pollSeconds * 1000;
    const remainingSec =
      pollSeconds > 0
        ? Math.max(0, Math.ceil((intervalMs - (now - lastFetchedAt)) / 1000))
        : null;

    pill = (
      <span className="font-mono text-[10px]">
        refreshed {elapsedSec}s ago
        {remainingSec !== null ? ` · next in ${remainingSec}s` : ""}
      </span>
    );
  }

  return (
    <div className="flex shrink-0 items-center gap-2 border-t border-border bg-card/40 px-2.5 py-1 text-[11px] text-muted-foreground select-none">
      {countSlot !== undefined && (
        <>
          <span className="font-medium text-foreground">{countSlot}</span>
          <span aria-hidden className="opacity-40">•</span>
        </>
      )}
      {pill}
      {onRefresh !== undefined && (
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          title="Refresh now"
          aria-label="Refresh now"
          className="ml-auto rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
        >
          <RefreshCw className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`} />
        </button>
      )}
    </div>
  );
}
