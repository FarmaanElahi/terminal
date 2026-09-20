/**
 * Mini-chart widget — a virtualised grid of `MiniChartTile`s driven by a
 * watchlist (system / simple / color / combo). Each tile streams its
 * bars directly from `bus.subscribeBars` so the chart never goes
 * through the screener's bounded ring-buffer cache.
 *
 * Layout & resize:
 *
 *   - The grid uses `@tanstack/react-virtual` for **row-level**
 *     virtualisation. With `gridColumns` tiles per row, only the rows
 *     in (and a few above/below) the viewport are mounted. Off-screen
 *     tiles unmount and dispose their bar / quote subscriptions; on
 *     scroll-back the bus client returns the same upstream `chart_create`
 *     because of its ref-counting, so the snap-back is fast.
 *
 *   - Row height is fixed at `ROW_HEIGHT` (220 px). Tile width follows
 *     `1fr` per column inside a CSS grid with `repeat(cols, 1fr)`.
 *
 * Click semantics:
 *
 *   - Clicking a tile body calls `useWidgetChannel.setSelectedSymbol(s)`,
 *     which writes the symbol onto the widget's channel context and
 *     publishes to the TradingView bridge — same path the screener
 *     uses for row selection. So the user can use the mini-chart grid
 *     as a visual symbol picker for any sibling chart pane.
 */

import { useVirtualizer } from "@tanstack/react-virtual";
import type { List } from "@terminal/shared";
import {
  ChevronDown,
  Grid2x2,
  List as ListIcon,
  SlidersHorizontal,
} from "lucide-react";
import type React from "react";
import { useMemo, useRef, useState } from "react";

import { useWidgetChannel } from "../../../lib/widget-channel.js";
import { usePrefsStore } from "../../../stores/prefs-store.js";
import type { WidgetProps } from "../../../types/layout.js";
import { CreateAlertDialog } from "../alerts/create-alert-dialog.js";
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
import { getBuiltInLists, isBuiltInListId } from "../screener/built-in-lists.js";
import { ListSelectionDialog } from "../screener/list-selection-dialog.js";
import type { ScreenerColumn } from "../screener/types.js";
import { useScreenerData } from "../screener/use-screener-data.js";

import { MiniChartTile } from "./mini-chart-tile.js";
import { resolveMAConfigs, type MAConfig } from "./moving-averages.js";

interface MiniChartSettings {
  listId?: string | null;
  timeframe?: string;
  /** 2 / 3 / 4 — how many tiles per row. */
  gridColumns?: number;
  /** Lookback per tile, in bars. Default 500 (≈ 2 yr daily, ~8 trading days at 5m). */
  lookback?: number;
  /** Persisted MA overlay configs. Defaults to EMA 10/20/50/200 with the
   *  user-specified palette (orange/green/red/blue). */
  maConfigs?: MAConfig[];
  /** Price-axis scale mode. `"linear"` (default) or `"log"`. */
  scaleMode?: "linear" | "log";
}

const DEFAULT_TIMEFRAME = "1D";
const DEFAULT_GRID_COLUMNS = 3;
const DEFAULT_LOOKBACK = 500;
const ROW_HEIGHT = 220;
/** Show this row + 2 above + 2 below to keep scroll smooth. */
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

/**
 * Module-level constant — `useScreenerData(listId, [], null, false)` would
 * otherwise hand the hook a fresh empty array per render. The hook
 * memoises `compiled` against the columns reference, so a fresh array
 * means a fresh `compiled`, which means the build effect's dep set
 * changes every render and `setComputed` re-fires in a loop (React
 * error #185 — "maximum update depth exceeded"). Sharing one array
 * across all renders keeps `compiled` stable.
 */
const EMPTY_COLUMNS: ScreenerColumn[] = [];

