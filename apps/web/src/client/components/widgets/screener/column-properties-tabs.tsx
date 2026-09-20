import type React from "react";
import { Input } from "../../ui/input.js";
import { Label } from "../../ui/label.js";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../ui/select.js";
import { TabsTrigger } from "../../ui/tabs.js";
import {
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

export const TIMEFRAMES = [
  "1",
  "5",
  "15",
  "30",
  "60",
  "240",
  "1D",
  "1W",
  "1M",
  "3M",
  "6M",
  "12M",
] as const;

export function cloneColumn(c: ScreenerColumn): ScreenerColumn {
  return {
    ...c,
    format: c.format !== undefined ? { ...c.format } : undefined,
    filter:
      c.filter !== undefined
        ? { ...c.filter, params: c.filter.params?.slice() }
        : undefined,
  } as ScreenerColumn;
}

export function PropertiesTab({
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

export function Section({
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

export function ColorInput({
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

export function FallbackTextarea({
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

export interface ValidationState {
  ok: boolean;
  message?: string;
  position?: number;
}

export function FormulaSourceFields({
  column,
  update,
  validation,
}: {
  column: FormulaColumn;
  update: <T extends ScreenerColumn>(patch: Partial<T>) => void;
  validation: ValidationState;
}): React.ReactElement {
  return (
    <>
      <Section title="Calculation Source">
        <div className="space-y-2">
          <Label>Formula</Label>
          <FallbackTextarea
            value={column.formula}
            onChange={(v) => update<FormulaColumn>({ formula: v })}
            placeholder="e.g. C / MINC20"
          />
          {validation.ok ? (
            column.formula.trim().length > 0 ? (
              <p className="text-[10px] text-emerald-500">parses cleanly</p>
            ) : (
              <p className="text-[10px] text-muted-foreground">
                C/O/H/L/V plus SMA, EMA, MIN, MAX, RSI. Shift with C.1, C.21.
                Shorthand SMAC50 = SMA(C, 50).
              </p>
            )
          ) : (
            <p className="text-[10px] text-rose-500">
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
                      trueWhenParam:
                        Math.max(1, parseInt(e.target.value, 10) || 1),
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

export function ConditionSourceFields({
  column,
  update,
  validation,
}: {
  column: ConditionColumn;
  update: <T extends ScreenerColumn>(patch: Partial<T>) => void;
  validation: ValidationState;
}): React.ReactElement {
  return (
    <>
      <Section title="Condition Expression">
        <div className="space-y-2">
          <Label>Expression</Label>
          <FallbackTextarea
            value={column.formula}
            onChange={(v) => update<ConditionColumn>({ formula: v })}
            placeholder="e.g. C > SMAC50"
          />
          {validation.ok ? (
            column.formula.trim().length > 0 ? (
              <p className="text-[10px] text-emerald-500">parses cleanly</p>
            ) : (
              <p className="text-[10px] text-muted-foreground">
                Boolean cells render ✓ / ✗. A numeric expression is true when
                the result is &gt; 0 — so{" "}
                <code className="font-mono">C - SMAC50</code> works as
                "above 50dma?".
              </p>
            )
          ) : (
            <p className="text-[10px] text-rose-500">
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
                      trueWhenParam:
                        Math.max(1, parseInt(e.target.value, 10) || 1),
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

export function ScanSourceFields({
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

export function BuiltinSourceFields(): React.ReactElement {
  return (
    <div className="rounded-sm border border-dashed border-border/70 p-4 text-center text-[11px] text-muted-foreground">
      Built-in column. Source can't be changed; use the Display and Filter
      tabs to customise it.
    </div>
  );
}

export function FilterTabContent({
  draft,
  isNumeric,
  isBoolean,
  filterState,
  updateFilter,
}: {
  draft: ScreenerColumn;
  isNumeric: boolean;
  isBoolean: boolean;
  filterState: FilterState;
  updateFilter: (patch: Partial<ColumnFilter>) => void;
}): React.ReactElement {
  return (
    <Section title="Screener Filter">
      <div className="space-y-2">
        <Label>Status</Label>
        <Select
          value={filterState}
          onValueChange={(v) => updateFilter({ state: v as FilterState })}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="off">
              {isBoolean ? "Off (show all)" : "Off (Visible only)"}
            </SelectItem>
            <SelectItem value="active">
              {isBoolean ? "Only TRUE rows" : "Active (Matches)"}
            </SelectItem>
            <SelectItem value="inactive">
              {isBoolean ? "Only FALSE rows" : "Inactive (Does not match)"}
            </SelectItem>
          </SelectContent>
        </Select>
        {isBoolean ? (
          <p className="text-[10px] text-muted-foreground">
            Condition columns filter on the boolean directly — no threshold
            needed.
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
                onValueChange={(v) => updateFilter({ op: v as FilterOp })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="gt">Greater than (&gt;)</SelectItem>
                  <SelectItem value="lt">Less than (&lt;)</SelectItem>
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
          Threshold filtering is only available on numeric columns. Filter
          status will still be persisted.
        </p>
      ) : null}
    </Section>
  );
}

export function DisplayTabContent({
  draft,
  isNumeric,
  update,
  updateFormat,
}: {
  draft: ScreenerColumn;
  isNumeric: boolean;
  update: <T extends ScreenerColumn>(patch: Partial<T>) => void;
  updateFormat: (patch: Partial<ColumnFormat>) => void;
}): React.ReactElement {
  return (
    <>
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
                onChange={(e) => update({ visible: e.target.checked })}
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
                  onChange={(v) => updateFormat({ positiveColor: v })}
                />
              </div>
              <div className="space-y-2">
                <Label>Negative colour</Label>
                <ColorInput
                  value={draft.format?.negativeColor ?? "#ef4444"}
                  onChange={(v) => updateFormat({ negativeColor: v })}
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
                  onChange={(e) => updateFormat({ prefix: e.target.value })}
                  placeholder="$"
                />
              </div>
              <div className="space-y-2">
                <Label>Suffix</Label>
                <Input
                  value={draft.format?.suffix ?? ""}
                  onChange={(e) => updateFormat({ suffix: e.target.value })}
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
                        v === "none" ? undefined : (v as "india" | "us"),
                    })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    <SelectItem value="india">India (L, Cr)</SelectItem>
                    <SelectItem value="us">US (K, M, B)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </Section>
        </>
      ) : null}
    </>
  );
}
