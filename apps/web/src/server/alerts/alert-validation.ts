/**
 * Input validation + normalisation for alert create / update.
 * Formulas are parsed with the shared DSL so users get errors at save time.
 */

import {
  preprocess,
  validateAlertFormula,
  validatePlotFormula,
  validateScriptAlertFormula,
} from "@terminal/shared";
import {
  ALERT_FREQUENCIES,
  ALERT_SOUNDS,
  ALERT_TIMEFRAMES,
  type Alert,
  type AlertInput,
  type AlertPatch,
  type AlertPlotConfig,
  type AlertPriceConfig,
  type AlertTarget,
  type AlertType,
  type PlotAlert,
  type PlotAlertFrequency,
  type PriceAlert,
  type PriceAlertFrequency,
  type ScriptAlert,
} from "./types.js";

export const MAX_ALERTS_PER_USER = 100;
const MAX_FORMULA_LEN = 500;
const MAX_GUARDS = 5;
const MAX_TEMPLATE_LEN = 200;
const MAX_NAME_LEN = 80;

export type Validation<T> = { ok: true; value: T } | { ok: false; error: string };

/** Throws on invalid DSL; returns nothing. */
export function assertFormulaParses(formula: string): void {
  const { body, params } = preprocess(formula.trim());
  validateAlertFormula(body, { params });
}

export function assertPlotFormulaParses(formula: string): void {
  const { body, params } = preprocess(formula.trim());
  validatePlotFormula(body, { params });
}

export function assertScriptAlertFormulaParses(formula: string): void {
  const { body, params } = preprocess(formula.trim());
  validateScriptAlertFormula(body, { params });
}

function checkFormula(label: string, f: unknown): string | null {
  if (typeof f !== "string" || f.trim().length === 0) return `${label} is required`;
  if (f.length > MAX_FORMULA_LEN) return `${label} is too long (max ${MAX_FORMULA_LEN})`;
  try {
    assertFormulaParses(f);
  } catch (err) {
    return `${label}: ${err instanceof Error ? err.message : String(err)}`;
  }
  return null;
}

/** Fields shared between input and patch after normalisation. */
type Normalised = Omit<AlertInput, "target" | "formula"> & {
  target: AlertTarget;
  alertType: AlertType;
  formula: string;
};

