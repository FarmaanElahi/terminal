import { useVirtualizer } from "@tanstack/react-virtual";
import type { List } from "@terminal/shared";
import { ArrowDown, ArrowUp, Pencil, Trash2 } from "lucide-react";
import type React from "react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDrag, useDrop } from "react-dnd";

import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "../../ui/context-menu.js";
import { usePrefsStore } from "../../../stores/prefs-store.js";
import { addSymbolsToList } from "../../../lib/list-actions.js";
import { ColorRibbon } from "./color-ribbon.js";
import {
  columnLabel,
  type ColumnFormat,
  type ColumnValue,
  type ScreenerColumn,
  type SortState,
} from "./types.js";
import type { ScreenerRow } from "./use-screener-data.js";

interface ScreenerTableProps {
  rows: ScreenerRow[];
  columns: ScreenerColumn[];
  sort: SortState | null;
  onSortClick: (columnId: string) => void;
  onEditColumn: (column: ScreenerColumn) => void;
  onRemoveColumn: (columnId: string) => void;
  /** Persist a new pixel width for a column. Called on resize-drag end. */
  onResizeColumn: (columnId: string, width: number) => void;
  /**
   * Reorder columns. The `nextColumnIds` array is the visible columns in
   * the new order; the screener-widget reconciles this back into the full
   * column list (including hidden columns) before persisting.
   */
  onReorderColumns: (nextColumnIds: string[]) => void;
  /** The five built-in color lists, in seeded order — drives the ribbon. */
  colorLists: ReadonlyArray<List>;
  /** Pre-computed `symbol → owning color list` map (built once per render). */
  colorMembership: ReadonlyMap<string, List>;
  /** Symbol of the currently-selected row (highlighted + scrolled into view). */
  selectedSymbol: string | undefined;
  /** Click handler for the body of a row. */
  onSelectSymbol: (symbol: string) => void;
  /**
   * User-curated lists that accept direct symbol membership edits — i.e.
   * **simple** and **color** lists. Drives the row's right-click "Add to
   * Watchlist" submenu. Combo and system lists are derived universes
   * (no per-symbol membership), so they are excluded.
   *
   * Color lists are still also tagged via the leading ribbon — the menu
   * is the alternative path. Adding via the menu enforces the same
   * single-tag invariant: a symbol added to one color list is removed
   * from every other color list (handled by `addSymbolsToList`).
   */
  targetLists: ReadonlyArray<List>;
  /**
   * Push the symbols that are currently inside (or near) the rendered
   * viewport so the screener data hook can scope its live-quote
   * subscription to them. Required because TradingView's WS upstream caps
   * at ~1 200 active quote symbols per connection — a 3 000-symbol
   * universe would otherwise silently lose realtime updates for
   * everything past the cap.
   */
  onVisibleSymbolsChange?: (symbols: ReadonlyArray<string>) => void;
  /**
   * "Create alert…" context-menu item. Receives the row's symbol; the
   * widget owns the alert-dialog state and uses this as the seed.
   */
  onCreateAlert?: (symbol: string) => void;
}

/** Per-column default width (px). User-set `column.width` overrides. */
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

/** Smaller than this and the column collapses past the resize handle. */
const MIN_COLUMN_WIDTH = 40;
/** Total leading ribbon column width — drag/reorder doesn't apply to it. */
const RIBBON_COLUMN_WIDTH = 18;

function effectiveColumnWidth(col: ScreenerColumn): number {
  if (typeof col.width === "number" && col.width >= MIN_COLUMN_WIDTH) {
    return col.width;
  }
  return defaultColumnWidth(col);
}

/** Per-row pixel height — must match the actual rendered row height. */
const ROW_HEIGHT = 28;
/** Extra rows rendered above and below the viewport for smoother scroll. */
const OVERSCAN = 12;

/**
 * Virtualized screener table.
 *
 * The viewport is the scroll container; only rows visible (plus an overscan)
 * are mounted. Rows outside the window are represented by two padding `<tr>`
 * elements whose `height` is the cumulative space they would have occupied.
 * This preserves native table semantics (sticky `<thead>`, column widths,
 * cell-flash animations) while keeping the DOM small at any list length.
 *
 * For a 3000-row screener this typically renders ~25 rows at a time instead
 * of all 3000 — the difference between dropping frames on every quote tick
 * and a steady 60fps.
 */
