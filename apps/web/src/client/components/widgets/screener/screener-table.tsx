import { useVirtualizer } from "@tanstack/react-virtual";
import type { List } from "@terminal/shared";
import type React from "react";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { ContextMenu, ContextMenuTrigger } from "../../ui/context-menu";
import { SymbolLogo } from "../symbol-logo";
import { ColorRibbon } from "./color-ribbon";
import { ColumnHeader, FlaggedSortHeader } from "./column-header";
import { RowContextMenuContent } from "./row-context-menu";
import {
  effectiveColumnWidth,
  formatCellState,
  formatValue,
  isNumericColumn,
  OVERSCAN,
  RIBBON_COLUMN_WIDTH,
  ROW_HEIGHT,
  valueColourClass,
} from "./screener-formatting";
import type {
  ColumnValue,
  ScreenerColumn,
  ScreenerSort,
  SortDirection,
} from "./types";
import type { ScreenerRow } from "./use-screener-data";

export interface ScreenerTableProps {
  rows: ScreenerRow[];
  columns: ScreenerColumn[];
  sort: ScreenerSort;
  partitionIndex: number;
  sortVersion: number;
  onSortClick: (columnId: string) => void;
  onSortFlagged: (direction: SortDirection | null) => void;
  onEditColumn: (column: ScreenerColumn) => void;
  onRemoveColumn: (columnId: string) => void;
  onResizeColumn: (columnId: string, width: number) => void;
  onReorderColumns: (nextColumnIds: string[]) => void;
  colorLists: ReadonlyArray<List>;
  colorMembership: ReadonlyMap<string, List>;
  selectedSymbol: string | undefined;
  selectedSymbols: ReadonlySet<string>;
  onSelectReplace: (symbol: string) => void;
  onSelectToggle: (symbol: string) => void;
  onSelectRange: (symbol: string) => void;
  onRowContextMenu: (symbol: string) => void;
  targetLists: ReadonlyArray<List>;
  onVisibleSymbolsChange?: (symbols: ReadonlyArray<string>) => void;
  onCreateAlert?: (symbol: string) => void;
}

/**
 * Throttle interval for the stable-symbols layer (ms).
 *
 * Filter membership and row ordering are held stable between candle-data
 * updates (scan poll cadence, typically ≥10 s). The stableSymbols snapshot
 * refreshes at most every STABLE_REFRESH_MS so that a burst of membership
 * changes (e.g. several symbols added to the watchlist at once) doesn't
 * cause multiple virtualizer remeasures and scroll jumps within a short
 * window. Set conservatively at 500 ms — well below the scan cadence and
 * imperceptible to the user as a lag on watchlist edits.
 */
const STABLE_REFRESH_MS = 500;

/**
 * High-performance virtualized screener and watchlist table.
 *
 * Stable-view layer (stableSymbols):
 *   The `rows` prop arrives pre-filtered and pre-sorted from the data hook.
 *   Even though quote ticks no longer trigger filter re-runs (see use-screener-data),
 *   list-membership changes (symbol add/remove) and candle-driven filter updates
 *   (scan poll) still produce a new `rows` array, which would make the virtualizer
 *   remeasure and jump the scroll position. `stableSymbols` decouples display
 *   order/membership from the live `rows` reference:
 *
 *   - Membership updates are throttled to STABLE_REFRESH_MS so rapid bursts
 *     (e.g. paste-adding multiple symbols) don't churn the virtualizer.
 *   - Structural changes (sort click, column add/remove) force-apply immediately.
 *   - Cell values stay live because each visible row is looked up from the
 *     current `rows` prop via `liveBySymbol` on every render — only the symbol
 *     order / membership array is held stable.
 *   - A scroll-anchor is captured before each stableSymbols rotation and
 *     restored via useLayoutEffect so the row at the top of the viewport stays
 *     put (prevents the "table jumps" symptom on watchlist edits).
 */
