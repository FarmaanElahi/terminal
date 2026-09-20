import {
  ChevronRight,
  Eye,
  EyeOff,
  Filter,
  FolderOpen,
  Plus,
  Save,
  X,
} from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useState } from "react";
import { v4 as uuidv4 } from "uuid";

import type { ColumnSet } from "@terminal/shared";

import { Button } from "../../ui/button.js";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "../../ui/dialog.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu.js";

import { ColumnPropertiesDialog } from "./column-properties-dialog.js";
import {
  columnLabel,
  columnSource,
  isBooleanColumnDef,
  isNumericColumnDef,
  resolveColumns,
  type ColumnFilter,
  type ConditionColumn,
  type FormulaColumn,
  type ScreenerColumn,
} from "./types.js";

interface EditColumnsDialogProps {
  open: boolean;
  onClose: () => void;
  /** Active columns when the dialog opens. */
  columns: ScreenerColumn[];
  /** Saved column sets (shown under "Load Set"). */
  columnSets: ReadonlyArray<ColumnSet>;
  /** Persist edited columns. Called only on Save. */
  onColumnsChange: (next: ScreenerColumn[]) => void;
  /** Open the existing "Save column set" dialog with current draft. */
  onSaveSet: () => void;
}

/**
 * Modal "Edit Columns" — the screener's main column manager. Mirrors the
 * terminal-data webapp's UI 1:1:
 *
 *   ┌── Edit Columns ──────────────────────────────────────┐
 *   │ Vis │ Column Name / Source            │ Filter │ Type│ X │
 *   ├──────────────────────────────────────────────────────┤
 *   │ 👁  │ ●  Last  ·  builtin: last       │  ·     │ VAL │ X │
 *   │ 👁  │ ●  C / MINC20  · 1D             │ ·      │ VAL │ X │
 *   │ ···                                                  │
 *   ├──────────────────────────────────────────────────────┤
 *   │ [+ Add Column ▾]  [📁 Load Set ▾]  [💾 Save Set]      │
 *   │                              [Discard] [Save Changes]│
 *   └──────────────────────────────────────────────────────┘
 *
 * Click a row → ColumnPropertiesDialog (deep editor for that one column).
 *
 * Buffers edits locally — only writes back when "Save Changes" is clicked.
 * The "Discard" button restores `columnsProp`.
 */
