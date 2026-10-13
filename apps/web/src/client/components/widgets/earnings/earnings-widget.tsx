/**
 * Earnings Calendar Widget.
 * Clean, API-first component displaying exchange-filed board-meeting results dates
 * and official outcome announcement timestamps.
 * Zero non-null assertions (!).
 */

import {
  formatDayLabel,
  formatLocalTime,
  getIstToday,
  getRelativeDayLabel,
  type EarningsEvent,
} from "@terminal/shared";
import { CalendarClock, Check, Search } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useWidgetChannel } from "../../../lib/widget-channel.js";
import type { WidgetProps } from "../../../types/layout.js";
import { Input } from "../../ui/input.js";
import { LastRefreshed } from "../kite/last-refreshed.js";
import { SymbolLogo } from "../symbol-logo.js";

interface DayGroup {
  date: string;
  timestamp: number;
  events: EarningsEvent[];
}

const HEAD_H = 22;
const GROUP_H = 22;

export function EarningsWidget({ instanceId }: WidgetProps): React.ReactElement {
  const { selectedSymbol, setSelectedSymbol } = useWidgetChannel(instanceId);
  const [events, setEvents] = useState<EarningsEvent[]>([]);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  const today = getIstToday();

  const loadData = useCallback(async (force = false) => {
    setLoading(true);
    setError(null);
    try {
      const url = `/api/earnings?market=india${force ? "&force=true" : ""}`;
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Failed to fetch earnings calendar (${res.status})`);
      }
      const data = (await res.json()) as { events: EarningsEvent[]; fetchedAt: number };
      setEvents(Array.isArray(data.events) ? data.events : []);
      setFetchedAt(data.fetchedAt || Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load earnings calendar");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return events;
    return events.filter(
      (e) =>
        e.ticker.toLowerCase().includes(q) ||
        e.company.toLowerCase().includes(q),
    );
  }, [events, query]);

  const groups = useMemo(() => {
    const out: DayGroup[] = [];
    for (const e of filtered) {
      const last = out[out.length - 1];
      const dayKey = e.date.slice(0, 10);
      if (last && last.date.slice(0, 10) === dayKey) {
        last.events.push(e);
      } else {
        out.push({ date: e.date, timestamp: e.timestamp, events: [e] });
      }
    }
    return out;
  }, [filtered]);

  // Selected banner for current symbol on channel
  const selectedEvent = useMemo(() => {
    if (!selectedSymbol) return undefined;
    const bare = selectedSymbol.includes(":") ? selectedSymbol.split(":")[1] : selectedSymbol;
    return events.find((e) => e.ticker === bare || e.symbol === selectedSymbol);
  }, [events, selectedSymbol]);

  // Keyboard navigation through filtered items
  const moveSelection = useCallback(
    (offset: number) => {
      if (filtered.length === 0) return;
      const current = selectedSymbol
        ? filtered.findIndex((e) => e.symbol === selectedSymbol || e.ticker === selectedSymbol)
        : -1;
      const start = current === -1 ? (offset > 0 ? -1 : filtered.length) : current;
      const next = Math.min(Math.max(start + offset, 0), filtered.length - 1);
      const hit = filtered[next];
      if (hit) setSelectedSymbol(hit.symbol);
    },
    [filtered, selectedSymbol, setSelectedSymbol],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;

      switch (e.key) {
        case "ArrowDown":
          e.preventDefault();
          moveSelection(1);
          break;
        case "ArrowUp":
          e.preventDefault();
          moveSelection(-1);
          break;
        case "PageDown":
          e.preventDefault();
          moveSelection(10);
          break;
        case "PageUp":
          e.preventDefault();
          moveSelection(-10);
          break;
        case "Home":
          e.preventDefault();
          const first = filtered[0];
          if (first) setSelectedSymbol(first.symbol);
          break;
        case "End":
          e.preventDefault();
          const last = filtered[filtered.length - 1];
          if (last) setSelectedSymbol(last.symbol);
          break;
      }
    },
    [filtered, moveSelection, setSelectedSymbol],
  );

  return (
    <div
      className="flex h-full w-full flex-col outline-none bg-background text-foreground text-xs select-none"
      tabIndex={0}
      onKeyDown={handleKeyDown}
    >
      {/* Search Header */}
      <div className="flex items-center gap-2 border-b border-border bg-card px-2 py-1">
        <CalendarClock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-1.5 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by symbol or company"
            className="h-6 pl-6 text-[11px]"
          />
        </div>
      </div>

      {/* Selected symbol banner */}
      {selectedEvent && (
        <SelectedBanner event={selectedEvent} today={today} />
      )}

      {error && (
        <div className="px-2 py-2 text-[11px] text-destructive">{error}</div>
      )}

      {/* Grouped Table */}
      <div className="flex-1 overflow-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 z-10 bg-card text-[10px] uppercase tracking-wide text-muted-foreground">
            <tr className="border-b border-border">
              <th
                className="whitespace-nowrap border-r border-border/30 px-2 text-left font-medium"
                style={{ height: HEAD_H }}
              >
                Symbol
              </th>
              <th className="px-2 text-left font-medium" style={{ height: HEAD_H }}>
                Company / Status
              </th>
            </tr>
          </thead>
          <tbody>
            {groups.length === 0 && !loading && (
              <tr>
                <td colSpan={2} className="px-2 py-6 text-center text-[11px] text-muted-foreground">
                  {events.length === 0
                    ? "No results dates filed with exchange yet."
                    : "No companies match that filter."}
                </td>
              </tr>
            )}
            {groups.map((g) => (
              <DaySection
                key={g.date}
                group={g}
                today={today}
                selectedSymbol={selectedSymbol}
                onPick={setSelectedSymbol}
              />
            ))}
          </tbody>
        </table>
      </div>

      {/* Footer */}
      <LastRefreshed
        lastFetchedAt={fetchedAt}
        refreshing={loading}
        onRefresh={() => void loadData(true)}
        countSlot={`${filtered.length} across ${groups.length} day${groups.length === 1 ? "" : "s"}`}
      />
    </div>
  );
}

function SelectedBanner({
  event,
  today,
}: {
  event: EarningsEvent;
  today: string;
}): React.ReactElement {
  const relative = getRelativeDayLabel(event.date, today);
  const isAnnounced = event.status === "announced" && event.announcedTimestamp !== null;

  return (
    <div
      className="flex shrink-0 items-center gap-1.5 border-b border-border bg-muted/30 px-2 py-1 text-[11px]"
      title={event.note}
    >
      <SymbolLogo symbol={event.symbol} fallbackLetter={event.ticker.charAt(0)} />
      <span className="font-mono font-medium text-foreground">{event.ticker}</span>
      {isAnnounced ? (
        <>
          <span className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 font-mono text-[10px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/20">
            <Check className="h-2.5 w-2.5" />
            <span>{event.announcedTimestamp ? formatLocalTime(event.announcedTimestamp) : ""}</span>
          </span>
          <span className="text-muted-foreground">({formatDayLabel(event.date)})</span>
        </>
      ) : (
        <>
          <span className="text-muted-foreground">reports</span>
          <span className="font-tabular tabular-nums text-foreground">
            {formatDayLabel(event.date)}
          </span>
          {relative && (
            <span className="text-muted-foreground">· {relative}</span>
          )}
        </>
      )}
    </div>
  );
}

function DaySection({
  group,
  today,
  selectedSymbol,
  onPick,
}: {
  group: DayGroup;
  today: string;
  selectedSymbol: string | undefined;
  onPick: (symbol: string) => void;
}): React.ReactElement {
  const relative = getRelativeDayLabel(group.date, today);
  const isNear = relative === "Today" || relative === "Tomorrow";
  const announcedCount = group.events.filter((e) => e.status === "announced").length;

  return (
    <>
      <tr className="sticky z-[9]" style={{ top: HEAD_H }}>
        <td
          colSpan={2}
          className="border-y border-border bg-card px-2 py-1 text-[10px] font-medium uppercase tracking-wide"
        >
          <span className={isNear ? "text-foreground font-semibold" : "text-muted-foreground"}>
            {isNear ? `${relative} · ` : ""}
            {formatDayLabel(group.date)}
          </span>
          <span className="ml-1.5 font-normal normal-case text-muted-foreground">
            {group.events.length} compan{group.events.length === 1 ? "y" : "ies"}
            {announcedCount > 0 ? ` · ${announcedCount} announced` : ""}
          </span>
        </td>
      </tr>
      {group.events.map((e) => (
        <EventRow
          key={e.symbol}
          event={e}
          selected={e.symbol === selectedSymbol || e.ticker === selectedSymbol}
          onPick={onPick}
        />
      ))}
    </>
  );
}

function EventRow({
  event,
  selected,
  onPick,
}: {
  event: EarningsEvent;
  selected: boolean;
  onPick: (symbol: string) => void;
}): React.ReactElement {
  const rowRef = useRef<HTMLTableRowElement>(null);
  const isAnnounced = event.status === "announced" && event.announcedTimestamp !== null;

  useEffect(() => {
    if (selected) {
      rowRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [selected]);

  return (
    <tr
      ref={rowRef}
      onClick={() => onPick(event.symbol)}
      title={event.note}
      style={{ scrollMarginTop: HEAD_H + GROUP_H, scrollMarginBottom: 4 }}
      className={`cursor-pointer border-b border-border/40 transition-colors ${
        selected ? "bg-primary/10" : "hover:bg-muted/40"
      }`}
    >
      <td className="overflow-hidden border-r border-border/30 px-2 py-1 font-mono">
        <span className="flex items-center gap-1.5">
          <SymbolLogo symbol={event.symbol} fallbackLetter={event.ticker.charAt(0)} />
          <span className="truncate">{event.ticker}</span>
        </span>
      </td>
      <td className="overflow-hidden px-2 py-1 text-muted-foreground">
        <div className="flex items-center justify-between gap-1.5">
          <span className="truncate flex-1">{event.company}</span>
          {isAnnounced ? (
            <span
              className="shrink-0 inline-flex items-center gap-0.5 rounded px-1 text-[10px] font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/20"
              title={`Announced at ${event.announcedTimestamp ? formatLocalTime(event.announcedTimestamp) : ""}`}
            >
              <Check className="h-2.5 w-2.5 stroke-[2.5]" />
              <span>{event.announcedTimestamp ? formatLocalTime(event.announcedTimestamp) : ""}</span>
            </span>
          ) : (
            <span className="shrink-0 text-[10px] text-muted-foreground/50">
              Scheduled
            </span>
          )}
        </div>
      </td>
    </tr>
  );
}
