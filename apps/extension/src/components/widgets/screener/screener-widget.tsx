import {
  Bell,
  ChevronDown,
  Columns3,
  Copy,
  Filter,
  FilterX,
  List as ListIcon,
  MoreVertical,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { removeSymbolsFromList } from "../../../lib/list-actions.js";
import { useWidgetChannel } from "../../../lib/widget-channel.js";
import { useActiveListStore } from "../../../stores/active-list-store.js";
import { useAlertsDialogStore } from "../../../stores/alerts-dialog-store.js";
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
  isSortActive,
  nextSort,
  resolveColumns,
  resolveSort,
  type ScreenerColumn,
  type ScreenerSort,
  type SortDirection,
} from "./types.js";
import { sortRows, useScreenerData, type ScreenerRow } from "./use-screener-data.js";

interface ScreenerSettings {
  listId?: string | null;
  /** Local override of the active set's columns. */
  columns?: ScreenerColumn[];
  /** Currently-active saved column set. */
  columnSetId?: string | null;
  /** Persisted as `ScreenerSort`; older blobs use the single-slot shape
   *  and are migrated by `resolveSort`. */
  sort?: unknown;
  /** Whether per-column filters are bypassed (FilterX toggle on). */
  filtersBypassed?: boolean;
  /**
   * Per-widget toggle for live re-sort. `undefined` (default) → `false`,
   * matching the historical default of "click sorts once, the captured
   * order stays frozen against subsequent ticks". When `true`, the
   * active sort re-applies on every quote tick.
   */
  liveSort?: boolean;
  /**
   * Per-widget toggle for live filter membership. `undefined` (default) →
   * `false`: the symbols currently passing the filter are snapshotted and
   * subsequent ticks update cell values without reshuffling membership.
   * When `true`, filter predicates re-run on every quote tick.
   */
  liveFilter?: boolean;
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

  // Sort/freeze model — see the long comment near `handleSortClick`.
  // Declared up here so keyboard nav handlers can use the post-sort
  // `displayRows` and "next/prev" matches the user's visible order.
  //
  // `liveSort` and `liveFilter` are per-widget toggles (status-bar
  // badges). Both default to off — the table stays stable across ticks
  // until the user opts in to live updates from the status bar.
  const liveSort = typed.liveSort ?? false;
  const liveFilter = typed.liveFilter ?? false;

  const data = useScreenerData(listId, columns, sort, filtersBypassed, liveFilter);

  const [frozenSortKey, setFrozenSortKey] = useState<string[] | null>(null);
  // List switch invalidates the frozen order — old symbols aren't even
  // in the new universe.
  useEffect(() => {
    setFrozenSortKey(null);
  }, [listId]);

  // Flat set of every symbol currently tagged into any colour list.
  // Used by `sortRows` for the flagged partition tier.
  // Declared up here (rather than next to the other colour-derived
  // memos below) because `displayRows` references it — without this
  // ordering, the closure hits a TDZ on first render.
  const flaggedSymbols = useMemo(() => {
    const out = new Set<string>();
    for (const l of userLists) {
      if (l.type === "color") {
        for (const s of l.symbols) out.add(s);
      }
    }
    return out;
  }, [userLists]);

