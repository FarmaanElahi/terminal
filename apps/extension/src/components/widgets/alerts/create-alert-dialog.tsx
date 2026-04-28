/**
 * Create / edit alert modal — port of terminal-data's
 * `create-alert-dialog.tsx`. Fields:
 *
 *   - **Name**     — optional; defaults to `${symbol} ${formula}` if blank.
 *   - **Symbol**   — required; uppercased; disabled in edit mode.
 *   - **Timeframe** — TV resolution string. Same defaults as the screener.
 *   - **Formula**   — trigger condition (formula DSL). Validates on type.
 *   - **Guards**    — optional list of formulas; ALL must be truthy for
 *                    the trigger to fire.
 *   - **Frequency** — once / once_per_minute / once_per_bar / end_of_day.
 *   - **Sound**     — synthesised beep family (none / beep / buzzer /
 *                    digital / chime). "Listen" plays the chosen sound.
 *   - **Channels**  — in_app + chrome_notification + sound checkboxes.
 *
 * v1 deliberately omits drawing-based alerts (we don't ship a full TV
 * Charting Library; the lightweight-charts mini-chart can render
 * horizontal price lines but not trendlines / rectangles). Easy to
 * layer on later — the schema reserves space for it.
 */

import {
  FormulaError,
  parse,
  type Alert,
  type AlertChannel,
  type AlertFrequency,
  type AlertSound,
} from "@terminal/shared";
import { Plus, Trash2, Volume2 } from "lucide-react";
import type React from "react";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";

import { ALERT_SOUND_OPTIONS, playBeep } from "../../../lib/audio.js";

// Monaco editor — lazy-loaded; falls back to a plain textarea while the
// ~3 MB bundle resolves on first dialog open.
const FormulaEditor = lazy(() => import("../../FormulaEditor.js"));
import { usePrefsStore } from "../../../stores/prefs-store.js";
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

interface CreateAlertDialogProps {
  open: boolean;
  /** Existing alert to edit; null = create mode. */
  editAlert?: Alert | null;
  /** Pre-fill the symbol field (e.g. from the mini-chart). */
  defaultSymbol?: string;
  /** Pre-fill the formula (e.g. from the mini-chart "Alert at $X" affordance). */
  defaultFormula?: string;
  /** Pre-fill the timeframe. */
  defaultTimeframe?: string;
  onClose: () => void;
}

const TIMEFRAMES = [
  "1",
  "5",
  "15",
  "30",
  "60",
  "240",
  "1D",
  "1W",
  "1M",
] as const;

const FREQUENCY_OPTIONS: ReadonlyArray<{
  value: AlertFrequency;
  label: string;
  hint: string;
}> = [
  { value: "once", label: "Once", hint: "Fires a single time, then archives." },
  {
    value: "once_per_minute",
    label: "1 / min",
    hint: "Re-arms 60 s after each fire.",
  },
  {
    value: "once_per_bar",
    label: "1 / bar",
    hint: "Re-arms after the timeframe's bar boundary.",
  },
  {
    value: "end_of_day",
    label: "End of day",
    hint: "Re-arms at the next session close.",
  },
];

const ALL_CHANNELS: ReadonlyArray<{ value: AlertChannel; label: string }> = [
  { value: "in_app", label: "In-app toast" },
  { value: "chrome_notification", label: "Chrome notification" },
  { value: "sound", label: "Sound" },
];

