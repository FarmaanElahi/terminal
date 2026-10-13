import { BellRing, Pause, Pencil, Play, Trash2 } from "lucide-react";
import type React from "react";
import { useMemo, useState } from "react";
import type { Alert, AlertStatus } from "../../../../server/alerts/types.js";
import { alertTransport } from "../../../lib/alert-transport.js";
import { cleanAlertName, useSymbolMeta } from "../../../lib/symbol-format.js";
import { useAlertsStore } from "../../../stores/alerts-store.js";
import { useLayoutStore } from "../../../stores/layout-store.js";
import { useToastStore } from "../../../stores/toast-store.js";
import { EmptyState } from "../../ui/empty-state.js";
import { SymbolLogo } from "../symbol-logo.js";

type Filter = "all" | AlertStatus;
const FILTERS: Filter[] = ["all", "active", "paused", "triggered"];

const STATUS_STYLE: Record<AlertStatus, string> = {
  active: "bg-success/15 text-success",
  paused: "bg-muted text-muted-foreground",
  triggered: "bg-warning/15 text-warning",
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

function AlertListRow({
  alert,
  onEdit,
}: {
  alert: Alert;
  onEdit: (a: Alert) => void;
}): React.ReactElement {
  const { bare, companyName, canonicalSymbol } = useSymbolMeta(alert.symbol);

  const handleRowClick = (): void => {
    if (alert.target === "symbol" && alert.symbol) {
      useLayoutStore.getState().updateGlobalContext({ symbol: canonicalSymbol });
    }
  };

  return (
    <tr
      key={alert.id}
      onClick={handleRowClick}
      className="group border-t border-border/50 hover:bg-muted/30 cursor-pointer transition-colors"
      title={alert.target === "symbol" && bare ? `Focus ${bare} in Chart` : undefined}
    >
      <td className="px-2 py-2">
        <span
          title={alert.errorReason}
          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${STATUS_STYLE[alert.status]}`}
        >
          {alert.errorReason ? "error" : alert.status}
        </span>
      </td>
      <td className="max-w-[160px] truncate px-2 py-2 text-foreground font-medium" title={alert.name}>
        {cleanAlertName(alert.name)}
      </td>
      <td className="px-2 py-2 font-mono text-muted-foreground">
        {alert.target === "symbol" && alert.symbol ? (
          <div className="flex items-center gap-1.5">
            <SymbolLogo symbol={alert.symbol} className="h-4 w-4" />
            <span className="font-semibold text-foreground group-hover:text-primary transition-colors">
              {bare}
            </span>
            {companyName ? (
              <span className="truncate text-[10px] text-muted-foreground font-normal max-w-[130px]">
                {companyName}
              </span>
            ) : null}
          </div>
        ) : (
          `list:${alert.listId}`
        )}
      </td>
      <td className="max-w-[220px] truncate px-2 py-2 font-mono text-muted-foreground" title={alert.formula}>
        <span>{alert.formula}</span>
        {alert.guardConditions && alert.guardConditions.length > 0 ? (
          <span className="ml-1 rounded bg-muted/60 px-1 py-0.5 text-[9px] font-sans text-muted-foreground">
            +{alert.guardConditions.length} guard{alert.guardConditions.length > 1 ? "s" : ""}
          </span>
        ) : null}
      </td>
      <td className="px-2 py-2 text-muted-foreground">{alert.timeframe}</td>
      <td className="px-2 py-2 text-muted-foreground">
        {fmtTime(alert.lastTriggeredAt)}
        {alert.triggerCount > 0 ? ` (${alert.triggerCount}×)` : ""}
      </td>
      <td className="px-2 py-2" onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-end gap-0.5">
          <IconBtn
            label={alert.status === "active" ? "Pause" : "Resume"}
            onClick={() =>
              run(alertTransport.toggleAlert(alert.id, alert.status === "active" ? "paused" : "active"))
            }
          >
            {alert.status === "active" ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          </IconBtn>
          <IconBtn label="Test fire" onClick={() => run(alertTransport.testFire(alert.id))}>
            <BellRing className="h-3.5 w-3.5" />
          </IconBtn>
          <IconBtn label="Edit" onClick={() => onEdit(alert)}>
            <Pencil className="h-3.5 w-3.5" />
          </IconBtn>
          <IconBtn label="Delete" destructive onClick={() => run(alertTransport.deleteAlert(alert.id))}>
            <Trash2 className="h-3.5 w-3.5" />
          </IconBtn>
        </div>
      </td>
    </tr>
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
                <AlertListRow key={a.id} alert={a} onEdit={onEdit} />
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
  children,
  onClick,
  destructive,
}: {
  label: string;
  children: React.ReactNode;
  onClick: () => void;
  destructive?: boolean;
}): React.ReactElement {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`cursor-pointer rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground ${
        destructive ? "hover:text-destructive" : ""
      }`}
    >
      {children}
    </button>
  );
}