export function MiniChartWidget({
  instanceId,
  settings,
  onSettingsChange,
}: WidgetProps): React.ReactElement {
  const typed = settings as unknown as MiniChartSettings;
  const listId = typed.listId ?? null;
  const timeframe = typed.timeframe ?? DEFAULT_TIMEFRAME;
  const gridColumns = clampColumns(typed.gridColumns ?? DEFAULT_GRID_COLUMNS);
  const lookback = typed.lookback ?? DEFAULT_LOOKBACK;
  const maConfigs = useMemo(
    () => resolveMAConfigs(typed.maConfigs),
    [typed.maConfigs],
  );
  const scaleMode: "linear" | "log" =
    typed.scaleMode === "log" ? "log" : "linear";

  // Click-to-select wires through the channel system: clicking a tile
  // sets the active symbol on this widget's channel, which the screener,
  // any other charts, and the TV bridge all listen for.
  const { setSelectedSymbol } = useWidgetChannel(instanceId);

  // Symbol resolution — leverage the screener's logic (handles cache /
  // scan / combo / simple / color). Empty columns + no sort + no filters
  // means we only pay for the universe resolution; no formula passes,
  // no buildRow churn.
  const data = useScreenerData(listId, EMPTY_COLUMNS, null, false);
  const symbols = useMemo(
    () => data.rows.map((r) => r.symbol),
    [data.rows],
  );

  // List picker
  const userLists = usePrefsStore((s) => s.lists);
  const builtIns = useMemo(() => getBuiltInLists(), []);
  const allLists = useMemo<List[]>(
    () => [...userLists, ...builtIns],
    [userLists, builtIns],
  );
  const selectedList = useMemo(() => {
    if (listId === null) return null;
    if (isBuiltInListId(listId)) {
      return builtIns.find((l) => l.id === listId) ?? null;
    }
    return userLists.find((l) => l.id === listId) ?? null;
  }, [listId, userLists, builtIns]);
  void allLists; // referenced for completeness; List dialog reads from prefs/builtins itself

  const [listDialogOpen, setListDialogOpen] = useState(false);

  // "Create alert from chart" flow — when the user clicks the bell on a
  // tile header, we open the create-alert dialog seeded with that
  // tile's symbol, last price, and the widget's current timeframe.
  const [alertDraft, setAlertDraft] = useState<{
    symbol: string;
    formula: string;
    timeframe: string;
  } | null>(null);

  // Virtualised row of `gridColumns` tiles.
  const scrollRef = useRef<HTMLDivElement>(null);
  const rowCount = Math.ceil(symbols.length / gridColumns);
  const rowVirtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: ROW_OVERSCAN,
  });

  return (
    <div className="flex h-full w-full flex-col bg-background">
      {/* ─── Toolbar ─────────────────────────────────────────────── */}
      <div className="flex shrink-0 items-center gap-2 border-b border-border bg-card px-2 py-1.5">
        {/* List picker */}
        <button
          type="button"
          onClick={() => setListDialogOpen(true)}
          className="flex h-7 items-center gap-1.5 rounded-sm border border-border/50 bg-background/50 px-2.5 text-xs font-medium text-foreground hover:bg-background/80"
        >
          {selectedList?.type === "color" &&
          typeof selectedList.color === "string" &&
          selectedList.color.length > 0 ? (
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full border border-border/60"
              style={{ backgroundColor: selectedList.color }}
            />
          ) : (
            <ListIcon className="h-3.5 w-3.5 text-primary" />
          )}
          <span className="max-w-[140px] truncate">
            {selectedList?.name ?? "Select List"}
          </span>
          <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
        </button>

        <div className="flex-1" />

        {/* Timeframe */}
        <Select
          value={timeframe}
          onValueChange={(v) => onSettingsChange({ timeframe: v })}
        >
          <SelectTrigger className="h-7 w-[72px] px-2 text-[11px]">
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

        {/* Grid columns */}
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
                {n} cols
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Configure dropdown — MA toggles + scale mode. Persist on every
            click so the user's preference survives a layout reload. */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              title="Configure overlays"
              className="flex h-7 w-7 items-center justify-center rounded-sm border border-border/50 bg-background/50 text-muted-foreground hover:bg-background/80 hover:text-foreground"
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
                // Keep the menu open so the user can flip several MAs at
                // once without re-opening the dropdown each time.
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
              onCheckedChange={() =>
                onSettingsChange({ scaleMode: "linear" })
              }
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

      {/* ─── Body ────────────────────────────────────────────────── */}
      <div ref={scrollRef} className="scrollbar-thin flex-1 overflow-y-auto">
        {data.status === "idle" || listId === null ? (
          <Empty title="Pick a list" body="Select a watchlist to see charts." />
        ) : data.status === "loading" ? (
          <Empty title="Loading…" body="Resolving the universe." />
        ) : data.status === "empty" ? (
          <Empty title="No symbols" body="The list resolved to zero symbols." />
        ) : data.status === "error" ? (
          <Empty
            title="Could not load"
            body={data.error ?? "Unknown error"}
            tone="destructive"
          />
        ) : (
          <div
            // The virtualizer needs a fixed-height inner element so the
            // browser knows the total scroll length. Each row is then
            // absolutely positioned at its own offset.
            style={{
              position: "relative",
              height: rowVirtualizer.getTotalSize(),
            }}
          >
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const start = virtualRow.index * gridColumns;
              const rowSymbols = symbols.slice(start, start + gridColumns);
              return (
                <div
                  key={virtualRow.index}
                  className="absolute left-0 right-0 grid gap-2 px-2"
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
                      onCreateAlert={(s, price, tf) => {
                        // Round to 2 dp so the seed formula reads cleanly
                        // (e.g. `C > 1450.25` not `1450.249987`).
                        const rounded =
                          typeof price === "number"
                            ? Math.round(price * 100) / 100
                            : null;
                        setAlertDraft({
                          symbol: s,
                          timeframe: tf,
                          formula:
                            rounded !== null ? `C > ${rounded}` : "C > 0",
                        });
                      }}
                    />
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ListSelectionDialog
        open={listDialogOpen}
        onOpenChange={setListDialogOpen}
        selectedId={listId}
        onSelect={(id) => onSettingsChange({ listId: id })}
      />

      <CreateAlertDialog
        open={alertDraft !== null}
        defaultSymbol={alertDraft?.symbol}
        defaultFormula={alertDraft?.formula}
        defaultTimeframe={alertDraft?.timeframe}
        onClose={() => setAlertDraft(null)}
      />
    </div>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────

function clampColumns(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_GRID_COLUMNS;
  const i = Math.floor(n);
  if (i < 1) return 1;
  if (i > 4) return 4;
  return i;
}

function Empty({
  title,
  body,
  tone,
}: {
  title: string;
  body: string;
  tone?: "destructive";
}): React.ReactElement {
  return (
    <div className="flex h-full items-center justify-center p-4 text-center">
      <div>
        <div
          className={`text-xs font-medium ${
            tone === "destructive" ? "text-destructive" : "text-foreground"
          }`}
        >
          {title}
        </div>
        <div className="mt-1 max-w-[260px] text-[11px] text-muted-foreground">
          {body}
        </div>
      </div>
    </div>
  );
}
