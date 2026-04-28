import {
  ChevronDown,
  Columns3,
  Copy,
  Filter,
  FilterX,
  List as ListIcon,
  MoreVertical,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useWidgetChannel } from "../../../lib/widget-channel.js";
import { useActiveListStore } from "../../../stores/active-list-store.js";
import { useCommandPaletteStore } from "../../../stores/command-palette-store.js";
import { usePrefsStore } from "../../../stores/prefs-store.js";
import type { WidgetProps } from "../../../types/layout.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu.js";

import { CreateAlertDialog } from "../alerts/create-alert-dialog.js";

import { getBuiltInLists, isBuiltInListId } from "./built-in-lists.js";
import { buildColorMembership, FlagGlyph } from "./color-ribbon.js";
import { copySymbolsToClipboard } from "./copy-symbols.js";
import { EditColumnsDialog } from "./edit-columns-dialog.js";
import { ListEditor } from "./list-editor.js";
import { ListSelectionDialog } from "./list-selection-dialog.js";
import { SaveColumnSetDialog } from "./save-column-set-dialog.js";
import { ScreenerTable } from "./screener-table.js";
import {
  DEFAULT_COLUMNS,
  nextSort,
  resolveColumns,
  resolveSort,
  type ScreenerColumn,
  type SortState,
} from "./types.js";
import { sortRows, useScreenerData, type ScreenerRow } from "./use-screener-data.js";

interface ScreenerSettings {
  listId?: string | null;
  /** Local override of the active set's columns. */
  columns?: ScreenerColumn[];
  /** Currently-active saved column set. */
  columnSetId?: string | null;
  sort?: SortState | null;
  /** Whether per-column filters are bypassed (FilterX toggle on). */
  filtersBypassed?: boolean;
}

/**
 * Phase-2 screener widget — terminal-data parity:
 *
 *   Toolbar: ⟨List ▾⟩ ⟨+⟩ ⟨pencil for user list⟩ ┄┄┄ ⟨FilterX (when filters active)⟩ ⟨Columns⟩ ⟨⋮⟩
 *
 *   Body: live table with sortable headers, cell flash, click → properties.
 *
 *   Modals:
 *     - ListSelectionDialog (5-tab list picker)
 *     - ListEditor (create / edit a user list)
 *     - EditColumnsDialog (modal column manager — table layout)
 *       └ ColumnPropertiesDialog (per-column deep edit)
 *     - SaveColumnSetDialog (name prompt for save / rename)
 *
 *   Persistence:
 *     - Widget settings (listId, columns, columnSetId, sort, filtersBypassed)
 *       round-trip via the layout-store → prefs.json.
 *     - Column sets + user lists live in prefs-store, shared across widgets.
 */
