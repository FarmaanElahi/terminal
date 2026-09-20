/**
 * Mini-chart widget — a virtualised grid of MiniChartTiles.
 * Displays multiple streaming charts in 1-4 columns with virtualised scrolling.
 * Supports timeframe switching, EMA overlays (10/20/50/200), linear/log scales,
 * and click-to-sync symbol channel selection.
 * Zero non-null assertions (!).
 */

import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Grid2x2,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import React, { useMemo, useRef, useState } from "react";

import { useWidgetChannel } from "../../../lib/widget-channel.js";
import { useSymbolStore } from "../../../stores/symbol-store.js";
import type { WidgetProps } from "../../../types/layout.js";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu.js";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../ui/select.js";
import { MiniChartTile } from "./mini-chart-tile.js";
import { resolveMAConfigs, type MAConfig } from "./moving-averages.js";

interface MiniChartSettings {
  timeframe?: string;
  gridColumns?: number;
  lookback?: number;
  maConfigs?: MAConfig[];
  scaleMode?: "linear" | "log";
  filterQuery?: string;
}

const DEFAULT_TIMEFRAME = "1D";
const DEFAULT_GRID_COLUMNS = 3;
const DEFAULT_LOOKBACK = 500;
const ROW_HEIGHT = 220;
const ROW_OVERSCAN = 2;

const TIMEFRAMES: ReadonlyArray<{ value: string; label: string }> = [
  { value: "1", label: "1m" },
  { value: "5", label: "5m" },
  { value: "15", label: "15m" },
  { value: "60", label: "1h" },
  { value: "240", label: "4h" },
  { value: "1D", label: "1D" },
  { value: "1W", label: "1W" },
  { value: "1M", label: "1M" },
];

const GRID_COLUMN_OPTIONS = [1, 2, 3, 4] as const;

const DEFAULT_FEATURED_SYMBOLS = [
  "NSE:NIFTY",
  "NSE:BANKNIFTY",
  "NSE:RELIANCE",
  "NSE:TCS",
  "NSE:HDFCBANK",
  "NSE:INFY",
  "NSE:ICICIBANK",
  "NSE:SBIN",
  "NSE:BHARTIARTL",
  "NSE:ITC",
  "NSE:KOTAKBANK",
  "NSE:LT",
];

