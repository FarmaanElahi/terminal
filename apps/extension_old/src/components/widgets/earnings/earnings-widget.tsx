/**
 * Earnings Calendar — NSE board-meeting notices that include results,
 * grouped by date, nearest first.
 *
 * Everything shown is a date the company itself filed with the exchange, so
 * the list only reaches as far ahead as companies have filed (typically about
 * a week). It is never padded with estimates.
 *
 * Two views of the same cached data:
 *   - the banner, pinned to whatever symbol the widget's channel has selected
 *   - the full date-grouped list below it
 *
 * Clicking a row publishes the symbol on the channel, so a linked chart or DOM
 * follows along — same interaction as the screener and Kite widgets.
 */

import { CalendarClock, Search } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  formatDayLabel,
  istToday,
  relativeDayLabel,
} from "../../../lib/ist-date.js";
import type { EarningsEvent } from "../../../lib/protocol.js";
import { useWidgetChannel } from "../../../lib/widget-channel.js";
import type { WidgetProps } from "../../../types/layout.js";
import { Input } from "../../ui/input.js";
import { LastRefreshed } from "../kite/last-refreshed.js";
import { SymbolLogo } from "../symbol-logo.js";

import { useEarningsCalendar } from "./use-earnings-calendar.js";
import { useSymbolLogos } from "./use-symbol-logos.js";

/** One date's worth of events, in render order. */
interface DayGroup {
  date: string;
  events: EarningsEvent[];
}

/**
 * Column-header height, pinned to an exact pixel so the date headers can
 * stick directly beneath it. Sticky offsets need a number, and measuring
 * the `<thead>` at runtime would mean a layout pass on every render.
 */
const HEAD_H = 22;

/**
 * Date-header height. Only used as a `scroll-margin` allowance so a
 * keyboard-selected row clears both sticky rows above it.
 */
const GROUP_H = 22;

