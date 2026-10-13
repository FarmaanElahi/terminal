/** Create / edit alert modal with Event Builder and Condition Guards. */

import type { List } from "@terminal/shared";
import { Plus, Trash2 } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useState } from "react";
import type {
  Alert,
  AlertFrequency,
  AlertInput,
  AlertSound,
  AlertTimeframe,
} from "../../../../server/alerts/types";
import { alertTransport } from "../../../lib/alert-transport";
import { cleanSymbol, useSymbolMeta } from "../../../lib/symbol-format.js";
import { useAlertDialog, type AlertDialogPrefill } from "../../../stores/alert-dialog-store.js";
import { useLayoutStore } from "../../../stores/layout-store";
import { usePrefsStore } from "../../../stores/prefs-store";
import { Button } from "../../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../ui/dialog";
import { Input } from "../../ui/input";
import { Label } from "../../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";
import { SymbolLogo } from "../symbol-logo.js";
import { SymbolSearchPanel } from "../symbol-search-panel";
import { FormulaPreviewPanel } from "./formula-preview-panel";
import { SoundPicker } from "./sound-picker";

const FORMULA_CHIPS = [
  "CROSSOVER(EMA(C, 20), EMA(C, 50))",
  "CROSSUNDER(C, SMA(C, 200))",
  "CROSSOVER(C, VWAP)",
  "CROSS(RSI(14), 50)",
  "CROSSOVER(V, SMA(V, 20) * 2)",
  "ROC(C, 5) > 5",
];

const FREQUENCIES: Array<{ value: AlertFrequency; label: string }> = [
  { value: "once", label: "Only once" },
  { value: "once_per_minute", label: "Once per minute" },
  { value: "once_per_bar", label: "Once per bar (day)" },
  { value: "end_of_day", label: "Once per trading day" },
];

/**
 * Two-way decompilation parser: splits fn(arg1, arg2) into LHS and RHS inputs
 * respecting nested parentheses.
 */
export function parseEventFormula(formula: string): {
  operator: "crossover" | "crossunder" | "cross";
  lhs: string;
  rhs: string;
} | null {
  const trimmed = formula.trim();
  const match = /^(CROSSOVER|CROSSUNDER|CROSS)\s*\(([\s\S]*)\)$/i.exec(trimmed);
  if (!match) return null;
  const rawOp = match[1];
  const inner = match[2];
  if (!rawOp || !inner) return null;
  const opStr = rawOp.toUpperCase();

  let depth = 0;
  let splitIdx = -1;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === "," && depth === 0) {
      splitIdx = i;
      break;
    }
  }

  if (splitIdx === -1) return null;
  const lhs = inner.slice(0, splitIdx).trim();
  const rhs = inner.slice(splitIdx + 1).trim();

  let operator: "crossover" | "crossunder" | "cross" = "crossover";
  if (opStr === "CROSSUNDER") operator = "crossunder";
  else if (opStr === "CROSS") operator = "cross";

  return { operator, lhs, rhs };
}

