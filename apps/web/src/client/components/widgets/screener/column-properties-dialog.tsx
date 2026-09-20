import { FormulaError, parse } from "@terminal/shared";
import { Settings2 } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useState } from "react";

import { Button } from "../../ui/button.js";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../ui/dialog.js";
import { Tabs, TabsContent, TabsList } from "../../ui/tabs.js";
import {
  BuiltinSourceFields,
  cloneColumn,
  ConditionSourceFields,
  DisplayTabContent,
  FilterTabContent,
  FormulaSourceFields,
  PropertiesTab,
  ScanSourceFields,
} from "./column-properties-tabs.js";
import {
  columnLabel,
  isBooleanColumnDef,
  isNumericColumnDef,
  type ColumnFilter,
  type ColumnFormat,
  type ConditionColumn,
  type FormulaColumn,
  type ScanColumn,
  type ScreenerColumn,
} from "./types.js";

export interface ColumnPropertiesDialogProps {
  open: boolean;
  /** Column to edit. `null` = closed. */
  column: ScreenerColumn | null;
  onClose: () => void;
  onSave: (column: ScreenerColumn) => void;
}

/**
 * Per-column deep edit modal.
 * Decomposed into Source, Filter, and Display property tabs.
 */
export function ColumnPropertiesDialog({
  open,
  column,
  onClose,
  onSave,
}: ColumnPropertiesDialogProps): React.ReactElement | null {
  const [draft, setDraft] = useState<ScreenerColumn | null>(null);

  useEffect(() => {
    setDraft(column !== null ? cloneColumn(column) : null);
  }, [column, open]);

  const formulaValidation = useMemo(() => {
    if (
      draft === null ||
      (draft.kind !== "formula" && draft.kind !== "condition")
    ) {
      return { ok: true as const };
    }
    if (draft.formula.trim().length === 0) {
      return { ok: false as const, message: "" };
    }
    try {
      parse(draft.formula);
      return { ok: true as const };
    } catch (err) {
      return {
        ok: false as const,
        message: err instanceof FormulaError ? err.userMessage : String(err),
        position: err instanceof FormulaError ? err.position : undefined,
      };
    }
  }, [draft]);

  if (!open || draft === null) return null;

  const update = <T extends ScreenerColumn>(patch: Partial<T>): void => {
    setDraft((prev) =>
      prev === null ? null : ({ ...prev, ...patch } as ScreenerColumn),
    );
  };

  const updateFormat = (patch: Partial<ColumnFormat>): void => {
    setDraft((prev) =>
      prev === null
        ? null
        : ({ ...prev, format: { ...(prev.format ?? {}), ...patch } } as ScreenerColumn),
    );
  };

  const updateFilter = (patch: Partial<ColumnFilter>): void => {
    setDraft((prev) => {
      if (prev === null) return null;
      const current: ColumnFilter = prev.filter ?? { state: "off" };
      return { ...prev, filter: { ...current, ...patch } } as ScreenerColumn;
    });
  };

  const isNumeric = isNumericColumnDef(draft);
  const isBoolean = isBooleanColumnDef(draft);
  const filterState = draft.filter?.state ?? "off";
  const sourceTabLabel =
    draft.kind === "formula"
      ? "Formula"
      : draft.kind === "condition"
        ? "Condition"
        : draft.kind === "scan"
          ? "Field"
          : "Source";

  const handleSave = (): void => {
    if (
      (draft.kind === "formula" || draft.kind === "condition") &&
      !formulaValidation.ok
    )
      return;
    onSave(draft);
  };

  return (
    <Dialog open={open} onOpenChange={(io) => !io && onClose()}>
      <DialogContent
        className="w-full max-w-[560px] gap-0 overflow-hidden p-0"
        showCloseButton={false}
      >
        <DialogHeader className="border-b border-border px-5 py-3">
          <DialogTitle className="flex items-center gap-2">
            <Settings2 className="h-4 w-4 text-muted-foreground" />
            <span className="truncate">{columnLabel(draft)}</span>
          </DialogTitle>
        </DialogHeader>

        <Tabs defaultValue="source" className="w-full gap-0">
          <div className="border-b border-border bg-muted/20 px-5">
            <TabsList className="h-9 gap-3 bg-transparent p-0">
              <PropertiesTab value="source" label={sourceTabLabel} />
              <PropertiesTab value="filter" label="Filter" />
              <PropertiesTab value="display" label="Display" />
            </TabsList>
          </div>

          <div className="flex h-[420px] flex-col overflow-hidden">
            <div className="scrollbar-thin flex-1 overflow-y-auto p-5">
              {/* ─── Source tab ──────────────────────────────── */}
              <TabsContent value="source" className="m-0 space-y-6 pb-2">
                {draft.kind === "formula" ? (
                  <FormulaSourceFields
                    column={draft as FormulaColumn}
                    update={update}
                    validation={formulaValidation}
                  />
                ) : draft.kind === "condition" ? (
                  <ConditionSourceFields
                    column={draft as ConditionColumn}
                    update={update}
                    validation={formulaValidation}
                  />
                ) : draft.kind === "scan" ? (
                  <ScanSourceFields
                    column={draft as ScanColumn}
                    update={update}
                  />
                ) : (
                  <BuiltinSourceFields />
                )}
              </TabsContent>

              {/* ─── Filter tab ──────────────────────────────── */}
              <TabsContent value="filter" className="m-0 space-y-6 pb-2">
                <FilterTabContent
                  draft={draft}
                  isNumeric={isNumeric}
                  isBoolean={isBoolean}
                  filterState={filterState}
                  updateFilter={updateFilter}
                />
              </TabsContent>

              {/* ─── Display tab ─────────────────────────────── */}
              <TabsContent value="display" className="m-0 space-y-6 pb-2">
                <DisplayTabContent
                  draft={draft}
                  isNumeric={isNumeric}
                  update={update}
                  updateFormat={updateFormat}
                />
              </TabsContent>
            </div>
          </div>
        </Tabs>

        <DialogFooter className="gap-2 border-t border-border bg-muted/20 px-5 py-3">
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={
              (draft.kind === "formula" || draft.kind === "condition") &&
              !formulaValidation.ok
            }
            onClick={handleSave}
          >
            Save Column
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
