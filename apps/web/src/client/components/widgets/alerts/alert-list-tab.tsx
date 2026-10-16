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

export function formatAlertFrequency(freq?: string): string {
  switch (freq) {
    case "once":
      return "once";
    case "once_per_minute":
      return "1m";
    case "once_per_hour":
      return "1h";
    case "once_per_bar":
      return "1 bar";
    case "once_per_day":
      return "1 day";
    case "end_of_day":
      return "EOD";
    default:
      return freq ?? "once";
  }
}

export function getAlertBadgeDetails(alert: Alert): {
  type: "price" | "script";
  badgeText: string;
} {
  const isPrice =
    alert.alertType === "price" ||
    alert.priceConfig !== undefined ||
    alert.formula.startsWith("CROSSOVER(C,") ||
    alert.formula.startsWith("CROSSUNDER(C,") ||
    alert.formula.startsWith("CROSS(C,");

  if (isPrice) {
    let op = alert.priceConfig?.operator;
    let target = alert.priceConfig?.targetPrice;

    if (!op || target === undefined) {
      const match = /(CROSSOVER|CROSSUNDER|CROSS)\s*\(\s*C\s*,\s*([0-9.]+)\s*\)/i.exec(alert.formula);
      if (match) {
        const rawOp = (match[1] ?? "").toUpperCase();
        op = rawOp === "CROSSUNDER" ? "crossunder" : rawOp === "CROSS" ? "cross" : "crossover";
        target = parseFloat(match[2] ?? "0");
      }
    }

    const opLabel =
      op === "crossunder"
        ? "Crosses Below"
        : op === "cross"
          ? "Crosses"
          : "Crosses Above";

    const formattedPrice =
      target !== undefined && !Number.isNaN(target)
        ? `₹${target.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        : "Price";

    return {
      type: "price",
      badgeText: `${opLabel} ${formattedPrice}`,
    };
  }

  // Script Alert: extract condition names from alertcondition calls
  const titles: string[] = [];
  const regex = /alertcondition\s*\([^,]+,\s*["']([^"']+)["']/g;
  let match: RegExpExecArray | null = null;
  while ((match = regex.exec(alert.formula)) !== null) {
    const title = match[1];
    if (title) titles.push(title);
  }

  let scriptTitle = titles.length > 0 ? titles.join(", ") : "";
  if (!scriptTitle) {
    scriptTitle = alert.name && alert.name !== "Auto-generated" ? alert.name : "Script Alert";
  }

  return {
    type: "script",
    badgeText: scriptTitle,
  };
}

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
  const badgeDetails = getAlertBadgeDetails(alert);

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
      <td className="px-2 py-2">
        {badgeDetails.type === "price" ? (
          <span className="inline-flex items-center rounded-full border border-blue-500/30 bg-blue-500/15 px-2 py-0.5 text-[10px] font-medium text-blue-400 whitespace-nowrap">
            {badgeDetails.badgeText}
          </span>
        ) : (
          <span className="inline-flex items-center rounded-full border border-purple-500/30 bg-purple-500/15 px-2 py-0.5 text-[10px] font-medium text-purple-400 whitespace-nowrap">
            {badgeDetails.badgeText}
          </span>
        )}
      </td>
      <td className="max-w-[150px] truncate px-2 py-2 text-foreground font-medium" title={alert.name}>
        {cleanAlertName(alert.name)}
      </td>
      <td className="px-2 py-2 font-mono text-muted-foreground whitespace-nowrap">
        {alert.target === "symbol" && alert.symbol ? (
          <div className="flex items-center gap-1.5">
            <SymbolLogo symbol={alert.symbol} className="h-4 w-4" />
            <span className="font-semibold text-foreground group-hover:text-primary transition-colors">
              {bare}
            </span>
            {companyName ? (
              <span className="truncate text-[10px] text-muted-foreground font-normal max-w-[120px]">
                {companyName}
              </span>
            ) : null}
          </div>
        ) : (
          `list:${alert.listId}`
        )}
      </td>
      <td className="max-w-[200px] truncate px-2 py-2 font-mono text-muted-foreground" title={alert.formula}>
        <span>{alert.formula}</span>
        {alert.guardConditions && alert.guardConditions.length > 0 ? (
          <span className="ml-1 rounded bg-muted/60 px-1 py-0.5 text-[9px] font-sans text-muted-foreground">
            +{alert.guardConditions.length} guard{alert.guardConditions.length > 1 ? "s" : ""}
          </span>
        ) : null}
      </td>
      <td className="px-2 py-2 text-muted-foreground whitespace-nowrap font-mono text-[11px]">{alert.timeframe}</td>
      <td className="px-2 py-2 text-muted-foreground whitespace-nowrap font-mono text-[11px]">{formatAlertFrequency(alert.frequency)}</td>
      <td className="px-2 py-2 text-muted-foreground whitespace-nowrap">
        {fmtTime(alert.lastTriggeredAt)}
        {alert.triggerCount > 0 ? ` (${alert.triggerCount}x)` : ""}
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
          body="Create an alert to get notified when a price cross or script condition fires."
          icon={<BellRing className="h-5 w-5" />}
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-card text-[10px] uppercase tracking-wide text-muted-foreground">
              <tr className="text-left">
                <th className="px-2 py-1.5 font-medium">Status</th>
                <th className="px-2 py-1.5 font-medium">Type</th>
                <th className="px-2 py-1.5 font-medium">Name</th>
                <th className="px-2 py-1.5 font-medium">Symbol</th>
                <th className="px-2 py-1.5 font-medium">Formula / Condition</th>
                <th className="px-2 py-1.5 font-medium">TF</th>
                <th className="px-2 py-1.5 font-medium">Freq</th>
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
