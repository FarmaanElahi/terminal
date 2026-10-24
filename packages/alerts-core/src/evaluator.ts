import type {
  AlertDefinition,
  AlertDirection,
  AlertEvent,
  AlertOperator,
  AlertState,
  AlertStatus,
} from "./types.js";
import { computeAlertEventId } from "./hash.js";

/** One resolved evaluation point. Values are already resolved by the runtime. */
export interface AlertSample {
  symbol: string;
  timeframe?: string;
  /** Bar timestamp. */
  time: number;
  /** True only when the bar is final for its interval. */
  closed: boolean;
  lhs: number | null;
  rhs: number | null;
  /** Live price used for price displays and event metadata. */
  price: number;
}

export interface EvaluateAlertContext {
  now: number;
}

export interface AlertEvaluation {
  state: AlertState;
  event: AlertEvent | null;
  error?: string;
}

export function createAlertState(alertId: string): AlertState {
  return {
    alertId,
    status: "armed",
    lastEvaluatedAt: null,
    lastBarTime: null,
    lastLhs: null,
    lastRhs: null,
    lastTriggeredAt: null,
    lastTriggerBarTime: null,
    lastMinuteAt: null,
    triggerCount: 0,
  };
}

/**
 * Event-only crossing detection. Both operands may move (for example an EMA
 * crossing a live price), so the comparison is on the signed difference.
 * Touching the level is not above/below; the value must finish beyond it.
 */
export function crossingDirection(
  priorLhs: number | null,
  priorRhs: number | null,
  lhs: number,
  rhs: number,
  operator: AlertOperator,
): AlertDirection | null {
  if (priorLhs == null || priorRhs == null) return null;
  if (!Number.isFinite(priorLhs) || !Number.isFinite(priorRhs)) return null;
  if (!Number.isFinite(lhs) || !Number.isFinite(rhs)) return null;
  const previous = priorLhs - priorRhs;
  const next = lhs - rhs;
  if (previous < 0 && next > 0 && operator !== "crossesBelow") return "above";
  if (previous > 0 && next < 0 && operator !== "crossesAbove") return "below";
  if (previous === 0) {
    if (operator !== "crossesBelow" && next > 0) return "above";
    if (operator !== "crossesAbove" && next < 0) return "below";
    return null;
  }
  return null;
}

function statusForDisabled(alert: AlertDefinition, state: AlertState): AlertState {
  return {
    ...state,
    status: alert.stale ? "stale" : "disabled",
    error: alert.error,
    lastEvaluatedAt: state.lastEvaluatedAt,
  };
}

function withState(state: AlertState, patch: Partial<AlertState>): AlertState {
  return { ...state, ...patch };
}

/**
 * Advance one alert by one sample. This is the pure state machine; it performs
 * no I/O. `now` is wall-clock time and only gates oncePerMinute/expiry.
 */
