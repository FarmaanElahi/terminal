import type React from "react";
import { useEffect, useState } from "react";

export interface SnapshotFreshnessProps {
  lastSnapshotAt: number | null;
  intervalMs: number;
  refreshing: boolean;
}

/**
 * Renders the relative freshness of the latest market scanner snapshot
 * and a countdown to the next scheduled refresh.
 */
export function SnapshotFreshness({
  lastSnapshotAt,
  intervalMs,
  refreshing,
}: SnapshotFreshnessProps): React.ReactElement {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  if (refreshing) {
    return <span className="font-tabular tabular-nums">refreshing…</span>;
  }
  if (lastSnapshotAt === null) {
    return <span className="font-tabular tabular-nums">—</span>;
  }

  const elapsedMs = Math.max(0, now - lastSnapshotAt);
  const remainingMs = Math.max(0, intervalMs - elapsedMs);
  const elapsedSec = Math.floor(elapsedMs / 1000);
  const remainingSec = Math.ceil(remainingMs / 1000);

  return (
    <span
      className="font-tabular tabular-nums"
      title={`Last refreshed at ${new Date(lastSnapshotAt).toLocaleTimeString()} — next at ${new Date(lastSnapshotAt + intervalMs).toLocaleTimeString()}`}
    >
      refreshed {elapsedSec}s ago · next in {remainingSec}s
    </span>
  );
}
