/** Create / edit alert modal. */

import type { List } from "@terminal/shared";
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
import { SymbolSearchPanel } from "../symbol-search-panel";
import { FormulaPreviewPanel } from "./formula-preview-panel";
import { SoundPicker } from "./sound-picker";

const FORMULA_CHIPS = [
  "C > EMA(C, 20)",
  "CROSSOVER(EMA(C, 20), EMA(C, 50))",
  "CROSSUNDER(C, SMA(C, 200))",
  "RSI(14) < 30",
  "V > SMA(V, 20) * 2",
  "ROC(C, 5) > 5",
];

const FREQUENCIES: Array<{ value: AlertFrequency; label: string }> = [
  { value: "once", label: "Only once" },
  { value: "once_per_minute", label: "Once per minute" },
  { value: "once_per_bar", label: "Once per bar (day)" },
  { value: "end_of_day", label: "Once per trading day" },
];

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
  const [formula, setFormula] = useState("");
  const [frequency, setFrequency] = useState<AlertFrequency>("once_per_minute");
  const [sound, setSound] = useState<AlertSound>("glass");
  const [notifyInApp, setNotifyInApp] = useState(true);
  const [notifyPush, setNotifyPush] = useState(true);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      setFormula(editing.formula);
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
      setFormula(prefill?.formula ?? "");
      setFrequency("once_per_minute");
      setSound((settings.alertDefaultSound as AlertSound) ?? "glass");
      setNotifyInApp(settings.alertNotifyInApp ?? true);
      setNotifyPush(true);
      setName(prefill?.name ?? "");
      setMessage("");
    }
  }, [open, editing, prefill, currentSymbol, userLists, settings]);

  const previewSymbol =
    target === "symbol" ? symbol : userLists.find((l) => l.id === listId)?.symbols[0];

  const save = async (): Promise<void> => {
    setSaving(true);
    setError(null);
    const input: AlertInput = {
      target,
      formula: formula.trim(),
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
    formula.trim().length > 0 && (target === "symbol" ? !!symbol : listId.length > 0) && !saving;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit alert" : "Create alert"}</DialogTitle>
          <DialogDescription>
            Triggers when the formula turns true. Uses the same formula language as the screener.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <Field label="Target">
            <div className="inline-flex w-fit rounded-md bg-muted/30 p-0.5 text-xs">
              {(["symbol", "list"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTarget(t)}
                  className={`cursor-pointer rounded px-3 py-1 ${
                    target === t ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"
                  }`}
                >
                  {t === "symbol" ? "Symbol" : "Watchlist"}
                </button>
              ))}
            </div>
          </Field>

          {target === "symbol" ? (
            <Field label={`Symbol${symbol ? ` — ${symbol}` : ""}`}>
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
            <Field label="Trigger">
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

          <Field label="Condition (formula)">
            <Input
              value={formula}
              onChange={(e) => setFormula(e.target.value)}
              placeholder="e.g. CROSSOVER(EMA(C, 20), EMA(C, 50))"
              className="font-mono"
            />
            <div className="flex flex-wrap gap-1 pt-1">
              {FORMULA_CHIPS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setFormula(c)}
                  className="cursor-pointer rounded-full border border-border bg-muted/30 px-2 py-0.5 font-mono text-[10px] text-muted-foreground hover:border-primary/50 hover:text-foreground"
                >
                  {c}
                </button>
              ))}
            </div>
          </Field>

          <FormulaPreviewPanel symbol={previewSymbol} formula={formula} timeframe={timeframe} />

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

          <Field label="Message (optional) — {{ticker}} {{close}} {{value}} {{time}}">
            <Input
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="{{ticker}} crossed at {{close}}"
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

