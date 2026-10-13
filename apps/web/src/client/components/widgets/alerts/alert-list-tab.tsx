import { BellRing, Pause, Pencil, Play, Trash2 } from "lucide-react";
import type React from "react";
import { useMemo, useState } from "react";
import type { Alert, AlertStatus } from "../../../../server/alerts/types";
import { alertTransport } from "../../../lib/alert-transport";
import { useAlertsStore } from "../../../stores/alerts-store";
import { useToastStore } from "../../../stores/toast-store";
import { EmptyState } from "../../ui/empty-state";

type Filter = "all" | AlertStatus;
const FILTERS: Filter[] = ["all", "active", "paused", "triggered"];

const STATUS_STYLE: Record<AlertStatus, string> = {
  active: "bg-emerald-500/15 text-emerald-400",
  paused: "bg-muted text-muted-foreground",
  triggered: "bg-amber-500/15 text-amber-400",
  expired: "bg-destructive/15 text-destructive",
};

function fmtTime(iso?: string): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function run(p: Promise<unknown>): void {
  p.catch((err: unknown) =>
    useToastStore.getState().show(err instanceof Error ? err.message : String(err), "destructive"),
  );
}

export function AlertListTab({ onEdit }: { onEdit: (a: Alert) => void }): React.ReactElement {
  const alerts = useAlertsStore((s) => s.alerts);
  const [filter, setFilter] = useState<Filter>("all");
  const rows = useMemo(
    () => alerts.filter((a) => filter === "all" || a.status === filter),
    [alerts, filter],
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex gap-1 border-b border-border px-2 py-1.5">
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`cursor-pointer rounded px-2 py-0.5 text-[11px] capitalize ${
              filter === f ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      {rows.length === 0 ? (
        <EmptyState
          title="No alerts"
          body="Create an alert to get notified when a formula turns true."
          icon={<BellRing className="h-5 w-5" />}
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-card text-[10px] uppercase tracking-wide text-muted-foreground">
              <tr className="text-left">
                <th className="px-2 py-1.5 font-medium">Status</th>
                <th className="px-2 py-1.5 font-medium">Name</th>
                <th className="px-2 py-1.5 font-medium">Target</th>
                <th className="px-2 py-1.5 font-medium">Formula</th>
                <th className="px-2 py-1.5 font-medium">TF</th>
                <th className="px-2 py-1.5 font-medium">Last fired</th>
                <th className="px-2 py-1.5" />
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id} className="border-t border-border/50 hover:bg-muted/20">
                  <td className="px-2 py-1.5">
                    <span
                      title={a.errorReason}
                      className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${STATUS_STYLE[a.status]}`}
                    >
                      {a.errorReason ? "error" : a.status}
                    </span>
                  </td>
                  <td className="max-w-[160px] truncate px-2 py-1.5 text-foreground" title={a.name}>
                    {a.name}
                  </td>
                  <td className="px-2 py-1.5 font-mono text-muted-foreground">
                    {a.target === "symbol" ? a.symbol : `list:${a.listId}`}
                  </td>
                  <td className="max-w-[220px] truncate px-2 py-1.5 font-mono text-muted-foreground" title={a.formula}>
                    {a.formula}
                  </td>
                  <td className="px-2 py-1.5 text-muted-foreground">{a.timeframe}</td>
                  <td className="px-2 py-1.5 text-muted-foreground">
                    {fmtTime(a.lastTriggeredAt)}
                    {a.triggerCount > 0 ? ` (${a.triggerCount}×)` : ""}
                  </td>
                  <td className="px-2 py-1.5">
                    <div className="flex justify-end gap-0.5">
                      <IconBtn
                        label={a.status === "active" ? "Pause" : "Resume"}
                        onClick={() =>
                          run(alertTransport.toggleAlert(a.id, a.status === "active" ? "paused" : "active"))
                        }
                      >
                        {a.status === "active" ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      </IconBtn>
                      <IconBtn label="Test fire" onClick={() => run(alertTransport.testFire(a.id))}>
                        <BellRing className="h-3.5 w-3.5" />
                      </IconBtn>
                      <IconBtn label="Edit" onClick={() => onEdit(a)}>
                        <Pencil className="h-3.5 w-3.5" />
                      </IconBtn>
                      <IconBtn label="Delete" onClick={() => run(alertTransport.deleteAlert(a.id))}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </IconBtn>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function IconBtn({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className="cursor-pointer rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
    >
      {children}
    </button>
  );
}
