import { ArrowDown, ArrowUp, Check, Pencil, Trash2 } from "lucide-react";
import type React from "react";
import { memo, useRef } from "react";
import { useDrag, useDrop } from "react-dnd";

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "../../ui/context-menu";
import {
  isNumericColumn,
  MIN_COLUMN_WIDTH,
} from "./screener-formatting.js";
import {
  columnLabel,
  type ScreenerColumn,
  type SortDirection,
} from "./types.js";

// ─── Ribbon-column header (right-click → flagged sort) ────────────

export interface FlaggedSortHeaderProps {
  direction: SortDirection | null;
  onSortFlagged: (direction: SortDirection | null) => void;
}

export const FlaggedSortHeader = memo(function FlaggedSortHeader({
  direction,
  onSortFlagged,
}: FlaggedSortHeaderProps): React.ReactElement {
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

export interface ColumnDragItem {
  id: string;
}
export const COLUMN_DRAG_TYPE = "screener-column";

export interface ColumnHeaderProps {
  column: ScreenerColumn;
  sortDirection: "asc" | "desc" | null;
  onSortClick: (columnId: string) => void;
  onEdit: (col: ScreenerColumn) => void;
  onRemove: (id: string) => void;
  onResizeStart: (initialWidth: number) => void;
  onResizePreview: (width: number) => void;
  onResizeCommit: (width: number) => void;
  onReorderDrop: (fromId: string, toId: string) => void;
}

export const ColumnHeader = memo(function ColumnHeader({
  column,
  sortDirection,
  onSortClick,
  onEdit,
  onRemove,
  onResizeStart,
  onResizePreview,
  onResizeCommit,
  onReorderDrop,
}: ColumnHeaderProps): React.ReactElement {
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