export function ScreenerTable({
  rows,
  columns,
  sort,
  onSortClick,
  onEditColumn,
  onRemoveColumn,
  colorLists,
  colorMembership,
  selectedSymbol,
  onSelectSymbol,
  targetLists,
  onResizeColumn,
  onReorderColumns,
  onVisibleSymbolsChange,
  onCreateAlert,
}: ScreenerTableProps): React.ReactElement {
  // Live-resize preview state. While the user is mid-drag, we render the
  // column at the *preview* width without committing to settings; on
  // mouseup we flush via `onResizeColumn`. Keeping the preview local
  // avoids a prefs.json write on every mousemove.
  const [resizing, setResizing] = useState<{
    columnId: string;
    width: number;
  } | null>(null);

  /**
   * Move column `fromId` to wherever `toId` currently sits. Called by
   * react-dnd's drop handler on each column header. The screener-widget
   * receives the resulting visible-id order and reconciles with hidden
   * columns before persisting.
   */
  const handleColumnDrop = useCallback(
    (fromId: string, toId: string) => {
      if (fromId === toId) return;
      const ids = columns.map((c) => c.id);
      const fromIdx = ids.indexOf(fromId);
      const toIdx = ids.indexOf(toId);
      if (fromIdx === -1 || toIdx === -1) return;
      const next = [...ids];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved!);
      onReorderColumns(next);
    },
    [columns, onReorderColumns],
  );
  const scrollRef = useRef<HTMLDivElement>(null);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: OVERSCAN,
  });

  // Auto-scroll the selected row into view whenever it changes (so keyboard
  // arrow-nav works even if the row is below the visible window). The
  // virtualizer offers `scrollToIndex` for exactly this.
  useEffect(() => {
    if (selectedSymbol === undefined) return;
    const idx = rows.findIndex((r) => r.symbol === selectedSymbol);
    if (idx === -1) return;
    virtualizer.scrollToIndex(idx, { align: "auto", behavior: "auto" });
    // We deliberately depend only on `selectedSymbol` — re-running on every
    // `rows` change would scroll on every quote tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSymbol]);

  // (Previously this useLayoutEffect tried to "anchor" the scroll across
  // `rows` reference changes by re-scrolling to keep the same top
  // symbol visible. With auto-sort gone the row order is now stable
  // across ticks, so the anchor isn't needed — and worse, it was
  // racing the user's actual scroll: the anchor symbol was captured at
  // the *previous* render, so a fast scroll between renders
  // re-snapped the viewport back to where the user just left. Removed.
  // Virtualizer scroll position survives same-length, same-symbol-order
  // rows array changes naturally.)

  const virtualItems = virtualizer.getVirtualItems();
  const totalSize = virtualizer.getTotalSize();

  // Push the rendered (overscan-included) symbol slice up to the data
  // hook so it can scope the live-quote subscription. Debounced so a
  // scroll burst doesn't churn through unsub/sub round-trips on every
  // pixel; the visible-quote effect tolerates a ~150ms catch-up.
  const visibleKey = useMemo(() => {
    const out: string[] = [];
    for (const v of virtualItems) {
      const r = rows[v.index];
      if (r !== undefined) out.push(r.symbol);
    }
    return out.join(",");
  }, [virtualItems, rows]);
  useEffect(() => {
    if (onVisibleSymbolsChange === undefined) return;
    const handle = window.setTimeout(() => {
      onVisibleSymbolsChange(visibleKey === "" ? [] : visibleKey.split(","));
    }, 150);
    return () => window.clearTimeout(handle);
  }, [visibleKey, onVisibleSymbolsChange]);
  const paddingTop = virtualItems.length > 0 ? virtualItems[0]!.start : 0;
  const paddingBottom =
    virtualItems.length > 0
      ? totalSize - virtualItems[virtualItems.length - 1]!.end
      : 0;

  // Total column count including the ribbon — used by the padding rows so
  // their colspan stays correct as columns are added/removed.
  const totalCols = columns.length + 1;

  // Width per column (px), honouring the active resize preview. Computed
  // every render so column edits + persisted widths flow through, but
  // cheap (one map). A `<colgroup>` consumes these so widths apply to both
  // header and body cells without the table doing auto-layout heuristics.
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
    <div ref={scrollRef} className="scrollbar-thin h-full overflow-auto">
      <table
        className="border-collapse font-tabular text-xs"
        style={{ tableLayout: "fixed", width: "max-content", minWidth: "100%" }}
      >
        <colgroup>
          {/* Leading ribbon column — fixed pixel width. */}
          <col style={{ width: RIBBON_COLUMN_WIDTH }} />
          {columns.map((col, i) => (
            <col key={col.id} style={{ width: colWidths[i] }} />
          ))}
        </colgroup>
        <thead className="sticky top-0 z-10 bg-card text-[10px] uppercase tracking-wide text-muted-foreground">
          <tr className="border-b border-border">
            {/* Leading ribbon column — fixed-width, no header label. */}
            <th
              className="px-0 py-1.5"
              title="Color tag — click flag to tag a row, right-click to pick"
            />
            {columns.map((col) => (
              <ColumnHeader
                key={col.id}
                column={col}
                sortDirection={
                  sort !== null && sort.columnId === col.id
                    ? sort.direction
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
            const row = rows[vi.index];
            if (row === undefined) return null;
            return (
              <Row
                key={row.symbol}
                row={row}
                columns={columns}
                rowHeight={ROW_HEIGHT}
                colorLists={colorLists}
                colorMembership={colorMembership}
                isSelected={row.symbol === selectedSymbol}
                onSelect={onSelectSymbol}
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

// ─── Column header (right-click → edit/remove) ─────────────────────

/** react-dnd item shape for screener column reorder. */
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

  // ─── react-dnd: drag source + drop target on the same `<th>` ────────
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

  // Compose drag + drop on the same DOM node. Setting both connectors on
  // the same ref is idempotent in react-dnd, so calling them every render
  // is safe.
  const setRef = (node: HTMLTableCellElement | null): void => {
    thRef.current = node;
    dragConnect(node);
    dropConnect(node);
  };

  /**
   * Resize drag — pointer-events with `setPointerCapture`, so subsequent
   * pointermoves / pointerups route to the handle instead of bubbling up
   * to the `<th>` (where react-dnd would otherwise interpret them as the
   * start of a column drag). Also calls `e.stopPropagation()` on
   * pointerdown for belt-and-braces.
   */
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
      } catch {
        // already released — ignore
      }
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
          // `position:relative` so the absolute resize handle anchors here.
          // `border-r` is the always-visible column separator; the resize
          // handle's inner line replaces it on hover with a thicker tinted
          // version so the user can see exactly where to grab.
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
          {/* Resize handle — 8px wide hit area straddling the right
              border. The inner 2-px line tints on hover so the user sees
              the grab affordance; before hover the th's `border-r` is
              all that's visible. */}
          <div
            onPointerDown={handleResizeDown}
            onClick={(e) => e.stopPropagation()}
            // Kill any drag attempt that might originate inside the
            // handle — the th above is a react-dnd source.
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
  rowHeight,
  colorLists,
  colorMembership,
  isSelected,
  onSelect,
  targetLists,
  onCreateAlert,
}: {
  row: ScreenerRow;
  columns: ScreenerColumn[];
  rowHeight: number;
  colorLists: ReadonlyArray<List>;
  colorMembership: ReadonlyMap<string, List>;
  isSelected: boolean;
  onSelect: (symbol: string) => void;
  targetLists: ReadonlyArray<List>;
  onCreateAlert?: (symbol: string) => void;
}): React.ReactElement {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <tr
          onClick={() => onSelect(row.symbol)}
          className={`cursor-pointer border-b border-border/40 ${
            isSelected
              ? "bg-primary/15 hover:bg-primary/20"
              : "hover:bg-muted/30"
          }`}
          style={{ height: rowHeight }}
        >
          {/* Leading ribbon cell — width comes from `<colgroup>`. */}
          <td className="px-0 align-middle">
            <ColorRibbon
              symbol={row.symbol}
              colorLists={colorLists}
              membership={colorMembership}
            />
          </td>
          {columns.map((col) => {
            // The Symbol builtin column gets the row's logoid so the cell
            // can render the per-symbol logo before the ticker. Other
            // columns don't care about logos and skip the prop entirely so
            // memoization stays tight.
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
        symbol={row.symbol}
        targetLists={targetLists}
        onCreateAlert={onCreateAlert}
      />
    </ContextMenu>
  );
});

/**
 * Right-click menu for a screener row. Today it only carries the
 * "Add to Watchlist" submenu; future entries (Open in TV, Copy ticker,
 * Set alert…) slot in here without touching the Row layout.
 *
 * Both simple and color lists appear here. Toggling a color-list entry
 * goes through the shared `addSymbolsToList` helper so the single-tag
 * invariant matches the leading ribbon. Combo and system lists are
 * derived universes and don't appear.
 */
function RowContextMenuContent({
  symbol,
  targetLists,
  onCreateAlert,
}: {
  symbol: string;
  targetLists: ReadonlyArray<List>;
  onCreateAlert?: (symbol: string) => void;
}): React.ReactElement {
  const updateList = usePrefsStore((s) => s.updateList);
  const allLists = usePrefsStore((s) => s.lists);

  const toggleMembership = (list: List): void => {
    const has = (list.symbols ?? []).includes(symbol);
    if (has) {
      // Remove — straightforward, no cross-list cleanup needed.
      updateList(list.id, {
        symbols: list.symbols.filter((s) => s !== symbol),
      });
      return;
    }
    // Add — `addSymbolsToList` handles the color-list single-tag rule
    // (auto-removes the symbol from any other color list).
    addSymbolsToList(list, [symbol], allLists, updateList);
  };

  // Sort: simple first, then color — name-first reading order.
  const ordered = [
    ...targetLists.filter((l) => l.type === "simple"),
    ...targetLists.filter((l) => l.type === "color"),
  ];

  // Strip the EXCHANGE: prefix for the "Copy ticker" affordance — most
  // paste targets prefer the bare ticker. The full symbol stays available
  // via the screener kebab's "Copy filtered symbols".
  const tickerOnly = ((): string => {
    const i = symbol.indexOf(":");
    return i === -1 ? symbol : symbol.slice(i + 1);
  })();

  return (
    <ContextMenuContent className="min-w-[200px]">
      <ContextMenuLabel className="font-mono text-[10px] text-muted-foreground">
        {symbol}
      </ContextMenuLabel>
      <ContextMenuSeparator />
      <ContextMenuSub>
        <ContextMenuSubTrigger>Add to Watchlist</ContextMenuSubTrigger>
        <ContextMenuSubContent className="min-w-[200px]">
          {ordered.length === 0 ? (
            <ContextMenuItem disabled>
              No watchlists — create one from the toolbar
            </ContextMenuItem>
          ) : (
            ordered.map((l) => {
              const checked = (l.symbols ?? []).includes(symbol);
              return (
                <ContextMenuCheckboxItem
                  key={l.id}
                  checked={checked}
                  // Radix passes the next-checked value, but we already
                  // have it; simpler to just toggle off the current state.
                  onCheckedChange={() => toggleMembership(l)}
                  // Keep the menu open so the user can flip multiple lists
                  // in one go without re-right-clicking.
                  onSelect={(e) => e.preventDefault()}
                >
                  {/* Color lists show their hex as a small dot before the
                      name; simple lists just render plain. */}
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
                </ContextMenuCheckboxItem>
              );
            })
          )}
        </ContextMenuSubContent>
      </ContextMenuSub>
      {onCreateAlert !== undefined ? (
        <ContextMenuItem onSelect={() => onCreateAlert(symbol)}>
          Add alert…
        </ContextMenuItem>
      ) : null}
      <ContextMenuItem
        onSelect={() => {
          void navigator.clipboard?.writeText(tickerOnly);
        }}
      >
        Copy ticker
      </ContextMenuItem>
      <ContextMenuItem
        onSelect={() => {
          void navigator.clipboard?.writeText(symbol);
        }}
      >
        Copy full symbol
      </ContextMenuItem>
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
  /**
   * TradingView logo slug for this row. Only consumed by the `symbol`
   * built-in column — every other column ignores it. Passed up from
   * `Row` instead of read from a context so the memo's compare function
   * can correctly bust on logoid change.
   */
  logoid?: string;
}): React.ReactElement {
  const cellRef = useRef<HTMLTableCellElement>(null);

  // Cell flash on value change was disabled — the constant up/down flicker
  // across thousands of rows ticking adds visual noise without conveying
  // anything the user actually uses (the value itself + chg% column tell
  // the same story more clearly). It was also causing a layout repaint
  // per cell per tick, which compounded into the scroll jank we just
  // chased down.

  const isCondition = column.kind === "condition";
  const numeric = isNumericColumn(column);
  // Condition columns center the ✓ / ✗ glyph; numeric right-align; text left-align.
  const align = isCondition ? "text-center" : numeric ? "text-right" : "text-left";
  const colourClass = useMemo(
    () => valueColourClass(value, column.format),
    [value, column.format],
  );

  // For formula / condition columns, show why the cell is empty when value is null.
  let display: string;
  let cellTitle: string | undefined;
  let extraClass = "";
  if (isCondition) {
    if (typeof value === "boolean") {
      display = value ? "✓" : "✗";
      extraClass = value
        ? "text-success font-semibold"
        : "text-destructive/60";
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
          extraClass = "text-destructive/40";
          break;
        case "compile-error":
          display = "!";
          cellTitle = "formula failed to parse";
          extraClass = "text-destructive/70";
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
        extraClass = "text-destructive/70";
        break;
      case "compile-error":
        display = "!";
        cellTitle = "formula failed to parse";
        extraClass = "text-destructive/70";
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

  // Symbol builtin column: render `[logo] TICKER` instead of plain text.
  // The logo is fetched from TradingView's CDN; broken/missing logos fall
  // through to a small letter avatar so the alignment doesn't shift.
  const isSymbolCell = column.kind === "builtin" && column.field === "symbol";

  return (
    <td
      ref={cellRef}
      // `border-r` matches the header's column separator so the divider
      // runs continuously through the body. A lighter alpha than the
      // header keeps row content the visual focus.
      className={`overflow-hidden border-r border-border/30 px-2 py-1 ${align} ${colourClass} ${extraClass} ${
        isSymbolCell ? "font-mono" : ""
      } ${
        column.kind === "builtin" && column.field === "name"
          ? "truncate text-muted-foreground"
          : ""
      }`}
      title={
        cellTitle ??
        (column.kind === "builtin" && column.field === "name" && typeof value === "string"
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

/**
 * 14×14 symbol logo. TradingView serves SVGs at
 * `https://s3-symbol-logo.tradingview.com/{logoid}.svg`; if no `logoid` is
 * available (simple/combo lists, pre-sync system lists, or symbols TV has
 * no logo for), we render a circular initials avatar so the column stays
 * aligned. `onError` swaps the broken `<img>` for the fallback at runtime
 * — TV's catalog isn't 100 % populated and we don't want a missing logo to
 * leave a broken-image glyph in the row.
 */
function SymbolLogo({
  logoid,
  fallbackLetter,
}: {
  logoid: string | undefined;
  fallbackLetter: string;
}): React.ReactElement {
  const [errored, setErrored] = useState(false);

  if (
    logoid !== undefined &&
    logoid.length > 0 &&
    !errored
  ) {
    return (
      <img
        src={`https://s3-symbol-logo.tradingview.com/${logoid}.svg`}
        alt=""
        loading="lazy"
        decoding="async"
        className="h-3.5 w-3.5 shrink-0 rounded-full bg-muted/60 object-cover"
        onError={() => setErrored(true)}
      />
    );
  }
  return (
    <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[8px] font-semibold uppercase text-primary">
      {fallbackLetter}
    </span>
  );
}

// ─── Helpers ────────────────────────────────────────────────────────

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
  // `v === undefined` covers an in-flight render where a row's `values`
  // map doesn't yet contain an entry for this column's id (e.g. a cached
  // placeholder row built against a stale compile). Type-system says
  // `ColumnValue` excludes `undefined`, but we'd rather render "—" than
  // crash on `(undefined).toLocaleString()`.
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
  if (v > 0) return "text-success";
  if (v < 0) return "text-destructive";
  return "";
}
