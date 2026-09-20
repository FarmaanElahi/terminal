import { useVirtualizer } from "@tanstack/react-virtual";
import type { List } from "@terminal/shared";
import type React from "react";
import {
  memo,
  useCallback,
  useEffect,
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
 * High-performance virtualized screener and watchlist table.
 * Decomposed into modular column header, row context menu, and cell renderers.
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
