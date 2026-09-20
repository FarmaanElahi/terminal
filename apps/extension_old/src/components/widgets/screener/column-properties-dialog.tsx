import { FormulaError, parse } from "@terminal/shared";
import { Settings2 } from "lucide-react";
import type React from "react";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";

// Monaco is heavy (~3 MB) — lazy-load. The Suspense fallback below is a
// plain textarea so the dialog stays usable while Monaco resolves.
const FormulaEditor = lazy(() => import("../../FormulaEditor.js"));

import { Button } from "../../ui/button.js";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../ui/dialog.js";
import { Input } from "../../ui/input.js";
import { Label } from "../../ui/label.js";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../ui/select.js";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../ui/tabs.js";

import {
  columnLabel,
  isBooleanColumnDef,
  isNumericColumnDef,
  SCAN_COLUMN_CATALOG,
  type ColumnFilter,
  type ColumnFormat,
  type ConditionColumn,
  type FilterOp,
  type FilterState,
  type FormulaColumn,
  type ScanColumn,
  type ScreenerColumn,
} from "./types.js";

const TIMEFRAMES = ["1", "5", "15", "30", "60", "240", "1D", "1W", "1M", "3M", "6M", "12M"] as const;

interface ColumnPropertiesDialogProps {
  open: boolean;
  /** Column to edit. `null` = closed. */
  column: ScreenerColumn | null;
  onClose: () => void;
  onSave: (column: ScreenerColumn) => void;
}

