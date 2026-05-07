import type React from "react";
import { useEffect, useState } from "react";

interface Props {
  /** Epoch ms of the last successful fetch, or `null` if never. */
  lastFetchedAt: number | null;
  refreshing: boolean;
  /** Optional extra text shown to the right (e.g. row counts). */
  rightSlot?: React.ReactNode;
}

/**
 * Footer status line, mirroring the screener's freshness indicator. Ticks
 * the displayed "Ns ago" once per second; absolute timestamp on hover.
 *
 * Kite widgets don't run on a fixed poll, so we show only "refreshed Ns
 * ago" — there's no scheduled "next in" to display.
 */
export function LastRefreshed({
  lastFetchedAt,
  refreshing,
  rightSlot,
}: Props): React.ReactElement {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  let main: React.ReactNode;
  if (refreshing) {
    main = <span className="font-tabular tabular-nums">refreshing…</span>;
  } else if (lastFetchedAt === null) {
    main = <span className="font-tabular tabular-nums">—</span>;
  } else {
    const elapsedSec = Math.max(0, Math.floor((now - lastFetchedAt) / 1000));
    main = (
      <span
        className="font-tabular tabular-nums"
        title={`Last refreshed at ${new Date(lastFetchedAt).toLocaleTimeString()}`}
      >
        refreshed {elapsedSec}s ago
      </span>
    );
  }

  return (
    <div className="flex items-center justify-between border-t border-border bg-card px-2 py-0.5 text-[10px] text-muted-foreground">
      {main}
      {rightSlot !== undefined ? <span>{rightSlot}</span> : null}
    </div>
  );
}