export function evaluateAlertSample(
  alert: AlertDefinition,
  state: AlertState,
  sample: AlertSample,
  context: EvaluateAlertContext,
): AlertEvaluation {
  if (sample.symbol !== alert.symbol) return { state, event: null };
  if (alert.timeframe != null && sample.timeframe != null && alert.timeframe !== sample.timeframe) {
    return { state, event: null };
  }
  if (!alert.enabled || state.status === "triggered" || state.status === "stale") {
    const next = alert.stale
      ? statusForDisabled(alert, state)
      : alert.enabled
        ? state
        : statusForDisabled(alert, state);
    return { state: next, event: null };
  }
  if (alert.expireAt != null && context.now >= alert.expireAt) {
    return { state: withState(state, { status: "expired" }), event: null };
  }
  if (alert.stale || alert.error) {
    return { state: statusForDisabled(alert, state), event: null };
  }
  if (sample.lhs == null || sample.rhs == null) return { state, event: null };
  if (!Number.isFinite(sample.lhs) || !Number.isFinite(sample.rhs)) return { state, event: null };

  // A close-only trigger never observes or advances on an open bar.
  if (alert.trigger === "oncePerBarClose" && !sample.closed) {
    return { state, event: null };
  }

  if (state.lastLhs == null || state.lastRhs == null || state.lastBarTime == null) {
    return {
      state: withState(state, {
        status: "armed",
        lastEvaluatedAt: context.now,
        lastBarTime: sample.time,
        lastLhs: sample.lhs,
        lastRhs: sample.rhs,
      }),
      event: null,
    };
  }

  const direction = crossingDirection(
    state.lastLhs,
    state.lastRhs,
    sample.lhs,
    sample.rhs,
    alert.operator,
  );

  const nextBase = withState(state, {
    status: "armed" as AlertStatus,
    lastEvaluatedAt: context.now,
    lastBarTime: Math.max(state.lastBarTime, sample.time),
    lastLhs: sample.lhs,
    lastRhs: sample.rhs,
    error: alert.error,
  });

  if (!direction) return { state: nextBase, event: null };

  if (alert.trigger === "oncePerBar" || alert.trigger === "oncePerBarClose") {
    if (state.lastTriggerBarTime === sample.time) return { state: nextBase, event: null };
  }
  if (alert.trigger === "oncePerMinute") {
    if (state.lastMinuteAt != null && context.now - state.lastMinuteAt < 60_000) {
      return { state: nextBase, event: null };
    }
  }

  const sequence = state.triggerCount;
  const event: AlertEvent = {
    id: computeAlertEventId(alert.id, sample.time, direction, sequence),
    alertId: alert.id,
    alertName: alert.name,
    symbol: alert.symbol,
    ...(alert.timeframe != null ? { timeframe: alert.timeframe } : {}),
    alertType: alert.alertType,
    display: alert.display,
    operator: alert.operator,
    direction,
    time: sample.time,
    triggeredAt: context.now,
    value: sample.lhs,
    rhs: sample.rhs,
    markerPrice: alert.alertType === "price" ? sample.price : sample.lhs,
    message: `${alert.name}: ${formatOperandValue(sample.lhs)} crossed ${direction} ${formatOperandValue(sample.rhs)}`,
    dedupeKey: `${alert.id}|${sample.time}|${direction}|${sequence}`,
  };

  const nextState = withState(nextBase, {
    status: alert.trigger === "once" ? "triggered" : "armed",
    lastTriggeredAt: context.now,
    lastTriggerBarTime: sample.time,
    lastMinuteAt: alarmMinute(alert, state, context.now),
    triggerCount: sequence + 1,
  });

  return { state: nextState, event };
}

function alarmMinute(alert: AlertDefinition, state: AlertState, now: number): number | null {
  if (alert.trigger === "oncePerMinute") return now;
  return state.lastMinuteAt;
}

export function formatOperandValue(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return Math.abs(value) >= 1000 ? value.toFixed(2) : value.toPrecision(6).replace(/\.?0+$/, "");
}

/** Re-arm evaluator state after configuration edits. */
export function rearmAlertState(state: AlertState): AlertState {
  return {
    ...createAlertState(state.alertId),
    lastEvaluatedAt: state.lastEvaluatedAt,
    triggerCount: state.triggerCount,
  };
}

export interface StudyBinding {
  symbol: string;
  timeframe?: string;
  instanceId?: string;
  studyType: string;
  studyName: string;
  inputsHash: string;
}

export interface StudyBindingResult {
  stale: boolean;
  error?: string;
}

/**
 * Compare an alert's captured study inputs against live host bindings. A
 * matching binding with a different hash marks the alert stale. If no live
 * instance is bound (for example the chart is closed), the alert keeps its
 * captured inputs and remains evaluable by the background runtime.
 */
export function reconcileStudyBinding(
  alert: AlertDefinition,
  bindings: readonly StudyBinding[],
): StudyBindingResult | null {
  const operands = [alert.lhs, alert.rhs].filter(
    (operand): operand is Extract<AlertDefinition["lhs"], { kind: "studyPlot" }> =>
      operand.kind === "studyPlot",
  );
  if (!operands.length) return null;

  for (const operand of operands) {
    const matches = bindings.filter(
      (binding) =>
        binding.symbol === alert.symbol &&
        (alert.alertType === "price" || binding.timeframe == null || binding.timeframe === alert.timeframe) &&
        binding.studyType === operand.studyType &&
        (operand.studyId != null && binding.instanceId != null
          ? binding.instanceId === operand.studyId
          : binding.studyName === operand.studyName),
    );
    if (!matches.length) continue;
    const mismatched = matches.find((binding) => binding.inputsHash !== operand.inputsHash);
    if (mismatched) {
      return {
        stale: true,
        error: `${operand.studyName} inputs changed. Re-arm the alert after reviewing the indicator settings.`,
      };
    }
  }

  if (alert.stale) return { stale: false, error: undefined };
  return null;
}