export function CreateAlertDialog({
  open,
  editAlert,
  defaultSymbol,
  defaultFormula,
  defaultTimeframe,
  onClose,
}: CreateAlertDialogProps): React.ReactElement {
  const isEditing = editAlert != null;
  const createAlert = usePrefsStore((s) => s.createAlert);
  const updateAlert = usePrefsStore((s) => s.updateAlert);

  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [formula, setFormula] = useState("");
  const [timeframe, setTimeframe] = useState<string>("1D");
  const [guards, setGuards] = useState<string[]>([]);
  const [frequency, setFrequency] = useState<AlertFrequency>("once");
  const [sound, setSound] = useState<AlertSound>("beep");
  const [channels, setChannels] = useState<AlertChannel[]>([
    "in_app",
    "chrome_notification",
    "sound",
  ]);

  // Re-seed every time the dialog opens.
  useEffect(() => {
    if (!open) return;
    if (editAlert) {
      setName(editAlert.name ?? "");
      setSymbol(editAlert.symbol);
      setFormula(editAlert.formula);
      setTimeframe(editAlert.timeframe ?? "1D");
      setGuards(editAlert.guardConditions ?? []);
      setFrequency(editAlert.frequency ?? "once");
      setSound(editAlert.alertSound ?? "beep");
      setChannels(
        editAlert.channels ?? ["in_app", "chrome_notification", "sound"],
      );
    } else {
      setName("");
      setSymbol(defaultSymbol ?? "");
      setFormula(defaultFormula ?? "");
      setTimeframe(defaultTimeframe ?? "1D");
      setGuards([]);
      setFrequency("once");
      setSound("beep");
      setChannels(["in_app", "chrome_notification", "sound"]);
    }
  }, [open, editAlert, defaultSymbol, defaultFormula, defaultTimeframe]);

  // Live validation — green text when the formula parses, destructive when not.
  const formulaErr = useMemo(
    () => validateFormula(formula),
    [formula],
  );
  const guardErrs = useMemo(
    () => guards.map((g) => validateFormula(g)),
    [guards],
  );

  const symbolValid = /^[A-Z0-9]+:[A-Z0-9._-]+$/.test(symbol.toUpperCase());
  const canSave =
    symbolValid && formula.trim().length > 0 && formulaErr === null;

  const handleSave = (): void => {
    if (!canSave) return;
    const trimmed = name.trim();
    const finalName = trimmed.length > 0 ? trimmed : `${symbol} · ${formula}`;
    const cleanedGuards = guards.filter((g) => g.trim().length > 0);

    if (isEditing && editAlert) {
      updateAlert(editAlert.id, {
        name: finalName,
        symbol: symbol.toUpperCase(),
        formula,
        timeframe,
        guardConditions: cleanedGuards,
        frequency,
        alertSound: sound,
        channels,
        // Editing re-arms — back to active. The runner will pick it up on
        // the next reconcile pass.
        status: "active",
      });
    } else {
      createAlert({
        name: finalName,
        symbol: symbol.toUpperCase(),
        formula,
        timeframe,
        guardConditions: cleanedGuards,
        frequency,
        alertSound: sound,
        channels,
        status: "active",
      });
    }
    onClose();
  };

  const toggleChannel = (c: AlertChannel): void => {
    setChannels((prev) =>
      prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c],
    );
  };

  return (
    <Dialog open={open} onOpenChange={(io) => !io && onClose()}>
      <DialogContent className="flex max-h-[80vh] w-full max-w-[520px] flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b border-border px-5 py-3">
          <DialogTitle>
            {isEditing ? "Edit alert" : "Create alert"}
          </DialogTitle>
        </DialogHeader>

        <div className="scrollbar-thin flex-1 space-y-4 overflow-y-auto p-5">
          {/* Name */}
          <Field label="Name (optional)">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                symbol !== "" && formula !== ""
                  ? `${symbol} · ${formula}`
                  : "Defaults to symbol + formula"
              }
            />
          </Field>

          <div className="grid grid-cols-[1fr_100px] gap-3">
            <Field label="Symbol">
              <Input
                value={symbol}
                onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                placeholder="NSE:RELIANCE"
                disabled={isEditing}
                className="font-mono"
              />
              {symbol.length > 0 && !symbolValid ? (
                <p className="text-[10px] text-destructive">
                  Format must be EXCHANGE:TICKER.
                </p>
              ) : null}
            </Field>
            <Field label="Timeframe">
              <Select value={timeframe} onValueChange={setTimeframe}>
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
            </Field>
          </div>

          {/* Trigger formula */}
          <Field label="Trigger when…">
            <Suspense
              fallback={
                <textarea
                  value={formula}
                  onChange={(e) => setFormula(e.target.value)}
                  rows={3}
                  spellCheck={false}
                  placeholder="e.g. C > 1500 or RSI(C,14) > 80"
                  className="w-full resize-none rounded-sm border border-border bg-input px-2 py-1 font-mono text-xs text-foreground outline-none focus:border-primary"
                />
              }
            >
              <FormulaEditor
                value={formula}
                onChange={setFormula}
                placeholder="e.g. C > 1500 or RSI(C,14) > 80"
                height={80}
              />
            </Suspense>
            {formula.trim().length === 0 ? (
              <p className="text-[10px] text-muted-foreground">
                C / O / H / L / V plus SMA, EMA, MIN, MAX, RSI. Same DSL as
                the screener's formula columns.
              </p>
            ) : formulaErr === null ? (
              <p className="text-[10px] text-success">Parses cleanly</p>
            ) : (
              <p className="text-[10px] text-destructive">{formulaErr}</p>
            )}
          </Field>

          {/* Guards */}
          <Field label="Guards (optional)">
            <p className="text-[10px] text-muted-foreground">
              All guards must be truthy on the same bar for the trigger to
              fire. Useful for filtering noisy crossings — e.g. require
              <code className="mx-1 font-mono">V {`>`} 100000</code>.
            </p>
            <div className="space-y-1.5">
              {guards.map((g, i) => (
                <div key={i} className="flex items-center gap-1.5">
                  <Input
                    value={g}
                    onChange={(e) => {
                      const v = e.target.value;
                      setGuards((prev) =>
                        prev.map((x, j) => (j === i ? v : x)),
                      );
                    }}
                    placeholder="e.g. V > 100000"
                    className="flex-1 font-mono"
                  />
                  {guardErrs[i] !== null && g.trim().length > 0 ? (
                    <span
                      className="text-destructive"
                      title={guardErrs[i]!}
                    >
                      !
                    </span>
                  ) : null}
                  <button
                    type="button"
                    onClick={() =>
                      setGuards((prev) => prev.filter((_, j) => j !== i))
                    }
                    className="rounded-sm p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => setGuards((prev) => [...prev, ""])}
                className="flex items-center gap-1 rounded-sm border border-dashed border-border/60 px-2 py-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <Plus className="h-3 w-3" /> Add guard
              </button>
            </div>
          </Field>

          {/* Frequency */}
          <Field label="Frequency">
            <Select
              value={frequency}
              onValueChange={(v) => setFrequency(v as AlertFrequency)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FREQUENCY_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[10px] text-muted-foreground">
              {FREQUENCY_OPTIONS.find((o) => o.value === frequency)?.hint}
            </p>
          </Field>

          {/* Sound */}
          <Field label="Sound">
            <div className="flex items-center gap-2">
              <Select
                value={sound}
                onValueChange={(v) => setSound(v as AlertSound)}
              >
                <SelectTrigger className="flex-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ALERT_SOUND_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <button
                type="button"
                onClick={() => playBeep(sound)}
                disabled={sound === "none"}
                className="flex items-center gap-1 rounded-sm border border-border/60 bg-background/40 px-2 py-1 text-[11px] hover:bg-background/80 disabled:opacity-40"
              >
                <Volume2 className="h-3 w-3" />
                Listen
              </button>
            </div>
          </Field>

          {/* Channels */}
          <Field label="Notify via">
            <div className="space-y-1">
              {ALL_CHANNELS.map((c) => (
                <label
                  key={c.value}
                  className="flex cursor-pointer items-center gap-2 text-xs text-foreground"
                >
                  <input
                    type="checkbox"
                    checked={channels.includes(c.value)}
                    onChange={() => toggleChannel(c.value)}
                    className="h-3.5 w-3.5 accent-primary"
                  />
                  {c.label}
                </label>
              ))}
            </div>
          </Field>
        </div>

        <DialogFooter className="gap-2 border-t border-border bg-muted/20 px-5 py-3">
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" disabled={!canSave} onClick={handleSave}>
            {isEditing ? "Save changes" : "Create alert"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function validateFormula(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed.length === 0) return null;
  try {
    parse(trimmed);
    return null;
  } catch (err) {
    return err instanceof FormulaError ? err.userMessage : String(err);
  }
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}): React.ReactElement {
  // `<div>` rather than `<label>` — the formula editor (Monaco) and
  // guard editors live inside Field, and a wrapping `<label>` forwards
  // every click on its descendants to the *first* form control inside
  // it, which races Monaco's own focus/click handling and made the
  // editor uneditable. The visible label text is plain — no implicit
  // association needed.
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      {children}
    </div>
  );
}