export function ScreenerTable({
  rows,
  columns,
  sort,
  partitionIndex,
  sortVersion,
  onSortClick,
  onSortFlagged,
  onEditColumn,
  onRemoveColumn,
  colorLists,
  colorMembership,
  selectedSymbol,
  selectedSymbols,
  onSelectReplace,
  onSelectToggle,
  onSelectRange,
  onRowContextMenu,
  targetLists,
  onResizeColumn,
  onReorderColumns,
  onVisibleSymbolsChange,
  onCreateAlert,
}: ScreenerTableProps): React.ReactElement {
  const [resizing, setResizing] = useState<{
    columnId: string;
    width: number;
  } | null>(null);

  const handleColumnDrop = useCallback(
    (fromId: string, toId: string) => {
      if (fromId === toId) return;
      const ids = columns.map((c) => c.id);
      const fromIdx = ids.indexOf(fromId);
      const toIdx = ids.indexOf(toId);
      if (fromIdx === -1 || toIdx === -1) return;
      const next = [...ids];
      const moved = next.splice(fromIdx, 1)[0];
      if (moved !== undefined) {
        next.splice(toIdx, 0, moved);
        onReorderColumns(next);
      }
    },
    [columns, onReorderColumns],
  );

  const scrollRef = useRef<HTMLDivElement>(null);

  // ── Stable-symbols layer ──────────────────────────────────────────────────

  const [stableSymbols, setStableSymbols] = useState<string[]>(() =>
    rows.map((r) => r.symbol),
  );
  // Mirror for sync reads inside scroll-anchor callback (which fires
  // from a timer and cannot close over stale state).
  const stableSymbolsRef = useRef(stableSymbols);
  stableSymbolsRef.current = stableSymbols;

  const lastApplyRef = useRef<number>(0);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const pendingApplyRef = useRef<number | null>(null);

  // Scroll-anchor: capture the symbol at the top of the viewport before a
  // stableSymbols rotation, restore its pixel offset afterwards so the user
  // doesn't see the table jump.
  const scrollAnchorRef = useRef<{
    symbol: string;
    offsetWithinRow: number;
  } | null>(null);
  // Milliseconds since the last user-initiated scroll event. Anchor restore
  // is skipped for 150 ms after a scroll so we don't fight the user's input.
  const lastUserScrollAtRef = useRef<number>(0);
  // One-shot flag: the next anchor restore should snap to scrollTop=0 instead
  // (set when the user clicks a sort header so the new top-ranked row is shown).
  const suppressAnchorOnceRef = useRef(false);

  const captureScrollAnchor = useCallback(() => {
    const el = scrollRef.current;
    if (el === null) return;
    const liveStable = stableSymbolsRef.current;
    if (liveStable.length === 0) return;
    const idx = Math.max(0, Math.floor(el.scrollTop / ROW_HEIGHT));
    const sym = liveStable[Math.min(idx, liveStable.length - 1)];
    if (sym === undefined) return;
    scrollAnchorRef.current = {
      symbol: sym,
      offsetWithinRow: el.scrollTop - idx * ROW_HEIGHT,
    };
  }, []);

  const applyStableSymbols = useCallback(() => {
    captureScrollAnchor();
    setStableSymbols((prev) => {
      const liveRows = rowsRef.current;
      const next = liveRows.map((r) => r.symbol);
      // Bail early when order + membership haven't changed to avoid a
      // virtualizer remeasure and a spurious scroll-anchor restore.
      if (prev.length === next.length) {
        let same = true;
        for (let i = 0; i < next.length; i++) {
          if (prev[i] !== next[i]) {
            same = false;
            break;
          }
        }
        if (same) {
          scrollAnchorRef.current = null;
          return prev;
        }
      }
      return next;
    });
    lastApplyRef.current = performance.now();
  }, [captureScrollAnchor]);

  // Force-apply on structural changes: sort click and column add/remove/reorder.
  // These must take effect immediately (the user explicitly requested a change),
  // not wait out the throttle window.
  // Keyed on a stable string so the parent rebuilding `columns` via `.filter`
  // on every render (new array identity per tick) doesn't trigger a spurious apply.
  const columnsKey = useMemo(
    () => columns.map((c) => c.id).join("|"),
    [columns],
  );
  useEffect(() => {
    if (pendingApplyRef.current !== null) {
      window.clearTimeout(pendingApplyRef.current);
      pendingApplyRef.current = null;
    }
    applyStableSymbols();
    // columnsKey / sort are the structural change signals; applyStableSymbols
    // is stable (useCallback with no deps that change per tick).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columnsKey, sort]);

  // Throttled apply for candle-driven membership changes (scan poll, watchlist
  // symbol add/remove). Schedules at most one apply per STABLE_REFRESH_MS so a
  // burst of changes (e.g. paste-adding 20 symbols) collapses to one remeasure.
  useEffect(() => {
    if (pendingApplyRef.current !== null) return;
    const elapsed = performance.now() - lastApplyRef.current;
    const wait = Math.max(0, STABLE_REFRESH_MS - elapsed);
    pendingApplyRef.current = window.setTimeout(() => {
      pendingApplyRef.current = null;
      applyStableSymbols();
    }, wait);
  }, [rows, applyStableSymbols]);

  // Cleanup pending timeout on unmount.
  useEffect(
    () => () => {
      if (pendingApplyRef.current !== null) {
        window.clearTimeout(pendingApplyRef.current);
        pendingApplyRef.current = null;
      }
    },
    [],
  );

  // Track user-initiated scrolls so anchor restoration can bail out when
  // the user is actively scrolling — we don't want to snap their viewport back.
  useEffect(() => {
    const el = scrollRef.current;
    if (el === null) return;
    const onScroll = (): void => {
      lastUserScrollAtRef.current = performance.now();
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  // Anchor restore: after stableSymbols flips, the symbol at the top of the
  // viewport may now live at a different index → its pixel offset shifts →
  // user sees the table "jump". Re-apply the captured offset so the anchor
  // symbol stays put.
  // useLayoutEffect (not useEffect) so the scrollTop write happens before
  // paint — otherwise the user briefly sees the jumped frame.
  useLayoutEffect(() => {
    const anchor = scrollAnchorRef.current;
    scrollAnchorRef.current = null;
    const el = scrollRef.current;
    if (suppressAnchorOnceRef.current) {
      suppressAnchorOnceRef.current = false;
      if (el !== null) el.scrollTop = 0;
      return;
    }
    if (anchor === null || el === null) return;
    // Don't fight an active user scroll (150 ms grace window).
    if (performance.now() - lastUserScrollAtRef.current < 150) return;
    const newIdx = stableSymbols.indexOf(anchor.symbol);
    if (newIdx === -1) return;
    el.scrollTop = newIdx * ROW_HEIGHT + anchor.offsetWithinRow;
  }, [stableSymbols]);

  // Build a symbol → live row map so displayRows can serve stable order with
  // live data (values update every tick via quoteVersion in the data hook).
  const liveBySymbol = useMemo(() => {
    const m = new Map<string, ScreenerRow>();
    for (const r of rows) m.set(r.symbol, r);
    return m;
  }, [rows]);

  // Display rows = stable symbol order, live cell data. Symbols that have
  // genuinely left `rows` (list switch mid-scroll) are skipped silently.
  const displayRows = useMemo<ScreenerRow[]>(() => {
    const out: ScreenerRow[] = [];
    for (const sym of stableSymbols) {
      const r = liveBySymbol.get(sym);
      if (r !== undefined) out.push(r);
    }
    return out;
  }, [stableSymbols, liveBySymbol]);

  // ── Virtualizer ───────────────────────────────────────────────────────────

  const virtualizer = useVirtualizer({
    count: displayRows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: OVERSCAN,
  });

  // Auto-scroll selected row into view on keyboard nav.
  // Depends only on selectedSymbol so quote ticks don't trigger a scroll.
  useEffect(() => {
    if (selectedSymbol === undefined) return;
    const idx = displayRows.findIndex((r) => r.symbol === selectedSymbol);
    if (idx === -1) return;
    virtualizer.scrollToIndex(idx, { align: "auto", behavior: "auto" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSymbol]);

  // Sort click → snap to top and suppress the next anchor restore so the
  // new top-ranked row is visible immediately.
  useEffect(() => {
    if (sortVersion === 0) return;
    suppressAnchorOnceRef.current = true;
    const el = scrollRef.current;
    if (el !== null) el.scrollTop = 0;
  }, [sortVersion]);

  const virtualItems = virtualizer.getVirtualItems();
  const totalSize = virtualizer.getTotalSize();

  // Push visible symbols to the data hook for WS quote subscription scoping.
  const visibleKey = useMemo(() => {
    const out: string[] = [];
    for (const v of virtualItems) {
      const r = displayRows[v.index];
      if (r !== undefined) out.push(r.symbol);
    }
    return out.join(",");
  }, [virtualItems, displayRows]);

  useEffect(() => {
    if (onVisibleSymbolsChange === undefined) return;
    const handle = window.setTimeout(() => {
      onVisibleSymbolsChange(visibleKey === "" ? [] : visibleKey.split(","));
    }, 100);
    return () => window.clearTimeout(handle);
  }, [visibleKey, onVisibleSymbolsChange]);

  const paddingTop =
    virtualItems.length > 0 && virtualItems[0] !== undefined
      ? virtualItems[0].start
      : 0;

  const lastVirtualItem =
    virtualItems.length > 0
      ? virtualItems[virtualItems.length - 1]
      : undefined;

  const paddingBottom =
    lastVirtualItem !== undefined ? totalSize - lastVirtualItem.end : 0;

  const totalCols = columns.length + 1;

  const colWidths = useMemo(
    () =>
      columns.map((c) =>
        resizing !== null && resizing.columnId === c.id
          ? resizing.width
          : effectiveColumnWidth(c),
      ),
    [columns, resizing],
  );

  return (
    <div
      ref={scrollRef}
      className="scrollbar-thin h-full w-full overflow-auto"
      style={{ minHeight: 0 }}
    >
      <table
        className="border-collapse font-tabular text-xs"
        style={{
          tableLayout: "fixed",
          width: "max-content",
          minWidth: "100%",
        }}
      >
        <colgroup>
          <col style={{ width: RIBBON_COLUMN_WIDTH }} />
          {columns.map((col, i) => (
            <col
              key={col.id}
              style={{ width: colWidths[i] ?? effectiveColumnWidth(col) }}
            />
          ))}
        </colgroup>
        <thead className="sticky top-0 z-10 bg-card text-[10px] uppercase tracking-wide text-muted-foreground">
          <tr className="border-b border-border">
            <FlaggedSortHeader
              direction={sort.flagged}
              onSortFlagged={onSortFlagged}
            />
            {columns.map((col) => (
              <ColumnHeader
                key={col.id}
                column={col}
                sortDirection={
                  sort.column !== null && sort.column.columnId === col.id
                    ? sort.column.direction
                    : null
                }
                onSortClick={onSortClick}
                onEdit={onEditColumn}
                onRemove={onRemoveColumn}
                onResizeStart={(width) =>
                  setResizing({ columnId: col.id, width })
                }
                onResizePreview={(width) =>
                  setResizing({ columnId: col.id, width })
                }
                onResizeCommit={(width) => {
                  onResizeColumn(col.id, width);
                  setResizing(null);
                }}
                onReorderDrop={handleColumnDrop}
              />
            ))}
          </tr>
        </thead>
        <tbody>
          {paddingTop > 0 ? (
            <tr aria-hidden style={{ height: paddingTop }}>
              <td colSpan={totalCols} style={{ padding: 0, border: 0 }} />
            </tr>
          ) : null}
          {virtualItems.map((vi) => {
            const row = displayRows[vi.index];
            if (row === undefined) return null;
            return (
              <Row
                key={row.symbol}
                row={row}
                columns={columns}
                isPartitionStart={vi.index === partitionIndex}
                rowHeight={ROW_HEIGHT}
                colorLists={colorLists}
                colorMembership={colorMembership}
                isSelected={selectedSymbols.has(row.symbol)}
                isPrimary={row.symbol === selectedSymbol}
                selectedSymbols={selectedSymbols}
                onSelectReplace={onSelectReplace}
                onSelectToggle={onSelectToggle}
                onSelectRange={onSelectRange}
                onRowContextMenu={onRowContextMenu}
                targetLists={targetLists}
                onCreateAlert={onCreateAlert}
              />
            );
          })}
          {paddingBottom > 0 ? (
            <tr aria-hidden style={{ height: paddingBottom }}>
              <td colSpan={totalCols} style={{ padding: 0, border: 0 }} />
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

// ─── Row ────────────────────────────────────────────────────────────

interface RowProps {
  row: ScreenerRow;
  columns: ScreenerColumn[];
  isPartitionStart: boolean;
  rowHeight: number;
  colorLists: ReadonlyArray<List>;
  colorMembership: ReadonlyMap<string, List>;
  isSelected: boolean;
  isPrimary: boolean;
  selectedSymbols: ReadonlySet<string>;
  onSelectReplace: (symbol: string) => void;
  onSelectToggle: (symbol: string) => void;
  onSelectRange: (symbol: string) => void;
  onRowContextMenu: (symbol: string) => void;
  targetLists: ReadonlyArray<List>;
  onCreateAlert?: (symbol: string) => void;
}

const Row = memo(function Row({
  row,
  columns,
  isPartitionStart,
  rowHeight,
  colorLists,
  colorMembership,
  isSelected,
  isPrimary,
  selectedSymbols,
  onSelectReplace,
  onSelectToggle,
  onSelectRange,
  onRowContextMenu,
  targetLists,
  onCreateAlert,
}: RowProps): React.ReactElement {
  const handleClick = (e: React.MouseEvent<HTMLTableRowElement>): void => {
    if (e.shiftKey) {
      onSelectRange(row.symbol);
      return;
    }
    if (e.metaKey || e.ctrlKey) {
      onSelectToggle(row.symbol);
      return;
    }
    onSelectReplace(row.symbol);
  };

  const handleMouseDown = (
    e: React.MouseEvent<HTMLTableRowElement>,
  ): void => {
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      e.preventDefault();
    }
  };

  const menuSymbols: ReadonlyArray<string> =
    isSelected && selectedSymbols.size > 1
      ? [...selectedSymbols]
      : [row.symbol];

  return (
    <ContextMenu
      onOpenChange={(open) => {
        if (open) onRowContextMenu(row.symbol);
      }}
    >
      <ContextMenuTrigger asChild>
        <tr
          onMouseDown={handleMouseDown}
          onClick={handleClick}
          className={`cursor-pointer border-b border-border/40 ${
            isPartitionStart ? "border-t-2 border-t-primary/50" : ""
          } ${
            isSelected
              ? isPrimary
                ? "bg-primary/15 hover:bg-primary/20"
                : "bg-primary/10 hover:bg-primary/15"
              : "hover:bg-muted/30"
          }`}
          style={{ height: rowHeight }}
        >
          <td className="px-0 align-middle">
            <ColorRibbon
              symbol={row.symbol}
              colorLists={colorLists}
              membership={colorMembership}
            />
          </td>
          {columns.map((col) => {
            const logoid =
              col.kind === "builtin" && col.field === "symbol"
                ? typeof row.static.logoid === "string"
                  ? row.static.logoid
                  : undefined
                : undefined;
            return (
              <Cell
                key={col.id}
                column={col}
                value={row.values[col.id] ?? null}
                cellState={row.cellStates[col.id]}
                logoid={logoid}
              />
            );
          })}
        </tr>
      </ContextMenuTrigger>
      <RowContextMenuContent
        symbols={menuSymbols}
        targetLists={targetLists}
        onCreateAlert={onCreateAlert}
      />
    </ContextMenu>
  );
});

// ─── Cell ───────────────────────────────────────────────────────────

interface CellProps {
  column: ScreenerColumn;
  value: ColumnValue;
  cellState?: ScreenerRow["cellStates"][string];
  logoid?: string;
}

const Cell = memo(function Cell({
  column,
  value,
  cellState,
  logoid,
}: CellProps): React.ReactElement {
  const isCondition = column.kind === "condition";
  const numeric = isNumericColumn(column);
  const align = isCondition
    ? "text-center"
    : numeric
      ? "text-right"
      : "text-left";
  const colourClass = useMemo(
    () => valueColourClass(value, column.format),
    [value, column.format],
  );

  let display: string;
  let cellTitle: string | undefined;
  let extraClass = "";

  if (isCondition) {
    if (typeof value === "boolean") {
      display = value ? "✓" : "✗";
      extraClass = value
        ? "text-emerald-500 font-semibold"
        : "text-rose-500/60";
      cellTitle = value ? "true" : "false";
    } else {
      const stateInfo = formatCellState(cellState);
      display = stateInfo.display;
      cellTitle = stateInfo.title;
      extraClass = stateInfo.className;
    }
  } else if (value !== null) {
    display = formatValue(value, column.format);
  } else if (column.kind === "formula") {
    const stateInfo = formatCellState(cellState);
    display = stateInfo.display;
    cellTitle = stateInfo.title;
    extraClass = stateInfo.className;
  } else {
    display = formatValue(value, column.format);
  }

  const isSymbolCell = column.kind === "builtin" && column.field === "symbol";

  return (
    <td
      className={`overflow-hidden border-r border-border/30 px-2 py-1 ${align} ${colourClass} ${extraClass} ${
        isSymbolCell ? "font-mono" : ""
      } ${
        column.kind === "builtin" && column.field === "name"
          ? "truncate text-muted-foreground"
          : ""
      }`}
      title={
        cellTitle ??
        (column.kind === "builtin" &&
        column.field === "name" &&
        typeof value === "string"
          ? value
          : undefined)
      }
    >
      {isSymbolCell ? (
        <span className="flex items-center gap-1.5">
          <SymbolLogo
            logoid={logoid}
            fallbackLetter={typeof display === "string" ? display.charAt(0) : ""}
          />
          <span className="truncate">{display}</span>
        </span>
      ) : (
        display
      )}
    </td>
  );
});
