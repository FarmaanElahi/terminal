import { useVirtualizer } from "@tanstack/react-virtual";
import type { List } from "@terminal/shared";
import { ArrowDown, ArrowUp, Check, Pencil, Trash2 } from "lucide-react";
import type React from "react";
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useDrag, useDrop } from "react-dnd";

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "../../ui/context-menu";
import { usePrefsStore } from "../../../stores/prefs-store";
import {
  addSymbolsToList,
  removeSymbolsFromList,
} from "../../../lib/list-actions";
import { SymbolLogo } from "../symbol-logo";
import { ColorRibbon } from "./color-ribbon";
import {
  columnLabel,
  type ColumnFormat,
  type ColumnValue,
  type ScreenerColumn,
  type ScreenerSort,
  type SortDirection,
} from "./types";
import type { ScreenerRow } from "./use-screener-data";

interface ScreenerTableProps {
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

function defaultColumnWidth(col: ScreenerColumn): number {
  if (col.kind === "builtin") {
    switch (col.field) {
      case "symbol":
        return 120;
      case "name":
        return 220;
      case "last":
      case "chg_pct":
      case "chg_abs":
        return 80;
      case "volume":
        return 100;
    }
  }
  if (col.kind === "condition") return 70;
  return 110;
}

const MIN_COLUMN_WIDTH = 40;
const RIBBON_COLUMN_WIDTH = 18;

function effectiveColumnWidth(col: ScreenerColumn): number {
  if (typeof col.width === "number" && col.width >= MIN_COLUMN_WIDTH) {
    return col.width;
  }
  return defaultColumnWidth(col);
}

const ROW_HEIGHT = 28;
const OVERSCAN = 15;

/**
 * High-performance virtualized screener table.
 * Zero non-null assertions (!).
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

  // Directly use rows for fast, unblocked virtual scrolling.
  const displayRows = rows;

  const virtualizer = useVirtualizer({
    count: displayRows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: OVERSCAN,
  });

  // Auto-scroll selected row into view
  useEffect(() => {
    if (selectedSymbol === undefined) return;
    const idx = displayRows.findIndex((r) => r.symbol === selectedSymbol);
    if (idx === -1) return;
    virtualizer.scrollToIndex(idx, { align: "auto", behavior: "auto" });
  }, [selectedSymbol, virtualizer, displayRows]);

  // Snap to top on sort version change
  useEffect(() => {
    if (sortVersion === 0) return;
    const el = scrollRef.current;
    if (el !== null) el.scrollTop = 0;
  }, [sortVersion]);

  const virtualItems = virtualizer.getVirtualItems();
  const totalSize = virtualizer.getTotalSize();

  // Push visible symbols to hook for WebSocket quote subscriptions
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

// ─── Ribbon-column header (right-click → flagged sort) ────────────

const FlaggedSortHeader = memo(function FlaggedSortHeader({
  direction,
  onSortFlagged,
}: {
  direction: SortDirection | null;
  onSortFlagged: (direction: SortDirection | null) => void;
}): React.ReactElement {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <th
          className="px-0 py-1.5 text-center align-middle"
          title="Color tag — click flag to tag a row. Right-click header to sort by flagged."
        >
          {direction === "asc" ? (
            <ArrowUp className="mx-auto h-2.5 w-2.5 text-primary" />
          ) : direction === "desc" ? (
            <ArrowDown className="mx-auto h-2.5 w-2.5 text-primary" />
          ) : null}
        </th>
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-[180px]">
        <ContextMenuLabel>Sort by flag</ContextMenuLabel>
        <ContextMenuItem onClick={() => onSortFlagged("asc")}>
          <ArrowUp className="h-3 w-3" /> Flagged first
          {direction === "asc" ? <Check className="ml-auto h-3 w-3" /> : null}
        </ContextMenuItem>
        <ContextMenuItem onClick={() => onSortFlagged("desc")}>
          <ArrowDown className="h-3 w-3" /> Unflagged first
          {direction === "desc" ? <Check className="ml-auto h-3 w-3" /> : null}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          disabled={direction === null}
          onClick={() => onSortFlagged(null)}
        >
          Clear sort
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
});

// ─── Column header ──────────────────────────────────────────────────

interface ColumnDragItem {
  id: string;
}
const COLUMN_DRAG_TYPE = "screener-column";

const ColumnHeader = memo(function ColumnHeader({
  column,
  sortDirection,
  onSortClick,
  onEdit,
  onRemove,
  onResizeStart,
  onResizePreview,
  onResizeCommit,
  onReorderDrop,
}: {
  column: ScreenerColumn;
  sortDirection: "asc" | "desc" | null;
  onSortClick: (columnId: string) => void;
  onEdit: (col: ScreenerColumn) => void;
  onRemove: (id: string) => void;
  onResizeStart: (initialWidth: number) => void;
  onResizePreview: (width: number) => void;
  onResizeCommit: (width: number) => void;
  onReorderDrop: (fromId: string, toId: string) => void;
}): React.ReactElement {
  const thRef = useRef<HTMLTableCellElement>(null);
  const align = isNumericColumn(column) ? "text-right" : "text-left";
  const tooltip =
    column.kind === "formula"
      ? `${column.formula}  ·  ${column.timeframe}  ·  drag to move, click to sort`
      : column.kind === "condition"
        ? `if ${column.formula}  ·  ${column.timeframe}  ·  drag to move, click to sort`
        : column.kind === "scan"
          ? `${column.field}  ·  drag to move, click to sort`
          : "drag to move, click to sort";

  const [{ isDragging }, dragConnect] = useDrag(
    () => ({
      type: COLUMN_DRAG_TYPE,
      item: { id: column.id } as ColumnDragItem,
      collect: (m) => ({ isDragging: m.isDragging() }),
    }),
    [column.id],
  );

  const [{ isOver }, dropConnect] = useDrop(
    () => ({
      accept: COLUMN_DRAG_TYPE,
      canDrop: (item: ColumnDragItem) => item.id !== column.id,
      drop: (item: ColumnDragItem) => onReorderDrop(item.id, column.id),
      collect: (m) => ({
        isOver: m.isOver({ shallow: true }) && m.canDrop(),
      }),
    }),
    [column.id, onReorderDrop],
  );

  const setRef = (node: HTMLTableCellElement | null): void => {
    thRef.current = node;
    dragConnect(node);
    dropConnect(node);
  };

  const handleResizeDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    e.preventDefault();
    e.stopPropagation();
    const th = thRef.current;
    if (th === null) return;
    const left = th.getBoundingClientRect().left;
    const initial = Math.max(MIN_COLUMN_WIDTH, e.clientX - left);
    onResizeStart(initial);
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const onMove = (ev: PointerEvent): void => {
      const w = Math.max(MIN_COLUMN_WIDTH, ev.clientX - left);
      onResizePreview(w);
    };
    const onUp = (ev: PointerEvent): void => {
      const w = Math.max(MIN_COLUMN_WIDTH, ev.clientX - left);
      onResizeCommit(w);
      target.removeEventListener("pointermove", onMove);
      target.removeEventListener("pointerup", onUp);
      target.removeEventListener("pointercancel", onUp);
      try {
        target.releasePointerCapture(ev.pointerId);
      } catch {}
    };
    target.addEventListener("pointermove", onMove);
    target.addEventListener("pointerup", onUp);
    target.addEventListener("pointercancel", onUp);
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <th
          ref={setRef}
          className={`relative cursor-grab select-none border-r border-border/60 px-2 py-1.5 font-medium hover:text-foreground active:cursor-grabbing ${align} ${
            isDragging ? "opacity-40" : ""
          } ${isOver ? "outline outline-2 outline-offset-[-2px] outline-primary/70" : ""}`}
          onClick={() => onSortClick(column.id)}
          title={tooltip}
        >
          <span
            className={`inline-flex items-center gap-1 truncate ${
              align === "text-right" ? "flex-row-reverse" : ""
            }`}
          >
            <span className="truncate">{columnLabel(column)}</span>
            {sortDirection === "asc" ? (
              <ArrowUp className="h-2.5 w-2.5 shrink-0 text-primary" />
            ) : sortDirection === "desc" ? (
              <ArrowDown className="h-2.5 w-2.5 shrink-0 text-primary" />
            ) : null}
          </span>
          <div
            onPointerDown={handleResizeDown}
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onDragStart={(e) => e.preventDefault()}
            draggable={false}
            className="group absolute right-[-4px] top-0 z-20 flex h-full w-2 cursor-col-resize touch-none select-none items-center justify-center"
            title="Drag to resize"
          >
            <div className="h-full w-0.5 bg-transparent transition-colors group-hover:bg-primary" />
          </div>
        </th>
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-[140px]">
        {column.kind === "formula" ||
        column.kind === "condition" ||
        column.kind === "scan" ? (
          <ContextMenuItem onClick={() => onEdit(column)}>
            <Pencil className="h-3 w-3" /> Edit column
          </ContextMenuItem>
        ) : (
          <ContextMenuItem disabled>Built-in column</ContextMenuItem>
        )}
        <ContextMenuSeparator />
        <ContextMenuItem
          variant="destructive"
          onClick={() => onRemove(column.id)}
        >
          <Trash2 className="h-3 w-3" /> Remove column
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
});

// ─── Row ────────────────────────────────────────────────────────────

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
}: {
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
}): React.ReactElement {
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

function RowContextMenuContent({
  symbols,
  targetLists,
  onCreateAlert,
}: {
  symbols: ReadonlyArray<string>;
  targetLists: ReadonlyArray<List>;
  onCreateAlert?: (symbol: string) => void;
}): React.ReactElement {
  const updateList = usePrefsStore((s) => s.updateList);
  const allLists = usePrefsStore((s) => s.lists);

  const isMulti = symbols.length > 1;
  const single = !isMulti ? (symbols[0] ?? null) : null;

  type Tri = "all" | "partial" | "none";
  const memberState = (list: List): Tri => {
    const set = new Set(list.symbols ?? []);
    let hits = 0;
    for (const s of symbols) if (set.has(s)) hits++;
    if (hits === 0) return "none";
    if (hits === symbols.length) return "all";
    return "partial";
  };

  const toggleMembership = (list: List): void => {
    const state = memberState(list);
    if (state === "all") {
      removeSymbolsFromList(list, symbols, updateList);
      return;
    }
    addSymbolsToList(list, symbols, allLists, updateList);
  };

  const ordered = [
    ...targetLists.filter((l) => l.type === "simple"),
    ...targetLists.filter((l) => l.type === "color"),
  ];

  const tickerOnly = ((): string => {
    if (single === null) return "";
    const i = single.indexOf(":");
    return i === -1 ? single : single.slice(i + 1);
  })();

  return (
    <ContextMenuContent className="min-w-[200px]">
      <ContextMenuLabel className="font-mono text-[10px] text-muted-foreground">
        {isMulti ? `${symbols.length} symbols selected` : symbols[0]}
      </ContextMenuLabel>
      <ContextMenuSeparator />
      <ContextMenuSub>
        <ContextMenuSubTrigger>Add to Watchlist</ContextMenuSubTrigger>
        <ContextMenuSubContent className="min-w-[220px]">
          {ordered.length === 0 ? (
            <ContextMenuItem disabled>
              No watchlists — create one from the toolbar
            </ContextMenuItem>
          ) : (
            ordered.map((l) => {
              const state = memberState(l);
              return (
                <ContextMenuItem
                  key={l.id}
                  className="relative pl-8"
                  onSelect={(e) => {
                    e.preventDefault();
                    toggleMembership(l);
                  }}
                >
                  <span className="pointer-events-none absolute left-2 flex size-3.5 items-center justify-center">
                    {state === "all" ? (
                      <Check className="size-3.5" />
                    ) : state === "partial" ? (
                      <span className="h-1.5 w-1.5 rounded-full bg-foreground" />
                    ) : null}
                  </span>
                  {l.type === "color" &&
                  typeof l.color === "string" &&
                  l.color.length > 0 ? (
                    <span
                      className="h-2 w-2 shrink-0 rounded-full border border-border/40"
                      style={{ backgroundColor: l.color }}
                    />
                  ) : null}
                  <span className="flex-1 truncate">{l.name}</span>
                  <span className="ml-2 font-tabular text-[10px] text-muted-foreground">
                    {l.symbols.length}
                  </span>
                </ContextMenuItem>
              );
            })
          )}
        </ContextMenuSubContent>
      </ContextMenuSub>
      {!isMulti && single !== null && onCreateAlert !== undefined ? (
        <ContextMenuItem onSelect={() => onCreateAlert(single)}>
          Add alert…
        </ContextMenuItem>
      ) : null}
      {!isMulti && single !== null ? (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem
            onSelect={() => {
              void navigator.clipboard?.writeText(tickerOnly);
            }}
          >
            Copy ticker
          </ContextMenuItem>
          <ContextMenuItem
            onSelect={() => {
              void navigator.clipboard?.writeText(single);
            }}
          >
            Copy full symbol
          </ContextMenuItem>
        </>
      ) : null}
    </ContextMenuContent>
  );
}

// ─── Cell ───────────────────────────────────────────────────────────

const Cell = memo(function Cell({
  column,
  value,
  cellState,
  logoid,
}: {
  column: ScreenerColumn;
  value: ColumnValue;
  cellState?: ScreenerRow["cellStates"][string];
  logoid?: string;
}): React.ReactElement {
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
      switch (cellState) {
        case "loading":
          display = "…";
          cellTitle = "loading bars";
          extraClass = "text-muted-foreground/60";
          break;
        case "error":
          display = "✗";
          cellTitle = "failed to load bars";
          extraClass = "text-rose-500/40";
          break;
        case "compile-error":
          display = "!";
          cellTitle = "formula failed to parse";
          extraClass = "text-rose-500/70";
          break;
        case "loaded":
        case "idle":
        default:
          display = "—";
          extraClass = "text-muted-foreground/40";
          break;
      }
    }
  } else if (value !== null) {
    display = formatValue(value, column.format);
  } else if (column.kind === "formula") {
    switch (cellState) {
      case "loading":
        display = "…";
        cellTitle = "loading bars";
        extraClass = "text-muted-foreground/60";
        break;
      case "error":
        display = "✗";
        cellTitle = "failed to load bars";
        extraClass = "text-rose-500/70";
        break;
      case "compile-error":
        display = "!";
        cellTitle = "formula failed to parse";
        extraClass = "text-rose-500/70";
        break;
      case "loaded":
        display = "—";
        cellTitle = "no value at last bar";
        extraClass = "text-muted-foreground/60";
        break;
      case "idle":
      default:
        display = "—";
        break;
    }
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

function isNumericColumn(col: ScreenerColumn): boolean {
  if (col.kind === "formula") return true;
  if (col.kind === "condition") return false;
  if (col.kind === "scan") {
    return col.format?.decimals !== undefined;
  }
  return (
    col.field === "last" ||
    col.field === "chg_pct" ||
    col.field === "chg_abs" ||
    col.field === "volume"
  );
}

function formatValue(v: ColumnValue, fmt: ColumnFormat | undefined): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "boolean") return v ? "✓" : "✗";
  if (typeof v === "string") return v;
  const decimals = fmt?.decimals ?? 2;
  const shortStyle: "us" | "india" | undefined =
    fmt?.numberFormat ?? (fmt?.compact === true ? "us" : undefined);
  let body: string;
  if (shortStyle === "us") {
    const abs = Math.abs(v);
    if (abs >= 1e9) body = (v / 1e9).toFixed(2) + "B";
    else if (abs >= 1e6) body = (v / 1e6).toFixed(2) + "M";
    else if (abs >= 1e3) body = (v / 1e3).toFixed(1) + "K";
    else
      body = v.toLocaleString(undefined, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });
  } else if (shortStyle === "india") {
    const abs = Math.abs(v);
    if (abs >= 1e7) body = (v / 1e7).toFixed(2) + "Cr";
    else if (abs >= 1e5) body = (v / 1e5).toFixed(2) + "L";
    else
      body = v.toLocaleString("en-IN", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });
  } else {
    body = v.toLocaleString(undefined, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }
  if (fmt?.showPositiveSign === true && v > 0) body = "+" + body;
  const prefix = fmt?.prefix ?? "";
  const suffix = fmt?.suffix ?? "";
  return `${prefix}${body}${suffix}`;
}

function valueColourClass(
  v: ColumnValue,
  fmt: ColumnFormat | undefined,
): string {
  if (typeof v !== "number") return "";
  if (fmt === undefined) return "";
  const hasNumericColors =
    fmt.positiveColor !== undefined || fmt.negativeColor !== undefined;
  if (!hasNumericColors && fmt.coloured !== true) return "";
  if (v > 0) return "text-emerald-500";
  if (v < 0) return "text-rose-500";
  return "";
}