/**
 * Per-column "deep edit" modal. Three tabs:
 *
 *   1. **Formula** (formula columns only) — expression + timeframe + bar-ago.
 *      For scan columns this tab swaps to a "Field" picker; for built-ins
 *      it's read-only (the source can't be changed).
 *   2. **Filter** — tristate state (off / active / inactive). For numeric
 *      columns, an op + threshold appears when state ≠ off.
 *   3. **Display** — name, default colour, visible-in-table, numeric format
 *      (positive/negative colour, prefix/suffix, +sign, decimals, short fmt).
 *
 * Mirrors terminal-data's `ColumnPropertiesDialog` 1:1 in shape; some inner
 * controls (rank-based filter, condition-column conditions editor) are
 * deferred and omitted but the surrounding chrome matches.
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

  // ⚠️ All hooks must run unconditionally on every render. We compute
  // formulaValidation tolerating a null draft, then early-return below.
  // Both `formula` and `condition` columns share the same expression
  // grammar, so they share the same validator.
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
        message:
          err instanceof FormulaError ? err.userMessage : String(err),
        position:
          err instanceof FormulaError ? err.position : undefined,
      };
    }
  }, [draft]);

  if (!open || draft === null) return null;

  const update = <T extends ScreenerColumn>(patch: Partial<T>): void => {
    setDraft((prev) => (prev === null ? null : ({ ...prev, ...patch } as ScreenerColumn)));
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
                <Section title="Screener Filter">
                  <div className="space-y-2">
                    <Label>Status</Label>
                    <Select
                      value={filterState}
                      onValueChange={(v) =>
                        updateFilter({ state: v as FilterState })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="off">
                          {isBoolean ? "Off (show all)" : "Off (Visible only)"}
                        </SelectItem>
                        <SelectItem value="active">
                          {isBoolean
                            ? "Only TRUE rows"
                            : "Active (Matches)"}
                        </SelectItem>
                        <SelectItem value="inactive">
                          {isBoolean
                            ? "Only FALSE rows"
                            : "Inactive (Does not match)"}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    {isBoolean ? (
                      <p className="text-[10px] text-muted-foreground">
                        Condition columns filter on the boolean directly — no
                        threshold needed.
                      </p>
                    ) : null}
                  </div>

                  {isNumeric && filterState !== "off" ? (
                    <div className="space-y-4 border-t border-border/60 pt-4">
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label>Operator</Label>
                          <Select
                            value={draft.filter?.op ?? "gt"}
                            onValueChange={(v) =>
                              updateFilter({ op: v as FilterOp })
                            }
                          >
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="gt">
                                Greater than (&gt;)
                              </SelectItem>
                              <SelectItem value="lt">
                                Less than (&lt;)
                              </SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-2">
                          <Label>Threshold</Label>
                          <Input
                            type="number"
                            step="any"
                            value={String(draft.filter?.params?.[0] ?? 0)}
                            onChange={(e) =>
                              updateFilter({
                                params: [parseFloat(e.target.value) || 0],
                              })
                            }
                          />
                        </div>
                      </div>
                    </div>
                  ) : null}
                  {!isNumeric && !isBoolean && filterState !== "off" ? (
                    <p className="border-t border-border/60 pt-3 text-[11px] text-muted-foreground">
                      Threshold filtering is only available on numeric
                      columns. Filter status will still be persisted.
                    </p>
                  ) : null}
                </Section>
              </TabsContent>

              {/* ─── Display tab ─────────────────────────────── */}
              <TabsContent value="display" className="m-0 space-y-6 pb-2">
                <Section title="Identity">
                  <div className="space-y-2">
                    <Label>Column display name</Label>
                    <Input
                      value={draft.label}
                      onChange={(e) => update({ label: e.target.value })}
                    />
                  </div>
                </Section>

                <Section title="Visual Style">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label>Default colour</Label>
                      <ColorInput
                        value={draft.format?.color ?? "#ffffff"}
                        onChange={(v) => updateFormat({ color: v })}
                      />
                    </div>
                    <div className="flex items-end pb-1">
                      <label className="flex items-center gap-2 text-xs text-foreground">
                        <input
                          type="checkbox"
                          checked={draft.visible !== false}
                          onChange={(e) =>
                            update({ visible: e.target.checked })
                          }
                          className="h-3.5 w-3.5 accent-primary"
                        />
                        Visible in table
                      </label>
                    </div>
                  </div>
                </Section>

                {isNumeric ? (
                  <>
                    <Section title="Numeric Highlighting">
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label>Positive colour</Label>
                          <ColorInput
                            value={draft.format?.positiveColor ?? "#10b981"}
                            onChange={(v) =>
                              updateFormat({ positiveColor: v })
                            }
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>Negative colour</Label>
                          <ColorInput
                            value={draft.format?.negativeColor ?? "#ef4444"}
                            onChange={(v) =>
                              updateFormat({ negativeColor: v })
                            }
                          />
                        </div>
                      </div>
                    </Section>

                    <Section title="Data Formatting">
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label>Prefix</Label>
                          <Input
                            value={draft.format?.prefix ?? ""}
                            onChange={(e) =>
                              updateFormat({ prefix: e.target.value })
                            }
                            placeholder="$"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>Suffix</Label>
                          <Input
                            value={draft.format?.suffix ?? ""}
                            onChange={(e) =>
                              updateFormat({ suffix: e.target.value })
                            }
                            placeholder="%"
                          />
                        </div>
                      </div>
                      <label className="flex items-center gap-2 pt-2 text-xs text-foreground">
                        <input
                          type="checkbox"
                          checked={draft.format?.showPositiveSign ?? false}
                          onChange={(e) =>
                            updateFormat({
                              showPositiveSign: e.target.checked,
                            })
                          }
                          className="h-3.5 w-3.5 accent-primary"
                        />
                        Show positive (+) sign for upticks
                      </label>
                      <div className="grid grid-cols-2 gap-4 pt-2">
                        <div className="space-y-2">
                          <Label>Decimal places</Label>
                          <Input
                            type="number"
                            min={0}
                            max={8}
                            placeholder="Auto"
                            value={
                              draft.format?.decimals === undefined
                                ? ""
                                : String(draft.format.decimals)
                            }
                            onChange={(e) =>
                              updateFormat({
                                decimals:
                                  e.target.value === ""
                                    ? undefined
                                    : Number(e.target.value),
                              })
                            }
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>Short number format</Label>
                          <Select
                            value={draft.format?.numberFormat ?? "none"}
                            onValueChange={(v) =>
                              updateFormat({
                                numberFormat:
                                  v === "none"
                                    ? undefined
                                    : (v as "india" | "us"),
                              })
                            }
                          >
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">None</SelectItem>
                              <SelectItem value="india">
                                India (L, Cr)
                              </SelectItem>
                              <SelectItem value="us">US (K, M, B)</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                    </Section>
                  </>
                ) : null}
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