function normalise(input: AlertInput): Validation<Normalised> {
  if (input.target !== "symbol" && input.target !== "list") {
    return { ok: false, error: "target must be 'symbol' or 'list'" };
  }

  // alertType must be set explicitly by the caller. Defaulting to 'script' ensures
  // a script alert with a formula containing CROSSOVER() is never silently
  // reclassified as 'price' based on config presence.
  const alertType: AlertType = input.alertType ?? "script";
  if (alertType !== "price" && alertType !== "plot" && alertType !== "script") {
    return { ok: false, error: "alertType must be 'price', 'plot', or 'script'" };
  }

  if (alertType === "price") {
    if (input.target !== "symbol") {
      return { ok: false, error: "price alerts only support symbol target" };
    }
    if (!input.priceConfig) {
      return { ok: false, error: "priceConfig is required for price alerts" };
    }
    const pc = input.priceConfig;
    if (pc.operator !== "crossover" && pc.operator !== "crossunder" && pc.operator !== "cross") {
      return { ok: false, error: "invalid priceConfig operator" };
    }
    if (typeof pc.targetPrice !== "number" || Number.isNaN(pc.targetPrice) || !Number.isFinite(pc.targetPrice)) {
      return { ok: false, error: "invalid priceConfig targetPrice" };
    }
    if (input.frequency !== undefined && input.frequency !== "once" && input.frequency !== "every_time") {
      return { ok: false, error: "price alert frequency must be 'once' or 'every_time'" };
    }
  }

  if (alertType === "plot") {
    if (!input.plotConfig) {
      return { ok: false, error: "plotConfig is required for plot alerts" };
    }
    const plc = input.plotConfig;
    if (typeof plc.formula !== "string" || plc.formula.trim().length === 0) {
      return { ok: false, error: "plotConfig formula is required" };
    }
    if (plc.operator !== "crossover" && plc.operator !== "crossunder" && plc.operator !== "cross") {
      return { ok: false, error: "invalid plotConfig operator" };
    }
    if (typeof plc.targetValue !== "number" || Number.isNaN(plc.targetValue) || !Number.isFinite(plc.targetValue)) {
      return { ok: false, error: "invalid plotConfig targetValue" };
    }
    try {
      assertPlotFormulaParses(plc.formula);
    } catch (err) {
      return { ok: false, error: `plotConfig formula: ${err instanceof Error ? err.message : String(err)}` };
    }
    if (
      input.frequency !== undefined &&
      input.frequency !== "once" &&
      input.frequency !== "once_per_bar" &&
      input.frequency !== "once_per_bar_close" &&
      input.frequency !== "once_per_minute"
    ) {
      return {
        ok: false,
        error: "plot alert frequency must be 'once', 'once_per_bar', 'once_per_bar_close', or 'once_per_minute'",
      };
    }
  }

  if (alertType === "script") {
    if (typeof input.formula !== "string" || input.formula.trim().length === 0) {
      return { ok: false, error: "formula is required for script alerts" };
    }
    try {
      assertScriptAlertFormulaParses(input.formula);
    } catch (err) {
      return { ok: false, error: `script formula: ${err instanceof Error ? err.message : String(err)}` };
    }
    if (input.frequency !== undefined && input.frequency !== "every_time") {
      return { ok: false, error: "script alert frequency must be 'every_time'" };
    }
  }

  let formula = input.formula?.trim() ?? "";
  if (
    alertType === "price" &&
    input.priceConfig !== undefined &&
    formula.length === 0
  ) {
    formula = `${input.priceConfig.operator.toUpperCase()}(C, ${input.priceConfig.targetPrice})`;
  } else if (
    alertType === "plot" &&
    input.plotConfig !== undefined &&
    formula.length === 0
  ) {
    formula = input.plotConfig.formula.trim();
  }

  const out: Normalised = {
    ...input,
    target: input.target,
    alertType,
    formula,
  };

  if (input.target === "symbol") {
    const sym = (input.symbol ?? "").trim().toUpperCase();
    if (!/^[A-Z0-9_.-]+:[A-Z0-9_.&-]+$/.test(sym)) {
      return { ok: false, error: "symbol must look like EXCHANGE:TICKER" };
    }
    out.symbol = sym;
    delete out.listId;
  } else {
    if (!input.listId || input.listId.trim().length === 0) {
      return { ok: false, error: "listId is required for list alerts" };
    }
    out.listId = input.listId.trim();
    delete out.symbol;
  }

  if (alertType !== "script" && alertType !== "plot") {
    const fErr = checkFormula("formula", out.formula);
    if (fErr) return { ok: false, error: fErr };
  }
  if (!out.formula || out.formula.trim().length === 0) {
    return { ok: false, error: "formula is required" };
  }
  out.formula = out.formula.trim();

  const guards = (input.guardConditions ?? []).map((g) => g.trim()).filter(Boolean);
  if (guards.length > MAX_GUARDS) {
    return { ok: false, error: `at most ${MAX_GUARDS} guard conditions` };
  }
  for (const [i, g] of guards.entries()) {
    const gErr = checkFormula(`guard ${i + 1}`, g);
    if (gErr) return { ok: false, error: gErr };
  }
  if (input.guardOperator !== undefined && input.guardOperator !== "all" && input.guardOperator !== "any") {
    return { ok: false, error: "invalid guardOperator" };
  }
  if (guards.length > 0) {
    out.guardConditions = guards;
    out.guardOperator = input.guardOperator ?? "all";
  } else {
    delete out.guardConditions;
    delete out.guardOperator;
  }

  if (input.timeframe !== undefined && !ALERT_TIMEFRAMES.includes(input.timeframe)) {
    return { ok: false, error: "invalid timeframe" };
  }
  if (input.frequency !== undefined && !ALERT_FREQUENCIES.includes(input.frequency)) {
    return { ok: false, error: "invalid frequency" };
  }
  if (input.sound !== undefined && !ALERT_SOUNDS.includes(input.sound)) {
    return { ok: false, error: "invalid sound" };
  }
  if (input.expiresAt !== undefined && Number.isNaN(Date.parse(input.expiresAt))) {
    return { ok: false, error: "invalid expiresAt" };
  }
  if (input.messageTemplate !== undefined && input.messageTemplate.length > MAX_TEMPLATE_LEN) {
    return { ok: false, error: `messageTemplate too long (max ${MAX_TEMPLATE_LEN})` };
  }
  if (input.name !== undefined && input.name.length > MAX_NAME_LEN) {
    return { ok: false, error: `name too long (max ${MAX_NAME_LEN})` };
  }
  return { ok: true, value: out };
}