export function MiniChartWidget({
  instanceId,
  settings,
  onSettingsChange,
}: WidgetProps): React.ReactElement {
  const typed = (settings ?? {}) as unknown as MiniChartSettings;
  const timeframe = typed.timeframe ?? DEFAULT_TIMEFRAME;
  const gridColumns = clampColumns(typed.gridColumns ?? DEFAULT_GRID_COLUMNS);
  const lookback = typed.lookback ?? DEFAULT_LOOKBACK;
  const maConfigs = useMemo(
    () => resolveMAConfigs(typed.maConfigs),
    [typed.maConfigs],
  );
  const scaleMode: "linear" | "log" =
    typed.scaleMode === "log" ? "log" : "linear";

  const [searchQuery, setSearchQuery] = useState(typed.filterQuery ?? "");

  // Channel link: clicking tile updates selected symbol for this channel
  const { setSelectedSymbol } = useWidgetChannel(instanceId);

  // Symbol resolution
  const allSymbols = useSymbolStore((s) => s.symbols);
  const searchStore = useSymbolStore((s) => s.search);
  const isLoaded = useSymbolStore((s) => s.isLoaded);

  const displaySymbols = useMemo<string[]>(() => {
    const q = searchQuery.trim();
    if (!q) {
      if (allSymbols.length > 0) {
        // Find featured symbols if available, else slice top symbols
        const featuredSet = new Set(DEFAULT_FEATURED_SYMBOLS);
        const presentFeatured = DEFAULT_FEATURED_SYMBOLS.filter((s) =>
          allSymbols.some((sym) => sym.s === s),
        );
        const others = allSymbols
          .filter((sym) => !featuredSet.has(sym.s))
          .slice(0, 30)
          .map((sym) => sym.s);
        const combined = [...presentFeatured, ...others];
        return combined.length > 0 ? combined : DEFAULT_FEATURED_SYMBOLS;
      }
      return DEFAULT_FEATURED_SYMBOLS;
    }

    const results = searchStore(q, undefined, undefined, 60);
    return results.map((r) => r.s);
  }, [searchQuery, allSymbols, searchStore]);

  // Virtualized row layout
  const scrollRef = useRef<HTMLDivElement>(null);
  const rowCount = Math.ceil(displaySymbols.length / gridColumns);
  const rowVirtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: ROW_OVERSCAN,
  });

  return (
    <div className="flex h-full w-full flex-col bg-background text-foreground select-none">
      {/* ─── Toolbar ─────────────────────────────────────────────── */}
      <div className="flex shrink-0 items-center gap-2 border-b border-border/50 bg-card px-2 py-1.5">
        {/* Search / Filter Input */}
        <div className="relative flex items-center max-w-[180px] flex-1">
          <Search className="absolute left-2 h-3 w-3 text-muted-foreground pointer-events-none" />
          <input
            type="text"
            placeholder="Search symbols…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-7 pl-7 pr-6 bg-background/60 rounded border border-border/50 text-[11px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary/80 transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-1.5 p-0.5 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div className="flex-1" />

        {/* Timeframe selector */}
        <Select
          value={timeframe}
          onValueChange={(v) => onSettingsChange({ timeframe: v })}
        >
          <SelectTrigger className="h-7 w-[68px] px-2 text-[11px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {TIMEFRAMES.map((tf) => (
              <SelectItem key={tf.value} value={tf.value} className="text-xs">
                {tf.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Grid columns selector */}
        <Select
          value={String(gridColumns)}
          onValueChange={(v) =>
            onSettingsChange({ gridColumns: clampColumns(Number(v)) })
          }
        >
          <SelectTrigger
            className="h-7 w-[64px] px-2 text-[11px]"
            title="Tiles per row"
          >
            <Grid2x2 className="h-3 w-3 text-muted-foreground" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {GRID_COLUMN_OPTIONS.map((n) => (
              <SelectItem key={n} value={String(n)} className="text-xs">
                {n} col{n > 1 ? "s" : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Settings Dropdown: Moving Averages & Price Scale */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              title="Configure overlays & scale"
              className="flex h-7 w-7 items-center justify-center rounded-sm border border-border/50 bg-background/50 text-muted-foreground hover:bg-background/80 hover:text-foreground transition-colors"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="text-[10px] uppercase tracking-wide text-muted-foreground">
              Moving averages
            </DropdownMenuLabel>
            {maConfigs.map((ma) => (
              <DropdownMenuCheckboxItem
                key={ma.id}
                checked={ma.enabled}
                onSelect={(e) => e.preventDefault()}
                onCheckedChange={(next) => {
                  const updated = maConfigs.map((m) =>
                    m.id === ma.id ? { ...m, enabled: next === true } : m,
                  );
                  onSettingsChange({ maConfigs: updated });
                }}
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full border border-border/40"
                  style={{ backgroundColor: ma.color }}
                />
                <span className="flex-1 truncate">
                  {ma.maType.toUpperCase()} {ma.length}
                </span>
              </DropdownMenuCheckboxItem>
            ))}

            <DropdownMenuSeparator />

            <DropdownMenuLabel className="text-[10px] uppercase tracking-wide text-muted-foreground">
              Price scale
            </DropdownMenuLabel>
            <DropdownMenuCheckboxItem
              checked={scaleMode === "linear"}
              onSelect={(e) => e.preventDefault()}
              onCheckedChange={() => onSettingsChange({ scaleMode: "linear" })}
            >
              Linear
            </DropdownMenuCheckboxItem>
            <DropdownMenuCheckboxItem
              checked={scaleMode === "log"}
              onSelect={(e) => e.preventDefault()}
              onCheckedChange={() => onSettingsChange({ scaleMode: "log" })}
            >
              Logarithmic
            </DropdownMenuCheckboxItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* ─── Body: Virtualized Tiles ──────────────────────────────── */}
      <div ref={scrollRef} className="scrollbar-thin flex-1 overflow-y-auto p-2">
        {displaySymbols.length === 0 ? (
          <div className="flex h-full items-center justify-center p-4 text-center">
            <div>
              <div className="text-xs font-medium text-foreground">
                No symbols found
              </div>
              <div className="mt-1 max-w-[240px] text-[11px] text-muted-foreground">
                Try searching for another ticker or clear the search input.
              </div>
            </div>
          </div>
        ) : (
          <div
            style={{
              position: "relative",
              height: rowVirtualizer.getTotalSize(),
            }}
          >
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const start = virtualRow.index * gridColumns;
              const rowSymbols = displaySymbols.slice(start, start + gridColumns);
              return (
                <div
                  key={virtualRow.index}
                  className="absolute left-0 right-0 grid gap-2"
                  style={{
                    top: 0,
                    height: ROW_HEIGHT,
                    transform: `translateY(${virtualRow.start}px)`,
                    gridTemplateColumns: `repeat(${gridColumns}, minmax(0, 1fr))`,
                  }}
                >
                  {rowSymbols.map((symbol) => (
                    <MiniChartTile
                      key={symbol}
                      symbol={symbol}
                      timeframe={timeframe}
                      lookback={lookback}
                      maConfigs={maConfigs}
                      scaleMode={scaleMode}
                      onSelect={setSelectedSymbol}
                    />
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function clampColumns(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_GRID_COLUMNS;
  const i = Math.floor(n);
  if (i < 1) return 1;
  if (i > 4) return 4;
  return i;
}