function Field({ label, children }: { label: string; children: React.ReactNode }): React.ReactElement {
  return (
    <div className="flex flex-col gap-1">
      <Label className="text-[11px] text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

export function CreateAlertDialog({
  open,
  onOpenChange,
  editing,
  prefill,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing?: Alert | undefined;
  prefill?: AlertDialogPrefill | undefined;
}): React.ReactElement {
  const currentSymbol = useLayoutStore((s) => s.globalContext.symbol);
  const lists = usePrefsStore((s) => s.lists) as List[];
  const settings = usePrefsStore((s) => s.settings);
  const userLists = useMemo(() => lists.filter((l) => l.type !== "system"), [lists]);

  const [target, setTarget] = useState<"symbol" | "list">("symbol");
  const [symbol, setSymbol] = useState<string | undefined>(undefined);
  const [listId, setListId] = useState<string>("");
  const [timeframe, setTimeframe] = useState<AlertTimeframe>("1D");

  // Mode: "event" (Event-driven trigger) or "custom" (Arbitrary formula)
  const [formulaMode, setFormulaMode] = useState<"event" | "custom">("event");
  const [lhs, setLhs] = useState("C");
  const [eventOp, setEventOp] = useState<"crossover" | "crossunder" | "cross">("crossover");
  const [rhs, setRhs] = useState("");
  const [customFormula, setCustomFormula] = useState("");

  // Condition guards
  const [guards, setGuards] = useState<string[]>([]);
  const [guardOperator, setGuardOperator] = useState<"all" | "any">("all");

  const [frequency, setFrequency] = useState<AlertFrequency>("once_per_minute");
  const [sound, setSound] = useState<AlertSound>("glass");
  const [notifyInApp, setNotifyInApp] = useState(true);
  const [notifyPush, setNotifyPush] = useState(true);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const symbolMeta = useSymbolMeta(symbol);

  // (Re)initialise whenever the dialog opens.
  useEffect(() => {
    if (!open) return;
    setError(null);
    setSaving(false);
    if (editing) {
      setTarget(editing.target);
      setSymbol(editing.symbol);
      setListId(editing.listId ?? "");
      setTimeframe(editing.timeframe);

      const parsed = parseEventFormula(editing.formula);
      if (parsed) {
        setFormulaMode("event");
        setLhs(parsed.lhs);
        setEventOp(parsed.operator);
        setRhs(parsed.rhs);
        setCustomFormula(editing.formula);
      } else {
        setFormulaMode("custom");
        setCustomFormula(editing.formula);
        setLhs("C");
        setEventOp("crossover");
        setRhs("");
      }

      setGuards(editing.guardConditions ?? []);
      setGuardOperator(editing.guardOperator ?? "all");
      setFrequency(editing.frequency);
      setSound(editing.sound);
      setNotifyInApp(editing.notifyInApp ?? true);
      setNotifyPush(editing.notifyPush ?? true);
      setName(editing.name);
      setMessage(editing.messageTemplate ?? "");
    } else {
      const initialTarget = prefill?.target ?? (prefill?.listId ? "list" : "symbol");
      setTarget(initialTarget);
      setSymbol(prefill?.symbol ?? currentSymbol);
      setListId(prefill?.listId ?? userLists[0]?.id ?? "");
      setTimeframe("1D");

      const preFormula = prefill?.formula ?? "";
      const parsed = preFormula ? parseEventFormula(preFormula) : null;
      if (parsed) {
        setFormulaMode("event");
        setLhs(parsed.lhs);
        setEventOp(parsed.operator);
        setRhs(parsed.rhs);
        setCustomFormula(preFormula);
      } else if (preFormula) {
        setFormulaMode("custom");
        setCustomFormula(preFormula);
        setLhs("C");
        setEventOp("crossover");
        setRhs("");
      } else {
        setFormulaMode("event");
        setLhs("C");
        setEventOp("crossover");
        setRhs("");
        setCustomFormula("");
      }

      setGuards([]);
      setGuardOperator("all");
      setFrequency("once_per_minute");
      setSound((settings.alertDefaultSound as AlertSound) ?? "glass");
      setNotifyInApp(settings.alertNotifyInApp ?? true);
      setNotifyPush(true);
      setName(prefill?.name ?? "");
      setMessage("");
    }
  }, [open, editing, prefill, currentSymbol, userLists, settings]);

  const compiledEventFormula = useMemo(() => {
    if (formulaMode === "custom") return customFormula.trim();
    const l = lhs.trim() || "C";
    const r = rhs.trim();
    if (!r) return "";
    const fn = eventOp === "crossunder" ? "CROSSUNDER" : eventOp === "cross" ? "CROSS" : "CROSSOVER";
    return `${fn}(${l}, ${r})`;
  }, [formulaMode, customFormula, lhs, eventOp, rhs]);

  const previewCombinedFormula = useMemo(() => {
    if (!compiledEventFormula) return "";
    const cleanGuards = guards.map((g) => g.trim()).filter(Boolean);
    if (cleanGuards.length === 0) return compiledEventFormula;
    const op = guardOperator === "any" ? " OR " : " AND ";
    const combinedGuards = cleanGuards.length === 1 ? cleanGuards[0] : cleanGuards.map((g) => `(${g})`).join(op);
    return `(${compiledEventFormula}) AND (${combinedGuards})`;
  }, [compiledEventFormula, guards, guardOperator]);

  const previewSymbol =
    target === "symbol" ? symbol : userLists.find((l) => l.id === listId)?.symbols[0];

  const save = async (): Promise<void> => {
    setSaving(true);
    setError(null);
    const cleanGuards = guards.map((g) => g.trim()).filter(Boolean);
    const input: AlertInput = {
      target,
      formula: compiledEventFormula,
      ...(cleanGuards.length > 0 ? { guardConditions: cleanGuards, guardOperator } : {}),
      timeframe,
      frequency,
      sound,
      notifyInApp,
      notifyPush,
      ...(target === "symbol" ? { symbol } : { listId }),
      ...(name.trim() ? { name: name.trim() } : {}),
      ...(message.trim() ? { messageTemplate: message.trim() } : {}),
    };
    try {
      if (editing) await alertTransport.updateAlert(editing.id, input);
      else await alertTransport.createAlert(input);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const canSave =
    compiledEventFormula.length > 0 && (target === "symbol" ? !!symbol : listId.length > 0) && !saving;

  const displayTicker = symbolMeta.bare;
  const companyName = symbolMeta.companyName;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {target === "symbol" && symbol ? (
              <SymbolLogo symbol={symbol} logoid={symbolMeta.logoid} className="h-5 w-5" />
            ) : null}
            <span className="flex items-center gap-1.5 flex-wrap">
              <span>{editing ? "Edit alert" : "Create alert"}</span>
              {target === "symbol" && displayTicker ? (
                <>
                  <span className="text-muted-foreground font-normal">on</span>
                  <span className="font-mono text-primary font-semibold">{displayTicker}</span>
                  {companyName ? (
                    <span className="text-muted-foreground text-xs font-normal truncate max-w-[220px]" title={companyName}>
                      ({companyName})
                    </span>
                  ) : null}
                </>
              ) : null}
            </span>
          </DialogTitle>
          <DialogDescription>
            Event triggers fire strictly on crossing transitions, with optional condition guards as state filters.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3.5">
          <Field label="Target">
            <div className="inline-flex w-fit rounded-md bg-muted/30 p-0.5 text-xs">
              {(["symbol", "list"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTarget(t)}
                  className={`cursor-pointer rounded px-3 py-1 ${
                    target === t ? "bg-background text-foreground shadow-xs font-medium" : "text-muted-foreground"
                  }`}
                >
                  {t === "symbol" ? "Symbol" : "Watchlist"}
                </button>
              ))}
            </div>
          </Field>

          {target === "symbol" ? (
            <Field label={`Symbol${displayTicker ? ` — ${displayTicker}` : ""}`}>
              <SymbolSearchPanel
                currentSymbols={symbol ? [symbol] : []}
                onPick={(s) => setSymbol(s)}
                placeholder="Search symbol to change…"
              />
            </Field>
          ) : (
            <Field label="Watchlist">
              <Select value={listId} onValueChange={setListId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select a list" />
                </SelectTrigger>
                <SelectContent>
                  {userLists.map((l) => (
                    <SelectItem key={l.id} value={l.id}>
                      {l.name} ({l.symbols.length})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Field label="Timeframe">
              <Select value={timeframe} onValueChange={(v) => setTimeframe(v as AlertTimeframe)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1D">1 Day</SelectItem>
                  <SelectItem value="1W">1 Week</SelectItem>
                  <SelectItem value="1M">1 Month</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Trigger Frequency">
              <Select value={frequency} onValueChange={(v) => setFrequency(v as AlertFrequency)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FREQUENCIES.map((f) => (
                    <SelectItem key={f.value} value={f.value}>
                      {f.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>

          {/* Event Trigger / Formula Section */}
          {formulaMode === "event" ? (
            <div className="flex flex-col gap-2.5 rounded-lg border border-border/80 bg-card/60 p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground">Event Trigger</span>
                <button
                  type="button"
                  onClick={() => setFormulaMode("custom")}
                  className="cursor-pointer text-[11px] text-primary hover:underline"
                >
                  Custom Formula mode
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 items-start">
                {/* LHS */}
                <div className="flex flex-col gap-1">
                  <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">LHS (Expression)</Label>
                  <Input
                    value={lhs}
                    onChange={(e) => setLhs(e.target.value)}
                    placeholder="e.g. C, EMA(C, 20)"
                    className="font-mono text-xs h-8"
                  />
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {["C", "EMA(C, 20)", "SMA(C, 50)", "RSI(14)", "VWAP"].map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => setLhs(chip)}
                        className="cursor-pointer rounded border border-border/60 bg-muted/30 px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground hover:border-primary/50 hover:text-foreground"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Event Operator */}
                <div className="flex flex-col gap-1">
                  <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">Event</Label>
                  <Select
                    value={eventOp}
                    onValueChange={(v) => setEventOp(v as "crossover" | "crossunder" | "cross")}
                  >
                    <SelectTrigger className="h-8 text-xs font-medium">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="crossover">Crossing Up ↑</SelectItem>
                      <SelectItem value="crossunder">Crossing Down ↓</SelectItem>
                      <SelectItem value="cross">Crossing ↕</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* RHS */}
                <div className="flex flex-col gap-1">
                  <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">RHS (Value / Exp)</Label>
                  <Input
                    value={rhs}
                    onChange={(e) => setRhs(e.target.value)}
                    placeholder="e.g. 2500, EMA(C, 50)"
                    className="font-mono text-xs h-8"
                  />
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {["EMA(C, 50)", "SMA(C, 200)", "VWAP", "H[1]"].map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => setRhs(chip)}
                        className="cursor-pointer rounded border border-border/60 bg-muted/30 px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground hover:border-primary/50 hover:text-foreground"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {compiledEventFormula ? (
                <div className="mt-0.5 flex items-center gap-1.5 rounded bg-muted/40 px-2 py-1 font-mono text-[10px] text-muted-foreground">
                  <span className="font-medium text-foreground/80">Trigger:</span>
                  <span className="text-primary font-semibold">{compiledEventFormula}</span>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="flex flex-col gap-2 rounded-lg border border-border/80 bg-card/60 p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground">Custom Formula</span>
                <button
                  type="button"
                  onClick={() => setFormulaMode("event")}
                  className="cursor-pointer text-[11px] text-primary hover:underline"
                >
                  Event Builder mode
                </button>
              </div>
              <Input
                value={customFormula}
                onChange={(e) => setCustomFormula(e.target.value)}
                placeholder="e.g. CROSSOVER(EMA(C, 20), EMA(C, 50))"
                className="font-mono text-xs"
              />
              <div className="flex flex-wrap gap-1 pt-1">
                {FORMULA_CHIPS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCustomFormula(c)}
                    className="cursor-pointer rounded border border-border/60 bg-muted/30 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground hover:border-primary/50 hover:text-foreground"
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Condition Guards */}
          <div className="flex flex-col gap-2 rounded-lg border border-border/80 bg-card/60 p-3">
            <div className="flex items-center justify-between">
              <div className="flex flex-col">
                <span className="text-xs font-semibold text-foreground">Condition Guards (Optional)</span>
                <span className="text-[11px] text-muted-foreground">
                  Secondary state filters that must hold for the event alert to fire.
                </span>
              </div>
              {guards.length > 1 && (
                <div className="inline-flex rounded bg-muted p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setGuardOperator("all")}
                    className={`cursor-pointer rounded px-2 py-0.5 transition-colors ${
                      guardOperator === "all"
                        ? "bg-background text-foreground shadow-xs font-medium"
                        : "text-muted-foreground"
                    }`}
                  >
                    All (AND)
                  </button>
                  <button
                    type="button"
                    onClick={() => setGuardOperator("any")}
                    className={`cursor-pointer rounded px-2 py-0.5 transition-colors ${
                      guardOperator === "any"
                        ? "bg-background text-foreground shadow-xs font-medium"
                        : "text-muted-foreground"
                    }`}
                  >
                    Any (OR)
                  </button>
                </div>
              )}
            </div>

            {guards.map((guard, idx) => (
              <div key={idx} className="flex items-center gap-1.5">
                <Input
                  value={guard}
                  onChange={(e) => {
                    const next = [...guards];
                    next[idx] = e.target.value;
                    setGuards(next);
                  }}
                  placeholder="e.g. V > SMA(V, 20)"
                  className="font-mono text-xs h-8"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-muted-foreground hover:text-destructive"
                  onClick={() => setGuards(guards.filter((_, i) => i !== idx))}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={() => setGuards([...guards, ""])}
              >
                <Plus className="mr-1 h-3 w-3" /> Add Guard
              </Button>

              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[10px] text-muted-foreground">Presets:</span>
                {[
                  { label: "Vol > 20 SMA", formula: "V > SMA(V, 20)" },
                  { label: "> 200 EMA", formula: "C > EMA(C, 200)" },
                  { label: "RSI < 70", formula: "RSI(14) < 70" },
                  { label: "RSI > 30", formula: "RSI(14) > 30" },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      if (!guards.includes(preset.formula)) {
                        setGuards([...guards.filter(Boolean), preset.formula]);
                      }
                    }}
                    className="cursor-pointer rounded border border-border/60 bg-muted/30 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
                  >
                    + {preset.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <FormulaPreviewPanel symbol={previewSymbol} formula={previewCombinedFormula} timeframe={timeframe} />

          <div className="grid grid-cols-2 gap-3">
            <Field label="Sound">
              <SoundPicker value={sound} onChange={setSound} />
            </Field>
            <Field label="Name (optional)">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Auto-generated" />
            </Field>
          </div>

          <Field label="Notification Destinations">
            <div className="flex items-center gap-4 py-1 text-xs">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifyInApp}
                  onChange={(e) => setNotifyInApp(e.target.checked)}
                  className="accent-primary"
                />
                <span>In-App Banner</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifyPush}
                  onChange={(e) => setNotifyPush(e.target.checked)}
                  className="accent-primary"
                />
                <span>Web App Push</span>
              </label>
            </div>
          </Field>

          <Field label="Message (optional) — {{symbol}} {{close}} {{value}} {{time}}">
            <Input
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="{{symbol}} crossed at {{close}}"
            />
          </Field>

          {error ? <div className="text-[11px] text-destructive">{error}</div> : null}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={!canSave}>
            {saving ? "Saving…" : editing ? "Save changes" : "Create alert"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Root-mounted alert dialog connected to the global `useAlertDialog` store.
 * Allows any widget (Screener, Watchlist, Chart, Alerts) to trigger alert creation.
 */
export function GlobalAlertDialog(): React.ReactElement | null {
  const open = useAlertDialog((s) => s.open);
  const editing = useAlertDialog((s) => s.editing);
  const prefill = useAlertDialog((s) => s.prefill);
  const close = useAlertDialog((s) => s.close);

  return (
    <CreateAlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      editing={editing}
      prefill={prefill}
    />
  );
}
