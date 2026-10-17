/**
 * Create / edit alert modal with Price Alert, Plot Alert, and Script Alert modes.
 */

import {
  preprocess,
  validatePlotFormula,
  validateScriptAlertFormula,
  type AlertEventDef,
} from "@terminal/shared";
import { AlertCircle, Bell, CheckCircle2 } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useState } from "react";
import type {
  Alert,
  AlertFrequency,
  AlertInput,
  AlertPlotConfig,
  AlertSound,
  AlertTimeframe,
  AlertType,
  PlotAlertFrequency,
  PriceAlertFrequency,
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
import { FormulaEditor } from "./formula-editor";
import { SoundPicker } from "./sound-picker";

export const TIMEFRAME_OPTIONS: Array<{ value: AlertTimeframe; label: string }> = [
  { value: "1m", label: "1m" },
  { value: "5m", label: "5m" },
  { value: "15m", label: "15m" },
  { value: "30m", label: "30m" },
  { value: "1h", label: "1h" },
  { value: "4h", label: "4h" },
  { value: "1D", label: "1D" },
  { value: "1W", label: "1W" },
];

export const PRICE_FREQUENCY_OPTIONS: Array<{ value: PriceAlertFrequency; label: string }> = [
  { value: "every_time", label: "Every time" },
  { value: "once", label: "Only once" },
];

export const PLOT_FREQUENCY_OPTIONS: Array<{ value: PlotAlertFrequency; label: string }> = [
  { value: "once", label: "Only once" },
  { value: "once_per_bar", label: "Once per bar" },
  { value: "once_per_bar_close", label: "Once per bar close" },
  { value: "once_per_minute", label: "Once per minute" },
];

export const FREQUENCY_OPTIONS: Array<{ value: AlertFrequency; label: string }> = [
  { value: "every_time", label: "Every time" },
  { value: "once", label: "Only once" },
  { value: "once_per_bar", label: "Once per bar" },
  { value: "once_per_bar_close", label: "Once per bar close" },
  { value: "once_per_minute", label: "Once per minute" },
  { value: "once_per_hour", label: "Once per hour" },
  { value: "once_per_day", label: "Once per day" },
];

export type PriceOperator = "crossover" | "crossunder" | "cross";

export const PRICE_OPERATOR_OPTIONS: Array<{ value: PriceOperator; label: string }> = [
  { value: "crossover", label: "Crossing Above" },
  { value: "crossunder", label: "Crossing Below" },
  { value: "cross", label: "Crossing" },
];

/**
 * Two-way decompilation parser: splits fn(arg1, arg2) into LHS and RHS inputs
 * respecting nested parentheses.
 */
export function parseEventFormula(formula: string): {
  operator: PriceOperator;
  lhs: string;
  rhs: string;
} | null {
  const trimmed = formula.trim();
  const alertCondMatch = /^alert(?:condition)?\s*\(\s*([A-Za-z0-9_]+\s*\([\s\S]*?\))\s*,/i.exec(trimmed);
  const targetStr = alertCondMatch ? alertCondMatch[1] ?? trimmed : trimmed;

  const match = /^(CROSSOVER|CROSSUNDER|CROSS)\s*\(([\s\S]*)\)$/i.exec(targetStr);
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

  let operator: PriceOperator = "crossover";
  if (opStr === "CROSSUNDER") operator = "crossunder";
  else if (opStr === "CROSS") operator = "cross";

  return { operator, lhs, rhs };
}

/**
 * Auto-generates formula behind the scenes for Price Alerts.
 */
export function generatePriceAlertFormula(options: {
  symbol: string;
  operator: PriceOperator;
  targetPrice: number | string;
  frequency: AlertFrequency;
}): string {
  const opFunc =
    options.operator === "crossunder"
      ? "CROSSUNDER"
      : options.operator === "cross"
        ? "CROSS"
        : "CROSSOVER";
  const target = options.targetPrice;
  return `${opFunc}(C, ${target})`;
}

/**
 * Formats a live human-readable preview for a Price Alert.
 * Example: "Trigger when RELIANCE crosses above 2,850.00"
 */
export function formatPriceAlertPreview(options: {
  symbol: string;
  operator: PriceOperator;
  targetPrice: number | string;
  timeframe?: string;
}): string {
  const rawSym = options.symbol || "Symbol";
  const sym = rawSym.includes(":") ? rawSym.split(":")[1] ?? rawSym : rawSym;
  const verb =
    options.operator === "crossover"
      ? "crosses above"
      : options.operator === "crossunder"
        ? "crosses below"
        : "crosses";
  const num = typeof options.targetPrice === "number" ? options.targetPrice : parseFloat(String(options.targetPrice));
  const formattedPrice = !Number.isNaN(num)
    ? num.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : "0.00";
  return `Trigger when ${sym} ${verb} ${formattedPrice}`;
}

/**
 * Formats a live human-readable preview for a Plot Alert.
 * Example: "Trigger when RELIANCE RSI(14) crosses above 70.00 on 5m chart"
 */
export function formatPlotAlertPreview(options: {
  symbol: string;
  formula: string;
  operator: PriceOperator;
  targetValue: number | string;
  timeframe?: string;
}): string {
  const rawSym = options.symbol || "Symbol";
  const sym = rawSym.includes(":") ? rawSym.split(":")[1] ?? rawSym : rawSym;
  const verb =
    options.operator === "crossover"
      ? "crosses above"
      : options.operator === "crossunder"
        ? "crosses below"
        : "crosses";
  const num = typeof options.targetValue === "number" ? options.targetValue : parseFloat(String(options.targetValue));
  const formattedVal = !Number.isNaN(num)
    ? num.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : "0.00";
  const tf = options.timeframe ? ` on ${options.timeframe} chart` : "";
  const formulaLabel = options.formula.trim() || "plot";
  return `Trigger when ${sym} ${formulaLabel} ${verb} ${formattedVal}${tf}`;
}

/**
 * Formats validation success banner text.
 */
export function formatValidationSuccess(
  events: readonly AlertEventDef[],
  defaultFreq: string = "once_per_bar",
): string {
  const count = events.length;
  const condStr = events
    .map((e) => `'${e.title}' [${e.freq || defaultFreq}]`)
    .join(", ");
  return `Valid script (${count} condition${count === 1 ? "" : "s"} detected: ${condStr})`;
}

/**
 * Formats formula validation error with exact line number.
 */
export function formatFormulaError(err: unknown, formula: string): string {
  let message = err instanceof Error ? err.message : String(err);
  let position: number | undefined;

  if (err && typeof err === "object" && "userMessage" in err) {
    message = String((err as { userMessage: unknown }).userMessage);
  } else {
    message = message.replace(/^FormulaError:\s*/, "");
  }

  if (err && typeof err === "object" && "position" in err) {
    position = (err as { position?: number }).position;
  }

  let lineNum = 1;
  if (position !== undefined && position >= 0) {
    lineNum = formula.slice(0, position).split("\n").length;
  } else {
    const lines = formula.split("\n");
    lineNum = Math.max(1, lines.length);
  }

  return `Line ${lineNum}: ${message}`;
}

export interface ScriptValidationResult {
  isValid: boolean;
  message: string;
  events?: readonly AlertEventDef[];
}

export interface PlotValidationResult {
  isValid: boolean;
  message: string;
}

export function validatePlot(formula: string): PlotValidationResult {
  const trimmed = formula.trim();
  if (!trimmed) {
    return {
      isValid: false,
      message: "Plot indicator is empty. Enter a numeric expression (e.g. RSI(14)).",
    };
  }

  try {
    const { body, params } = preprocess(trimmed);
    validatePlotFormula(body, { params });
    return {
      isValid: true,
      message: "Valid plot indicator (returns numeric series)",
    };
  } catch (err) {
    return {
      isValid: false,
      message: formatFormulaError(err, trimmed),
    };
  }
}

export function validateScript(formula: string, defaultFreq: string = "once_per_bar"): ScriptValidationResult {
  const trimmed = formula.trim();
  if (!trimmed) {
    return {
      isValid: false,
      message: "Script is empty. Enter an alert script containing alert() calls.",
    };
  }

  try {
    const { body, params } = preprocess(trimmed);
    const res = validateScriptAlertFormula(body, { params });
    return {
      isValid: true,
      message: formatValidationSuccess(res.events, defaultFreq),
      events: res.events,
    };
  } catch (err) {
    return {
      isValid: false,
      message: formatFormulaError(err, trimmed),
    };
  }
}

/**
 * Determines immutable locked alertType when editing an existing alert.
 * The alertType stored on the alert is the sole authority — never infer from
 * formula content, as a script formula may contain CROSSOVER() or other
 * constructs that would incorrectly classify it as a price alert.
 */
export function determineLockedAlertType(
  editing?: Partial<Pick<Alert, "alertType" | "priceConfig" | "plotConfig" | "formula">>,
  fallback: AlertType = "price",
): AlertType {
  if (!editing) return fallback;
  if (editing.alertType === "plot") return "plot";
  if (editing.alertType === "price") return "price";
  if (editing.alertType === "script") return "script";
  // No alertType field — fall back to presence of config objects only
  if (editing.plotConfig !== undefined) return "plot";
  if (editing.priceConfig !== undefined) return "price";
  return "script";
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
  const settings = usePrefsStore((s) => s.settings);

  // Alert Type: "price" | "plot" | "script"
  const [alertType, setAlertType] = useState<AlertType>("price");

  // Strictly symbol-tied
  const [symbol, setSymbol] = useState<string | undefined>(undefined);
  const [timeframe, setTimeframe] = useState<AlertTimeframe>("5m");

  // Price Alert Form State
  const [priceOperator, setPriceOperator] = useState<PriceOperator>("crossover");
  const [targetPrice, setTargetPrice] = useState<string>("");
  const [priceFrequency, setPriceFrequency] = useState<PriceAlertFrequency>("every_time");

  // Plot Alert Form State
  const [plotFormula, setPlotFormula] = useState<string>("RSI(14)");
  const [plotOperator, setPlotOperator] = useState<PriceOperator>("crossover");
  const [targetValue, setTargetValue] = useState<string>("70");
  const [plotFrequency, setPlotFrequency] = useState<PlotAlertFrequency>("once_per_bar");
  const [plotValidationState, setPlotValidationState] = useState<PlotValidationResult>({
    isValid: true,
    message: "Valid plot indicator (returns numeric series)",
  });

  // Script Alert Form State
  const [scriptFormula, setScriptFormula] = useState<string>("");
  const [validationState, setValidationState] = useState<ScriptValidationResult>({
    isValid: false,
    message: "Enter an alert script...",
  });

  // Shared alert parameters
  const [sound, setSound] = useState<AlertSound>("glass");
  const [notifyInApp, setNotifyInApp] = useState(true);
  const [notifyPush, setNotifyPush] = useState(true);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const symbolMeta = useSymbolMeta(symbol);

  // Initialize or reset form state whenever dialog opens
  useEffect(() => {
    if (!open) return;
    setError(null);
    setSaving(false);

    if (editing) {
      const initialType = determineLockedAlertType(editing);
      setAlertType(initialType);
      setSymbol(editing.symbol);
      setTimeframe(editing.timeframe ?? "5m");

      if (initialType === "price") {
        setPriceFrequency(editing.frequency === "once" ? "once" : "every_time");
        if (editing.priceConfig) {
          setPriceOperator(editing.priceConfig.operator);
          setTargetPrice(String(editing.priceConfig.targetPrice));
        } else {
          const parsed = parseEventFormula(editing.formula);
          if (parsed) {
            setPriceOperator(parsed.operator);
            setTargetPrice(parsed.rhs);
          }
        }
      } else if (initialType === "plot") {
        const plc = editing.plotConfig;
        const initialPlot = plc?.formula ?? editing.formula;
        setPlotFormula(initialPlot);
        setPlotOperator(plc?.operator ?? "crossover");
        setTargetValue(String(plc?.targetValue ?? 0));
        setPlotFrequency((editing.frequency as PlotAlertFrequency) ?? "once_per_bar");
        setPlotValidationState(validatePlot(initialPlot));
      } else {
        setScriptFormula(editing.formula);
        setValidationState(validateScript(editing.formula, editing.frequency));
      }

      setSound(editing.sound);
      setNotifyInApp(editing.notifyInApp ?? true);
      setNotifyPush(editing.notifyPush ?? true);
      setName(editing.name);
      setMessage(editing.messageTemplate ?? "");
    } else {
      const initialSymbol = prefill?.symbol ?? currentSymbol;
      const initialType = prefill?.alertType ?? "price";
      setAlertType(initialType);
      setSymbol(initialSymbol);
      setTimeframe(prefill?.timeframe ?? "1m");
      setPriceFrequency("every_time");
      setPriceOperator(prefill?.priceOperator ?? "crossover");
      setTargetPrice(prefill?.targetPrice !== undefined ? String(prefill.targetPrice) : "");

      const initialPlot = prefill?.plotConfig?.formula ?? "RSI(14)";
      setPlotFormula(initialPlot);
      setPlotOperator(prefill?.plotConfig?.operator ?? "crossover");
      setTargetValue(prefill?.plotConfig?.targetValue !== undefined ? String(prefill.plotConfig.targetValue) : "70");
      setPlotFrequency("once_per_bar");
      setPlotValidationState(validatePlot(initialPlot));

      const bareTicker = initialSymbol?.includes(":")
        ? initialSymbol.split(":")[1] ?? initialSymbol
        : initialSymbol ?? "Symbol";

      const defaultScript =
        prefill?.formula ??
        (initialType === "script" && prefill?.targetPrice !== undefined
          ? `buy = CROSSOVER(C, ${prefill.targetPrice})\nalert(buy, "Price Crossed Above ${prefill.targetPrice}", freq="once_per_bar")`
          : "");

      setScriptFormula(defaultScript);
      setValidationState(
        defaultScript
          ? validateScript(defaultScript, "once_per_bar")
          : {
              isValid: false,
              message: "Enter an alert script...",
            },
      );
      setSound((settings.alertDefaultSound as AlertSound) ?? "glass");
      setNotifyInApp(settings.alertNotifyInApp ?? true);
      setNotifyPush(true);
      setName(prefill?.name ?? "");
      setMessage("");
    }
  }, [open, editing, prefill, currentSymbol, settings]);

  // Debounced live script validation (200ms)
  useEffect(() => {
    if (alertType !== "script") return;
    const timer = setTimeout(() => {
      setValidationState(validateScript(scriptFormula, "once_per_bar"));
    }, 200);

    return () => clearTimeout(timer);
  }, [scriptFormula, alertType]);

  // Debounced live plot validation (200ms)
  useEffect(() => {
    if (alertType !== "plot") return;
    const timer = setTimeout(() => {
      setPlotValidationState(validatePlot(plotFormula));
    }, 200);

    return () => clearTimeout(timer);
  }, [plotFormula, alertType]);

  const numTargetPrice = parseFloat(targetPrice);
  const isTargetPriceValid = !Number.isNaN(numTargetPrice) && numTargetPrice > 0;

  const numTargetValue = parseFloat(targetValue);
  const isTargetValueValid = !Number.isNaN(numTargetValue);

  const canSave = useMemo(() => {
    if (saving || !symbol) return false;
    if (alertType === "price") {
      return isTargetPriceValid;
    }
    if (alertType === "plot") {
      return isTargetValueValid && plotValidationState.isValid && plotFormula.trim().length > 0;
    }
    return validationState.isValid && scriptFormula.trim().length > 0;
  }, [
    saving,
    symbol,
    alertType,
    isTargetPriceValid,
    isTargetValueValid,
    plotValidationState.isValid,
    plotFormula,
    validationState.isValid,
    scriptFormula,
  ]);

  const pricePreviewText = useMemo(() => {
    return formatPriceAlertPreview({
      symbol: symbolMeta.bare || symbol || "Symbol",
      operator: priceOperator,
      targetPrice: isTargetPriceValid ? numTargetPrice : 0,
      timeframe,
    });
  }, [symbolMeta.bare, symbol, priceOperator, isTargetPriceValid, numTargetPrice, timeframe]);

  const plotPreviewText = useMemo(() => {
    return formatPlotAlertPreview({
      symbol: symbolMeta.bare || symbol || "Symbol",
      formula: plotFormula,
      operator: plotOperator,
      targetValue: isTargetValueValid ? numTargetValue : 0,
      timeframe,
    });
  }, [symbolMeta.bare, symbol, plotFormula, plotOperator, isTargetValueValid, numTargetValue, timeframe]);

  const displayTicker = symbolMeta.bare;

  const save = async (): Promise<void> => {
    if (!symbol) return;
    setSaving(true);
    setError(null);

    let input: AlertInput;

    if (alertType === "price") {
      const formula = generatePriceAlertFormula({
        symbol,
        operator: priceOperator,
        targetPrice: numTargetPrice,
        frequency: priceFrequency,
      });

      const opLabel =
        priceOperator === "crossunder"
          ? "Crossing Below"
          : priceOperator === "cross"
            ? "Crossing"
            : "Crossing Above";
      const fallbackTicker = displayTicker || (symbol.includes(":") ? symbol.split(":")[1] ?? symbol : symbol);
      const defaultPriceName = `${fallbackTicker} ${opLabel} ${numTargetPrice.toFixed(2)}`;
      const finalName = name.trim() ? name.trim() : defaultPriceName;

      input = {
        alertType: "price",
        priceConfig: {
          operator: priceOperator,
          targetPrice: numTargetPrice,
        },
        target: "symbol",
        symbol,
        timeframe: "1m",
        formula,
        frequency: priceFrequency,
        sound,
        notifyInApp,
        notifyPush,
        name: finalName,
        ...(message.trim() ? { messageTemplate: message.trim() } : {}),
      };
    } else if (alertType === "plot") {
      const opLabel =
        plotOperator === "crossunder"
          ? "Crossing Below"
          : plotOperator === "cross"
            ? "Crossing"
            : "Crossing Above";
      const fallbackTicker = displayTicker || (symbol.includes(":") ? symbol.split(":")[1] ?? symbol : symbol);
      const defaultPlotName = `${fallbackTicker} ${plotFormula.trim()} ${opLabel} ${numTargetValue.toFixed(2)}`;
      const finalName = name.trim() ? name.trim() : defaultPlotName;

      input = {
        alertType: "plot",
        plotConfig: {
          formula: plotFormula.trim(),
          operator: plotOperator,
          targetValue: numTargetValue,
        },
        target: "symbol",
        symbol,
        timeframe,
        formula: plotFormula.trim(),
        frequency: plotFrequency,
        sound,
        notifyInApp,
        notifyPush,
        name: finalName,
        ...(message.trim() ? { messageTemplate: message.trim() } : {}),
      };
    } else {
      input = {
        alertType: "script",
        target: "symbol",
        symbol,
        timeframe,
        formula: scriptFormula.trim(),
        frequency: "every_time",
        sound,
        notifyInApp,
        notifyPush,
        ...(name.trim() ? { name: name.trim() } : {}),
        ...(message.trim() ? { messageTemplate: message.trim() } : {}),
      };
    }

    try {
      if (editing) {
        await alertTransport.updateAlert(editing.id, input);
      } else {
        await alertTransport.createAlert(input);
      }
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-xl flex flex-col p-6 gap-3 overflow-hidden">
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2">
            {symbol ? (
              <SymbolLogo symbol={symbol} logoid={symbolMeta.logoid} className="h-5 w-5" />
            ) : null}
            <span className="flex items-center gap-1.5 flex-wrap">
              <span>{editing ? "Edit alert" : "Create alert"}</span>
              {displayTicker ? (
                <>
                  <span className="text-muted-foreground font-normal">on</span>
                  <span className="font-mono text-primary font-semibold">{displayTicker}</span>
                </>
              ) : null}
            </span>
          </DialogTitle>
          <DialogDescription className="sr-only">
            Create or edit alert
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto pr-1 flex flex-col gap-3.5 pt-1 overscroll-contain">
          {/* Mode Switcher: Segmented toggle on create, locked badge on edit */}
          {editing ? (
            <div className="flex items-center justify-between rounded-md border border-border/60 bg-muted/20 px-3 py-2 text-xs">
              <span className="text-muted-foreground font-medium">Alert Type (locked)</span>
              {alertType === "price" ? (
                <span className="px-2 py-0.5 text-xs font-semibold rounded bg-primary/20 text-primary">
                  Price Alert
                </span>
              ) : alertType === "plot" ? (
                <span className="px-2 py-0.5 text-xs font-semibold rounded bg-emerald-500/20 text-emerald-400">
                  Plot Alert
                </span>
              ) : (
                <span className="px-2 py-0.5 text-xs font-semibold rounded bg-purple-500/20 text-purple-400">
                  Script Alert
                </span>
              )}
            </div>
          ) : (
            <div className="flex w-full rounded-md bg-muted/40 p-1 text-xs">
              <button
                type="button"
                onClick={() => setAlertType("price")}
                className={`flex-1 cursor-pointer rounded py-1.5 text-center font-medium transition-colors ${
                  alertType === "price"
                    ? "bg-background text-foreground shadow-xs font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Price Alert
              </button>
              <button
                type="button"
                onClick={() => setAlertType("plot")}
                className={`flex-1 cursor-pointer rounded py-1.5 text-center font-medium transition-colors ${
                  alertType === "plot"
                    ? "bg-background text-foreground shadow-xs font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Plot Alert
              </button>
              <button
                type="button"
                onClick={() => setAlertType("script")}
                className={`flex-1 cursor-pointer rounded py-1.5 text-center font-medium transition-colors ${
                  alertType === "script"
                    ? "bg-background text-foreground shadow-xs font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Script Alert
              </button>
            </div>
          )}


          {/* Price Alert Form */}
          {alertType === "price" ? (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Event">
                  <Select
                    value={priceOperator}
                    onValueChange={(v) => setPriceOperator(v as PriceOperator)}
                  >
                    <SelectTrigger className="h-8 text-xs font-medium">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PRICE_OPERATOR_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                <Field label="Target Price">
                  <Input
                    type="number"
                    step="0.05"
                    min="0"
                    value={targetPrice}
                    onChange={(e) => setTargetPrice(e.target.value)}
                    placeholder="e.g. 2850.00"
                    className="font-mono text-xs h-8"
                  />
                </Field>
              </div>

              <Field label="Frequency">
                <Select
                  value={priceFrequency}
                  onValueChange={(v) => setPriceFrequency(v as PriceAlertFrequency)}
                >
                  <SelectTrigger className="h-8 text-xs font-medium">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PRICE_FREQUENCY_OPTIONS.map((f) => (
                      <SelectItem key={f.value} value={f.value}>
                        {f.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              {/* Live Preview Card */}
              <div className="flex items-center gap-2 rounded-lg border border-border/80 bg-card/60 p-3 text-xs text-foreground/90 font-medium">
                <Bell className="h-4 w-4 text-primary shrink-0" />
                <span className="leading-snug">{pricePreviewText}</span>
              </div>
            </div>
          ) : alertType === "plot" ? (
            /* Plot Alert Form */
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Timeframe">
                  <Select value={timeframe} onValueChange={(v) => setTimeframe(v as AlertTimeframe)}>
                    <SelectTrigger className="h-8 text-xs font-medium">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TIMEFRAME_OPTIONS.map((tf) => (
                        <SelectItem key={tf.value} value={tf.value}>
                          {tf.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                <Field label="Frequency">
                  <Select
                    value={plotFrequency}
                    onValueChange={(v) => setPlotFrequency(v as PlotAlertFrequency)}
                  >
                    <SelectTrigger className="h-8 text-xs font-medium">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PLOT_FREQUENCY_OPTIONS.map((f) => (
                        <SelectItem key={f.value} value={f.value}>
                          {f.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>

              <Field label="Plot Indicator Expression (must return numeric series)">
                <Input
                  value={plotFormula}
                  onChange={(e) => setPlotFormula(e.target.value)}
                  placeholder="e.g. RSI(14) or SMA(C, 20) or MACD_HIST()"
                  className="font-mono text-xs h-8"
                />
              </Field>

              <div className="grid grid-cols-2 gap-3">
                <Field label="Event">
                  <Select
                    value={plotOperator}
                    onValueChange={(v) => setPlotOperator(v as PriceOperator)}
                  >
                    <SelectTrigger className="h-8 text-xs font-medium">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PRICE_OPERATOR_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                <Field label="Target Value">
                  <Input
                    type="number"
                    step="0.05"
                    value={targetValue}
                    onChange={(e) => setTargetValue(e.target.value)}
                    placeholder="e.g. 70"
                    className="font-mono text-xs h-8"
                  />
                </Field>
              </div>

              {/* Live Pre-Save Plot Validation Banner */}
              {plotValidationState.isValid ? (
                <div className="flex items-start gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-400">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  <span className="font-medium leading-relaxed">{plotValidationState.message}</span>
                </div>
              ) : (
                <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                  <span className="font-medium leading-relaxed">{plotValidationState.message}</span>
                </div>
              )}

              {/* Live Preview Card */}
              <div className="flex items-center gap-2 rounded-lg border border-border/80 bg-card/60 p-3 text-xs text-foreground/90 font-medium">
                <Bell className="h-4 w-4 text-primary shrink-0" />
                <span className="leading-snug">{plotPreviewText}</span>
              </div>
            </div>
          ) : (
            /* Script Alert Form */
            <div className="flex flex-col gap-3">
              <Field label="Timeframe">
                <Select value={timeframe} onValueChange={(v) => setTimeframe(v as AlertTimeframe)}>
                  <SelectTrigger className="h-8 text-xs font-medium">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIMEFRAME_OPTIONS.map((tf) => (
                      <SelectItem key={tf.value} value={tf.value}>
                        {tf.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Field label="Formula Script (with autocomplete)">
                <FormulaEditor
                  value={scriptFormula}
                  onChange={setScriptFormula}
                  height="130px"
                  placeholder='buy = CROSSOVER(C, SMA(C, 20))&#10;alert(buy, "Buy Signal", freq="once_per_bar")'
                />
              </Field>

              {/* Live Pre-Save Validation Banner */}
              {validationState.isValid ? (
                <div className="flex items-start gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-400">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  <span className="font-medium leading-relaxed">{validationState.message}</span>
                </div>
              ) : (
                <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                  <span className="font-medium leading-relaxed">{validationState.message}</span>
                </div>
              )}
            </div>
          )}

          {/* Sound & Optional Name */}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Sound">
              <SoundPicker value={sound} onChange={setSound} />
            </Field>
            <Field label="Name (optional)">
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Auto-generated"
                className="h-8 text-xs"
              />
            </Field>
          </div>

          {/* Notification toggles */}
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

          {/* Optional Message */}
          <Field label="Message (optional) — {{symbol}} {{close}} {{value}} {{time}}">
            <Input
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="{{symbol}} crossed at {{close}}"
              className="h-8 text-xs"
            />
          </Field>

          {error ? <div className="text-[11px] text-destructive">{error}</div> : null}
        </div>

        <DialogFooter className="shrink-0 pt-2 border-t border-border/40">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={!canSave}>
            {saving ? "Saving..." : editing ? "Save changes" : "Create alert"}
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