export function EarningsWidget(props: WidgetProps): React.ReactElement {
  const { events, fetchedAt, loading, error, refresh } = useEarningsCalendar();
  const { selectedSymbol, setSelectedSymbol } = useWidgetChannel(props.instanceId);
  const [query, setQuery] = useState("");

  // Recomputed per render rather than held in state: the widget can stay
  // mounted across midnight, and a stale "today" would mislabel every group.
  const today = istToday();

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q === "") return events;
    return events.filter(
      (e) =>
        e.ticker.toLowerCase().includes(q) || e.company.toLowerCase().includes(q),
    );
  }, [events, query]);

  const groups = useMemo(() => groupByDate(filtered), [filtered]);

  // Logos come from the screener's symbol-universe cache — the NSE feed has
  // none. A miss just yields a letter avatar, so an unsynced market degrades
  // rather than breaking.
  const allSymbols = useMemo(() => events.map((e) => e.symbol), [events]);
  const logos = useSymbolLogos(allSymbols);

  // Keyboard nav mirrors the screener: Arrow ±1, Page ±10, Home/End to the
  // ends. `filtered` is already flat and in display order, so index maths
  // steps straight past the date headers without any special-casing.
  const moveSelection = useCallback(
    (offset: number) => {
      if (filtered.length === 0) return;
      const current =
        selectedSymbol === undefined
          ? -1
          : filtered.findIndex((e) => e.symbol === selectedSymbol);
      // Nothing selected yet: Down starts at the top, Up starts at the end.
      const start = current === -1 ? (offset > 0 ? -1 : filtered.length) : current;
      const next = Math.min(Math.max(start + offset, 0), filtered.length - 1);
      const hit = filtered[next];
      if (hit !== undefined) setSelectedSymbol(hit.symbol);
    },
    [filtered, selectedSymbol, setSelectedSymbol],
  );

  const selectAbsolute = useCallback(
    (idx: number) => {
      if (filtered.length === 0) return;
      const hit = filtered[Math.min(Math.max(idx, 0), filtered.length - 1)];
      if (hit !== undefined) setSelectedSymbol(hit.symbol);
    },
    [filtered, setSelectedSymbol],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      // Let the filter input keep its own arrow/Home/End behaviour.
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      switch (e.key) {
        case "ArrowDown":
          e.preventDefault();
          moveSelection(1);
          return;
        case "ArrowUp":
          e.preventDefault();
          moveSelection(-1);
          return;
        case "PageDown":
          e.preventDefault();
          moveSelection(10);
          return;
        case "PageUp":
          e.preventDefault();
          moveSelection(-10);
          return;
        case "Home":
          e.preventDefault();
          selectAbsolute(0);
          return;
        case "End":
          e.preventDefault();
          selectAbsolute(filtered.length - 1);
          return;
        default:
          return;
      }
    },
    [filtered.length, moveSelection, selectAbsolute],
  );

  // The selected symbol's own filed date, for the pinned banner. `events` is
  // already forward-only, so a hit here is always still upcoming.
  const selectedEvent = useMemo(
    () =>
      selectedSymbol === undefined
        ? undefined
        : events.find((e) => e.symbol === selectedSymbol),
    [events, selectedSymbol],
  );

  return (
    // `tabIndex` + `outline-none` match the screener root: click the widget
    // once, then arrow through it.
    <div
      className="flex h-full w-full flex-col outline-none"
      tabIndex={0}
      onKeyDown={handleKeyDown}
    >
      <div className="flex items-center gap-2 border-b border-border bg-topbar px-2 py-1">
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

      {selectedEvent !== undefined ? (
        <SelectedBanner
          event={selectedEvent}
          today={today}
          logoid={logos.get(selectedEvent.symbol)}
        />
      ) : null}

      {error !== null ? (
        <div className="px-2 py-2 text-[11px] text-destructive">{error}</div>
      ) : null}

      <div className="flex-1 overflow-auto">
        <table className="w-full text-xs">
          {/* Header styling mirrors the screener's `<thead>` exactly so the
              two tables read as one system when docked side by side. */}
          <thead className="sticky top-0 z-10 bg-card text-[10px] uppercase tracking-wide text-muted-foreground">
            <tr className="border-b border-border">
              <th
                className="whitespace-nowrap border-r border-border/30 px-2 text-left font-medium"
                style={{ height: HEAD_H }}
              >
                Symbol
              </th>
              <th className="px-2 text-left font-medium" style={{ height: HEAD_H }}>
                Company
              </th>
            </tr>
          </thead>
          <tbody>
            {groups.length === 0 && !loading ? (
              <tr>
                <td
                  colSpan={2}
                  className="px-2 py-6 text-center text-[11px] text-muted-foreground"
                >
                  {events.length === 0
                    ? "No results dates filed with NSE yet."
                    : "No companies match that filter."}
                </td>
              </tr>
            ) : null}
            {groups.map((g) => (
              <DaySection
                key={g.date}
                group={g}
                today={today}
                logos={logos}
                selectedSymbol={selectedSymbol}
                onPick={setSelectedSymbol}
              />
            ))}
          </tbody>
        </table>
      </div>

      <LastRefreshed
        lastFetchedAt={fetchedAt}
        refreshing={loading}
        onRefresh={refresh}
        countSlot={`${String(filtered.length)} across ${String(groups.length)} day${
          groups.length === 1 ? "" : "s"
        }`}
      />
    </div>
  );
}

/**
 * Pinned summary for the channel's current symbol. Rendered only when that
 * symbol has a filed future date — a company that has already reported, or one
 * that has not filed yet, shows nothing rather than a misleading past date.
 */
function SelectedBanner({
  event,
  today,
  logoid,
}: {
  event: EarningsEvent;
  today: string;
  logoid: string | undefined;
}): React.ReactElement {
  const relative = relativeDayLabel(event.date, today);
  return (
    <div
      className="flex shrink-0 items-center gap-1.5 border-b border-border bg-muted/30 px-2 py-1 text-[11px]"
      title={event.note}
    >
      <SymbolLogo logoid={logoid} fallbackLetter={event.ticker.charAt(0)} />
      <span className="font-mono font-medium text-foreground">{event.ticker}</span>
      <span className="text-muted-foreground">reports</span>
      <span className="font-tabular tabular-nums text-foreground">
        {formatDayLabel(event.date)}
      </span>
      {relative !== null ? (
        <span className="text-muted-foreground">· {relative}</span>
      ) : null}
    </div>
  );
}

