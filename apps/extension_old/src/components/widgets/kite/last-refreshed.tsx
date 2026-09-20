import { RefreshCw } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";

interface Props {
  /** Epoch ms of the last successful fetch, or `null` if never. */
  lastFetchedAt: number | null;
  refreshing: boolean;
  /** Optional row-count text shown to the left of the freshness pill. */
  countSlot?: React.ReactNode;
  /** When provided, render a small refresh-now button next to the pill. */
  onRefresh?: () => void;
  /** Poll interval in seconds (drives the "next in Ns" display). 0 disables. */
  pollSeconds?: number;
}

/**
 * Footer status line, mirroring the screener's `SnapshotFreshness` row:
 *
 *   ⟨countSlot⟩ · refreshed Ns ago [· next in Ms] [⟳]
 *
 * Hosts the manual-refresh button so widget toolbars stay clean.
 */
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
    pill = <span className="font-tabular tabular-nums">refreshing…</span>;
  } else if (lastFetchedAt === null) {
    pill = <span className="font-tabular tabular-nums">—</span>;
  } else {
    const elapsedSec = Math.max(0, Math.floor((now - lastFetchedAt) / 1000));
    const intervalMs = pollSeconds * 1000;
    const remainingSec =
      pollSeconds > 0
        ? Math.max(0, Math.ceil((intervalMs - (now - lastFetchedAt)) / 1000))
        : null;
    pill = (
      <span
        className="font-tabular tabular-nums"
        title={
          pollSeconds > 0
            ? `Last refreshed at ${new Date(lastFetchedAt).toLocaleTimeString()} — next at ${new Date(lastFetchedAt + intervalMs).toLocaleTimeString()}`
            : `Last refreshed at ${new Date(lastFetchedAt).toLocaleTimeString()}`
        }
      >
        refreshed {elapsedSec}s ago
        {remainingSec !== null ? ` · next in ${remainingSec}s` : ""}
      </span>
    );
  }

  return (
    <div className="flex shrink-0 items-center gap-2 border-t border-border bg-card/50 px-2 py-1 text-[10px] text-muted-foreground">
      {countSlot !== undefined ? (
        <>
          <span>{countSlot}</span>
          <span aria-hidden className="opacity-50">
            ·
          </span>
        </>
      ) : null}
      {pill}
      {onRefresh !== undefined ? (
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          title="Refresh now"
          aria-label="Refresh now"
          className="rounded p-0.5 text-muted-foreground hover:bg-muted/50 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
        >
          <RefreshCw className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`} />
        </button>
      ) : null}
    </div>
  );
}
