/**
 * Input validation + normalisation for alert create / update.
 * Formulas are parsed with the shared DSL so users get errors at save time.
 */

import { preprocess, validateAlertFormula } from "@terminal/shared";
import {
  ALERT_FREQUENCIES,
  ALERT_SOUNDS,
  ALERT_TIMEFRAMES,
  type Alert,
  type AlertInput,
  type AlertPatch,
  type AlertPriceConfig,
  type AlertType,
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
type Normalised = Omit<AlertInput, "target"> & { target: AlertInput["target"] };

function normalise(input: AlertInput): Validation<Normalised> {
  if (input.target !== "symbol" && input.target !== "list") {
    return { ok: false, error: "target must be 'symbol' or 'list'" };
  }

  const alertType: AlertType =
    input.alertType ?? (input.priceConfig !== undefined ? "price" : "script");
  if (alertType !== "price" && alertType !== "script") {
    return { ok: false, error: "alertType must be 'price' or 'script'" };
  }

  if (input.priceConfig !== undefined) {
    const pc = input.priceConfig;
    if (pc.operator !== "crossover" && pc.operator !== "crossunder" && pc.operator !== "cross") {
      return { ok: false, error: "invalid priceConfig operator" };
    }
    if (typeof pc.targetPrice !== "number" || Number.isNaN(pc.targetPrice)) {
      return { ok: false, error: "invalid priceConfig targetPrice" };
    }
  }

  const out: Normalised = { ...input, alertType };

  if (
    alertType === "price" &&
    input.priceConfig !== undefined &&
    (!input.formula || input.formula.trim().length === 0)
  ) {
    out.formula = `${input.priceConfig.operator.toUpperCase()}(C, ${input.priceConfig.targetPrice})`;
  }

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

  const fErr = checkFormula("formula", out.formula);
  if (fErr) return { ok: false, error: fErr };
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
  const alertType: AlertType = v.alertType ?? (v.priceConfig !== undefined ? "price" : "script");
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
  } else {
    defaultName = `${v.target === "symbol" ? cleanTicker : `List ${v.listId}`}: ${v.formula}`.slice(0, MAX_NAME_LEN);
  }
  const alert: Alert = {
    id: ctx.id,
    userId: ctx.userId,
    name: defaultName,
    createdAt: ctx.nowIso,
    updatedAt: ctx.nowIso,
    status: "active",
    alertType,
    ...(v.priceConfig !== undefined ? { priceConfig: v.priceConfig } : {}),
    target: v.target,
    timeframe: v.timeframe ?? "1D",
    formula: v.formula,
    frequency: v.frequency ?? "once_per_minute",
    triggerCount: 0,
    sound: v.sound ?? "glass",
    ...(v.description !== undefined ? { description: v.description } : {}),
    ...(v.expiresAt !== undefined ? { expiresAt: v.expiresAt } : {}),
    ...(v.symbol !== undefined ? { symbol: v.symbol } : {}),
    ...(v.listId !== undefined ? { listId: v.listId } : {}),
    ...(v.guardConditions !== undefined ? { guardConditions: v.guardConditions } : {}),
    ...(v.guardOperator !== undefined ? { guardOperator: v.guardOperator } : {}),
    ...(v.messageTemplate !== undefined ? { messageTemplate: v.messageTemplate } : {}),
  };
  return { ok: true, value: alert };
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

  const merged: AlertInput = {
    name: existing.name,
    alertType: existing.alertType,
    ...(existing.priceConfig !== undefined ? { priceConfig: existing.priceConfig } : {}),
    target: existing.target,
    timeframe: existing.timeframe,
    formula: existing.formula,
    frequency: existing.frequency,
    sound: existing.sound,
    ...(existing.description !== undefined ? { description: existing.description } : {}),
    ...(existing.expiresAt !== undefined ? { expiresAt: existing.expiresAt } : {}),
    ...(existing.symbol !== undefined ? { symbol: existing.symbol } : {}),
    ...(existing.listId !== undefined ? { listId: existing.listId } : {}),
    ...(existing.guardConditions !== undefined ? { guardConditions: existing.guardConditions } : {}),
    ...(existing.guardOperator !== undefined ? { guardOperator: existing.guardOperator } : {}),
    ...(existing.messageTemplate !== undefined ? { messageTemplate: existing.messageTemplate } : {}),
    ...patch,
  };
  const built = buildAlert(merged, { id: existing.id, userId: existing.userId, nowIso });
  if (!built.ok) return built;

  const retargeted =
    built.value.target !== existing.target ||
    built.value.symbol !== existing.symbol ||
    built.value.listId !== existing.listId ||
    built.value.formula !== existing.formula ||
    built.value.timeframe !== existing.timeframe;

  const next: Alert = {
    ...built.value,
    alertType: existing.alertType,
    ...(patch.priceConfig !== undefined
      ? { priceConfig: patch.priceConfig }
      : existing.priceConfig !== undefined
        ? { priceConfig: existing.priceConfig }
        : {}),
    createdAt: existing.createdAt,
    // Editing the rule re-arms a triggered / errored alert.
    status:
      retargeted && (existing.status === "triggered" || existing.errorReason !== undefined)
        ? "active"
        : existing.status,
    triggerCount: existing.triggerCount,
    ...(existing.lastTriggeredAt !== undefined ? { lastTriggeredAt: existing.lastTriggeredAt } : {}),
    ...(existing.lastTriggerValue !== undefined ? { lastTriggerValue: existing.lastTriggerValue } : {}),
    ...(existing.lastSessionDate !== undefined ? { lastSessionDate: existing.lastSessionDate } : {}),
  };
  return { ok: true, value: next };
}