function DaySection({
  group,
  today,
  logos,
  selectedSymbol,
  onPick,
}: {
  group: DayGroup;
  today: string;
  logos: Map<string, string>;
  selectedSymbol: string | undefined;
  onPick: (symbol: string) => void;
}): React.ReactElement {
  const relative = relativeDayLabel(group.date, today);
  // "Today"/"Tomorrow" carry the emphasis; further-out days lead with the date
  // itself, since "in 6 days" is the less useful half of the label there.
  const isNear = relative === "Today" || relative === "Tomorrow";
  return (
    <>
      {/* Pinned beneath the column header, so the date the visible rows
          belong to stays on screen while scrolling a busy day — peak days
          run 150-250 companies. Sticky sits on the `<tr>` rather than the
          cell: the table inherits `border-collapse: collapse` from
          Tailwind's preflight (the screener relies on it for its row
          borders), and row-level sticky is the reliable combination in
          Chrome. Background and borders stay on the cell so they paint. */}
      <tr className="sticky z-[9]" style={{ top: HEAD_H }}>
        <td
          colSpan={2}
          className="border-y border-border bg-card px-2 py-1 text-[10px] font-medium uppercase tracking-wide"
        >
          <span className={isNear ? "text-foreground" : "text-muted-foreground"}>
            {isNear ? `${relative ?? ""} · ` : ""}
            {formatDayLabel(group.date)}
          </span>
          <span className="ml-1.5 font-normal normal-case text-muted-foreground">
            {group.events.length} compan{group.events.length === 1 ? "y" : "ies"}
          </span>
        </td>
      </tr>
      {group.events.map((e) => (
        <EventRow
          key={e.symbol}
          event={e}
          logoid={logos.get(e.symbol)}
          selected={e.symbol === selectedSymbol}
          onPick={onPick}
        />
      ))}
    </>
  );
}

function EventRow({
  event,
  logoid,
  selected,
  onPick,
}: {
  event: EarningsEvent;
  logoid: string | undefined;
  selected: boolean;
  onPick: (symbol: string) => void;
}): React.ReactElement {
  const rowRef = useRef<HTMLTableRowElement>(null);

  // Keep the selected row on screen when the selection moves by keyboard —
  // or when another widget on the channel picks the symbol. `block: "nearest"`
  // is a no-op when the row is already fully visible, so clicking a visible
  // row never jolts the list.
  useEffect(() => {
    if (!selected) return;
    rowRef.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  return (
    <tr
      ref={rowRef}
      onClick={() => onPick(event.symbol)}
      title={event.note}
      // `scroll-margin` keeps `scrollIntoView` from tucking the row under
      // the two stacked sticky headers (column header + date header),
      // which it has no way to know about.
      style={{ scrollMarginTop: HEAD_H + GROUP_H, scrollMarginBottom: 4 }}
      className={`cursor-pointer border-b border-border/40 ${
        selected ? "bg-primary/10" : "hover:bg-muted/40"
      }`}
    >
      {/* `font-mono` + logo chip + `border-r border-border/30` match the
          screener's symbol cell, so tickers line up between the two. */}
      <td className="overflow-hidden border-r border-border/30 px-2 py-1 font-mono">
        <span className="flex items-center gap-1.5">
          <SymbolLogo logoid={logoid} fallbackLetter={event.ticker.charAt(0)} />
          <span className="truncate">{event.ticker}</span>
        </span>
      </td>
      <td className="overflow-hidden px-2 py-1 text-muted-foreground">
        <span className="flex items-baseline gap-1">
          <span className="truncate">{event.company}</span>
          {event.extras.length > 0 ? (
            <span className="shrink-0 whitespace-nowrap text-[10px] text-primary">
              + {event.extras.join(", ")}
            </span>
          ) : null}
        </span>
      </td>
    </tr>
  );
}

/** Events arrive sorted by date, so a single pass builds the groups in order. */
function groupByDate(events: EarningsEvent[]): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const e of events) {
    const last = groups[groups.length - 1];
    if (last !== undefined && last.date === e.date) last.events.push(e);
    else groups.push({ date: e.date, events: [e] });
  }
  return groups;
}
