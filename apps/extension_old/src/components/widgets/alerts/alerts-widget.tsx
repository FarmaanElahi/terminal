/**
 * Alerts widget — port of terminal-data's two-tab AlertsWidget. Tab
 * "Alerts" lists every alert with status / frequency / count + per-row
 * actions; tab "Logs" shows the in-session fire history (newest first)
 * pulled from `useAlertLogsStore`.
 *
 * Sort priority on the Alerts tab matches terminal-data:
 *   active > paused > triggered > expired, then by `createdAt` desc.
 *
 * Per-row actions are intentionally compact icons-only (Pause/Play,
 * Edit, Delete) so the row stays single-line at all column widths.
 *
 * The widget itself doesn't run alerts — that's `useAlertRunner()`,
 * mounted at the app root. This file is a pure UI surface against the
 * prefs store + alert-logs store.
 */

import {
  drawingConditionSummary,
  type Alert,
  type AlertStatus,
  type List,
} from "@terminal/shared";
import {
  Bell,
  CheckCheck,
  Clock,
  Edit2,
  History,
  ListIcon,
  Minus,
  Pause,
  Play,
  Plus,
  Square,
  Trash2,
  TrendingUp,
  Zap,
} from "lucide-react";

import { resolveAlertListMembers } from "../../../lib/alert-list-membership.js";
import { getBusClient } from "../../../lib/bus-client.js";
import type { WsStatus } from "../../../lib/protocol.js";
import type React from "react";
import { useEffect, useMemo, useState } from "react";

import { useAlertLogsStore } from "../../../stores/alert-logs-store.js";
import { useAlertsDialogStore } from "../../../stores/alerts-dialog-store.js";
import { usePrefsStore } from "../../../stores/prefs-store.js";
import type { WidgetProps } from "../../../types/layout.js";
import { Button } from "../../ui/button.js";

type Tab = "alerts" | "logs";

const STATUS_RANK: Record<AlertStatus, number> = {
  active: 0,
  paused: 1,
  triggered: 2,
  expired: 3,
};

const FREQUENCY_LABEL: Record<string, string> = {
  once: "Once",
  once_per_minute: "1/min",
  once_per_bar: "1/bar",
  end_of_day: "EOD",
};

/** Stable empty reference for non-list-alert rows so their selector
 *  is identity-stable across renders. */
const EMPTY_LISTS: List[] = [];