// ─── Sub-components ─────────────────────────────────────────────────

function PropertiesTab({
  value,
  label,
}: {
  value: string;
  label: string;
}): React.ReactElement {
  return (
    <TabsTrigger
      value={value}
      className="rounded-none border-b-2 border-transparent bg-transparent px-2 data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none"
    >
      {label}
    </TabsTrigger>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <h4 className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
          {title}
        </h4>
        <div className="h-px flex-1 bg-border/50" />
      </div>
      <div className="space-y-3">{children}</div>
    </div>
  );
}

function FormulaSourceFields({
  column,
  update,
  validation,
}: {
  column: FormulaColumn;
  update: <T extends ScreenerColumn>(patch: Partial<T>) => void;
  validation: { ok: true } | { ok: false; message: string; position?: number };
}): React.ReactElement {
  return (
    <>
      <Section title="Calculation Source">
        <div className="space-y-2">
          <Label>Formula</Label>
          <Suspense
            fallback={
              <FallbackTextarea
                value={column.formula}
                onChange={(v) => update<FormulaColumn>({ formula: v })}
                placeholder="e.g. C / MINC20"
              />
            }
          >
            <FormulaEditor
              value={column.formula}
              onChange={(v) => update<FormulaColumn>({ formula: v })}
              placeholder="e.g. C / MINC20"
              height={96}
            />
          </Suspense>
          {validation.ok ? (
            column.formula.trim().length > 0 ? (
              <p className="text-[10px] text-success">parses cleanly</p>
            ) : (
              <p className="text-[10px] text-muted-foreground">
                C/O/H/L/V plus SMA, EMA, MIN, MAX, RSI. Shift with C.1, C.21.
                Shorthand SMAC50 = SMA(C, 50).
              </p>
            )
          ) : (
            <p className="text-[10px] text-destructive">
              {validation.message}
              {validation.position !== undefined
                ? ` (col ${validation.position + 1})`
                : ""}
            </p>
          )}
        </div>
      </Section>

      <Section title="Evaluation Context">
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label>Timeframe</Label>
            <Select
              value={column.timeframe}
              onValueChange={(v) => update<FormulaColumn>({ timeframe: v })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TIMEFRAMES.map((tf) => (
                  <SelectItem key={tf} value={tf}>
                    {tf}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Evaluated when</Label>
            <div className="flex gap-2">
              <Select
                value={column.trueWhen ?? "now"}
                onValueChange={(v) =>
                  update<FormulaColumn>({
                    trueWhen: v as "now" | "x_bar_ago",
                    trueWhenParam: 1,
                  })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="now">Now</SelectItem>
                  <SelectItem value="x_bar_ago">X bars ago</SelectItem>
                </SelectContent>
              </Select>
              {(column.trueWhen ?? "now") !== "now" && (
                <Input
                  type="number"
                  min={1}
                  className="w-16"
                  value={column.trueWhenParam ?? 1}
                  onChange={(e) =>
                    update<FormulaColumn>({
                      trueWhenParam: Math.max(1, parseInt(e.target.value, 10) || 1),
                    })
                  }
                />
              )}
            </div>
          </div>
        </div>
      </Section>
    </>
  );
}

function ConditionSourceFields({
  column,
  update,
  validation,
}: {
  column: ConditionColumn;
  update: <T extends ScreenerColumn>(patch: Partial<T>) => void;
  validation: { ok: true } | { ok: false; message: string; position?: number };
}): React.ReactElement {
  return (
    <>
      <Section title="Condition Expression">
        <div className="space-y-2">
          <Label>Expression</Label>
          <Suspense
            fallback={
              <FallbackTextarea
                value={column.formula}
                onChange={(v) => update<ConditionColumn>({ formula: v })}
                placeholder="e.g. C > SMAC50"
              />
            }
          >
            <FormulaEditor
              value={column.formula}
              onChange={(v) => update<ConditionColumn>({ formula: v })}
              placeholder="e.g. C > SMAC50"
              height={96}
            />
          </Suspense>
          {validation.ok ? (
            column.formula.trim().length > 0 ? (
              <p className="text-[10px] text-success">parses cleanly</p>
            ) : (
              <p className="text-[10px] text-muted-foreground">
                Boolean cells render ✓ / ✗. A numeric expression is true when
                the result is &gt; 0 — so <code className="font-mono">C - SMAC50</code> works as
                "above 50dma?".
              </p>
            )
          ) : (
            <p className="text-[10px] text-destructive">
              {validation.message}
              {validation.position !== undefined
                ? ` (col ${validation.position + 1})`
                : ""}
            </p>
          )}
        </div>
      </Section>

      <Section title="Evaluation Context">
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label>Timeframe</Label>
            <Select
              value={column.timeframe}
              onValueChange={(v) => update<ConditionColumn>({ timeframe: v })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TIMEFRAMES.map((tf) => (
                  <SelectItem key={tf} value={tf}>
                    {tf}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Evaluated when</Label>
            <div className="flex gap-2">
              <Select
                value={column.trueWhen ?? "now"}
                onValueChange={(v) =>
                  update<ConditionColumn>({
                    trueWhen: v as "now" | "x_bar_ago" | "within_last",
                    trueWhenParam: 1,
                  })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="now">Now</SelectItem>
                  <SelectItem value="x_bar_ago">X bars ago</SelectItem>
                  <SelectItem value="within_last">In last X bars</SelectItem>
                </SelectContent>
              </Select>
              {(column.trueWhen ?? "now") !== "now" && (
                <Input
                  type="number"
                  min={1}
                  className="w-16"
                  value={column.trueWhenParam ?? 1}
                  onChange={(e) =>
                    update<ConditionColumn>({
                      trueWhenParam: Math.max(1, parseInt(e.target.value, 10) || 1),
                    })
                  }
                />
              )}
            </div>
          </div>
        </div>
      </Section>
    </>
  );
}

function ScanSourceFields({
  column,
  update,
}: {
  column: ScanColumn;
  update: <T extends ScreenerColumn>(patch: Partial<T>) => void;
}): React.ReactElement {
  return (
    <Section title="Scanner Field">
      <div className="space-y-2">
        <Label>TradingView field</Label>
        <Select
          value={column.field}
          onValueChange={(v) => update<ScanColumn>({ field: v })}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SCAN_COLUMN_CATALOG.map((def) => (
              <SelectItem key={def.field} value={def.field}>
                {def.label} — {def.field}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-[10px] text-muted-foreground">
          Static — pulled in the same /scan call that resolves the universe.
          Does not update on quote ticks.
        </p>
      </div>
    </Section>
  );
}

function BuiltinSourceFields(): React.ReactElement {
  return (
    <div className="rounded-sm border border-dashed border-border/70 p-4 text-center text-[11px] text-muted-foreground">
      Built-in column. Source can't be changed; use the Display and Filter
      tabs to customise it.
    </div>
  );
}

function ColorInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}): React.ReactElement {
  return (
    <div className="flex items-center gap-2">
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 w-10 shrink-0 cursor-pointer rounded-sm border border-border bg-transparent p-0.5"
      />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="flex-1 font-mono"
      />
    </div>
  );
}

/**
 * Fallback textarea rendered while Monaco is still loading on first
 * dialog open. Same shape and styling as the original textarea, so the
 * user can already start typing — Monaco upgrades the field in place
 * once its bundle resolves.
 */
function FallbackTextarea({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
}): React.ReactElement {
  return (
    <textarea
      value={value}
      onChange={(e) => onChange(e.target.value)}
      rows={4}
      spellCheck={false}
      placeholder={placeholder}
      className="w-full resize-none rounded-sm border border-border bg-input px-2 py-1 font-mono text-xs text-foreground outline-none focus:border-primary"
    />
  );
}

// ─── helpers ────────────────────────────────────────────────────────

function cloneColumn(c: ScreenerColumn): ScreenerColumn {
  // Deep enough — format is shallow, filter is shallow.
  return {
    ...c,
    format: c.format !== undefined ? { ...c.format } : undefined,
    filter: c.filter !== undefined ? { ...c.filter, params: c.filter.params?.slice() } : undefined,
  } as ScreenerColumn;
}
