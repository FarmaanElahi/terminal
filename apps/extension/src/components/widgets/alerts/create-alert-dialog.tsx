/**
 * Create / edit alert modal — handles both formula and drawing alerts.
 *
 * Two creation flows:
 *
 *  - **Formula alert** — the default. The user types a screener-DSL
 *    expression (e.g. `C > 1500`, `RSI(C,14) > 80`); the runner
 *    evaluates it per-tick on the selected symbol + timeframe.
 *
 *  - **Drawing alert** — opened from the chart with a TV-drawing
 *    pre-selected (`drawingPrefill` set). Geometry is owned by the
 *    chart (drag the shape → alert geometry updates automatically);
 *    the dialog only configures `trigger`, frequency, sound, etc.
 *
 * Two callers shapes:
 *  1. Prop-driven — `open` + `editAlert` + `defaultSymbol` etc. Used
 *     by the alerts widget, screener, mini-chart (legacy surfaces).
 *  2. Store-driven — `useAlertsDialogStore` provides pre-fill from
 *     non-React callers (the chart bridge). Mount one
 *     `<CreateAlertDialogRoot />` at app root to wire it up.
 */

import {
  FormulaError,
  parse,
  type Alert,
  type AlertChannel,
  type AlertFrequency,
  type AlertSound,
  type DrawingCondition,
  type DrawingShape,
} from "@terminal/shared";
import { Plus, Trash2, Volume2 } from "lucide-react";
import type React from "react";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";

import {
  defaultAlertName,
  PRICE_LINE_RE,
} from "../../../lib/alert-formatting.js";
import { resolveAlertListMembers } from "../../../lib/alert-list-membership.js";
import { ALERT_SOUND_OPTIONS, playBeep } from "../../../lib/audio.js";
import { getBusClient } from "../../../lib/bus-client.js";
import {
  hydrateKiteStore,
  useKiteStore,
} from "../../../stores/kite-store.js";
import { toast } from "sonner";
import { SymbolSearchPanel } from "../../SymbolSearchPanel.js";
import { ListSelectionDialog } from "../screener/list-selection-dialog.js";

// Monaco editor — lazy-loaded; falls back to a plain textarea while the
// ~3 MB bundle resolves on first dialog open.
const FormulaEditor = lazy(() => import("../../FormulaEditor.js"));
import {
  useAlertsDialogStore,
  type DrawingPrefill,
  type FormulaPrefill,
} from "../../../stores/alerts-dialog-store.js";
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
  /** Full formula-mode prefill from the alerts-dialog store. Carries
   *  the optional `chartInstanceId` that opts the created alert into
   *  the chart's auto-drawn line. The individual `defaultSymbol` /
   *  `defaultFormula` / `defaultTimeframe` props are kept for callers
   *  that don't go through the store (screener, mini-chart). */
  formulaPrefill?: FormulaPrefill | null;
  /** When present, the dialog opens in drawing mode bound to this TV shape. */
  drawingPrefill?: DrawingPrefill | null;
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
  { value: "sound", label: "Sound" },
  { value: "telegram", label: "Telegram" },
];

type DrawingTriggerOption = { value: string; label: string };
const DRAWING_TRIGGERS: Record<DrawingShape, DrawingTriggerOption[]> = {
  hline: [
    { value: "crosses_above", label: "Crosses above" },
    { value: "crosses_below", label: "Crosses below" },
  ],
  trendline: [
    { value: "crosses_above", label: "Crosses above" },
    { value: "crosses_below", label: "Crosses below" },
  ],
  rectangle: [
    { value: "enters", label: "Enters box" },
    { value: "exits", label: "Exits box" },
    { value: "enters_or_exits", label: "Enters or exits" },
  ],
};

