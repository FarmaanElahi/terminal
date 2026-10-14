/**
 * Earnings Calendar Widget.
 * Clean, API-first component displaying exchange-filed board-meeting results dates,
 * official outcome announcement timestamps, change percentages via Screener API,
 * and date-scoped symbol clipboard copy.
 * Zero non-null assertions (!).
 */

import {
  formatDayLabel,
  formatLocalTime,
  getIstToday,
  getRelativeDayLabel,
  parseNseDateToUtc,
  type EarningsEvent,
} from "@terminal/shared";
import { CalendarClock, Check, Copy, Search } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useWidgetChannel } from "../../../lib/widget-channel.js";
import type { WidgetProps } from "../../../types/layout.js";
import { Input } from "../../ui/input.js";
import { LastRefreshed } from "../kite/last-refreshed.js";
import { copySymbolsToClipboard } from "../screener/copy-symbols.js";
import { ScannerTransport } from "../screener/scanner-transport.js";
import type { ScanRequest, ScanResponse } from "../../../../server/scanner/types.js";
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
  const [changeMap, setChangeMap] = useState<Map<string, number>>(new Map());

  const todayIst = getIstToday();
  const todayParsed = useMemo(() => parseNseDateToUtc(todayIst), [todayIst]);
  const todayTimestamp = todayParsed ? todayParsed.timestamp : 0;
  const yesterdayTimestamp = todayTimestamp - 86_400_000;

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

  // Target symbols for change percentage: today and yesterday
  const targetSymbols = useMemo(() => {
    const syms = new Set<string>();
    for (const e of events) {
      if (e.timestamp === todayTimestamp || e.timestamp === yesterdayTimestamp) {
        syms.add(e.symbol);
      }
    }
    return Array.from(syms);
  }, [events, todayTimestamp, yesterdayTimestamp]);

  // Fetch change percentages using standard Screener API
  const fetchChangeData = useCallback(
    async (symbols: string[]) => {
      if (symbols.length === 0) {
        setChangeMap(new Map());
        return;
      }

      const req: ScanRequest = {
        market: "india",
        symbols,
        columns: [{ id: "_chg", formula: "(C - C.1) / C.1 * 100", timeframe: "1D" }],
      };

      try {
        const transport = ScannerTransport.getInstance("india");
        const data = await transport.scan(req, `earnings-${instanceId}`);
        const map = new Map<string, number>();
        const chgIdx = data.columns.indexOf("_chg");
        for (const row of data.rows) {
          const val = row.values[chgIdx !== -1 ? chgIdx : 0];
          if (typeof val === "number") {
            map.set(row.symbol, val);
            const bare = row.symbol.includes(":") ? row.symbol.split(":")[1] : row.symbol;
            if (bare) map.set(bare, val);
          }
        }
        setChangeMap(map);
      } catch {
        // Fallback to HTTP POST /api/screener/scan
        try {
          const res = await fetch("/api/screener/scan", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(req),
          });
          if (res.ok) {
            const data = (await res.json()) as ScanResponse;
            const map = new Map<string, number>();
            const chgIdx = data.columns.indexOf("_chg");
            for (const row of data.rows) {
              const val = row.values[chgIdx !== -1 ? chgIdx : 0];
              if (typeof val === "number") {
                map.set(row.symbol, val);
                const bare = row.symbol.includes(":") ? row.symbol.split(":")[1] : row.symbol;
                if (bare) map.set(bare, val);
              }
            }
            setChangeMap(map);
          }
        } catch (err) {
          console.warn("[earnings-widget] Fallback screener query error:", err);
        }
      }
    },
    [instanceId],
  );

  useEffect(() => {
    if (targetSymbols.length > 0) {
      void fetchChangeData(targetSymbols);
    }
  }, [targetSymbols, fetchChangeData]);

  const handleRefresh = useCallback(async () => {
    await loadData(true);
    if (targetSymbols.length > 0) {
      await fetchChangeData(targetSymbols);
    }
  }, [loadData, targetSymbols, fetchChangeData]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return events;
    return events.filter(
      (e) =>
        e.ticker.toLowerCase().includes(q) ||
        (e.company && e.company.toLowerCase().includes(q)),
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
            placeholder="Filter by symbol..."
            className="h-6 pl-6 text-[11px]"
          />
        </div>
      </div>

      {/* Selected symbol banner */}
      {selectedEvent && (
        <SelectedBanner
          event={selectedEvent}
          today={todayIst}
          chgPercent={
            selectedEvent.timestamp === todayTimestamp ||
            selectedEvent.timestamp === yesterdayTimestamp
              ? changeMap.get(selectedEvent.symbol) ?? changeMap.get(selectedEvent.ticker)
              : undefined
          }
        />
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
                className="whitespace-nowrap border-r border-border/30 px-2 text-left font-medium w-[100px]"
                style={{ height: HEAD_H }}
              >
                Symbol
              </th>
              <th
                className="whitespace-nowrap border-r border-border/30 px-2 text-right font-medium w-[75px]"
                style={{ height: HEAD_H }}
              >
                Chg %
              </th>
              <th className="px-2 text-right font-medium" style={{ height: HEAD_H }}>
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {groups.length === 0 && !loading && (
              <tr>
                <td colSpan={3} className="px-2 py-6 text-center text-[11px] text-muted-foreground">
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
                today={todayIst}
                todayTimestamp={todayTimestamp}
                yesterdayTimestamp={yesterdayTimestamp}
                changeMap={changeMap}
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
        onRefresh={() => void handleRefresh()}
        countSlot={`${filtered.length} across ${groups.length} day${groups.length === 1 ? "" : "s"}`}
      />
    </div>
  );
}

function SelectedBanner({
  event,
  today,
  chgPercent,
}: {
  event: EarningsEvent;
  today: string;
  chgPercent?: number | null;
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
      {typeof chgPercent === "number" && (
        <span
          className={`font-mono tabular-nums font-medium ${
            chgPercent > 0
              ? "text-emerald-500"
              : chgPercent < 0
                ? "text-rose-500"
                : "text-muted-foreground"
          }`}
        >
          {chgPercent > 0 ? "+" : ""}
          {chgPercent.toFixed(2)}%
        </span>
      )}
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
  todayTimestamp,
  yesterdayTimestamp,
  changeMap,
  selectedSymbol,
  onPick,
}: {
  group: DayGroup;
  today: string;
  todayTimestamp: number;
  yesterdayTimestamp: number;
  changeMap: Map<string, number>;
  selectedSymbol: string | undefined;
  onPick: (symbol: string) => void;
}): React.ReactElement {
  const relative = getRelativeDayLabel(group.date, today);
  const isNear = relative === "Today" || relative === "Tomorrow" || relative === "Yesterday";
  const announcedCount = group.events.filter((e) => e.status === "announced").length;
  const [copied, setCopied] = useState(false);

  const handleCopy = useCallback(
    async (e: React.MouseEvent) => {
      e.stopPropagation();
      const symbols = group.events.map((ev) => ev.symbol);
      const ok = await copySymbolsToClipboard(symbols);
      if (ok) {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }
    },
    [group.events],
  );

  return (
    <>
      <tr className="sticky z-[9]" style={{ top: HEAD_H }}>
        <td
          colSpan={3}
          className="border-y border-border bg-card px-2 py-1 text-[10px] font-medium uppercase tracking-wide"
        >
          <div className="flex items-center justify-between">
            <span className={isNear ? "text-foreground font-semibold" : "text-muted-foreground"}>
              {isNear ? `${relative} · ` : ""}
              {formatDayLabel(group.date)}
              <span className="ml-1.5 font-normal normal-case text-muted-foreground">
                {group.events.length} compan{group.events.length === 1 ? "y" : "ies"}
                {announcedCount > 0 ? ` · ${announcedCount} announced` : ""}
              </span>
            </span>

            <button
              type="button"
              onClick={handleCopy}
              title={copied ? "Copied symbols!" : `Copy all ${group.events.length} symbols for this date`}
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-normal transition-colors ${
                copied
                  ? "bg-emerald-500/10 text-emerald-500 font-medium"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 stroke-[2.5]" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
        </td>
      </tr>
      {group.events.map((e) => (
        <EventRow
          key={e.symbol}
          event={e}
          selected={e.symbol === selectedSymbol || e.ticker === selectedSymbol}
          chgPercent={
            e.timestamp === todayTimestamp || e.timestamp === yesterdayTimestamp
              ? changeMap.get(e.symbol) ?? changeMap.get(e.ticker) ?? null
              : undefined
          }
          onPick={onPick}
        />
      ))}
    </>
  );
}

function EventRow({
  event,
  selected,
  chgPercent,
  onPick,
}: {
  event: EarningsEvent;
  selected: boolean;
  chgPercent: number | null | undefined;
  onPick: (symbol: string) => void;
}): React.ReactElement {
  const rowRef = useRef<HTMLTableRowElement>(null);
  const isAnnounced = event.status === "announced" && event.announcedTimestamp !== null;

  useEffect(() => {
    if (selected) {
      rowRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [selected]);

  // Format change percentage cell
  let chgDisplay: React.ReactNode = <span className="text-muted-foreground/30">—</span>;
  if (typeof chgPercent === "number") {
    const sign = chgPercent > 0 ? "+" : "";
    const colorClass =
      chgPercent > 0
        ? "text-emerald-500"
        : chgPercent < 0
          ? "text-rose-500"
          : "text-muted-foreground";
    chgDisplay = (
      <span className={`font-mono tabular-nums font-medium ${colorClass}`}>
        {sign}
        {chgPercent.toFixed(2)}%
      </span>
    );
  } else if (chgPercent === null) {
    // Reporting today/yesterday, but screener data not loaded or unavailable
    chgDisplay = <span className="text-muted-foreground/40 font-mono text-[10px]">—</span>;
  }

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
      {/* Column 1: Symbol */}
      <td className="overflow-hidden border-r border-border/30 px-2 py-1 font-mono w-[100px]">
        <span className="flex items-center gap-1.5">
          <SymbolLogo symbol={event.symbol} fallbackLetter={event.ticker.charAt(0)} />
          <span className="truncate">{event.ticker}</span>
        </span>
      </td>

      {/* Column 2: Chg % */}
      <td className="overflow-hidden border-r border-border/30 px-2 py-1 text-right w-[75px]">
        {chgDisplay}
      </td>

      {/* Column 3: Status */}
      <td className="overflow-hidden px-2 py-1 text-right">
        {isAnnounced ? (
          <span
            className="inline-flex items-center gap-0.5 rounded px-1 text-[10px] font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/20"
            title={`Announced at ${event.announcedTimestamp ? formatLocalTime(event.announcedTimestamp) : ""}`}
          >
            <Check className="h-2.5 w-2.5 stroke-[2.5]" />
            <span>{event.announcedTimestamp ? formatLocalTime(event.announcedTimestamp) : ""}</span>
          </span>
        ) : (
          <span className="text-[10px] text-muted-foreground/50">
            Scheduled
          </span>
        )}
      </td>
    </tr>
  );
}