export function buildAlert(
  input: AlertInput,
  ctx: { id: string; userId: string; nowIso: string },
): Validation<Alert> {
  const n = normalise(input);
  if (!n.ok) return n;
  const v = n.value;
  const alertType: AlertType = v.alertType;
  const cleanTicker = v.symbol?.includes(":") ? v.symbol.split(":")[1] ?? v.symbol : v.symbol ?? "Symbol";
  let defaultName: string;
  if (v.name?.trim()) {
    defaultName = v.name.trim();
  } else if (alertType === "price" && v.priceConfig !== undefined) {
    const opLabel =
      v.priceConfig.operator === "crossunder"
        ? "Crossing Below"
        : v.priceConfig.operator === "cross"
          ? "Crossing"
          : "Crossing Above";
    defaultName = `${cleanTicker} ${opLabel} ${v.priceConfig.targetPrice.toFixed(2)}`;
  } else if (alertType === "plot" && v.plotConfig !== undefined) {
    const opLabel =
      v.plotConfig.operator === "crossunder"
        ? "Crossing Below"
        : v.plotConfig.operator === "cross"
          ? "Crossing"
          : "Crossing Above";
    const prefix = v.target === "symbol" ? cleanTicker : `List ${v.listId}`;
    defaultName = `${prefix} ${v.plotConfig.formula} ${opLabel} ${v.plotConfig.targetValue.toFixed(2)}`;
  } else {
    defaultName = `${v.target === "symbol" ? cleanTicker : `List ${v.listId}`}: ${v.formula}`.slice(0, MAX_NAME_LEN);
  }

  const base = {
    id: ctx.id,
    userId: ctx.userId,
    name: defaultName,
    createdAt: ctx.nowIso,
    updatedAt: ctx.nowIso,
    status: "active" as const,
    triggerCount: 0,
    sound: v.sound ?? "glass",
    ...(v.description !== undefined ? { description: v.description } : {}),
    ...(v.expiresAt !== undefined ? { expiresAt: v.expiresAt } : {}),
    ...(v.notifyInApp !== undefined ? { notifyInApp: v.notifyInApp } : {}),
    ...(v.notifyPush !== undefined ? { notifyPush: v.notifyPush } : {}),
    ...(v.messageTemplate !== undefined ? { messageTemplate: v.messageTemplate } : {}),
    ...(v.guardConditions !== undefined ? { guardConditions: v.guardConditions } : {}),
    ...(v.guardOperator !== undefined ? { guardOperator: v.guardOperator } : {}),
  };

  if (alertType === "price") {
    const alert: PriceAlert = {
      ...base,
      alertType: "price",
      target: "symbol",
      symbol: v.symbol ?? "",
      priceConfig: v.priceConfig ?? { operator: "crossover", targetPrice: 0 },
      timeframe: v.timeframe ?? "1m",
      formula: v.formula,
      frequency: v.frequency === "once" ? "once" : "every_time",
    };
    return { ok: true, value: alert };
  } else if (alertType === "plot") {
    const alert: PlotAlert = {
      ...base,
      alertType: "plot",
      target: v.target,
      ...(v.symbol !== undefined ? { symbol: v.symbol } : {}),
      ...(v.listId !== undefined ? { listId: v.listId } : {}),
      timeframe: v.timeframe ?? "1D",
      formula: v.formula,
      plotConfig: v.plotConfig ?? { formula: v.formula, operator: "crossover", targetValue: 0 },
      frequency: (v.frequency as PlotAlertFrequency) ?? "once_per_bar",
    };
    return { ok: true, value: alert };
  } else {
    const alert: ScriptAlert = {
      ...base,
      alertType: "script",
      target: v.target,
      ...(v.symbol !== undefined ? { symbol: v.symbol } : {}),
      ...(v.listId !== undefined ? { listId: v.listId } : {}),
      timeframe: v.timeframe ?? "1D",
      formula: v.formula,
      frequency: "every_time",
    };
    return { ok: true, value: alert };
  }
}

