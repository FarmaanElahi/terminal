import { History } from "lucide-react";
import type React from "react";
import { alertTransport } from "../../../lib/alert-transport";
import { useAlertLogsStore } from "../../../stores/alert-logs-store";
import { useLayoutStore } from "../../../stores/layout-store";
import { Button } from "../../ui/button";
import { EmptyState } from "../../ui/empty-state";

function fmt(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function AlertLogsTab(): React.ReactElement {
  const logs = useAlertLogsStore((s) => s.logs);
  const lastReadTs = useAlertLogsStore((s) => s.lastReadTs);
  const markAllRead = useAlertLogsStore((s) => s.markAllRead);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-end gap-1 border-b border-border px-2 py-1">
        <Button size="sm" variant="ghost" onClick={markAllRead}>
          Mark all read
        </Button>
        <Button size="sm" variant="ghost" onClick={() => void alertTransport.clearLogs().catch(() => undefined)}>
          Clear
        </Button>
      </div>
      {logs.length === 0 ? (
        <EmptyState title="No alerts fired yet" icon={<History className="h-5 w-5" />} />
      ) : (
        <ul className="min-h-0 flex-1 overflow-auto">
          {logs.map((l) => (
            <li key={l.id}>
              <button
                type="button"
                onClick={() => useLayoutStore.getState().updateGlobalContext({ symbol: l.symbol })}
                className="flex w-full cursor-pointer items-start gap-2 border-b border-border/50 px-2.5 py-2 text-left hover:bg-muted/20"
              >
                <span
                  className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${
                    l.timestamp > lastReadTs ? "bg-amber-400" : "bg-transparent"
                  }`}
                />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] font-semibold">{l.symbol}</span>
                    <span className="font-mono text-xs">{l.price.toLocaleString("en-IN", { maximumFractionDigits: 2 })}</span>
                    <span className="ml-auto text-[10px] text-muted-foreground">{fmt(l.timestamp)}</span>
                  </div>
                  <span className="truncate text-xs text-foreground/90">{l.message}</span>
                  <span className="text-[10px] text-muted-foreground">
                    {l.name} · {l.timeframe}
                  </span>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
