import {
  ChevronDown,
  Columns3,
  Copy,
  Filter,
  FilterX,
  Keyboard,
  List as ListIcon,
  MoreVertical,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import type { QuickSlotKey } from "@terminal/shared";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { addSymbolsToList, removeSymbolsFromList } from "../../../lib/list-actions.js";
import { useWidgetChannel } from "../../../lib/widget-channel.js";
import { useActiveListStore } from "../../../stores/active-list-store.js";
import { usePrefsStore } from "../../../stores/prefs-store.js";
import { toast } from "../../../stores/toast-store.js";
import { useAlertDialog } from "../../../stores/alert-dialog-store.js";
import type { WidgetProps } from "../../../types/layout.js";
import { EmptyState } from "../../ui/empty-state.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu.js";

import { getBuiltInLists, isBuiltInListId } from "./built-in-lists.js";
import { buildColorMembership, FlagGlyph } from "./color-ribbon.js";
import { copySymbolsToClipboard } from "./copy-symbols.js";
import { EditColumnsDialog } from "./edit-columns-dialog.js";
import { ListEditor } from "./list-editor.js";
import { ListSelectionDialog } from "./list-selection-dialog.js";
import { QuickSlotSettingsDialog } from "./quick-slot-settings-dialog.js";
import { SaveColumnSetDialog } from "./save-column-set-dialog.js";
import { ScreenerTable } from "./screener-table.js";
import { SnapshotFreshness } from "./snapshot-freshness.js";
import { SortChip } from "./sort-chip.js";
import {
  DEFAULT_COLUMNS,
  isSortActive,
  nextSort,
  resolveColumns,
  resolveSort,
  type ScreenerColumn,
  type ScreenerSort,
  type SortDirection,
} from "./types.js";
import { useRowSelection } from "./use-row-selection.js";
import {
  sortRows,
  useScreenerData,
  type ScreenerRow,
} from "./use-screener-data.js";

interface ScreenerSettings {
  listId?: string | null;
  columns?: ScreenerColumn[];
  columnSetId?: string | null;
  sort?: unknown;
  filtersBypassed?: boolean;
  liveSort?: boolean;
  liveFilter?: boolean;
}

interface ScreenerWidgetProps extends WidgetProps {
  /** Optional host hook (chart side panel) fired when the primary row changes. */
  onSymbolSelect?: (symbol: string) => void;
}

const SORT_INDICATOR_DURATION_MS = 1500;

/**
 * Unified Market Screener and Watchlist Widget.
 * Composes virtualized table rendering, realtime Upstox quotes streaming,
 * multi-tier sorting, formula engine evaluation, and preference storage.
 */
export function ScreenerWidget({
  instanceId,
  settings,
  onSettingsChange,
  onSymbolSelect,
}: ScreenerWidgetProps): React.ReactElement {
  const typed = settings as unknown as ScreenerSettings;
  const listId = typed.listId ?? null;
  const columnSetId = typed.columnSetId ?? null;
  const filtersBypassed = typed.filtersBypassed === true;
  const sort = useMemo(() => resolveSort(typed.sort), [typed.sort]);

  const userLists = usePrefsStore((s) => s.lists);
  const columnSets = usePrefsStore((s) => s.columnSets);
  const quickSlots = usePrefsStore((s) => s.settings.quickSlots) ?? {};
  const quickSlotGroups = usePrefsStore((s) => s.settings.quickSlotGroups) ?? [];
  const builtIns = useMemo(() => getBuiltInLists(), []);

  const activeSet = useMemo(
    () =>
      columnSetId !== null
        ? columnSets.find((c) => c.id === columnSetId) ?? null
        : null,
    [columnSetId, columnSets],
  );

  const columns = useMemo(() => {
    if (typed.columns !== undefined) return resolveColumns(typed.columns);
    if (activeSet !== null) return resolveColumns(activeSet.columns);
    return DEFAULT_COLUMNS;
  }, [typed.columns, activeSet]);

  const dirty = activeSet !== null && typed.columns !== undefined;

  const hasActiveFilters = useMemo(
    () => columns.some((c) => (c.filter?.state ?? "off") !== "off"),
    [columns],
  );

  const liveSort = typed.liveSort ?? false;
  const liveFilter = typed.liveFilter ?? false;

  const data = useScreenerData(
    listId,
    columns,
    sort,
    filtersBypassed,
    liveFilter,
    instanceId,
  );

  const [frozenSortKey, setFrozenSortKey] = useState<string[] | null>(null);

  useEffect(() => {
    setFrozenSortKey(null);
  }, [listId]);

  const flaggedSymbols = useMemo(() => {
    const out = new Set<string>();
    for (const l of userLists) {
      if (l.type === "color") {
        for (const s of l.symbols) out.add(s);
      }
    }
    return out;
  }, [userLists]);

  // Maintain frozen sort snapshot unless liveSort is active
  useEffect(() => {
    if (liveSort) return;
    if (frozenSortKey !== null) return;
    if (!isSortActive(sort)) return;
    if (data.status !== "ready" || data.building || data.rows.length === 0) {
      return;
    }
    const col = sort.column;
    if (col !== null) {
      const pending = data.rows.some((r) => {
        const st = r.cellStates[col.columnId];
        return st === "idle" || st === "loading";
      });
      if (pending) return;
    }
    setFrozenSortKey(
      sortRows(data.rows, sort, flaggedSymbols).map((r) => r.symbol),
    );
  }, [
    liveSort,
    frozenSortKey,
    sort,
    data.status,
    data.building,
    data.rows,
    flaggedSymbols,
  ]);

  const displayRows = useMemo<ScreenerRow[]>(() => {
    if (liveSort && isSortActive(sort)) {
      return sortRows(data.rows, sort, flaggedSymbols);
    }
    if (frozenSortKey !== null) {
      const bySymbol = new Map<string, ScreenerRow>();
      for (const r of data.rows) bySymbol.set(r.symbol, r);
      const out: ScreenerRow[] = [];
      const seen = new Set<string>();
      for (const sym of frozenSortKey) {
        const row = bySymbol.get(sym);
        if (row !== undefined) {
          out.push(row);
          seen.add(sym);
        }
      }
      for (const r of data.rows) {
        if (!seen.has(r.symbol)) out.push(r);
      }
      return out;
    }
    return data.rows;
  }, [data.rows, sort, frozenSortKey, liveSort, flaggedSymbols]);

  const partitionIndex = useMemo(() => {
    if (sort.flagged === null || displayRows.length === 0) return -1;
    const firstRow = displayRows[0];
    if (firstRow === undefined) return -1;
    const first = flaggedSymbols.has(firstRow.symbol);
    for (let i = 1; i < displayRows.length; i++) {
      const r = displayRows[i];
      if (r !== undefined && flaggedSymbols.has(r.symbol) !== first) {
        return i;
      }
    }
    return -1;
  }, [displayRows, flaggedSymbols, sort.flagged]);

  const { selectedSymbol, setSelectedSymbol: setChannelSymbol } =
    useWidgetChannel(instanceId);
  const setSelectedSymbol = useCallback(
    (symbol: string) => {
      setChannelSymbol(symbol);
      onSymbolSelect?.(symbol);
    },
    [setChannelSymbol, onSymbolSelect],
  );

  // Modular selection state
  const {
    selectedSymbols,
    setSelectedSymbols,
    anchorSymbolRef,
    selectReplace,
    selectToggle,
    selectRange,
    selectByOffset,
    selectAbsolute,
    selectAll,
    clearSelection,
    handleRowContextMenu,
  } = useRowSelection({
    displayRows,
    selectedSymbol,
    setSelectedSymbol,
  });

  useEffect(() => {
    useActiveListStore.getState().setActive(instanceId, listId);
    return () => {
      useActiveListStore.getState().clearIf(instanceId);
    };
  }, [instanceId, listId]);

  useEffect(() => {
    clearSelection();
  }, [listId, clearSelection]);

  const colorLists = useMemo(
    () => userLists.filter((l) => l.type === "color"),
    [userLists],
  );
  const colorMembership = useMemo(
    () => buildColorMembership(colorLists),
    [colorLists],
  );
  const targetLists = useMemo(
    () =>
      userLists.filter((l) => l.type === "simple" || l.type === "color"),
    [userLists],
  );

  const [listEditor, setListEditor] = useState<{
    open: boolean;
    initial: (typeof userLists)[number] | null;
  }>({ open: false, initial: null });
  const [listDialogOpen, setListDialogOpen] = useState(false);
  const [editColumnsOpen, setEditColumnsOpen] = useState(false);
  const [quickSlotsOpen, setQuickSlotsOpen] = useState(false);
  const [columnSetDialog, setColumnSetDialog] = useState<{
    open: boolean;
    mode: "save" | "rename";
    targetId: string | null;
    initialName: string;
  }>({ open: false, mode: "save", targetId: null, initialName: "" });

  const visibleColumns = useMemo(
    () => columns.filter((c) => c.visible !== false),
    [columns],
  );

  const updateColumns = useCallback(
    (next: ScreenerColumn[]) => {
      onSettingsChange({ columns: next });
    },
    [onSettingsChange],
  );

  const handleListChange = useCallback(
    (id: string | null) => {
      onSettingsChange({ listId: id });
    },
    [onSettingsChange],
  );

  const sortClearTimerRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (sortClearTimerRef.current !== null) {
        window.clearTimeout(sortClearTimerRef.current);
      }
    };
  }, []);

  const [sortVersion, setSortVersion] = useState(0);

  const applySort = useCallback(
    (next: ScreenerSort, opts: { fadeIndicator: boolean }) => {
      onSettingsChange({ sort: next });
      if (sortClearTimerRef.current !== null) {
        window.clearTimeout(sortClearTimerRef.current);
        sortClearTimerRef.current = null;
      }
      if (!isSortActive(next)) {
        setFrozenSortKey(null);
      } else {
        const sorted = sortRows(data.rows, next, flaggedSymbols);
        setFrozenSortKey(sorted.map((r) => r.symbol));
      }
      setSortVersion((v) => v + 1);
      if (opts.fadeIndicator && !liveSort && next.column !== null) {
        sortClearTimerRef.current = window.setTimeout(() => {
          onSettingsChange({ sort: { ...next, column: null } });
          sortClearTimerRef.current = null;
        }, SORT_INDICATOR_DURATION_MS);
      }
    },
    [data.rows, flaggedSymbols, onSettingsChange, liveSort],
  );

  const handleSortClick = useCallback(
    (columnId: string) => {
      applySort(
        { ...sort, column: nextSort(sort.column, columnId) },
        { fadeIndicator: true },
      );
    },
    [sort, applySort],
  );

  const handleSortFlagged = useCallback(
    (direction: SortDirection | null) => {
      applySort({ ...sort, flagged: direction }, { fadeIndicator: false });
    },
    [sort, applySort],
  );

  const handleClearSortTier = useCallback(
    (tier: "flagged" | "column") => {
      applySort(
        tier === "flagged"
          ? { ...sort, flagged: null }
          : { ...sort, column: null },
        { fadeIndicator: false },
      );
    },
    [sort, applySort],
  );

  const handleResizeColumn = useCallback(
    (id: string, width: number) => {
      updateColumns(
        columns.map((c) => (c.id === id ? { ...c, width } : c)),
      );
    },
    [columns, updateColumns],
  );

  const handleReorderColumns = useCallback(
    (nextVisibleIds: string[]) => {
      const byId = new Map(columns.map((c) => [c.id, c]));
      let visiblePos = 0;
      const next = columns.map((c) => {
        if (c.visible === false) return c;
        const nextId = nextVisibleIds[visiblePos++];
        return byId.get(nextId ?? c.id) ?? c;
      });
      updateColumns(next);
    },
    [columns, updateColumns],
  );

  const handleToggleBypassFilters = useCallback(() => {
    onSettingsChange({ filtersBypassed: !filtersBypassed });
  }, [filtersBypassed, onSettingsChange]);

  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const handleCopySymbols = useCallback(async (): Promise<void> => {
    if (data.rows.length === 0) {
      setCopyStatus("No symbols to copy");
      window.setTimeout(() => setCopyStatus(null), 1500);
      return;
    }
    const symbols = data.rows.map((r) => r.symbol);
    const ok = await copySymbolsToClipboard(symbols);
    setCopyStatus(
      ok
        ? `Copied ${symbols.length} symbol${symbols.length === 1 ? "" : "s"}`
        : "Copy failed — clipboard blocked",
    );
    window.setTimeout(() => setCopyStatus(null), 1500);
  }, [data.rows]);

  const createColumnSet = usePrefsStore((s) => s.createColumnSet);
  const updateColumnSet = usePrefsStore((s) => s.updateColumnSet);

  const handleSaveSetClick = useCallback(() => {
    setColumnSetDialog({
      open: true,
      mode: "save",
      targetId: null,
      initialName: activeSet?.name ?? "",
    });
  }, [activeSet]);

  const handleColumnSetDialogConfirm = useCallback(
    (name: string) => {
      if (columnSetDialog.mode === "save") {
        const existing = columnSets.find(
          (c) => c.name.toLowerCase() === name.toLowerCase(),
        );
        if (existing !== undefined) {
          updateColumnSet(existing.id, { name, columns });
          onSettingsChange({ columnSetId: existing.id, columns: undefined });
        } else {
          const created = createColumnSet({ name, columns });
          onSettingsChange({ columnSetId: created.id, columns: undefined });
        }
      } else if (columnSetDialog.targetId !== null) {
        updateColumnSet(columnSetDialog.targetId, { name });
      }
      setColumnSetDialog({
        open: false,
        mode: "save",
        targetId: null,
        initialName: "",
      });
    },
    [
      columnSetDialog.mode,
      columnSetDialog.targetId,
      columns,
      columnSets,
      createColumnSet,
      updateColumnSet,
      onSettingsChange,
    ],
  );

  const allLists = useMemo(
    () => [...userLists, ...builtIns],
    [userLists, builtIns],
  );
  const selectedList = allLists.find((l) => l.id === listId) ?? null;
  const selectedUserList =
    listId !== null && !isBuiltInListId(listId) ? selectedList : null;

  const favouriteListIds = usePrefsStore((s) => s.settings.favouriteListIds);
  const favouriteLists = useMemo(() => {
    const byId = new Map(allLists.map((l) => [l.id, l]));
    const out: typeof allLists = [];
    for (const id of favouriteListIds) {
      const l = byId.get(id);
      if (l !== undefined) out.push(l);
    }
    return out;
  }, [favouriteListIds, allLists]);

  const updateList = usePrefsStore((s) => s.updateList);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (data.status !== "ready") return;

      if ((e.metaKey || e.ctrlKey) && (e.key === "a" || e.key === "A")) {
        e.preventDefault();
        selectAll();
        return;
      }

      if (e.key === "Delete" || e.key === "Backspace") {
        if (selectedSymbols.size === 0) return;
        if (
          selectedList === null ||
          (selectedList.type !== "simple" && selectedList.type !== "color")
        ) {
          return;
        }
        e.preventDefault();
        removeSymbolsFromList(
          selectedList,
          [...selectedSymbols],
          updateList,
        );
        clearSelection();
        return;
      }

      // Quick-slot keys 1–9 and 0: add/remove selected symbols from assigned list
      if (/^[0-9]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const key = e.key as QuickSlotKey;

        // Find which group and slot owns this key
        const targetGroup = quickSlotGroups.find((g) => g.slots.some((s) => s.key === key));
        const targetSlot = targetGroup?.slots.find((s) => s.key === key);

        // Fallback to quickSlots flat map if groups haven't initialized
        const listId = targetSlot?.listId ?? quickSlots[key];

        if (listId === undefined) {
          toast(`Key ${key}: no list assigned — open Quick lists to assign one`, "default");
          return;
        }

        const targetList = userLists.find((l) => l.id === listId && l.type === "simple");
        if (targetList === undefined) {
          toast(`Key ${key}: list no longer exists — reassign in Quick lists`, "destructive");
          return;
        }

        // Symbols to act on: multi-selection, or single selected symbol
        const symbols: string[] =
          selectedSymbols.size > 0
            ? Array.from(selectedSymbols)
            : selectedSymbol != null
              ? [selectedSymbol]
              : [];

        if (symbols.length === 0) {
          toast(`Key ${key}: select a row first`, "default");
          return;
        }

        e.preventDefault();

        // Determine membership: if ALL symbols are already in the list → remove; else add
        const memberSet = new Set(targetList.symbols);
        const allInList = symbols.every((s) => memberSet.has(s));

        const allLists = usePrefsStore.getState().lists;

        if (allInList) {
          removeSymbolsFromList(targetList, symbols, updateList);
          const label = symbols.length === 1 ? symbols[0] : `${symbols.length} symbols`;
          toast(`Removed ${label} from ${targetList.name}`, "default");
        } else {
          // Enforce mutual exclusion within the same group:
          // If symbol is in another slot of this group, remove it from that slot's list
          const removedFromNames: string[] = [];
          if (targetGroup) {
            const symbolsSet = new Set(symbols);
            const otherSlots = targetGroup.slots.filter((s) => s.key !== key && s.listId);
            for (const otherSlot of otherSlots) {
              if (!otherSlot.listId) continue;
              const otherList = allLists.find(
                (l) => l.id === otherSlot.listId && l.type === "simple",
              );
              if (!otherList) continue;
              const overlap = otherList.symbols.filter((s) => symbolsSet.has(s));
              if (overlap.length > 0) {
                removeSymbolsFromList(otherList, overlap, updateList);
                removedFromNames.push(otherList.name);
              }
            }
          }

          addSymbolsToList(targetList, symbols, allLists, updateList);
          const label = symbols.length === 1 ? symbols[0] : `${symbols.length} symbols`;
          if (removedFromNames.length > 0) {
            toast(
              `Added ${label} to ${targetList.name} (removed from ${removedFromNames.join(", ")})`,
              "success",
            );
          } else {
            toast(`Added ${label} to ${targetList.name}`, "success");
          }
        }
        return;
      }

      switch (e.key) {
        case "ArrowDown":
          e.preventDefault();
          selectByOffset(1);
          return;
        case "ArrowUp":
          e.preventDefault();
          selectByOffset(-1);
          return;
        case "PageDown":
          e.preventDefault();
          selectByOffset(10);
          return;
        case "PageUp":
          e.preventDefault();
          selectByOffset(-10);
          return;
        case "Home":
          e.preventDefault();
          selectAbsolute(0);
          return;
        case "End":
          e.preventDefault();
          selectAbsolute(displayRows.length - 1);
          return;
        default:
          return;
      }
    },
    [
      data.status,
      displayRows.length,
      quickSlots,
      quickSlotGroups,
      userLists,
      selectedSymbol,
      selectedSymbols,
      selectedList,
      updateList,
      selectAll,
      clearSelection,
      selectByOffset,
      selectAbsolute,
    ],
  );

  return (
    <div
      className="flex h-full w-full flex-col outline-none"
      tabIndex={0}
      onKeyDown={handleKeyDown}
    >
      {/* Toolbar */}
      <div className="flex shrink-0 items-center gap-2 border-b border-border bg-card px-2 py-1.5">
        <button
          type="button"
          onClick={() => setListDialogOpen(true)}
          className="flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-sm border border-border/50 bg-background/50 px-2.5 text-xs font-medium text-foreground hover:bg-background/80"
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

        <div className="scrollbar-thin flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {favouriteLists.map((l) => {
            const isActive = listId === l.id;
            const ring = isActive
              ? "ring-1 ring-primary ring-offset-1 ring-offset-card"
              : "hover:ring-1 hover:ring-border/80";
            const initial = l.name.charAt(0).toUpperCase();
            const isColorList =
              l.type === "color" &&
              typeof l.color === "string" &&
              l.color.length > 0;
            // Find if this list has a quick-slot assignment
            const slotKey = Object.entries(quickSlots).find(([, id]) => id === l.id)?.[0];
            return (
              <button
                key={l.id}
                type="button"
                onClick={() => handleListChange(l.id)}
                title={slotKey !== undefined ? `${l.name} · key ${slotKey}` : l.name}
                className="shrink-0 cursor-pointer rounded-sm p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <span
                  className={`flex h-3.5 w-3.5 items-center justify-center overflow-hidden rounded-full border border-border/60 bg-background/40 transition-shadow ${ring}`}
                >
                  {isColorList ? (
                    <FlagGlyph
                      className="h-2.5 w-2.5"
                      style={{ color: l.color }}
                    />
                  ) : (
                    <span className="font-mono text-[8px] font-semibold leading-none text-foreground">
                      {initial}
                    </span>
                  )}
                </span>

              </button>
            );
          })}
        </div>

        {hasActiveFilters ? (
          <button
            type="button"
            onClick={handleToggleBypassFilters}
            className={`shrink-0 cursor-pointer rounded-sm p-1 transition-colors ${
              filtersBypassed
                ? "bg-amber-500/10 text-amber-500"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
            title={
              filtersBypassed
                ? "Filters bypassed — showing all rows"
                : "Bypass column filters"
            }
          >
            {filtersBypassed ? (
              <FilterX className="h-3.5 w-3.5" />
            ) : (
              <Filter className="h-3.5 w-3.5" />
            )}
          </button>
        ) : null}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="shrink-0 cursor-pointer rounded-sm p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              title="More options"
            >
              <MoreVertical className="h-3.5 w-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuItem
              onSelect={() => setListEditor({ open: true, initial: null })}
            >
              <Plus className="h-3 w-3" />
              New list
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setListDialogOpen(true)}>
              <ListIcon className="h-3 w-3" />
              Browse all lists…
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setQuickSlotsOpen(true)}>
              <Keyboard className="h-3 w-3" />
              Quick lists (1–0)…
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setEditColumnsOpen(true)}>
              <Columns3
                className={`h-3 w-3 ${dirty ? "text-amber-500" : ""}`}
              />
              <span className={dirty ? "text-amber-500" : ""}>
                Edit columns
                {activeSet !== null
                  ? ` — ${activeSet.name}${dirty ? " *" : ""}`
                  : ""}
              </span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={data.rows.length === 0}
              onSelect={() => void handleCopySymbols()}
            >
              <Copy className="h-3 w-3" />
              Copy filtered symbols
              {data.rows.length > 0 ? (
                <span className="ml-auto font-tabular text-[10px] text-muted-foreground">
                  {data.rows.length}
                </span>
              ) : null}
            </DropdownMenuItem>
            {selectedUserList !== null ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={() =>
                    setListEditor({ open: true, initial: selectedUserList })
                  }
                >
                  <Pencil className="h-3 w-3" />
                  Rename / edit list
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="text-destructive"
                  onSelect={() => {
                    if (selectedUserList === null) return;
                    usePrefsStore.getState().deleteList(selectedUserList.id);
                    onSettingsChange({ listId: null });
                  }}
                >
                  <Trash2 className="h-3 w-3" />
                  Delete list
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {copyStatus !== null ? (
        <div className="shrink-0 border-b border-border/60 bg-emerald-500/10 px-3 py-1 text-[10px] text-emerald-500">
          {copyStatus}
        </div>
      ) : null}

      {data.building && data.status === "ready" ? (
        <div className="shrink-0 border-b border-border/60 bg-primary/5 px-3 py-1 text-[10px] text-primary">
          Building columns… filter and sort apply once every row is evaluated.
        </div>
      ) : null}

      {/* Body */}
      <div className="flex-1 overflow-hidden">
        {data.status === "idle" ? (
          <EmptyState
            title="Pick a list"
            body="Choose a built-in market list, or create your own."
          />
        ) : data.status === "loading" ? (
          <EmptyState title="Loading…" body="Fetching universe from proxy." />
        ) : data.status === "error" ? (
          <EmptyState
            title="Could not load"
            body={data.error ?? "Unknown error from scan."}
            tone="destructive"
          />
        ) : data.status === "empty" ? (
          <EmptyState
            title="No symbols"
            body={
              hasActiveFilters && !filtersBypassed
                ? "No symbols match the active filters."
                : "The list resolved to zero symbols."
            }
          />
        ) : (
          <ScreenerTable
            rows={displayRows}
            columns={visibleColumns}
            sort={sort}
            partitionIndex={partitionIndex}
            sortVersion={sortVersion}
            onSortClick={handleSortClick}
            onSortFlagged={handleSortFlagged}
            onEditColumn={() => setEditColumnsOpen(true)}
            onRemoveColumn={(id) =>
              updateColumns(columns.filter((c) => c.id !== id))
            }
            colorLists={colorLists}
            colorMembership={colorMembership}
            selectedSymbol={selectedSymbol}
            selectedSymbols={selectedSymbols}
            onSelectReplace={selectReplace}
            onSelectToggle={selectToggle}
            onSelectRange={selectRange}
            onRowContextMenu={handleRowContextMenu}
            targetLists={targetLists}
            onResizeColumn={handleResizeColumn}
            onReorderColumns={handleReorderColumns}
            onVisibleSymbolsChange={data.setVisibleSymbols}
            onCreateAlert={(symbol) => {
              useAlertDialog.getState().openCreate({ symbol });
            }}
          />
        )}
      </div>

      {/* Status bar */}
      {data.status === "ready" || data.status === "empty" ? (
        <div className="flex shrink-0 items-center gap-2 border-t border-border bg-card/50 px-3 py-1 text-[10px] text-muted-foreground">
          {hasActiveFilters && !filtersBypassed ? (
            <span className="font-tabular tabular-nums">
              <span className="text-foreground">
                {data.filteredCount.toLocaleString()}
              </span>{" "}
              of{" "}
              <span className="text-foreground">
                {data.totalCount.toLocaleString()}
              </span>{" "}
              symbols match
            </span>
          ) : (
            <span className="font-tabular tabular-nums">
              <span className="text-foreground">
                {data.totalCount.toLocaleString()}
              </span>{" "}
              symbol{data.totalCount === 1 ? "" : "s"}
            </span>
          )}
          <span aria-hidden className="opacity-50">
            ·
          </span>
          <SnapshotFreshness
            lastSnapshotAt={data.lastSnapshotAt}
            intervalMs={data.snapshotIntervalMs}
            refreshing={data.refreshing}
          />
          {data.evalDurationMs !== null && (
            <>
              <span aria-hidden className="opacity-50">
                ·
              </span>
              <span
                className="font-tabular tabular-nums opacity-80"
                title={`Vector evaluation: ${data.evalDurationMs > 0 ? `${data.evalDurationMs}ms` : "<15ms (RAM)"} (Total request: ${data.durationMs ?? 0}ms)`}
              >
                {data.evalDurationMs > 0 ? `${data.evalDurationMs}ms` : "<15ms"} eval
              </span>
            </>
          )}
          <button
            type="button"
            onClick={data.refreshNow}
            disabled={data.refreshing}
            title="Refresh now"
            aria-label="Refresh snapshot now"
            className="cursor-pointer rounded p-0.5 text-muted-foreground hover:bg-muted/50 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3 w-3 ${data.refreshing ? "animate-spin" : ""}`}
            />
          </button>
          <span aria-hidden className="ml-auto opacity-50">
            ·
          </span>
          <button
            type="button"
            onClick={() => onSettingsChange({ liveFilter: !liveFilter })}
            title={
              liveFilter
                ? "Filter re-runs on every tick — click to freeze membership"
                : "Filter membership frozen — click to make it live"
            }
            className={`cursor-pointer rounded px-1 py-0.5 font-tabular tabular-nums hover:bg-muted/60 ${
              liveFilter ? "text-emerald-500" : "text-muted-foreground"
            }`}
          >
            Live filter:{" "}
            <span className="font-semibold">{liveFilter ? "on" : "off"}</span>
          </button>
          <button
            type="button"
            onClick={() => onSettingsChange({ liveSort: !liveSort })}
            title={
              liveSort
                ? "Sort re-runs on every tick — click to freeze order"
                : "Sort order frozen — click to live-sort"
            }
            className={`cursor-pointer rounded px-1 py-0.5 font-tabular tabular-nums hover:bg-muted/60 ${
              liveSort ? "text-emerald-500" : "text-muted-foreground"
            }`}
          >
            Live sort:{" "}
            <span className="font-semibold">{liveSort ? "on" : "off"}</span>
          </button>
          <SortChip
            sort={sort}
            columns={columns}
            flaggedCount={partitionIndex}
            onClearTier={handleClearSortTier}
          />
        </div>
      ) : null}

      {/* Modals */}
      <EditColumnsDialog
        open={editColumnsOpen}
        onClose={() => setEditColumnsOpen(false)}
        columns={columns}
        columnSets={columnSets}
        onColumnsChange={updateColumns}
        onSaveSet={handleSaveSetClick}
      />
      <ListEditor
        open={listEditor.open}
        initial={listEditor.initial}
        onClose={() => setListEditor({ open: false, initial: null })}
        onSaved={(savedId) => handleListChange(savedId)}
      />
      <ListSelectionDialog
        open={listDialogOpen}
        onOpenChange={setListDialogOpen}
        selectedId={listId}
        onSelect={(id) => handleListChange(id)}
      />
      <QuickSlotSettingsDialog
        open={quickSlotsOpen}
        onOpenChange={setQuickSlotsOpen}
      />
      <SaveColumnSetDialog
        open={columnSetDialog.open}
        mode={columnSetDialog.mode}
        initialName={columnSetDialog.initialName}
        onClose={() =>
          setColumnSetDialog({
            open: false,
            mode: "save",
            targetId: null,
            initialName: "",
          })
        }
        onConfirm={handleColumnSetDialogConfirm}
      />
    </div>
  );
}
