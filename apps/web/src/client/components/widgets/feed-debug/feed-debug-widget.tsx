/**
 * FeedDebugWidget — Interactive Diagnostics & Debug Widget for the Upstox /feed.
 * Captures and displays real-time connection lifecycle, authentication, close codes,
 * and fault analysis to diagnose Upstox disconnections and reconnect loops.
 * Zero non-null assertions (!).
 */

import React, { useMemo, useRef, useState, useEffect } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Bug,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clipboard,
  ClipboardCheck,
  Filter,
  Info,
  Play,
  RefreshCw,
  Search,
  Square,
  Trash2,
  Wifi,
  WifiOff,
} from "lucide-react";
import type { FeedDebugEvent, FeedDebugLevel } from "../../../../server/feed/feed-protocol";
import { WsChartTransport } from "../../../chart/ws-chart-transport";
import { useFeedStatus } from "../../../lib/use-feed-status";
import { useFeedDebugStore } from "../../../stores/feed-debug-store";
import type { WidgetProps } from "../../../types/layout";

export function FeedDebugWidget(_props: WidgetProps): React.ReactElement {
  const { status, message, dotColorClass } = useFeedStatus();
  const events = useFeedDebugStore((s) => s.events);
  const enabled = useFeedDebugStore((s) => s.enabled);
  const setEnabled = useFeedDebugStore((s) => s.setEnabled);
  const clearEvents = useFeedDebugStore((s) => s.clearEvents);

  const [levelFilter, setLevelFilter] = useState<"all" | FeedDebugLevel>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [copied, setCopied] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);

  const listContainerRef = useRef<HTMLDivElement>(null);

  // Filter events
  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events.filter((ev) => {
      if (levelFilter !== "all" && ev.level !== levelFilter) return false;
      if (!q) return true;
      return (
        ev.summary.toLowerCase().includes(q) ||
        ev.stage.toLowerCase().includes(q) ||
        (ev.detail && ev.detail.toLowerCase().includes(q)) ||
        (ev.diagnosis && ev.diagnosis.toLowerCase().includes(q)) ||
        (ev.data && JSON.stringify(ev.data).toLowerCase().includes(q))
      );
    });
  }, [events, levelFilter, searchQuery]);

  // Find the latest error or warning for the summary banner
  const latestFault = useMemo(() => {
    return events.find((e) => e.level === "error" || (e.level === "warn" && e.stage === "close"));
  }, [events]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const copyLogs = () => {
    const text = filteredEvents
      .map((ev) => {
        const time = new Date(ev.ts).toISOString();
        const header = `[${time}] [${ev.level.toUpperCase()}] [${ev.stage.toUpperCase()}] ${ev.summary}`;
        const detail = ev.detail ? `\n  Detail: ${ev.detail}` : "";
        const diag = ev.diagnosis ? `\n  Diagnosis: ${ev.diagnosis}` : "";
        const raw = ev.data ? `\n  Data: ${JSON.stringify(ev.data, null, 2)}` : "";
        return `${header}${detail}${diag}${raw}`;
      })
      .join("\n\n---\n\n");

    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  const getLevelBadge = (level: FeedDebugLevel) => {
    switch (level) {
      case "error":
        return {
          icon: AlertCircle,
          badgeClass: "bg-rose-500/20 text-rose-400 border-rose-500/30",
          dotClass: "bg-rose-500",
          text: "ERROR",
        };
      case "warn":
        return {
          icon: AlertTriangle,
          badgeClass: "bg-amber-500/20 text-amber-400 border-amber-500/30",
          dotClass: "bg-amber-500",
          text: "WARN",
        };
      case "success":
        return {
          icon: CheckCircle2,
          badgeClass: "bg-emerald-500/20 text-emerald-400 border-emerald-500/30",
          dotClass: "bg-emerald-500",
          text: "OK",
        };
      case "info":
      default:
        return {
          icon: Info,
          badgeClass: "bg-blue-500/20 text-blue-400 border-blue-500/30",
          dotClass: "bg-blue-400",
          text: "INFO",
        };
    }
  };

  return (
    <div className="flex flex-col h-full w-full bg-background text-foreground text-xs overflow-hidden select-none">
      {/* ── 1. Header Toolbar ── */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card/60 px-3 py-2 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-1.5 font-semibold tracking-tight text-foreground">
            <Bug className="h-4 w-4 text-primary" />
            <span>Feed Diagnostics</span>
          </div>

          {/* Connection Pill */}
          <div
            className="flex items-center gap-1.5 px-2 py-0.5 rounded-full border border-border/70 bg-background/50 text-[11px]"
            title={message || `Feed status: ${status}`}
          >
            <span className={`h-2 w-2 rounded-full ${dotColorClass}`} />
            <span className="capitalize font-medium text-foreground">{status}</span>
          </div>

          {/* Event count */}
          <span className="text-[11px] text-muted-foreground">
            {events.length} event{events.length === 1 ? "" : "s"}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Enable / Disable Stream Toggle */}
          <button
            type="button"
            onClick={() => setEnabled(!enabled)}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-sm text-[11px] font-medium border transition-colors cursor-pointer ${
              enabled
                ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/25"
                : "bg-muted/40 text-muted-foreground border-border hover:bg-muted"
            }`}
            title={enabled ? "Diagnostics stream is active. Click to pause." : "Diagnostics stream is paused. Click to activate."}
          >
            {enabled ? (
              <>
                <Square className="h-3 w-3 fill-emerald-400" />
                <span>Streaming</span>
              </>
            ) : (
              <>
                <Play className="h-3 w-3 fill-muted-foreground" />
                <span>Paused</span>
              </>
            )}
          </button>

          {/* Copy Logs */}
          <button
            type="button"
            onClick={copyLogs}
            disabled={filteredEvents.length === 0}
            className="flex items-center gap-1 px-2 py-1 rounded-sm border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground transition-colors disabled:opacity-40 cursor-pointer text-[11px]"
            title="Copy filtered events to clipboard"
          >
            {copied ? (
              <>
                <ClipboardCheck className="h-3.5 w-3.5 text-emerald-400" />
                <span className="text-emerald-400">Copied</span>
              </>
            ) : (
              <>
                <Clipboard className="h-3.5 w-3.5" />
                <span>Copy</span>
              </>
            )}
          </button>

          {/* Reconnect Trigger */}
          <button
            type="button"
            onClick={() => WsChartTransport.getInstance().reconnectFeed()}
            className="flex items-center gap-1 px-2 py-1 rounded-sm border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer text-[11px]"
            title="Trigger immediate Upstox authorization and WebSocket reconnect"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Reconnect</span>
          </button>

          {/* Clear Logs */}
          <button
            type="button"
            onClick={clearEvents}
            disabled={events.length === 0}
            className="flex items-center gap-1 px-2 py-1 rounded-sm border border-border bg-card hover:bg-rose-500/10 hover:text-rose-400 hover:border-rose-500/30 text-muted-foreground transition-colors disabled:opacity-40 cursor-pointer text-[11px]"
            title="Clear all recorded events"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {/* ── 2. Filters & Search Strip ── */}
      <div className="flex items-center gap-2 border-b border-border/70 bg-card/30 px-3 py-1.5 shrink-0 text-[11px]">
        {/* Severity filter pills */}
        <div className="flex items-center gap-1 shrink-0">
          <Filter className="h-3 w-3 text-muted-foreground mr-0.5" />
          {(["all", "error", "warn", "info", "success"] as const).map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => setLevelFilter(lvl)}
              className={`rounded px-1.5 py-0.5 capitalize transition-colors cursor-pointer ${
                levelFilter === lvl
                  ? "bg-primary text-primary-foreground font-semibold"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/40"
              }`}
            >
              {lvl}
            </button>
          ))}
        </div>

        <div className="h-3 w-[1px] bg-border/60 mx-1 shrink-0" />

        {/* Search Input */}
        <div className="relative flex-1 min-w-[140px]">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3 w-3 text-muted-foreground pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter summary, stage, code, details..."
            className="h-6 w-full rounded-sm border border-border/70 bg-background/60 pl-6 pr-2 text-[11px] text-foreground focus:border-primary focus:outline-none"
          />
        </div>
      </div>

      {/* ── 3. Latest Fault / Diagnosis Banner (if present) ── */}
      {latestFault && (
        <div className="border-b border-rose-500/30 bg-rose-500/10 px-3 py-2 shrink-0">
          <div className="flex items-start gap-2">
            <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-rose-400 tracking-tight">
                  Last Fault Detected:
                </span>
                <span className="text-[11px] text-foreground font-medium truncate">
                  {latestFault.summary}
                </span>
                <span className="text-[10px] text-muted-foreground shrink-0 ml-auto">
                  {new Date(latestFault.ts).toLocaleTimeString()}
                </span>
              </div>
              {latestFault.diagnosis && (
                <p className="mt-1 text-[11px] leading-relaxed text-rose-300 font-sans">
                  <span className="font-semibold text-rose-200">Root Cause & Action: </span>
                  {latestFault.diagnosis}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── 4. Main Event List ── */}
      <div
        ref={listContainerRef}
        className="flex-1 overflow-y-auto divide-y divide-border/40 p-2 space-y-1.5 select-text font-mono"
      >
        {filteredEvents.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center p-6 text-muted-foreground select-none">
            <Bug className="h-8 w-8 text-muted-foreground/40 mb-2" />
            <p className="font-medium text-xs text-foreground">No debug events match</p>
            <p className="text-[11px] text-muted-foreground mt-1 max-w-sm">
              {!enabled
                ? "Diagnostics streaming is currently paused. Click 'Paused' in the toolbar to activate real-time telemetry."
                : searchQuery || levelFilter !== "all"
                  ? "No events found matching your filter criteria. Try clearing the filter or search query."
                  : "Listening for Upstox feed connection, authorization, socket, and subscription events..."}
            </p>
          </div>
        ) : (
          filteredEvents.map((ev) => {
            const isExpanded = expandedIds.has(ev.id);
            const badge = getLevelBadge(ev.level);
            const Icon = badge.icon;
            const timeStr = new Date(ev.ts).toLocaleTimeString([], {
              hour12: false,
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            });
            const ms = String(new Date(ev.ts).getMilliseconds()).padStart(3, "0");

            return (
              <div
                key={ev.id}
                className="rounded border border-border/50 bg-card/40 p-2 text-[11px] transition-colors hover:bg-card/70"
              >
                <div className="flex items-start gap-2">
                  {/* Severity Badge */}
                  <span
                    className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold tracking-wider border shrink-0 uppercase ${badge.badgeClass}`}
                  >
                    <Icon className="h-3 w-3" />
                    <span>{badge.text}</span>
                  </span>

                  {/* Stage Tag */}
                  <span className="rounded bg-muted/50 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground uppercase shrink-0">
                    [{ev.stage}]
                  </span>

                  {/* Timestamp */}
                  <span className="text-muted-foreground shrink-0 text-[10px]">
                    {timeStr}.{ms}
                  </span>

                  {/* Summary */}
                  <span className="font-semibold text-foreground flex-1 break-words">
                    {ev.summary}
                  </span>

                  {/* Expand button if raw data exists */}
                  {(ev.data || ev.detail) && (
                    <button
                      type="button"
                      onClick={() => toggleExpand(ev.id)}
                      className="text-muted-foreground hover:text-foreground transition-colors p-0.5 shrink-0 cursor-pointer"
                      title={isExpanded ? "Collapse details" : "Expand details"}
                    >
                      {isExpanded ? (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" />
                      )}
                    </button>
                  )}
                </div>

                {/* Detail text */}
                {ev.detail && (
                  <div className="mt-1.5 pl-6 text-foreground/90 font-sans leading-relaxed text-[11px] break-words">
                    {ev.detail}
                  </div>
                )}

                {/* Fault Diagnosis */}
                {ev.diagnosis && (
                  <div className="mt-1.5 pl-6">
                    <div className="rounded border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-300 font-sans leading-relaxed">
                      <span className="font-semibold text-amber-200">Diagnosis: </span>
                      {ev.diagnosis}
                    </div>
                  </div>
                )}

                {/* Raw JSON Data drawer */}
                {isExpanded && ev.data && (
                  <div className="mt-2 pl-6">
                    <div className="rounded bg-background/80 p-2 text-[10px] border border-border/70 overflow-x-auto text-muted-foreground">
                      <pre className="font-mono whitespace-pre-wrap break-all">
                        {JSON.stringify(ev.data, null, 2)}
                      </pre>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
