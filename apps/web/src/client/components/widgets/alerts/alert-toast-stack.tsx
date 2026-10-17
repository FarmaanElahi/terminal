/**
 * TradingView-style stacked alert toasts (bottom-right, newest on top).
 * Auto-dismiss after 8s; hover pauses the timer. "View Chart" sends the
 * symbol to the global context so the chart widget follows.
 */

import { AlertCircle, Bell, CheckCircle2, Info, LineChart, X } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { cn } from "../../../lib/utils";
import { cleanAlertName, cleanSymbol, useSymbolMeta } from "../../../lib/symbol-format.js";
import {
  useAlertToastStore,
  type AlertNotice,
  type AlertToast,
} from "../../../stores/alert-toast-store.js";
import { useAlertsStore } from "../../../stores/alerts-store.js";
import { useLayoutStore } from "../../../stores/layout-store";
import { SymbolLogo } from "../symbol-logo.js";

const AUTO_DISMISS_MS = 8_000;

const KIND_ACCENTS: Record<AlertNotice["kind"], string> = {
  update: "bg-blue-500",
  cancel: "bg-muted-foreground",
  error: "bg-destructive",
  info: "bg-primary",
};

function NoticeIcon({ kind }: { kind: AlertNotice["kind"] }): React.ReactElement {
  switch (kind) {
    case "update":
      return <CheckCircle2 className="h-3.5 w-3.5 text-blue-500" />;
    case "cancel":
      return <Bell className="h-3.5 w-3.5 text-muted-foreground" />;
    case "error":
      return <AlertCircle className="h-3.5 w-3.5 text-destructive" />;
    case "info":
    default:
      return <Info className="h-3.5 w-3.5 text-primary" />;
  }
}