export function ScreenerWidget({
  instanceId,
  settings,
  onSettingsChange,
}: WidgetProps): React.ReactElement {
  const typed = settings as unknown as ScreenerSettings;
  const listId = typed.listId ?? null;
  const columnSetId = typed.columnSetId ?? null;
  const filtersBypassed = typed.filtersBypassed === true;
  const sort = useMemo(() => resolveSort(typed.sort), [typed.sort]);

  const userLists = usePrefsStore((s) => s.lists);
  const columnSets = usePrefsStore((s) => s.columnSets);
  const builtIns = useMemo(() => getBuiltInLists(), []);

  // Column resolution: local override → saved set → DEFAULT_COLUMNS.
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

  /** Set is loaded but the user has edited columns since (drift). */
  const dirty = activeSet !== null && typed.columns !== undefined;

  /** True when at least one column has filter state ≠ off. */
  const hasActiveFilters = useMemo(
    () => columns.some((c) => (c.filter?.state ?? "off") !== "off"),
    [columns],
  );

  const data = useScreenerData(listId, columns, sort, filtersBypassed);

  // Sort/freeze model — see the long comment near `handleSortClick`.
  // Declared up here so keyboard nav handlers can use the post-sort
  // `displayRows` and "next/prev" matches the user's visible order.
  const screenerAutoSort = usePrefsStore((s) => s.settings.screenerAutoSort);
  const [frozenSortKey, setFrozenSortKey] = useState<string[] | null>(null);
  // List switch invalidates the frozen order — old symbols aren't even
  // in the new universe.
  useEffect(() => {
    setFrozenSortKey(null);
  }, [listId]);

  const displayRows = useMemo<ScreenerRow[]>(() => {
    if (screenerAutoSort && sort !== null) {
      return sortRows(data.rows, sort);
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
  }, [data.rows, sort, frozenSortKey, screenerAutoSort]);

  // Selected symbol — owned by this widget's channel (or the global
  // context if the pane has no channel color). Click + keyboard nav
  // both call setSelectedSymbol, which updates the layout store, fans
  // out via channelBus, and forwards to tradingview.com via the SW.
  const { selectedSymbol, setSelectedSymbol } = useWidgetChannel(instanceId);

  // Publish "this screener owns the active list" to the global store so
  // the command palette (Cmd+K) can scope its add/remove operations to
  // this list. Last-write-wins across multiple screener instances —
  // matches what the user perceives as "the active list".
  useEffect(() => {
    useActiveListStore.getState().setActive(instanceId, listId);
    return () => {
      useActiveListStore.getState().clearIf(instanceId);
    };
  }, [instanceId, listId]);

  // Keyboard nav: when a row is selected and the screener has focus,
  // ArrowUp/Down move the selection one row at a time, Home/End jump to
  // the ends, PageUp/Down move 10 rows. We implement this at the widget
  // level (rather than per-row) so a single global handler is enough.
  const handleSelectByOffset = useCallback(
    (offset: number) => {
      if (displayRows.length === 0) return;
      const currentIdx = selectedSymbol === undefined
        ? -1
        : displayRows.findIndex((r) => r.symbol === selectedSymbol);
      const startIdx = currentIdx === -1 ? 0 : currentIdx;
      const next = clamp(startIdx + offset, 0, displayRows.length - 1);
      setSelectedSymbol(displayRows[next]!.symbol);
    },
    [displayRows, selectedSymbol, setSelectedSymbol],
  );

  const handleSelectAbsolute = useCallback(
    (idx: number) => {
      if (displayRows.length === 0) return;
      const clamped = clamp(idx, 0, displayRows.length - 1);
      setSelectedSymbol(displayRows[clamped]!.symbol);
    },
    [displayRows, setSelectedSymbol],
  );

  // Color lists drive the per-row ribbon. There are exactly five — seeded
  // by `prefs-store` on boot — so this filter is essentially a stable
  // five-element slice of `userLists` once hydration finishes. Computed
  // once per render and passed down to every Row so each individual
  // ColorRibbon doesn't have to subscribe to the prefs store independently.
  const colorLists = useMemo(
    () => userLists.filter((l) => l.type === "color"),
    [userLists],
  );
  const colorMembership = useMemo(
    () => buildColorMembership(colorLists),
    [colorLists],
  );
  // Lists that accept direct symbol membership edits: simple + color.
  // Combo (derived union) and system (proxy catalog) lists don't, so
  // they are excluded. Drives the row right-click "Add to Watchlist"
  // submenu and the Cmd+K palette's add-target picker.
  const targetLists = useMemo(
    () =>
      userLists.filter((l) => l.type === "simple" || l.type === "color"),
    [userLists],
  );

  // ─── Modal state ─────────────────────────────────────────────────
  const [listEditor, setListEditor] = useState<{
    open: boolean;
    initial: typeof userLists[number] | null;
  }>({ open: false, initial: null });
  const [listDialogOpen, setListDialogOpen] = useState(false);
  const [editColumnsOpen, setEditColumnsOpen] = useState(false);
  const [columnSetDialog, setColumnSetDialog] = useState<{
    open: boolean;
    mode: "save" | "rename";
    targetId: string | null;
    initialName: string;
  }>({ open: false, mode: "save", targetId: null, initialName: "" });

  // Right-click "Add alert…" on a row pops the create-alert dialog with
  // the symbol pre-filled. The widget owns this state because each
  // screener instance can have an independent in-flight alert draft.
  const [alertDraftSymbol, setAlertDraftSymbol] = useState<string | null>(
    null,
  );

  // ─── Settings handlers ───────────────────────────────────────────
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

  // Sort model:
  //
  // The widget owns the row order, not the data hook. When the user
  // clicks a column header we *snapshot* the rows in sorted order into
  // `frozenSortKey` (an array of symbols). Subsequent renders pull the
  // latest row data for those symbols out of `data.rows` but render
  // them in the frozen order — values update live, positions don't.
  //
  // The `sort` settings prop is used purely for the UI indicator
  // (which header arrow to show) and clears itself on a timer in
  // manual mode. The frozen order survives the indicator clearing —
  // that's the whole point: "once sorted, keep it as it is".
  //
  // In auto-sort mode (opt-in), the active sort re-applies on every
  // render and the frozen-key path is bypassed entirely.
  const sortClearTimerRef = useRef<number | null>(null);
  const SORT_INDICATOR_DURATION_MS = 1500;
  useEffect(() => {
    return () => {
      if (sortClearTimerRef.current !== null) {
        window.clearTimeout(sortClearTimerRef.current);
      }
    };
  }, []);

  const handleSortClick = useCallback(
    (columnId: string) => {
      const next = nextSort(sort, columnId);
      onSettingsChange({ sort: next });
      if (sortClearTimerRef.current !== null) {
        window.clearTimeout(sortClearTimerRef.current);
        sortClearTimerRef.current = null;
      }
      if (next === null) {
        // Cycled back to "no sort" — drop the frozen order, fall back
        // to natural row order.
        setFrozenSortKey(null);
      } else {
        // Snapshot the *currently visible* rows in the new sort order.
        // We sort `data.rows` (post-filter) so the frozen list reflects
        // exactly what the user is looking at.
        const sorted = sortRows(data.rows, next);
        setFrozenSortKey(sorted.map((r) => r.symbol));
      }
      // Manual mode: the indicator fades after a moment; the frozen
      // order stays. Auto mode: indicator stays as long as a sort is
      // active.
      if (!screenerAutoSort && next !== null) {
        sortClearTimerRef.current = window.setTimeout(() => {
          onSettingsChange({ sort: null });
          sortClearTimerRef.current = null;
        }, SORT_INDICATOR_DURATION_MS);
      }
    },
    [sort, data.rows, onSettingsChange, screenerAutoSort],
  );


  /** Persist a new pixel width for one column (drag-to-resize). */
  const handleResizeColumn = useCallback(
    (id: string, width: number) => {
      updateColumns(
        columns.map((c) => (c.id === id ? { ...c, width } : c)),
      );
    },
    [columns, updateColumns],
  );

  /**
   * Persist a new column order. The header drag operates on **visible**
   * columns only (it only sees those), so we reconstitute the full list
   * by walking the original `columns` and replacing each visible slot
   * with the next id from `nextVisibleIds`. Hidden columns keep their
   * original positions, which avoids surprises when the user un-hides
   * them later.
   */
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

  // Transient "Copied N symbols" status surfaced just below the toolbar.
  // Auto-clears after 1.5s so the user gets unambiguous feedback without a
  // global toast subsystem (we don't have one yet).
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

  // ─── Column-set handlers ─────────────────────────────────────────
  const createColumnSet = usePrefsStore((s) => s.createColumnSet);
  const updateColumnSet = usePrefsStore((s) => s.updateColumnSet);
  const deleteColumnSet = usePrefsStore((s) => s.deleteColumnSet);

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
        // Save-as: if a set with this name already exists, treat as overwrite.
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

  // ─── Toolbar list info ──────────────────────────────────────────
  const allLists = useMemo(
    () => [...userLists, ...builtIns],
    [userLists, builtIns],
  );
  const selectedList = allLists.find((l) => l.id === listId) ?? null;
  const selectedUserList =
    listId !== null && !isBuiltInListId(listId) ? selectedList : null;

  // Favourites — user-curated subset of `allLists` to surface as
  // quick-pick circles in the toolbar. Resolved by `favouriteListIds`
  // from settings, in insertion order; ids that no longer point at a
  // real list (deleted, renamed) are silently skipped.
  const favouriteListIds = usePrefsStore(
    (s) => s.settings.favouriteListIds,
  );
  const favouriteLists = useMemo(() => {
    const byId = new Map(allLists.map((l) => [l.id, l]));
    const out: typeof allLists = [];
    for (const id of favouriteListIds) {
      const l = byId.get(id);
      if (l !== undefined) out.push(l);
    }
    return out;
  }, [favouriteListIds, allLists]);

  // Keyboard handler — attached to the widget root with `tabIndex={0}` so
  // the user can arrow-navigate the screener after clicking on it.
  // Stop propagation on Up/Down so the layout's pane navigation doesn't
  // also consume them.
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      // Ignore key events from inside form controls (filter inputs, etc).
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (data.status !== "ready") return;
      switch (e.key) {
        case "ArrowDown":
          e.preventDefault();
          handleSelectByOffset(1);
          return;
        case "ArrowUp":
          e.preventDefault();
          handleSelectByOffset(-1);
          return;
        case "PageDown":
          e.preventDefault();
          handleSelectByOffset(10);
          return;
        case "PageUp":
          e.preventDefault();
          handleSelectByOffset(-10);
          return;
        case "Home":
          e.preventDefault();
          handleSelectAbsolute(0);
          return;
        case "End":
          e.preventDefault();
          handleSelectAbsolute(displayRows.length - 1);
          return;
        default:
          return;
      }
    },
    [data.status, displayRows.length, handleSelectByOffset, handleSelectAbsolute],
  );

  return (
    <div
      className="flex h-full w-full flex-col outline-none"
      tabIndex={0}
      onKeyDown={handleKeyDown}
    >
      {/* ─── Toolbar ────────────────────────────────────────────────── */}
      <div className="flex shrink-0 items-center gap-2 border-b border-border bg-card px-2 py-1.5">
        {/* List picker (button → modal). For colored lists we show a dot
            instead of the generic list icon so the user can see at a glance
            which color bucket the screener is currently scoped to. */}
        <button
          type="button"
          onClick={() => setListDialogOpen(true)}
          className="flex h-7 shrink-0 items-center gap-1.5 rounded-sm border border-border/50 bg-background/50 px-2.5 text-xs font-medium text-foreground hover:bg-background/80"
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

        {/* Favourites strip — opt-in quick-pick icons for lists the
            user has pinned via the star button in the list-selection
            dialog. Stays empty until they pin something, so the
            toolbar is uncluttered by default. Color lists render as
            the same flag-ribbon glyph the symbol-row ribbon uses
            (filled with the bucket's color) — the visual is shared
            across the screener so "blue flag = my blue list" works
            uniformly. Simple / combo lists use the first letter of
            their name. The active list gets a primary-color ring.
            Overflow scrolls horizontally so the toolbar stays a
            single row. */}
        <div className="scrollbar-thin flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {favouriteLists.map((l) => {
            const isActive = listId === l.id;
            // Sized to match a default Lucide icon button (p-1 around a
            // ~14 px glyph). The circle itself is h-3.5 w-3.5 so the
            // entire control reads visually as one more icon in the
            // toolbar row, not a chunky avatar tile.
            const ring = isActive
              ? "ring-1 ring-primary ring-offset-1 ring-offset-card"
              : "hover:ring-1 hover:ring-border/80";
            const initial = l.name.charAt(0).toUpperCase();
            const isColorList =
              l.type === "color" &&
              typeof l.color === "string" &&
              l.color.length > 0;
            return (
              <button
                key={l.id}
                type="button"
                onClick={() => handleListChange(l.id)}
                title={l.name}
                className="shrink-0 rounded-sm p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <span
                  className={`flex h-3.5 w-3.5 items-center justify-center overflow-hidden rounded-full border border-border/60 bg-background/40 transition-shadow ${ring}`}
                >
                  {isColorList ? (
                    // Inline `color` so `currentColor` in the glyph
                    // resolves to the bucket's swatch — same visual as
                    // the symbol-row ribbon.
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

        {/* FilterX (bypass) — only visible when there's at least one active
            filter. Sits between favourites and the kebab so it stays
            within easy reach without crowding the row. */}
        {hasActiveFilters ? (
          <button
            type="button"
            onClick={handleToggleBypassFilters}
            className={`shrink-0 rounded-sm p-1 transition-colors ${
              filtersBypassed
                ? "bg-warning/10 text-warning"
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

        {/* Single overflow kebab — folds in everything that used to live
            as separate buttons (new list, search & add, edit columns)
            plus the per-list actions (rename/edit, delete, copy). The
            extra click is worth it: the toolbar reads as "list +
            favourites + filter toggle" without an iconbar of fiddly
            actions distracting from the active universe. */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="shrink-0 rounded-sm p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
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
            <DropdownMenuItem
              onSelect={() => useCommandPaletteStore.getState().setOpen(true)}
            >
              <Search className="h-3 w-3" />
              Add symbols to list…
              <span className="ml-auto font-tabular text-[10px] text-muted-foreground">
                ⌘K
              </span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setListDialogOpen(true)}>
              <ListIcon className="h-3 w-3" />
              Browse all lists…
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setEditColumnsOpen(true)}>
              <Columns3 className={`h-3 w-3 ${dirty ? "text-warning" : ""}`} />
              <span className={dirty ? "text-warning" : ""}>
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

      {/* Transient copy-confirmation banner — fades on its own. */}
      {copyStatus !== null ? (
        <div className="shrink-0 border-b border-border/60 bg-success/10 px-3 py-1 text-[10px] text-success">
          {copyStatus}
        </div>
      ) : null}

      {/* Cold-load progress banner — formula columns are still being
          evaluated across the universe. Filter/sort are deliberately
          skipped during this window because partial results would
          misrepresent matches; the user gets an explicit "almost there"
          signal instead of silently incorrect filtered output. */}
      {data.building && data.status === "ready" ? (
        <div className="shrink-0 border-b border-border/60 bg-primary/5 px-3 py-1 text-[10px] text-primary">
          Building columns… filter and sort apply once every row is evaluated.
        </div>
      ) : null}

      {/* ─── Body ───────────────────────────────────────────────────── */}
      <div className="flex-1 overflow-hidden">
        {data.status === "idle" ? (
          <EmptyState
            title="Pick a list"
            body="Choose a built-in market list, or create your own."
          />
        ) : data.status === "loading" ? (
          <EmptyState title="Loading…" body="Fetching universe from the proxy." />
        ) : data.status === "error" ? (
          <EmptyState
            title="Could not load"
            body={data.error ?? "Unknown error from /scan."}
            tone="destructive"
          />
        ) : data.status === "empty" ? (
          <EmptyState title="No symbols" body="The list resolved to zero symbols." />
        ) : (
          <ScreenerTable
            rows={displayRows}
            columns={columns.filter((c) => c.visible !== false)}
            sort={sort}
            onSortClick={handleSortClick}
            onEditColumn={() => setEditColumnsOpen(true)}
            onRemoveColumn={(id) =>
              updateColumns(columns.filter((c) => c.id !== id))
            }
            colorLists={colorLists}
            colorMembership={colorMembership}
            selectedSymbol={selectedSymbol}
            onSelectSymbol={setSelectedSymbol}
            targetLists={targetLists}
            onResizeColumn={handleResizeColumn}
            onReorderColumns={handleReorderColumns}
            onVisibleSymbolsChange={data.setVisibleSymbols}
            onCreateAlert={(s) => setAlertDraftSymbol(s)}
          />
        )}
      </div>

      {/* Status bar — bottom-left counter showing how many symbols are
          currently rendered vs the underlying universe. With a filter
          active the user gets an immediate sense of how aggressive the
          filter is; without one it's a simple universe size readout.
          The counter sits in a thin shrink-0 row so it stays visible
          regardless of how the table scrolls. */}
      {data.status === "ready" ? (
        <div className="flex shrink-0 items-center gap-2 border-t border-border bg-card/50 px-3 py-1 text-[10px] text-muted-foreground">
          {hasActiveFilters && !filtersBypassed ? (
            <span className="font-tabular tabular-nums">
              <span className="text-foreground">
                {displayRows.length.toLocaleString()}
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
        </div>
      ) : null}

      {/* ─── Modals ─────────────────────────────────────────────────── */}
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
      <CreateAlertDialog
        open={alertDraftSymbol !== null}
        defaultSymbol={alertDraftSymbol ?? undefined}
        onClose={() => setAlertDraftSymbol(null)}
      />
    </div>
  );
}

// ─── Empty-state helper ─────────────────────────────────────────────

function EmptyState({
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
        <div className="mt-1 max-w-[240px] text-[11px] text-muted-foreground">
          {body}
        </div>
      </div>
    </div>
  );
}

// To avoid a stale reference: `deleteColumnSet` is declared but unused on
// purpose — the column-set delete flow lives inside EditColumnsDialog's
// "Load Set" submenu (and in the previous picker, removed in this refactor).
// Re-introduce here if the kebab grows that affordance.
void usePrefsStore.getState; // tree-shake guard

function clamp(n: number, lo: number, hi: number): number {
  if (n < lo) return lo;
  if (n > hi) return hi;
  return n;
}