export function EditColumnsDialog({
  open,
  onClose,
  columns: columnsProp,
  columnSets,
  onColumnsChange,
  onSaveSet,
}: EditColumnsDialogProps): React.ReactElement {
  const [columns, setColumns] = useState<ScreenerColumn[]>([]);
  const [hasChanges, setHasChanges] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setColumns([...columnsProp]);
    setHasChanges(false);
    setEditingId(null);
  }, [open, columnsProp]);

  const updateColumn = useCallback(
    (id: string, patch: Partial<ScreenerColumn>): void => {
      setColumns((prev) =>
        prev.map((c) => (c.id === id ? ({ ...c, ...patch } as ScreenerColumn) : c)),
      );
      setHasChanges(true);
    },
    [],
  );

  const removeColumn = useCallback((id: string): void => {
    setColumns((prev) => prev.filter((c) => c.id !== id));
    setHasChanges(true);
  }, []);

  const addFormulaColumn = useCallback((): void => {
    const col: FormulaColumn = {
      id: `f_${uuidv4().slice(0, 8)}`,
      kind: "formula",
      label: "New Column",
      formula: "C",
      timeframe: "1D",
      visible: true,
      filter: { state: "off" },
      format: { decimals: 2 },
    };
    setColumns((prev) => [...prev, col]);
    setHasChanges(true);
    setEditingId(col.id);
  }, []);

  const addConditionColumn = useCallback((): void => {
    const col: ConditionColumn = {
      id: `c_${uuidv4().slice(0, 8)}`,
      kind: "condition",
      label: "New Condition",
      formula: "C > SMAC50",
      timeframe: "1D",
      visible: true,
      filter: { state: "off" },
    };
    setColumns((prev) => [...prev, col]);
    setHasChanges(true);
    setEditingId(col.id);
  }, []);

  const handleLoadSet = useCallback(
    (set: ColumnSet, mode: "replace" | "append"): void => {
      const setCols = resolveColumns(set.columns);
      if (mode === "replace") {
        setColumns(setCols);
      } else {
        setColumns((prev) => {
          const seen = new Set(prev.map((c) => c.id));
          return [...prev, ...setCols.filter((c) => !seen.has(c.id))];
        });
      }
      setHasChanges(true);
    },
    [],
  );

  const handleCycleFilter = useCallback(
    (id: string): void => {
      setColumns((prev) =>
        prev.map((c) => {
          if (c.id !== id) return c;
          const cur = c.filter?.state ?? "off";
          const next: ColumnFilter["state"] =
            cur === "off" ? "active" : cur === "active" ? "inactive" : "off";
          return {
            ...c,
            filter: { ...(c.filter ?? {}), state: next },
          } as ScreenerColumn;
        }),
      );
      setHasChanges(true);
    },
    [],
  );

  const handleToggleVisible = useCallback(
    (id: string): void => {
      setColumns((prev) =>
        prev.map((c) =>
          c.id === id ? ({ ...c, visible: !(c.visible !== false) } as ScreenerColumn) : c,
        ),
      );
      setHasChanges(true);
    },
    [],
  );

  const handleSave = useCallback((): void => {
    onColumnsChange(columns);
    onClose();
  }, [columns, onColumnsChange, onClose]);

  const editingColumn =
    editingId !== null ? columns.find((c) => c.id === editingId) ?? null : null;

  return (
    <>
      <Dialog open={open} onOpenChange={(io) => !io && onClose()}>
        <DialogContent
          showCloseButton={false}
          className="flex max-h-[85vh] w-full max-w-[640px] flex-col gap-0 overflow-hidden p-0"
        >
          <DialogHeader className="shrink-0 border-b border-border px-5 py-3">
            <div className="flex items-center justify-between">
              <DialogTitle>Edit Columns</DialogTitle>
              <button
                type="button"
                onClick={onClose}
                className="rounded-sm p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              Manage visibility, formulas, and screener filters.
            </p>
          </DialogHeader>

          <div className="grid shrink-0 grid-cols-[36px_1fr_60px_60px_32px] items-center border-b border-border bg-muted/30 px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            <div className="text-center">Vis</div>
            <div>Column Name / Source</div>
            <div className="text-center">Screener</div>
            <div className="text-center">Type</div>
            <div />
          </div>

          <div className="flex-1 overflow-auto bg-card/40">
            {columns.length === 0 ? (
              <div className="flex h-32 items-center justify-center text-xs text-muted-foreground">
                No columns. Add one below.
              </div>
            ) : (
              columns.map((col) => (
                <ColumnRow
                  key={col.id}
                  column={col}
                  onEdit={() => setEditingId(col.id)}
                  onToggleVisible={() => handleToggleVisible(col.id)}
                  onCycleFilter={() => handleCycleFilter(col.id)}
                  onRemove={() => removeColumn(col.id)}
                />
              ))
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2 border-t border-border bg-muted/20 px-4 py-3">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  <Plus className="h-3 w-3" />
                  Add Column
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-44">
                <DropdownMenuItem onSelect={addFormulaColumn}>
                  <div className="flex flex-col gap-0.5">
                    <span className="font-medium">Value Column</span>
                    <span className="text-[10px] text-muted-foreground">
                      Show calculated values
                    </span>
                  </div>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={addConditionColumn}>
                  <div className="flex flex-col gap-0.5">
                    <span className="font-medium">Condition Column</span>
                    <span className="text-[10px] text-muted-foreground">
                      True / False indicator (✓ / ✗)
                    </span>
                  </div>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={columnSets.length === 0}
                  title={
                    columnSets.length === 0
                      ? "No saved column sets"
                      : "Load a saved column set"
                  }
                >
                  <FolderOpen className="h-3 w-3" />
                  Load Set
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-60">
                <DropdownMenuLabel>Saved column sets</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {columnSets.map((cs) => (
                  <DropdownMenuSub key={cs.id}>
                    <DropdownMenuSubTrigger>
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="truncate font-medium">{cs.name}</span>
                        <span className="text-[10px] text-muted-foreground">
                          {cs.columns.length} column
                          {cs.columns.length !== 1 ? "s" : ""}
                        </span>
                      </div>
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                      <DropdownMenuItem
                        onSelect={() => handleLoadSet(cs, "replace")}
                      >
                        Replace current
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() => handleLoadSet(cs, "append")}
                      >
                        Append to current
                      </DropdownMenuItem>
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            <div className="flex-1" />

            <Button
              variant="outline"
              size="sm"
              disabled={columns.length === 0}
              onClick={onSaveSet}
              title="Save current columns as a reusable set"
            >
              <Save className="h-3 w-3" />
              Save Set
            </Button>

            {hasChanges ? (
              <div className="flex items-center gap-2">
                <Button variant="ghost" size="sm" onClick={onClose}>
                  Discard
                </Button>
                <Button size="sm" onClick={handleSave}>
                  Save Changes
                </Button>
              </div>
            ) : (
              <Button variant="outline" size="sm" onClick={onClose}>
                Done
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <ColumnPropertiesDialog
        open={editingColumn !== null}
        column={editingColumn}
        onClose={() => setEditingId(null)}
        onSave={(updated) => {
          updateColumn(updated.id, updated);
          setEditingId(null);
        }}
      />
    </>
  );
}

// ─── ColumnRow ────────────────────────────────────────────────────

function ColumnRow({
  column,
  onEdit,
  onToggleVisible,
  onCycleFilter,
  onRemove,
}: {
  column: ScreenerColumn;
  onEdit: () => void;
  onToggleVisible: () => void;
  onCycleFilter: () => void;
  onRemove: () => void;
}): React.ReactElement {
  const visible = column.visible !== false;
  const filterState = column.filter?.state ?? "off";
  const isNumeric = isNumericColumnDef(column);
  const isBoolean = isBooleanColumnDef(column);
  const filterEnabled = isNumeric || isBoolean || column.kind === "scan";
  const typeBadge =
    column.kind === "formula"
      ? "VAL"
      : column.kind === "condition"
        ? "CON"
        : column.kind === "scan"
          ? "SCN"
          : "BLT";
  const typeBadgeClass =
    column.kind === "formula"
      ? "border-blue-500/20 bg-blue-500/10 text-blue-500"
      : column.kind === "condition"
        ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-500"
        : column.kind === "scan"
          ? "border-purple-500/20 bg-purple-500/10 text-purple-500"
          : "border-muted-foreground/20 bg-muted/40 text-muted-foreground";

  return (
    <div
      className="group grid cursor-pointer grid-cols-[36px_1fr_60px_60px_32px] items-center border-b border-border/50 px-3 transition-colors hover:bg-muted/30"
      style={{ minHeight: 44 }}
      onClick={onEdit}
    >
      {/* Visible toggle */}
      <div className="flex justify-center" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          onClick={onToggleVisible}
          className={`rounded-sm p-1 transition-colors ${
            visible
              ? "text-primary hover:text-primary/70"
              : "text-muted-foreground/30 hover:text-muted-foreground"
          }`}
          title={visible ? "Hide from table" : "Show in table"}
        >
          {visible ? (
            <Eye className="h-3.5 w-3.5" />
          ) : (
            <EyeOff className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {/* Name + source */}
      <div className="flex flex-col justify-center overflow-hidden pr-2">
        <div className="flex items-center gap-2">
          <div
            className="h-2 w-2 shrink-0 rounded-full"
            style={{
              backgroundColor:
                column.format?.color !== undefined && column.format.color !== ""
                  ? column.format.color
                  : "var(--muted-foreground)",
            }}
          />
          <span className="truncate text-xs font-medium text-foreground">
            {columnLabel(column)}
          </span>
          <ChevronRight className="h-3 w-3 text-muted-foreground/30 group-hover:text-muted-foreground/60" />
        </div>
        <span className="truncate font-mono text-[10px] text-muted-foreground">
          {columnSource(column)}
        </span>
      </div>

      {/* Filter cycle */}
      <div className="flex justify-center" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          onClick={onCycleFilter}
          disabled={!filterEnabled}
          className={`rounded-sm border p-1 transition-all ${
            filterState === "active"
              ? "border-success/30 bg-success/10 text-success"
              : filterState === "inactive"
                ? "border-destructive/30 bg-destructive/10 text-destructive"
                : "border-transparent text-muted-foreground/40 hover:border-border"
          } disabled:opacity-30`}
          title={
            isBoolean
              ? `Boolean filter: ${filterState === "active" ? "only TRUE" : filterState === "inactive" ? "only FALSE" : "all"}`
              : `Filter status: ${filterState}`
          }
        >
          <Filter className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Type badge */}
      <div className="flex justify-center">
        <span
          className={`rounded-full border px-1.5 py-0.5 text-[10px] font-bold uppercase ${typeBadgeClass}`}
        >
          {typeBadge}
        </span>
      </div>

      {/* Delete */}
      <div className="flex justify-center" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          onClick={onRemove}
          className="rounded-sm p-1 text-muted-foreground/0 opacity-0 transition-all hover:bg-destructive/10 hover:text-destructive group-hover:text-muted-foreground/50 group-hover:opacity-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