  // Restore a persisted sort's *ordering*, not just its indicator.
  //
  // `sort` round-trips through prefs, but `frozenSortKey` — the symbol
  // order that actually positions the rows — is component state and
  // deliberately isn't persisted (it's thousands of symbols per widget).
  // Without this, a reload or a list switch brought back the header arrow
  // over an unsorted table. Applying the sort once here makes restore
  // behave exactly as if the user had just clicked the header.
  //
  // Waiting for settled data matters here. `status` flips to "ready" as
  // soon as the *scan* lands, which is well before formula cells are
  // evaluated, and `building` only covers a cold column rebuild. A cell
  // still loading sorts as null — i.e. last — so freezing too early would
  // bury every not-yet-loaded row at the bottom permanently. So we also
  // wait until the sort column itself has no pending cells. The flagged
  // tier needs no such wait: membership comes from the user's colour
  // lists, not from row data.
  useEffect(() => {
    if (liveSort) return; // live mode re-sorts every tick; nothing to freeze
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

  // Index of the first row on the far side of the flagged/unflagged split,
  // or -1 when there is no partition to show. The table draws a rule above
  // this row so the two independently-sorted runs are visible as such —
  // computed as an index rather than injected as a synthetic row because
  // the table is virtualized and extra items would confuse the measurer.
  const partitionIndex = useMemo(() => {
    if (sort.flagged === null || displayRows.length === 0) return -1;
    const first = flaggedSymbols.has(displayRows[0]!.symbol);
    for (let i = 1; i < displayRows.length; i++) {
      if (flaggedSymbols.has(displayRows[i]!.symbol) !== first) return i;
    }
    return -1;
  }, [displayRows, flaggedSymbols, sort.flagged]);

  // Selected symbol — owned by this widget's channel (or the global
  // context if the pane has no channel color). Click + keyboard nav
  // both call setSelectedSymbol, which updates the layout store, fans
  // out via channelBus, and forwards to tradingview.com via the SW.
  const { selectedSymbol, setSelectedSymbol } = useWidgetChannel(instanceId);

  // Multi-selection — local to this widget, not synced via channel.
  // The channel still carries one "primary" symbol for chart linking
  // (`selectedSymbol` above); `selectedSymbols` is the batch set used
  // by Cmd+A / Cmd+click / Shift+click for bulk list edits.
  const [selectedSymbols, setSelectedSymbols] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  // Anchor for Shift+click range selection — symbol of the most recent
  // plain or Cmd+click. A ref so updating it doesn't re-render rows.
  const anchorSymbolRef = useRef<string | null>(null);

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

  // List switch invalidates the multi-selection — old symbols may not
  // even be in the new universe, and the user's intent was scoped to
  // the previous list.
  useEffect(() => {
    setSelectedSymbols(new Set());
    anchorSymbolRef.current = null;
  }, [listId]);

  // Keyboard nav: when a row is selected and the screener has focus,
  // ArrowUp/Down move the selection one row at a time, Home/End jump to
  // the ends, PageUp/Down move 10 rows. We implement this at the widget
  // level (rather than per-row) so a single global handler is enough.
  // Keyboard nav collapses any multi-selection to the new single row.
  const handleSelectByOffset = useCallback(
    (offset: number) => {
      if (displayRows.length === 0) return;
      const currentIdx = selectedSymbol === undefined
        ? -1
        : displayRows.findIndex((r) => r.symbol === selectedSymbol);
      const startIdx = currentIdx === -1 ? 0 : currentIdx;
      const next = clamp(startIdx + offset, 0, displayRows.length - 1);
      const sym = displayRows[next]!.symbol;
      setSelectedSymbol(sym);
      setSelectedSymbols(new Set([sym]));
      anchorSymbolRef.current = sym;
    },
    [displayRows, selectedSymbol, setSelectedSymbol],
  );

  const handleSelectAbsolute = useCallback(
    (idx: number) => {
      if (displayRows.length === 0) return;
      const clamped = clamp(idx, 0, displayRows.length - 1);
      const sym = displayRows[clamped]!.symbol;
      setSelectedSymbol(sym);
      setSelectedSymbols(new Set([sym]));
      anchorSymbolRef.current = sym;
    },
    [displayRows, setSelectedSymbol],
  );

  // ─── Multi-select click handlers ───────────────────────────────
  // Plain click — replace selection with just this symbol.
  const handleSelectReplace = useCallback(
    (symbol: string) => {
      setSelectedSymbol(symbol);
      setSelectedSymbols(new Set([symbol]));
      anchorSymbolRef.current = symbol;
    },
    [setSelectedSymbol],
  );

  // Cmd/Ctrl+click — toggle this symbol in the multi-selection. If
  // we just *added* the symbol, promote it to the channel primary so
  // the chart follows; if we just *removed* it, leave the channel as-is
  // (de-select shouldn't make the chart jump elsewhere). Anchor moves
  // to this symbol either way — successive Shift+clicks pivot from
  // the most-recent Cmd-click.
  const handleSelectToggle = useCallback(
    (symbol: string) => {
      const wasPresent = selectedSymbols.has(symbol);
      const next = new Set(selectedSymbols);
      if (wasPresent) {
        next.delete(symbol);
      } else {
        next.add(symbol);
      }
      setSelectedSymbols(next);
      if (!wasPresent) setSelectedSymbol(symbol);
      anchorSymbolRef.current = symbol;
    },
    [selectedSymbols, setSelectedSymbol],
  );

  // Shift+click — extend selection to a contiguous range from the
  // anchor (last plain/Cmd-click) through this symbol, inclusive. If
  // there is no anchor, behave as a plain click.
  const handleSelectRange = useCallback(
    (symbol: string) => {
      const anchor = anchorSymbolRef.current;
      if (anchor === null) {
        setSelectedSymbol(symbol);
        setSelectedSymbols(new Set([symbol]));
        anchorSymbolRef.current = symbol;
        return;
      }
      const anchorIdx = displayRows.findIndex((r) => r.symbol === anchor);
      const targetIdx = displayRows.findIndex((r) => r.symbol === symbol);
      if (anchorIdx === -1 || targetIdx === -1) {
        setSelectedSymbol(symbol);
        setSelectedSymbols(new Set([symbol]));
        anchorSymbolRef.current = symbol;
        return;
      }
      const lo = Math.min(anchorIdx, targetIdx);
      const hi = Math.max(anchorIdx, targetIdx);
      const next = new Set<string>();
      for (let i = lo; i <= hi; i++) next.add(displayRows[i]!.symbol);
      setSelectedSymbols(next);
      setSelectedSymbol(symbol);
      // Anchor stays put — successive Shift+clicks pivot around the
      // original anchor (Excel-style), which is what users expect.
    },
    [displayRows, setSelectedSymbol],
  );

  // Right-click on a row: if the row isn't already in the multi-set,
  // collapse selection to just that row before the menu opens. Mirrors
  // Excel's behavior — right-click never *extends* selection silently.
  const handleRowContextMenu = useCallback(
    (symbol: string) => {
      if (!selectedSymbols.has(symbol) || selectedSymbols.size <= 1) {
        setSelectedSymbol(symbol);
        setSelectedSymbols(new Set([symbol]));
        anchorSymbolRef.current = symbol;
      }
    },
    [selectedSymbols, setSelectedSymbol],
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
  // Stable callback so the `Row` memo isn't invalidated every tick.
  // Inline `(s) => setAlertDraftSymbol(s)` would allocate a fresh function
  // on every widget render — re-rendering every visible row even when
  // their data is unchanged.
  const handleCreateAlert = useCallback(
    (symbol: string) => setAlertDraftSymbol(symbol),
    [],
  );

  // Filter `columns` for visibility once, memoized — without this, the
  // `columns.filter(...)` literal at the JSX site would mint a new array
  // on every render and bust `Row`'s shallow-equal memo through the
  // `columns` prop.
  const visibleColumns = useMemo(
    () => columns.filter((c) => c.visible !== false),
    [columns],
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

  // Increments on every user sort click — the table watches this to
  // scroll back to the top (clicking a header should reveal the new
  // top-ranked row). We can't use `sort` for that signal because it
  // also nulls itself on the indicator-fade timer, which doesn't
  // reorder rows and shouldn't snap the scroll.
  const [sortVersion, setSortVersion] = useState(0);

  // Shared snapshot + freeze + indicator-timer logic. Both the column-
  // header click cycle and the ribbon header's right-click menu route
  // through this so they can't drift in behaviour.
  const applySort = useCallback(
    (next: ScreenerSort, opts: { fadeIndicator: boolean }) => {
      onSettingsChange({ sort: next });
      if (sortClearTimerRef.current !== null) {
        window.clearTimeout(sortClearTimerRef.current);
        sortClearTimerRef.current = null;
      }
      if (!isSortActive(next)) {
        // Drop the frozen order, fall back to natural row order.
        setFrozenSortKey(null);
      } else {
        // Snapshot the currently visible rows in the new sort order.
        // We sort `data.rows` (post-filter) so the frozen list reflects
        // exactly what the user is looking at.
        const sorted = sortRows(data.rows, next, flaggedSymbols);
        setFrozenSortKey(sorted.map((r) => r.symbol));
      }
      setSortVersion((v) => v + 1);
      // Manual mode: the column indicator fades after a moment; the frozen
      // order stays. Auto mode: indicator stays as long as a sort is
      // active. The flagged tier never fades — it's a mode, not a one-shot
      // reorder — so only the column tier is cleared here.
      if (opts.fadeIndicator && !liveSort && next.column !== null) {
        sortClearTimerRef.current = window.setTimeout(() => {
          onSettingsChange({ sort: { ...next, column: null } });
          sortClearTimerRef.current = null;
        }, SORT_INDICATOR_DURATION_MS);
      }
    },
    [data.rows, flaggedSymbols, onSettingsChange, liveSort],
  );

  // Column header click — cycles asc → desc → off on the column tier and
  // leaves the flagged partition untouched.
  const handleSortClick = useCallback(
    (columnId: string) => {
      applySort(
        { ...sort, column: nextSort(sort.column, columnId) },
        { fadeIndicator: true },
      );
    },
    [sort, applySort],
  );

  // Ribbon-header right-click menu. The picker chooses a direction
  // explicitly (asc = flagged-first, desc = unflagged-first) rather
  // than going through the three-click cycle — the menu items name the
  // outcome they produce.
  // Sets the partition tier only, keeping whatever column sort is active
  // so it becomes the ordering *within* each partition. Never fades — the
  // partition is a persistent mode.
  const handleSortFlagged = useCallback(
    (direction: SortDirection | null) => {
      applySort({ ...sort, flagged: direction }, { fadeIndicator: false });
    },
    [sort, applySort],
  );

  /** Status-bar chip: clear one tier without disturbing the other. */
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
  const updateList = usePrefsStore((s) => s.updateList);
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      // Ignore key events from inside form controls (filter inputs, etc).
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (data.status !== "ready") return;

      // Cmd/Ctrl+A — select every visible row.
      if ((e.metaKey || e.ctrlKey) && (e.key === "a" || e.key === "A")) {
        e.preventDefault();
        if (displayRows.length === 0) return;
        const all = new Set(displayRows.map((r) => r.symbol));
        setSelectedSymbols(all);
        // Keep the channel primary if it's still in the universe;
        // otherwise pick the first row.
        if (
          selectedSymbol === undefined ||
          !all.has(selectedSymbol)
        ) {
          setSelectedSymbol(displayRows[0]!.symbol);
          anchorSymbolRef.current = displayRows[0]!.symbol;
        }
        return;
      }

      // Delete / Backspace — remove the multi-selection from the
      // current list. Only meaningful for `simple` and `color` lists;
      // system/combo lists are derived universes and silently no-op.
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
        setSelectedSymbols(new Set());
        anchorSymbolRef.current = null;
        return;
      }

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
    [
      data.status,
      displayRows,
      handleSelectByOffset,
      handleSelectAbsolute,
      selectedList,
      selectedSymbol,
      selectedSymbols,
      setSelectedSymbol,
      updateList,
    ],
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
            <DropdownMenuItem
              disabled={
                listId === null ||
                selectedList === null ||
                selectedList.type === "system"
              }
              onSelect={() => {
                if (
                  listId === null ||
                  selectedList === null ||
                  selectedList.type === "system"
                ) {
                  return;
                }
                useAlertsDialogStore.getState().showFormula({
                  prefill: { target: "list", listId },
                });
              }}
            >
              <Bell className="h-3 w-3" />
              Create alert on this list…
              {selectedList !== null && selectedList.type === "system" ? (
                <span className="ml-auto rounded-sm bg-muted/40 px-1 text-[9px] uppercase text-muted-foreground">
                  N/A
                </span>
              ) : null}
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
            onSelectReplace={handleSelectReplace}
            onSelectToggle={handleSelectToggle}
            onSelectRange={handleSelectRange}
            onRowContextMenu={handleRowContextMenu}
            targetLists={targetLists}
            onResizeColumn={handleResizeColumn}
            onReorderColumns={handleReorderColumns}
            onVisibleSymbolsChange={data.setVisibleSymbols}
            onCreateAlert={handleCreateAlert}
          />
        )}
      </div>

      {/* Status bar — bottom-left counter showing how many symbols are
          currently rendered vs the underlying universe. With a filter
          active the user gets an immediate sense of how aggressive the
          filter is; without one it's a simple universe size readout.
          Right side shows snapshot freshness + a manual refresh button.
          The bar sits in a thin shrink-0 row so it stays visible
          regardless of how the table scrolls. */}
      {data.status === "ready" ? (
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
          <button
            type="button"
            onClick={data.refreshNow}
            disabled={data.refreshing}
            title="Refresh now"
            aria-label="Refresh snapshot now"
            className="rounded p-0.5 text-muted-foreground hover:bg-muted/50 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3 w-3 ${data.refreshing ? "animate-spin" : ""}`}
            />
          </button>
          {/* Realtime freeze toggles. Two independent badges — filter
              membership and sort order can be frozen separately. Click
              flips per-widget state; the badge colour reflects whether
              the screener is currently re-evaluating that pipeline on
              every tick (success = live) or holding the captured result
              (muted = frozen). */}
          <span aria-hidden className="ml-auto opacity-50">
            ·
          </span>
          <button
            type="button"
            onClick={() =>
              onSettingsChange({ liveFilter: !liveFilter })
            }
            title={
              liveFilter
                ? "Filter re-runs on every tick — click to freeze membership"
                : "Filter membership frozen — click to make it live"
            }
            className={`rounded px-1 py-0.5 font-tabular tabular-nums hover:bg-muted/60 ${
              liveFilter ? "text-success" : "text-muted-foreground"
            }`}
          >
            Live filter:{" "}
            <span className="font-semibold">
              {liveFilter ? "on" : "off"}
            </span>
          </button>
          <button
            type="button"
            onClick={() => onSettingsChange({ liveSort: !liveSort })}
            title={
              liveSort
                ? "Sort re-runs on every tick — click to freeze order"
                : "Sort order frozen — click to live-sort"
            }
            className={`rounded px-1 py-0.5 font-tabular tabular-nums hover:bg-muted/60 ${
              liveSort ? "text-success" : "text-muted-foreground"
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

// ─── Snapshot freshness indicator ───────────────────────────────────
//
// Shows "refreshed Ns ago · next in Ms" — gives the user a way to tell
// whether they're looking at fresh /scan data or a stale frame. Ticks
// once per second via a self-owned interval; stops cleanly on unmount.

function SnapshotFreshness({
  lastSnapshotAt,
  intervalMs,
  refreshing,
}: {
  lastSnapshotAt: number | null;
  intervalMs: number;
  refreshing: boolean;
}): React.ReactElement {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  if (refreshing) {
    return (
      <span className="font-tabular tabular-nums">refreshing…</span>
    );
  }
  if (lastSnapshotAt === null) {
    return <span className="font-tabular tabular-nums">—</span>;
  }
  const elapsedMs = Math.max(0, now - lastSnapshotAt);
  const remainingMs = Math.max(0, intervalMs - elapsedMs);
  const elapsedSec = Math.floor(elapsedMs / 1000);
  const remainingSec = Math.ceil(remainingMs / 1000);
  return (
    <span
      className="font-tabular tabular-nums"
      title={`Last refreshed at ${new Date(lastSnapshotAt).toLocaleTimeString()} — next at ${new Date(lastSnapshotAt + intervalMs).toLocaleTimeString()}`}
    >
      refreshed {elapsedSec}s ago · next in {remainingSec}s
    </span>
  );
}

/**
 * Status-bar summary of the active sort, one segment per tier:
 *
 *   Unflagged first (297) › Mkt Cap ↓
 *
 * Two jobs. It names the layered state in words, which the header arrows
 * alone can't — an arrow on the ribbon column and an arrow on a data column
 * don't say "one is grouping the other". And it gives each tier a click
 * target to clear it: the flagged tier is otherwise reachable only by
 * right-clicking a narrow, unlabelled ribbon column, which is close to
 * undiscoverable.
 *
 * Renders nothing when no sort is active, so it costs no space by default.
 */
function SortChip({
  sort,
  columns,
  flaggedCount,
  onClearTier,
}: {
  sort: ScreenerSort;
  columns: ScreenerColumn[];
  /**
   * Row index where the partition flips, which for flagged-first is also
   * the number of flagged rows. `-1` when there is no split (all rows on
   * one side, or no partition active).
   */
  flaggedCount: number;
  onClearTier: (tier: "flagged" | "column") => void;
}): React.ReactElement | null {
  if (!isSortActive(sort)) return null;

  const columnLabel =
    sort.column === null
      ? null
      : (columns.find((c) => c.id === sort.column?.columnId)?.label ??
        sort.column.columnId);

  return (
    <span className="flex items-center gap-1">
      {sort.flagged !== null ? (
        <button
          type="button"
          onClick={() => onClearTier("flagged")}
          title="Grouping flagged and unflagged rows — click to clear"
          className="rounded px-1 py-0.5 text-primary hover:bg-muted/60"
        >
          {sort.flagged === "asc" ? "Flagged first" : "Unflagged first"}
          {flaggedCount > 0 ? (
            <span className="ml-1 font-tabular tabular-nums opacity-70">
              ({flaggedCount})
            </span>
          ) : null}
          <span className="ml-1 opacity-60">×</span>
        </button>
      ) : null}
      {sort.flagged !== null && sort.column !== null ? (
        <span aria-hidden className="opacity-50">
          ›
        </span>
      ) : null}
      {sort.column !== null ? (
        <button
          type="button"
          onClick={() => onClearTier("column")}
          title={
            sort.flagged !== null
              ? "Ordering within each group — click to clear"
              : "Sort column — click to clear"
          }
          className="rounded px-1 py-0.5 hover:bg-muted/60"
        >
          {columnLabel}
          <span className="ml-0.5">
            {sort.column.direction === "asc" ? "↑" : "↓"}
          </span>
          <span className="ml-1 opacity-60">×</span>
        </button>
      ) : null}
    </span>
  );
}