export function NoticeCard({ notice }: { notice: AlertNotice }): React.ReactElement {
  const dismissNotice = useAlertToastStore((s) => s.dismissNotice);
  const [visible, setVisible] = useState(false);
  const [hovered, setHovered] = useState(false);
  const remaining = useRef(AUTO_DISMISS_MS);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (hovered) return;
    const startedAt = Date.now();
    const timer = window.setTimeout(() => dismissNotice(notice.id), remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current = Math.max(1_000, remaining.current - (Date.now() - startedAt));
    };
  }, [hovered, dismissNotice, notice.id]);

  const handleUndo = async (): Promise<void> => {
    try {
      await notice.undo?.();
    } finally {
      dismissNotice(notice.id);
    }
  };

  const handleEdit = (): void => {
    notice.edit?.();
    dismissNotice(notice.id);
  };

  return (
    <div
      role="alert"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={cn(
        "pointer-events-auto relative w-[340px] overflow-hidden rounded-lg border border-border bg-card/95 shadow-2xl backdrop-blur-md transition-all duration-300",
        visible ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0",
      )}
    >
      <span
        className={cn(
          "absolute left-0 top-0 h-full w-1",
          KIND_ACCENTS[notice.kind] ?? "bg-primary",
        )}
      />
      <div className="flex flex-col gap-2 p-3 pl-4">
        <div className="flex items-center gap-2">
          <span className="relative flex h-5 w-5 items-center justify-center">
            <NoticeIcon kind={notice.kind} />
          </span>
          {notice.symbol ? (
            <div className="flex items-center gap-1.5 rounded bg-muted/60 px-1.5 py-0.5">
              <SymbolLogo symbol={notice.symbol} className="h-3.5 w-3.5" />
              <span className="font-mono text-[11px] font-semibold text-foreground">
                {cleanSymbol(notice.symbol) || notice.symbol}
              </span>
            </div>
          ) : null}
          <span className="truncate text-xs font-semibold text-foreground">
            {notice.title}
          </span>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => dismissNotice(notice.id)}
            className="ml-auto cursor-pointer rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
          >
            <X className="h-3 w-3" />
          </button>
        </div>

        <div className="text-xs font-medium leading-snug text-foreground">
          {notice.message}
        </div>

        {notice.undo || notice.edit ? (
          <div className="flex items-center gap-2 pt-0.5">
            {notice.undo ? (
              <button
                type="button"
                onClick={handleUndo}
                className="inline-flex cursor-pointer items-center rounded bg-secondary px-2 py-1 text-xs font-medium text-secondary-foreground hover:bg-secondary/80"
              >
                Undo
              </button>
            ) : null}
            {notice.edit ? (
              <button
                type="button"
                onClick={handleEdit}
                className="inline-flex cursor-pointer items-center rounded bg-secondary px-2 py-1 text-xs font-medium text-secondary-foreground hover:bg-secondary/80"
              >
                Edit
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function timeAgo(iso: string, now: number): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 5) return "Just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m}m ago` : `${Math.round(m / 60)}h ago`;
}

export function ToastCard({ toast }: { toast: AlertToast }): React.ReactElement {
  const dismiss = useAlertToastStore((s) => s.dismiss);
  const { bare, canonicalSymbol } = useSymbolMeta(toast.symbol);
  const [visible, setVisible] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const remaining = useRef(AUTO_DISMISS_MS);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 5_000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    if (hovered) return;
    const startedAt = Date.now();
    const timer = window.setTimeout(() => dismiss(toast.id), remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current = Math.max(1_000, remaining.current - (Date.now() - startedAt));
    };
  }, [hovered, dismiss, toast.id]);

  const viewChart = (): void => {
    useLayoutStore.getState().updateGlobalContext({ symbol: canonicalSymbol });
    dismiss(toast.id);
  };

  const isPrice =
    toast.alertType === "price" ||
    useAlertsStore.getState().alerts.find((a) => a.id === toast.alertId)?.alertType === "price" ||
    toast.name.includes("Crossing");

  return (
    <div
      role="alert"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={cn(
        "pointer-events-auto relative w-[340px] overflow-hidden rounded-lg border border-border bg-card/95 shadow-2xl backdrop-blur-md transition-all duration-300",
        visible ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0",
      )}
    >
      <span className="absolute left-0 top-0 h-full w-1 bg-primary" />
      <div className="flex flex-col gap-2 p-3 pl-4">
        <div className="flex items-center gap-2">
          <span className="relative flex h-5 w-5 items-center justify-center">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary/40" />
            <Bell className="relative h-3.5 w-3.5 text-primary" />
          </span>
          <div className="flex items-center gap-1.5 rounded bg-muted/60 px-1.5 py-0.5">
            <SymbolLogo symbol={toast.symbol} className="h-3.5 w-3.5" />
            <span className="font-mono text-[11px] font-semibold text-foreground">
              {bare}
            </span>
          </div>
          {toast.test ? (
            <span className="rounded bg-primary/15 px-1 text-[10px] font-medium text-primary">TEST</span>
          ) : null}
          <span className="ml-auto text-[10px] text-muted-foreground">{timeAgo(toast.timestamp, now)}</span>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => dismiss(toast.id)}
            className="cursor-pointer rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
          >
            <X className="h-3 w-3" />
          </button>
        </div>

        <div className="text-xs font-medium leading-snug text-foreground">{toast.message}</div>

        {isPrice ? (
          <div className="flex items-center justify-end pt-0.5">
            <button
              type="button"
              onClick={viewChart}
              className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground hover:opacity-90"
            >
              <LineChart className="h-3.5 w-3.5" />
              View Chart
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <div className="flex flex-col">
              <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                {cleanAlertName(toast.name)} · {toast.timeframe}
              </span>
              <span className="font-mono text-sm font-semibold text-foreground">
                {toast.price.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
              </span>
            </div>
            <button
              type="button"
              onClick={viewChart}
              className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground hover:opacity-90"
            >
              <LineChart className="h-3.5 w-3.5" />
              View Chart
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function AlertToastStack(): React.ReactElement | null {
  const toasts = useAlertToastStore((s) => s.toasts);
  const notices = useAlertToastStore((s) => s.notices);

  if (toasts.length === 0 && notices.length === 0) return null;

  return (
    <div className="pointer-events-none fixed bottom-5 right-5 z-[9999] flex flex-col gap-2">
      {notices.map((n) => (
        <NoticeCard key={n.id} notice={n} />
      ))}
      {toasts.map((t) => (
        <ToastCard key={t.id} toast={t} />
      ))}
    </div>
  );
}