export function AlertsWidget(_props: WidgetProps): React.ReactElement {
  const alerts = usePrefsStore((s) => s.alerts);
  const updateAlert = usePrefsStore((s) => s.updateAlert);
  const deleteAlert = usePrefsStore((s) => s.deleteAlert);

  const logs = useAlertLogsStore((s) => s.logs);
  const markAllRead = useAlertLogsStore((s) => s.markAllRead);
  const clearLogs = useAlertLogsStore((s) => s.clear);

  const [tab, setTab] = useState<Tab>("alerts");
  const showFormulaDialog = useAlertsDialogStore((s) => s.showFormula);

  const sortedAlerts = useMemo(() => {
    return [...alerts].sort((a, b) => {
      const r =
        (STATUS_RANK[a.status] ?? 99) - (STATUS_RANK[b.status] ?? 99);
      if (r !== 0) return r;
      const at = a.createdAt !== undefined ? Date.parse(a.createdAt) : 0;
      const bt = b.createdAt !== undefined ? Date.parse(b.createdAt) : 0;
      return bt - at;
    });
  }, [alerts]);

  const unreadCount = useMemo(
    () => logs.reduce((n, l) => n + (l.read === true ? 0 : 1), 0),
    [logs],
  );

  const handleToggle = (a: Alert): void => {
    updateAlert(a.id, {
      status: a.status === "active" ? "paused" : "active",
      // Re-arming a triggered/once alert flips it back to active and
      // resets so the rising edge can re-fire on the next eval.
      ...(a.status !== "active" ? { triggerCount: 0 } : {}),
    });
  };

  const handleDelete = (a: Alert): void => {
    if (
      typeof window !== "undefined" &&
      window.confirm(`Delete alert "${a.name}"?`) === false
    ) {
      return;
    }
    deleteAlert(a.id);
  };

  return (
    <div className="flex h-full w-full flex-col bg-background">
      {/* Tab strip */}
      <div className="flex shrink-0 items-center gap-1 border-b border-border bg-card px-1.5 py-1">
        <TabButton
          active={tab === "alerts"}
          onClick={() => setTab("alerts")}
          icon={<Bell className="h-3 w-3" />}
        >
          Alerts
          {alerts.length > 0 ? (
            <span className="ml-1 rounded-sm bg-muted px-1 font-tabular text-[9px] text-muted-foreground">
              {alerts.length}
            </span>
          ) : null}
        </TabButton>
        <TabButton
          active={tab === "logs"}
          onClick={() => setTab("logs")}
          icon={<History className="h-3 w-3" />}
        >
          Logs
          {unreadCount > 0 ? (
            <span className="ml-1 rounded-sm bg-primary/15 px-1 font-tabular text-[9px] text-primary">
              {unreadCount}
            </span>
          ) : null}
        </TabButton>

        <EvaluatorStatusPill />

        <div className="flex-1" />

        {tab === "alerts" ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              showFormulaDialog({});
            }}
            title="Create alert"
          >
            <Plus className="h-3.5 w-3.5" />
            New
          </Button>
        ) : (
          <>
            {unreadCount > 0 ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={markAllRead}
                title="Mark all read"
              >
                <CheckCheck className="h-3.5 w-3.5" />
              </Button>
            ) : null}
            {logs.length > 0 ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={clearLogs}
                title="Clear logs"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            ) : null}
          </>
        )}
      </div>

      {/* Body */}
      <div className="scrollbar-thin flex-1 overflow-y-auto">
        {tab === "alerts" ? (
          sortedAlerts.length === 0 ? (
            <Empty
              title="No alerts"
              body="Create one with the + button — formula like "
              code="C > 1500"
              tail=" fires when the price crosses your threshold."
            />
          ) : (
            <ul className="divide-y divide-border/40">
              {sortedAlerts.map((a) => (
                <AlertRow
                  key={a.id}
                  alert={a}
                  onToggle={() => handleToggle(a)}
                  onEdit={() => {
                    showFormulaDialog({ editAlert: a });
                  }}
                  onDelete={() => handleDelete(a)}
                />
              ))}
            </ul>
          )
        ) : logs.length === 0 ? (
          <Empty
            title="No fires yet"
            body="When an alert fires this session you'll see it here, with the symbol and the value at the time of the fire."
          />
        ) : (
          <ul className="divide-y divide-border/40">
            {logs.map((log) => {
              const alert = alerts.find((a) => a.id === log.alertId);
              return (
                <li
                  key={log.id}
                  onClick={() =>
                    useAlertLogsStore.getState().markRead(log.id)
                  }
                  className={`flex cursor-pointer items-center gap-2 px-3 py-1.5 text-xs ${
                    log.read === true ? "opacity-60" : ""
                  }`}
                >
                  <Zap
                    className={`h-3 w-3 shrink-0 ${
                      log.read === true
                        ? "text-muted-foreground/50"
                        : "text-amber-500"
                    }`}
                  />
                  <span className="truncate font-medium">
                    {alert?.name ?? log.symbol}
                  </span>
                  <span className="font-mono text-[10px] text-muted-foreground">
                    {log.symbol}
                  </span>
                  {typeof log.value === "number" ? (
                    <span className="font-tabular text-[10px] text-foreground">
                      {log.value.toFixed(2)}
                    </span>
                  ) : null}
                  <span className="flex-1" />
                  <span className="font-tabular text-[10px] text-muted-foreground">
                    {formatRelative(log.timestamp)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* The dialog itself is mounted once at app root via
          <CreateAlertDialogRoot /> — every "+" / "Edit" routes through
          the alerts-dialog store. */}
    </div>
  );
}

// ─── Sub-components ────────────────────────────────────────────────────

/**
 * Liveness pill for the alert evaluator. The runner itself is just a
 * React effect — it's "alive" iff the alerts widget is mounted, which
 * by virtue of you seeing this pill, it is. What actually starves
 * alerts is the data feed underneath: if the bus client's WebSocket
 * to the proxy is down, no bar updates arrive → no evaluations → no
 * fires. So the pill mirrors the bus WS status:
 *
 *   - connected    → "Live" (green) — bars are flowing, formulas
 *                    will fire on the next rising edge.
 *   - connecting   → "Reconnecting" (amber) — typically the SW idled
 *                    and the Port is re-handshaking; subscriptions
 *                    are re-armed automatically.
 *   - disconnected → "Offline" (red) — feed is unreachable; nothing
 *                    will fire until it comes back.
 */
function EvaluatorStatusPill(): React.ReactElement {
  const bus = useMemo(() => getBusClient(), []);
  const [status, setStatus] = useState<WsStatus>(bus.getStatus());
  useEffect(() => bus.onStatus(setStatus), [bus]);

  const dotColor =
    status === "connected"
      ? "bg-success"
      : status === "connecting"
        ? "bg-warning"
        : "bg-destructive";
  const label =
    status === "connected"
      ? "Live"
      : status === "connecting"
        ? "Reconnecting"
        : "Offline";
  const title =
    status === "connected"
      ? "Alert evaluator is receiving live bar updates."
      : status === "connecting"
        ? "Data feed is reconnecting — alerts will resume firing once bars flow again."
        : "Data feed is offline — no alerts will fire until the feed reconnects.";

  return (
    <span
      className="ml-1 flex items-center gap-1 rounded-sm border border-border/60 bg-muted/20 px-1.5 py-0.5 text-[10px] text-muted-foreground"
      title={title}
    >
      <span className={`inline-block h-1.5 w-1.5 rounded-full ${dotColor}`} />
      <span>{label}</span>
    </span>
  );
}

function TabButton({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-1 rounded-sm px-2 py-1 text-[11px] font-medium transition-colors ${
        active
          ? "bg-primary/10 text-foreground"
          : "text-muted-foreground hover:bg-muted hover:text-foreground"
      }`}
    >
      {icon}
      {children}
    </button>
  );
}

function AlertRow({
  alert,
  onToggle,
  onEdit,
  onDelete,
}: {
  alert: Alert;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}): React.ReactElement {
  // Only list-target rows need to look at lists. We keep the selector
  // lean so a typical symbol-alert row doesn't re-render on unrelated
  // list edits.
  const isListAlert = alert.target === "list";
  const lists = usePrefsStore((s) => (isListAlert ? s.lists : EMPTY_LISTS));
  const listInfo = useMemo(() => {
    if (!isListAlert || alert.listId === undefined) return null;
    const list = lists.find((l) => l.id === alert.listId) ?? null;
    const members = resolveAlertListMembers(alert.listId, lists);
    return { list, members };
  }, [isListAlert, alert.listId, lists]);
  const statusClass =
    alert.status === "active"
      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-500"
      : alert.status === "paused"
        ? "border-muted-foreground/30 bg-muted/40 text-muted-foreground"
        : alert.status === "triggered"
          ? "border-amber-500/30 bg-amber-500/10 text-amber-500"
          : "border-destructive/30 bg-destructive/10 text-destructive";

  return (
    <li className="group flex items-center gap-2 px-3 py-2 text-xs hover:bg-muted/30">
      <Zap
        className={`h-3 w-3 shrink-0 ${
          alert.status === "active"
            ? "text-amber-500"
            : "text-muted-foreground/50"
        }`}
      />

      {/* Name + symbol + trigger summary */}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex items-center gap-1.5">
          {alert.kind === "drawing" ? (
            <DrawingShapeIcon shape={alert.condition?.shape ?? "hline"} />
          ) : null}
          <span className="truncate font-medium text-foreground">
            {alert.name}
          </span>
          <span
            className={`shrink-0 rounded-sm border px-1 py-0.5 text-[9px] font-bold uppercase ${statusClass}`}
          >
            {alert.status}
          </span>
        </div>
        <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
          {isListAlert ? (
            <span className="flex items-center gap-1 font-mono">
              <ListIcon className="h-2.5 w-2.5" />
              {listInfo?.list?.name ?? "(deleted list)"}
              {listInfo !== null ? (
                <span className="rounded-sm bg-muted/40 px-1 font-tabular">
                  {listInfo.members.length}
                </span>
              ) : null}
            </span>
          ) : (
            <span className="font-mono">{alert.symbol ?? ""}</span>
          )}
          <span className="opacity-60">·</span>
          <span className="truncate font-mono">
            {alert.kind === "drawing" && alert.condition !== undefined
              ? drawingConditionSummary(alert.condition)
              : alert.formula ?? ""}
          </span>
        </div>
      </div>

      {/* Frequency + count */}
      <div className="flex shrink-0 items-center gap-1.5 text-[10px] text-muted-foreground">
        <Clock className="h-2.5 w-2.5" />
        <span>{FREQUENCY_LABEL[alert.frequency ?? "once"] ?? "Once"}</span>
        {(alert.triggerCount ?? 0) > 0 ? (
          <span className="rounded-sm bg-muted/40 px-1 font-tabular">
            ×{alert.triggerCount}
          </span>
        ) : null}
      </div>

      {/* Actions — appear on row hover */}
      <div className="ml-1 flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
        <button
          type="button"
          onClick={onToggle}
          title={alert.status === "active" ? "Pause alert" : "Resume alert"}
          className="rounded-sm p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          {alert.status === "active" ? (
            <Pause className="h-3 w-3" />
          ) : (
            <Play className="h-3 w-3" />
          )}
        </button>
        <button
          type="button"
          onClick={onEdit}
          title="Edit alert"
          className="rounded-sm p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <Edit2 className="h-3 w-3" />
        </button>
        <button
          type="button"
          onClick={onDelete}
          title="Delete alert"
          className="rounded-sm p-1 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
        >
          <Trash2 className="h-3 w-3" />
        </button>
      </div>
    </li>
  );
}

function DrawingShapeIcon({
  shape,
}: {
  shape: "hline" | "trendline" | "rectangle";
}): React.ReactElement {
  if (shape === "hline") return <Minus className="h-3 w-3 text-muted-foreground" />;
  if (shape === "trendline")
    return <TrendingUp className="h-3 w-3 text-muted-foreground" />;
  return <Square className="h-3 w-3 text-muted-foreground" />;
}

function Empty({
  title,
  body,
  code,
  tail,
}: {
  title: string;
  body: string;
  code?: string;
  tail?: string;
}): React.ReactElement {
  return (
    <div className="flex h-full items-center justify-center p-4 text-center">
      <div>
        <div className="text-xs font-medium text-foreground">{title}</div>
        <div className="mt-1 max-w-[280px] text-[11px] text-muted-foreground">
          {body}
          {code !== undefined ? (
            <code className="font-mono text-foreground">{code}</code>
          ) : null}
          {tail}
        </div>
      </div>
    </div>
  );
}

function formatRelative(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const ms = Date.now() - t;
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  return `${d}d`;
}