export function CreateAlertDialog({
  open,
  editAlert,
  defaultSymbol,
  defaultFormula,
  defaultTimeframe,
  formulaPrefill,
  drawingPrefill,
  onClose,
}: CreateAlertDialogProps): React.ReactElement {
  const isEditing = editAlert != null;
  const isDrawingMode =
    (isEditing && editAlert?.kind === "drawing") ||
    (!isEditing && drawingPrefill != null);
  /**
   * Whether the symbol was supplied by the caller (chart right-click,
   * mini-chart, screener, drawing-alert geometry) or by editing an
   * existing alert. In all those cases the dialog locks the field —
   * the symbol is part of the context, not something the user picks.
   * When opened standalone from the alerts widget's "+" button the
   * symbol search panel is shown instead, mirroring the screener's
   * symbol-picker UX.
   */
  const symbolPreProvided =
    isEditing ||
    isDrawingMode ||
    (defaultSymbol !== undefined && defaultSymbol !== "");

  const createAlert = usePrefsStore((s) => s.createAlert);
  const updateAlert = usePrefsStore((s) => s.updateAlert);
  const allLists = usePrefsStore((s) => s.lists);
  const kiteAccounts = useKiteStore((s) => s.accounts);
  const kiteDefaultAccountId = usePrefsStore(
    (s) => s.settings.kiteDefaultAccountId,
  );

  const [name, setName] = useState("");
  const [messageTemplate, setMessageTemplate] = useState("");
  const [createKiteAlert, setCreateKiteAlert] = useState(false);
  const [symbol, setSymbol] = useState("");
  const [formula, setFormula] = useState("");
  const [timeframe, setTimeframe] = useState<string>("1D");
  const [guards, setGuards] = useState<string[]>([]);
  const [frequency, setFrequency] = useState<AlertFrequency>("once");
  const [sound, setSound] = useState<AlertSound>("beep");
  const [channels, setChannels] = useState<AlertChannel[]>(() => [
    ...DEFAULT_CHANNELS,
  ]);
  /** Drawing-mode trigger. Stored separately from `condition` so the
   *  user's choice survives geometry updates. */
  const [drawingTrigger, setDrawingTrigger] = useState<string>("crosses_above");
  /**
   * Alert target. `"symbol"` = single-symbol alert (existing behavior).
   * `"list"` = watchlist alert; the runner expands to one evaluation
   * per list member. Locked after creation (toggle hidden in edit
   * mode) and forced to `"symbol"` for drawing alerts.
   */
  const [targetMode, setTargetMode] = useState<"symbol" | "list">("symbol");
  const [listId, setListId] = useState<string | null>(null);
  const [listPickerOpen, setListPickerOpen] = useState(false);

  // Re-seed every time the dialog opens.
  useEffect(() => {
    if (!open) return;
    setCreateKiteAlert(false);
    if (editAlert) {
      setName(editAlert.name ?? "");
      setMessageTemplate(editAlert.messageTemplate ?? "");
      setSymbol(editAlert.symbol ?? "");
      setFormula(editAlert.formula ?? "");
      setTimeframe(editAlert.timeframe ?? "1D");
      setGuards(editAlert.guardConditions ?? []);
      setFrequency(editAlert.frequency ?? "once");
      setSound(editAlert.alertSound ?? "beep");
      setChannels(
        editAlert.channels ?? [...DEFAULT_CHANNELS],
      );
      setTargetMode(editAlert.target === "list" ? "list" : "symbol");
      setListId(editAlert.listId ?? null);
      if (editAlert.kind === "drawing" && editAlert.condition !== undefined) {
        setDrawingTrigger(
          (editAlert.condition as { trigger: string }).trigger,
        );
      }
    } else if (drawingPrefill != null) {
      setName("");
      setMessageTemplate("");
      setSymbol(drawingPrefill.symbol);
      setFormula("");
      setTimeframe(drawingPrefill.timeframe);
      setGuards([]);
      setFrequency("once");
      setSound("beep");
      setChannels([...DEFAULT_CHANNELS]);
      setTargetMode("symbol");
      setListId(null);
      setDrawingTrigger(
        DRAWING_TRIGGERS[drawingPrefill.drawingType][0]!.value,
      );
    } else {
      const prefillTarget = formulaPrefill?.target ?? "symbol";
      setName("");
      setMessageTemplate("");
      setSymbol(defaultSymbol ?? "");
      setFormula(defaultFormula ?? "");
      setTimeframe(defaultTimeframe ?? "1D");
      setGuards([]);
      setFrequency("once");
      setSound("beep");
      setChannels([...DEFAULT_CHANNELS]);
      setTargetMode(prefillTarget);
      setListId(prefillTarget === "list" ? formulaPrefill?.listId ?? null : null);
      setDrawingTrigger("crosses_above");
    }
  }, [open, editAlert, defaultSymbol, defaultFormula, defaultTimeframe, drawingPrefill, formulaPrefill]);

  // Live validation — green text when the formula parses, destructive when not.
  const formulaErr = useMemo(
    () => (isDrawingMode ? null : validateFormula(formula)),
    [formula, isDrawingMode],
  );
  const guardErrs = useMemo(
    () => guards.map((g) => validateFormula(g)),
    [guards],
  );

  const symbolValid = /^[A-Z0-9]+:[A-Z0-9._-]+$/.test(symbol.toUpperCase());

  // List-mode resolved members — drives the "N symbols" hint and gates
  // saving (we won't let the user create an alert pointing at an empty
  // list or an unresolved one).
  const listInfo = useMemo(() => {
    if (targetMode !== "list" || listId === null) return null;
    const list = allLists.find((l) => l.id === listId);
    if (list === undefined) return { list: null, members: [] as string[] };
    return {
      list,
      members: resolveAlertListMembers(listId, allLists),
    };
  }, [targetMode, listId, allLists]);

  const listTargetValid =
    targetMode === "list" &&
    listInfo !== null &&
    listInfo.list !== null &&
    listInfo.members.length > 0;

  // Make sure the Kite account list is loaded so the optional Kite-alert
  // section can gate on a valid token.
  useEffect(() => {
    if (open) void hydrateKiteStore();
  }, [open]);

  // The default Kite account with a live token, if any. Prefer the
  // user's configured default, else the first logged-in account.
  const validKiteAccount = useMemo(() => {
    const valid = kiteAccounts.filter(
      (a) =>
        typeof a.accessToken === "string" &&
        a.accessToken !== "" &&
        a.expired !== true,
    );
    if (valid.length === 0) return null;
    return valid.find((a) => a.id === kiteDefaultAccountId) ?? valid[0]!;
  }, [kiteAccounts, kiteDefaultAccountId]);

  // Native-Kite-alert section. Shown for a NEW symbol-target alert on an
  // NSE/BSE instrument, as long as the user actually uses Kite (has at
  // least one account configured). The checkbox is only *enabled* when a
  // live token exists and the formula is a simple `C OP price` cross —
  // otherwise it renders disabled with a `reason` so the option is still
  // discoverable. `spec` is non-null exactly when enabled.
  const kiteSection = useMemo<{
    spec: KiteAlertSpec | null;
    reason: string | null;
  } | null>(() => {
    if (isEditing || isDrawingMode || targetMode !== "symbol") return null;
    if (kiteAccounts.length === 0) return null;
    const sym = symbol.toUpperCase();
    const colon = sym.indexOf(":");
    if (colon < 0) return null;
    const exchange = sym.slice(0, colon);
    const tradingsymbol = sym.slice(colon + 1);
    if (exchange !== "NSE" && exchange !== "BSE") return null;

    if (validKiteAccount === null) {
      return {
        spec: null,
        reason: "Log in to a Kite account (in Settings) to enable this.",
      };
    }
    const m = PRICE_LINE_RE.exec(formula);
    const price = m !== null ? Number(m[2]) : NaN;
    if (m === null || !Number.isFinite(price)) {
      return {
        spec: null,
        reason: "Only for a simple price formula, e.g. C > 1500 or C < 1500.",
      };
    }
    return {
      spec: {
        accountId: validKiteAccount.id,
        accountLabel: validKiteAccount.label,
        exchange,
        tradingsymbol,
        operator: m[1]!,
        price,
      },
      reason: null,
    };
  }, [
    isEditing,
    isDrawingMode,
    targetMode,
    kiteAccounts,
    symbol,
    formula,
    validKiteAccount,
  ]);
  const kiteSpec = kiteSection?.spec ?? null;

  const canSave = isDrawingMode
    ? symbolValid
    : targetMode === "list"
      ? listTargetValid && formula.trim().length > 0 && formulaErr === null
      : symbolValid && formula.trim().length > 0 && formulaErr === null;

  const handleSave = (): void => {
    if (!canSave) return;
    const trimmed = name.trim();
    const messageTpl = messageTemplate.trim() || undefined;
    const cleanedGuards = guards.filter((g) => g.trim().length > 0);

    if (isDrawingMode) {
      // Re-bind the trigger onto the geometry the chart gave us
      // (or the alert's existing geometry in edit mode).
      let baseGeometry: DrawingCondition | undefined;
      if (drawingPrefill != null) baseGeometry = drawingPrefill.geometry;
      else if (editAlert?.condition !== undefined) baseGeometry = editAlert.condition;
      if (baseGeometry === undefined) return;
      const condition = applyTrigger(baseGeometry, drawingTrigger);
      const summary = drawingSummaryShort(condition);
      const finalName =
        trimmed.length > 0
          ? trimmed
          : defaultAlertName({ symbol, drawingSummary: summary });

      if (isEditing && editAlert) {
        updateAlert(editAlert.id, {
          name: finalName,
          symbol: symbol.toUpperCase(),
          timeframe,
          frequency,
          alertSound: sound,
          channels,
          messageTemplate: messageTpl,
          kind: "drawing",
          condition,
          status: "active",
        });
      } else if (drawingPrefill != null) {
        createAlert({
          name: finalName,
          symbol: symbol.toUpperCase(),
          timeframe,
          frequency,
          alertSound: sound,
          channels,
          messageTemplate: messageTpl,
          kind: "drawing",
          condition,
          drawingId: drawingPrefill.drawingId,
          chartInstanceId: drawingPrefill.chartInstanceId,
          status: "active",
        });
      }
    } else if (targetMode === "list") {
      // Watchlist alert — fans out to one evaluation per resolved
      // member symbol. `symbol` is intentionally undefined; the
      // runner resolves `listId` against the current prefs.lists on
      // every membership change.
      if (listInfo === null || listInfo.list === null) return;
      const listName = listInfo.list.name;
      const finalName =
        trimmed.length > 0 ? trimmed : defaultAlertName({ listName, formula });
      if (isEditing && editAlert) {
        updateAlert(editAlert.id, {
          name: finalName,
          target: "list",
          listId: listInfo.list.id,
          symbol: undefined,
          formula,
          timeframe,
          guardConditions: cleanedGuards,
          frequency,
          alertSound: sound,
          channels,
          messageTemplate: messageTpl,
          kind: "formula",
          status: "active",
        });
      } else {
        createAlert({
          name: finalName,
          target: "list",
          listId: listInfo.list.id,
          formula,
          timeframe,
          guardConditions: cleanedGuards,
          frequency,
          alertSound: sound,
          channels,
          messageTemplate: messageTpl,
          kind: "formula",
          status: "active",
        });
      }
    } else {
      const finalName =
        trimmed.length > 0
          ? trimmed
          : defaultAlertName({ symbol, formula });
      if (isEditing && editAlert) {
        updateAlert(editAlert.id, {
          name: finalName,
          target: "symbol",
          listId: undefined,
          symbol: symbol.toUpperCase(),
          formula,
          timeframe,
          guardConditions: cleanedGuards,
          frequency,
          alertSound: sound,
          channels,
          messageTemplate: messageTpl,
          kind: "formula",
          // Editing re-arms — back to active. The runner will pick it up on
          // the next reconcile pass.
          status: "active",
        });
      } else {
        // `chartInstanceId` is set when the dialog was opened from a
        // chart right-click. Stamp it onto the alert so the owning
        // chart auto-draws a dashed horizontal line at the alert's
        // price. Other entry points leave it undefined → no line.
        const chartInstanceId = formulaPrefill?.chartInstanceId;
        createAlert({
          name: finalName,
          target: "symbol",
          symbol: symbol.toUpperCase(),
          formula,
          timeframe,
          guardConditions: cleanedGuards,
          frequency,
          alertSound: sound,
          channels,
          messageTemplate: messageTpl,
          kind: "formula",
          status: "active",
          ...(chartInstanceId !== undefined ? { chartInstanceId } : {}),
        });
      }
    }
    // Optional fire-and-forget native Kite price alert (NSE/BSE, simple
    // cross, live token). Doesn't block or gate the local alert above.
    if (kiteSpec !== null && createKiteAlert) {
      const finalName =
        trimmed.length > 0
          ? trimmed
          : defaultAlertName({ symbol, formula });
      void placeKiteAlert(kiteSpec, finalName);
    }
    onClose();
  };

  const toggleChannel = (c: AlertChannel): void => {
    setChannels((prev) =>
      prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c],
    );
  };

  // Drawing-mode static info — what shape, what geometry. Pulled from
  // the prefill (create) or the alert's stored condition (edit).
  const drawingInfo: {
    shape: DrawingShape;
    geometrySummary: string;
  } | null = useMemo(() => {
    if (!isDrawingMode) return null;
    if (drawingPrefill != null) {
      return {
        shape: drawingPrefill.drawingType,
        geometrySummary: drawingGeometrySummary(drawingPrefill.geometry),
      };
    }
    if (editAlert?.kind === "drawing" && editAlert.condition !== undefined) {
      return {
        shape: editAlert.condition.shape,
        geometrySummary: drawingGeometrySummary(editAlert.condition),
      };
    }
    return null;
  }, [isDrawingMode, drawingPrefill, editAlert]);

  return (
    <Dialog open={open} onOpenChange={(io) => !io && onClose()}>
      <DialogContent className="flex max-h-[80vh] w-full max-w-[520px] flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b border-border px-5 py-3">
          <DialogTitle>
            {isEditing
              ? `Edit ${isDrawingMode ? "drawing " : ""}alert`
              : `Create ${isDrawingMode ? "drawing " : ""}alert`}
          </DialogTitle>
        </DialogHeader>

        <div className="scrollbar-thin flex-1 space-y-4 overflow-y-auto p-5">
          {/* Target toggle — Symbol vs List. Hidden in drawing mode
              (list-target alerts are formula-only) and locked in edit
              mode (changing target after creation isn't supported). */}
          {!isDrawingMode && !isEditing ? (
            <Field label="Attach to">
              <div className="inline-flex rounded-sm border border-border bg-muted/30 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setTargetMode("symbol")}
                  className={`rounded-sm px-3 py-1 transition-colors ${
                    targetMode === "symbol"
                      ? "bg-primary/15 text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Symbol
                </button>
                <button
                  type="button"
                  onClick={() => setTargetMode("list")}
                  className={`rounded-sm px-3 py-1 transition-colors ${
                    targetMode === "list"
                      ? "bg-primary/15 text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  List
                </button>
              </div>
              <p className="text-[10px] text-muted-foreground">
                {targetMode === "list"
                  ? "Runs the formula against every symbol in the chosen list. Adding or removing a symbol re-arms the alert automatically."
                  : "Runs the formula against a single symbol (default)."}
              </p>
            </Field>
          ) : null}

          {/* Name */}
          <Field label="Name (optional)">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                targetMode === "list" && listInfo?.list != null
                  ? `${listInfo.list.name} · ${formula || "trigger"}`
                  : symbol !== "" && (formula !== "" || isDrawingMode)
                  ? `${symbol} · ${isDrawingMode ? "drawing" : formula}`
                  : "Defaults to target + trigger"
              }
            />
          </Field>

          <Field label="Message (optional)">
            <textarea
              value={messageTemplate}
              onChange={(e) => setMessageTemplate(e.target.value)}
              rows={2}
              spellCheck={false}
              placeholder={
                targetMode === "list"
                  ? "e.g. {symbol} hit {price} — time to act!"
                  : "e.g. {name} crossed {price} on {timeframe}"
              }
              className="w-full resize-none rounded-sm border border-border bg-input px-2 py-1 text-xs text-foreground outline-none focus:border-primary"
            />
            <p className="mt-1 text-[10px] leading-tight text-muted-foreground">
              Shown on the toast & Telegram. Placeholders:{" "}
              <code>{"{symbol}"}</code> <code>{"{ticker}"}</code>{" "}
              <code>{"{name}"}</code> <code>{"{price}"}</code>{" "}
              <code>{"{timeframe}"}</code> <code>{"{formula}"}</code>
            </p>
          </Field>

          <div className="grid grid-cols-[1fr_100px] gap-3">
            <Field label={targetMode === "list" ? "List" : "Symbol"}>
              {targetMode === "list" ? (
                <div className="flex items-center gap-1">
                  <Input
                    value={
                      listInfo?.list?.name ??
                      (listId !== null ? "(list deleted)" : "")
                    }
                    disabled
                    placeholder="Pick a list…"
                    className="flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => setListPickerOpen(true)}
                    className="rounded-sm border border-border/60 bg-background/40 px-2 py-1 text-[10px] text-muted-foreground hover:bg-background/80 hover:text-foreground"
                  >
                    {listId === null ? "Pick" : "Change"}
                  </button>
                </div>
              ) : symbolPreProvided ? (
                // Symbol came from a parent context (chart right-click,
                // editing an existing alert, drawing-alert geometry):
                // lock it so the user can't accidentally change it.
                <Input
                  value={symbol}
                  disabled
                  className="font-mono"
                />
              ) : symbol === "" ? (
                // Empty — the user opened the dialog from the alerts
                // widget's "+" button with no context. Surface the
                // same search-pick panel the screener / list editor
                // uses.
                <SymbolSearchPanel
                  currentSymbols={[]}
                  onPick={(picked) => setSymbol(picked.toUpperCase())}
                  placeholder="Search symbol…"
                />
              ) : (
                // User picked one from the search; show it with a
                // "Change" affordance that re-opens the search.
                <div className="flex items-center gap-1">
                  <Input
                    value={symbol}
                    disabled
                    className="flex-1 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setSymbol("")}
                    className="rounded-sm border border-border/60 bg-background/40 px-2 py-1 text-[10px] text-muted-foreground hover:bg-background/80 hover:text-foreground"
                  >
                    Change
                  </button>
                </div>
              )}
              {targetMode === "list" ? (
                listInfo === null ? (
                  <p className="text-[10px] text-muted-foreground">
                    Pick a Simple, Color, or Combo list to alert on.
                  </p>
                ) : listInfo.list === null ? (
                  <p className="text-[10px] text-destructive">
                    Selected list no longer exists.
                  </p>
                ) : listInfo.members.length === 0 ? (
                  <p className="text-[10px] text-destructive">
                    List is empty — add symbols before creating the alert.
                  </p>
                ) : (
                  <p className="text-[10px] text-muted-foreground">
                    {listInfo.members.length} symbol
                    {listInfo.members.length === 1 ? "" : "s"} — alert
                    re-arms automatically when members change.
                  </p>
                )
              ) : symbol.length > 0 && !symbolValid ? (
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

          {isDrawingMode && drawingInfo != null ? (
            <>
              <Field label="Drawing">
                <div className="rounded-sm border border-border bg-muted/30 px-2 py-1.5 font-mono text-[11px]">
                  <span className="font-semibold uppercase text-foreground">
                    {drawingInfo.shape}
                  </span>
                  <span className="ml-2 text-muted-foreground">
                    {drawingInfo.geometrySummary}
                  </span>
                </div>
                <p className="text-[10px] text-muted-foreground">
                  Geometry is owned by the chart — drag the drawing to
                  update this alert's level.
                </p>
              </Field>
              <Field label="Trigger when…">
                <Select
                  value={drawingTrigger}
                  onValueChange={setDrawingTrigger}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DRAWING_TRIGGERS[drawingInfo.shape].map((t) => (
                      <SelectItem key={t.value} value={t.value}>
                        {t.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </>
          ) : (
            <>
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
            </>
          )}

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

          {/* Optional native Zerodha Kite price alert — for NSE/BSE symbols.
              Enabled only with a live token + simple `C OP price` formula;
              otherwise shown disabled with a reason. */}
          {kiteSection !== null && (
            <Field label="Zerodha Kite">
              <label
                className={`flex items-start gap-2 text-xs ${
                  kiteSection.spec === null
                    ? "cursor-not-allowed text-muted-foreground"
                    : "cursor-pointer text-foreground"
                }`}
              >
                <input
                  type="checkbox"
                  disabled={kiteSection.spec === null}
                  checked={createKiteAlert && kiteSection.spec !== null}
                  onChange={() => setCreateKiteAlert((v) => !v)}
                  className="mt-0.5 h-3.5 w-3.5 accent-primary disabled:opacity-40"
                />
                <span>
                  Also create a native Kite price alert
                  <span className="mt-0.5 block text-[10px] leading-tight text-muted-foreground">
                    {kiteSection.spec !== null
                      ? `${kiteSection.spec.tradingsymbol} LTP ${kiteDirectionLabel(
                          kiteSection.spec.operator,
                        )} ${kiteSection.spec.price.toFixed(2)} · ${
                          kiteSection.spec.accountLabel
                        }`
                      : kiteSection.reason}
                  </span>
                </span>
              </label>
            </Field>
          )}
        </div>

        <DialogFooter className="gap-2 border-t border-border bg-muted/20 px-5 py-3">
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" disabled={!canSave} onClick={handleSave}>
            {isEditing ? "Save changes" : "Create alert"}
          </Button>
        </DialogFooter>

        {/* Nested list picker — opens on demand from the List field. */}
        <ListSelectionDialog
          open={listPickerOpen}
          onOpenChange={setListPickerOpen}
          selectedId={listId}
          onSelect={(id) => setListId(id)}
          allowedTypes={["simple", "color", "combo"]}
        />
      </DialogContent>
    </Dialog>
  );
}

/**
 * Thin adapter that mounts a single `<CreateAlertDialog />` against the
 * global alerts-dialog store. Mount this once at app root (sidepanel
 * App) so any caller can pop the dialog by dispatching to the store.
 */
export function CreateAlertDialogRoot(): React.ReactElement {
  const state = useAlertsDialogStore((s) => s.state);
  const close = useAlertsDialogStore((s) => s.close);
  if (!state.open) {
    return (
      <CreateAlertDialog
        open={false}
        onClose={close}
        editAlert={null}
      />
    );
  }
  if (state.mode === "drawing") {
    return (
      <CreateAlertDialog
        open
        onClose={close}
        editAlert={state.editAlert ?? null}
        drawingPrefill={state.prefill}
      />
    );
  }
  return (
    <CreateAlertDialog
      open
      onClose={close}
      editAlert={state.editAlert ?? null}
      defaultSymbol={state.prefill.symbol}
      defaultFormula={state.prefill.formula}
      defaultTimeframe={state.prefill.timeframe}
      formulaPrefill={state.prefill}
    />
  );
}

/**
 * Default channel set seeded into the dialog when creating a new
 * alert. Telegram is included unconditionally — the per-alert
 * checkbox lets the user opt out, and the alert-runner separately
 * gates on `isTelegramConfigured()` so an alert that wants Telegram
 * delivery silently no-ops on that channel when the bot isn't set
 * up in Settings.
 */
const DEFAULT_CHANNELS: ReadonlyArray<AlertChannel> = [
  "in_app",
  "sound",
  "telegram",
];

/**
 * What we'll create in Zerodha when the user opts into a native Kite
 * price alert. Derived entirely from the local alert's symbol + simple
 * `C OP price` formula — no separate inputs (see plan).
 */
interface KiteAlertSpec {
  accountId: string;
  accountLabel: string;
  exchange: string; // NSE | BSE
  tradingsymbol: string; // RELIANCE
  operator: string; // > >= < <=
  price: number;
}

/** Human direction for the Kite section summary line. */
function kiteDirectionLabel(op: string): string {
  return op === ">" || op === ">=" ? "crosses above" : "crosses below";
}

/**
 * Fire-and-forget creation of a native Kite price alert. Surfaces
 * success / failure via a toast; never blocks the local alert.
 */
async function placeKiteAlert(spec: KiteAlertSpec, name: string): Promise<void> {
  try {
    await getBusClient().callKiteRest(spec.accountId, "alerts.place", {
      name: name.slice(0, 100),
      type: "simple",
      lhs_exchange: spec.exchange,
      lhs_tradingsymbol: spec.tradingsymbol,
      lhs_attribute: "LastTradedPrice",
      operator: spec.operator,
      rhs_type: "constant",
      rhs_constant: spec.price,
    });
    toast.success(
      `Kite alert created — ${spec.tradingsymbol} LTP ${kiteDirectionLabel(
        spec.operator,
      )} ${spec.price.toFixed(2)}`,
    );
  } catch (err) {
    toast.error(
      `Kite alert failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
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

function applyTrigger(
  geometry: DrawingCondition,
  trigger: string,
): DrawingCondition {
  if (geometry.shape === "hline") {
    const t = trigger === "crosses_below" ? "crosses_below" : "crosses_above";
    return { ...geometry, trigger: t };
  }
  if (geometry.shape === "trendline") {
    const t = trigger === "crosses_below" ? "crosses_below" : "crosses_above";
    return { ...geometry, trigger: t };
  }
  // Rectangle
  const t =
    trigger === "exits"
      ? "exits"
      : trigger === "enters_or_exits"
        ? "enters_or_exits"
        : "enters";
  return { ...geometry, trigger: t };
}

function drawingGeometrySummary(c: DrawingCondition): string {
  if (c.shape === "hline") return `@ ${c.price.toFixed(2)}`;
  if (c.shape === "trendline") {
    return `(${c.points[0].price.toFixed(2)} → ${c.points[1].price.toFixed(2)})`;
  }
  return `[${c.bottom.toFixed(2)}–${c.top.toFixed(2)}]`;
}

function drawingSummaryShort(c: DrawingCondition): string {
  if (c.shape === "hline") {
    return `${c.trigger === "crosses_above" ? "↑" : "↓"} ${c.price.toFixed(2)}`;
  }
  if (c.shape === "trendline") {
    return `${c.trigger === "crosses_above" ? "↑" : "↓"} trendline`;
  }
  const arrow =
    c.trigger === "enters" ? "→" : c.trigger === "exits" ? "←" : "↔";
  return `${arrow} box`;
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

// Re-export `Label` import to silence unused-import lint without
// touching the rest of the file.
void Label;