/** Applies a patch on top of an existing alert and re-validates the result. */
export function applyPatch(
  existing: Alert,
  patch: AlertPatch,
  nowIso: string,
): Validation<Alert> {
  if (patch.alertType !== undefined && patch.alertType !== existing.alertType) {
    return { ok: false, error: "alertType is immutable" };
  }

  const alertType = existing.alertType;
  let normalizedFrequency = patch.frequency ?? existing.frequency;
  if (alertType === "price") {
    normalizedFrequency = normalizedFrequency === "once" ? "once" : "every_time";
  } else if (alertType === "script") {
    normalizedFrequency = "every_time";
  } else if (alertType === "plot") {
    normalizedFrequency =
      normalizedFrequency === "once" ||
      normalizedFrequency === "once_per_bar" ||
      normalizedFrequency === "once_per_bar_close" ||
      normalizedFrequency === "once_per_minute"
        ? normalizedFrequency
        : "once_per_bar";
  }

  const merged: AlertInput = {
    name: existing.name,
    alertType: existing.alertType,
    ...(existing.priceConfig !== undefined ? { priceConfig: existing.priceConfig } : {}),
    ...(existing.plotConfig !== undefined ? { plotConfig: existing.plotConfig } : {}),
    target: existing.target,
    timeframe: existing.timeframe,
    formula: existing.formula,
    sound: existing.sound,
    ...(existing.description !== undefined ? { description: existing.description } : {}),
    ...(existing.expiresAt !== undefined ? { expiresAt: existing.expiresAt } : {}),
    ...(existing.symbol !== undefined ? { symbol: existing.symbol } : {}),
    ...(existing.listId !== undefined ? { listId: existing.listId } : {}),
    ...(existing.guardConditions !== undefined ? { guardConditions: existing.guardConditions } : {}),
    ...(existing.guardOperator !== undefined ? { guardOperator: existing.guardOperator } : {}),
    ...(existing.messageTemplate !== undefined ? { messageTemplate: existing.messageTemplate } : {}),
    ...patch,
    frequency: normalizedFrequency,
  };
  const built = buildAlert(merged, { id: existing.id, userId: existing.userId, nowIso });
  if (!built.ok) return built;

  const retargeted =
    built.value.target !== existing.target ||
    built.value.symbol !== existing.symbol ||
    built.value.listId !== existing.listId ||
    built.value.formula !== existing.formula ||
    built.value.timeframe !== existing.timeframe;

  const nextStatus =
    retargeted && (existing.status === "triggered" || existing.errorReason !== undefined)
      ? "active"
      : (patch.status ?? existing.status);

  if (built.value.alertType === "price") {
    const next: PriceAlert = {
      ...built.value,
      createdAt: existing.createdAt,
      status: nextStatus,
      triggerCount: existing.triggerCount,
      ...(existing.lastTriggeredAt !== undefined ? { lastTriggeredAt: existing.lastTriggeredAt } : {}),
      ...(existing.lastTriggerValue !== undefined ? { lastTriggerValue: existing.lastTriggerValue } : {}),
      ...(existing.lastSessionDate !== undefined ? { lastSessionDate: existing.lastSessionDate } : {}),
    };
    return { ok: true, value: next };
  }

  if (built.value.alertType === "plot") {
    const next: PlotAlert = {
      ...built.value,
      createdAt: existing.createdAt,
      status: nextStatus,
      triggerCount: existing.triggerCount,
      ...(existing.lastTriggeredAt !== undefined ? { lastTriggeredAt: existing.lastTriggeredAt } : {}),
      ...(existing.lastTriggerValue !== undefined ? { lastTriggerValue: existing.lastTriggerValue } : {}),
      ...(existing.lastSessionDate !== undefined ? { lastSessionDate: existing.lastSessionDate } : {}),
    };
    return { ok: true, value: next };
  }

  const next: ScriptAlert = {
    ...built.value,
    createdAt: existing.createdAt,
    status: nextStatus,
    triggerCount: existing.triggerCount,
    ...(existing.lastTriggeredAt !== undefined ? { lastTriggeredAt: existing.lastTriggeredAt } : {}),
    ...(existing.lastTriggerValue !== undefined ? { lastTriggerValue: existing.lastTriggerValue } : {}),
    ...(existing.lastSessionDate !== undefined ? { lastSessionDate: existing.lastSessionDate } : {}),
  };
  return { ok: true, value: next };
}

