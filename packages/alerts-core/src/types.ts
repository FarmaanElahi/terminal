/**
 * Alert contracts shared by the chart package, host shell, local runtime, and
 * durable server runtime. Operators are event-only: an alert reports a crossing
 * as it happens, never a persistent greater/less state comparison.
 */

export const ALERT_OPERATORS = ["crossesAbove", "crossesBelow", "crosses"] as const;
export type AlertOperator = (typeof ALERT_OPERATORS)[number];

export const ALERT_TRIGGERS = [
  "once",
  "oncePerBar",
  "oncePerBarClose",
  "oncePerMinute",
] as const;
export type AlertTrigger = (typeof ALERT_TRIGGERS)[number];

export type AlertType = "price" | "plot";
/** Explicit presentation; never inferred from the operands. */
export type AlertDisplay = "priceLine" | "marker";
export type AlertDirection = "above" | "below";
export type AlertStatus = "armed" | "triggered" | "disabled" | "stale" | "expired";

export type AlertStudyInputValue = number | string | boolean | null;
export type AlertStudyInputs = Record<string, AlertStudyInputValue>;

/** The live price of the alert's symbol. */
export interface AlertPriceOperand {
  kind: "price";
}

/** A fixed numeric threshold. */
export interface AlertConstantOperand {
  kind: "constant";
  value: number;
}

/**
 * A native study plot. `inputs` and `inputsHash` are a snapshot of the study
 * configuration the alert was created against. An alert whose study inputs no
 * longer match the hash must become stale instead of evaluating different math.
 */
export interface AlertStudyPlotOperand {
  kind: "studyPlot";
  studyType: string;
  studyName: string;
  /** Optional stable chart study instance id used for stale-input matching. */
  studyId?: string;
  plotId: string;
  inputs: AlertStudyInputs;
  inputsHash: string;
}

export type AlertOperand = AlertPriceOperand | AlertConstantOperand | AlertStudyPlotOperand;

export interface AlertDefinition {
  id: string;
  name: string;
  symbol: string;
  /** Required for plot alerts. Price alerts are symbol-scoped. */
  timeframe?: string;
  alertType: AlertType;
  display: AlertDisplay;
  lhs: AlertOperand;
  rhs: AlertOperand;
  operator: AlertOperator;
  trigger: AlertTrigger;
  enabled: boolean;
  createdAt: number;
  expireAt?: number;
  lastTriggeredAt?: number;
  /** Configuration/runtime problem. Stale study inputs disable evaluation. */
  error?: string;
  stale?: boolean;
}

export interface AlertCreateInput {
  id?: string;
  name: string;
  symbol: string;
  timeframe?: string;
  alertType: AlertType;
  display: AlertDisplay;
  lhs: AlertOperand;
  rhs: AlertOperand;
  operator: AlertOperator;
  trigger: AlertTrigger;
  enabled?: boolean;
  createdAt?: number;
  expireAt?: number;
}

export type AlertDefinitionPatch = Partial<
  Pick<
    AlertDefinition,
    | "name"
    | "symbol"
    | "timeframe"
    | "alertType"
    | "display"
    | "lhs"
    | "rhs"
    | "operator"
    | "trigger"
    | "enabled"
    | "expireAt"
    | "error"
    | "stale"
    | "lastTriggeredAt"
  >
>;

export interface AlertEvent {
  /** Deterministic across tabs and server retries. */
  id: string;
  alertId: string;
  alertName: string;
  symbol: string;
  timeframe?: string;
  alertType: AlertType;
  display: AlertDisplay;
  operator: AlertOperator;
  direction: AlertDirection;
  /** Bar timestamp that produced the crossing. */
  time: number;
  /** Wall-clock evaluation time. */
  triggeredAt: number;
  /** Left-hand resolved value at the crossing. */
  value: number;
  /** Right-hand resolved value at the crossing. */
  rhs: number;
  /** Value to paint for marker alerts (study plot or price). */
  markerPrice: number;
  message: string;
  dedupeKey: string;
}

/** Internal evaluator state. This is not a user-facing comparison mode. */
export interface AlertState {
  alertId: string;
  status: AlertStatus;
  lastEvaluatedAt: number | null;
  lastBarTime: number | null;
  lastLhs: number | null;
  lastRhs: number | null;
  lastTriggeredAt: number | null;
  lastTriggerBarTime: number | null;
  lastMinuteAt: number | null;
  triggerCount: number;
  error?: string;
}

export interface AlertQuery {
  symbol?: string;
  timeframe?: string;
  alertType?: AlertType;
  enabled?: boolean;
}

export interface AlertHistoryQuery {
  alertId?: string;
  symbol?: string;
  timeframe?: string;
  since?: number;
  limit?: number;
}

export interface AlertProviderChange {
  reason: "initial" | "create" | "update" | "delete" | "reload" | "runtime";
  definitions: readonly AlertDefinition[];
  definition?: AlertDefinition;
  id?: string;
}

export type AlertUnsubscribe = () => void;

/** Runtime contract shared by local and durable implementations. */
export interface AlertRuntime {
  start(): void;
  stop(): void;
  evaluateNow(): Promise<AlertEvent[]>;
}

/**
 * Host-level alert client. One provider instance is shared by every chart and
 * widget in the origin. Charts render from this provider; they never evaluate.
 */
export interface AlertProvider {
  readonly id: string;
  readonly kind: "local" | "server" | "remote" | string;
  list(query?: AlertQuery): readonly AlertDefinition[];
  get(id: string): AlertDefinition | null;
  create(input: AlertCreateInput): Promise<AlertDefinition>;
  update(id: string, patch: AlertDefinitionPatch): Promise<AlertDefinition | null>;
  delete(id: string): Promise<boolean>;
  /** Marks a triggered/disabled/stale alert armed again. */
  rearm?(id: string): Promise<AlertDefinition | null>;
  subscribe(listener: (change: AlertProviderChange) => void): AlertUnsubscribe;
  subscribeEvents(listener: (event: AlertEvent) => void): AlertUnsubscribe;
  history(query?: AlertHistoryQuery): readonly AlertEvent[];
  destroy(): void;
}

export function isAlertOperator(value: unknown): value is AlertOperator {
  return typeof value === "string" && (ALERT_OPERATORS as readonly string[]).includes(value);
}

export function isAlertTrigger(value: unknown): value is AlertTrigger {
  return typeof value === "string" && (ALERT_TRIGGERS as readonly string[]).includes(value);
}

export function isStudyPlotOperand(operand: AlertOperand | null | undefined): operand is AlertStudyPlotOperand {
  return operand?.kind === "studyPlot";
}

export function isConstantOperand(operand: AlertOperand | null | undefined): operand is AlertConstantOperand {
  return operand?.kind === "constant";
}

export function isPriceOperand(operand: AlertOperand | null | undefined): operand is AlertPriceOperand {
  return operand?.kind === "price";
}

/** The constant level painted by a price-line alert, if it has one. */
export function alertConstantLevel(definition: AlertDefinition): number | null {
  if (isConstantOperand(definition.lhs)) return definition.lhs.value;
  if (isConstantOperand(definition.rhs)) return definition.rhs.value;
  return null;
}

export function copyAlertDefinition(definition: AlertDefinition): AlertDefinition {
  return {
    ...definition,
    lhs: copyOperand(definition.lhs),
    rhs: copyOperand(definition.rhs),
  };
}

export function copyOperand(operand: AlertOperand): AlertOperand {
  if (operand.kind === "studyPlot") {
    return { ...operand, inputs: { ...operand.inputs } };
  }
  return { ...operand };
}

export function matchesAlertQuery(definition: AlertDefinition, query?: AlertQuery): boolean {
  if (!query) return true;
  if (query.symbol != null && definition.symbol !== query.symbol) return false;
  if (query.timeframe != null && definition.timeframe !== query.timeframe) return false;
  if (query.alertType != null && definition.alertType !== query.alertType) return false;
  if (query.enabled != null && definition.enabled !== query.enabled) return false;
  return true;
}

/**
 * Price alerts are symbol-scoped; plot alerts also require the chart timeframe.
 * Stale definitions stay in the list so the host can explain why they are idle.
 */
export function alertMatchesChart(
  definition: AlertDefinition,
  symbol: string,
  timeframe?: string,
): boolean {
  if (definition.symbol !== symbol) return false;
  if (definition.alertType === "price") return true;
  if (definition.timeframe == null || timeframe == null) return false;
  return definition.timeframe === timeframe;
}

export function validateAlertCreateInput(input: AlertCreateInput): string[] {
  const errors: string[] = [];
  if (!input.symbol.trim()) errors.push("Symbol is required.");
  if (!input.name.trim()) errors.push("Alert name is required.");
  if (!isAlertOperator(input.operator)) errors.push("Unsupported alert operator.");
  if (!isAlertTrigger(input.trigger)) errors.push("Unsupported alert trigger.");
  if (input.alertType !== "price" && input.alertType !== "plot") errors.push("Unsupported alert type.");
  if (input.display !== "priceLine" && input.display !== "marker") errors.push("Unsupported alert display.");
  if (input.expireAt != null && !Number.isFinite(input.expireAt)) errors.push("Expiry must be a timestamp.");
  if (!input.lhs || !input.rhs) errors.push("Both alert operands are required.");
  for (const operand of [input.lhs, input.rhs]) {
    if (!operand) continue;
    if (operand.kind === "constant" && !Number.isFinite(operand.value)) {
      errors.push("Constant operands require a finite value.");
    }
    if (operand.kind === "studyPlot") {
      if (!operand.studyType) errors.push("Study plot operands require a study type.");
      if (!operand.studyName) errors.push("Study plot operands require a study name.");
      if (!operand.plotId) errors.push("Study plot operands require a plot id.");
      if (!operand.inputsHash) errors.push("Study plot operands require an inputs hash.");
    }
    if (operand.kind !== "price" && operand.kind !== "constant" && operand.kind !== "studyPlot") {
      errors.push("Unsupported alert operand.");
    }
  }
  if (input.alertType === "price") {
    if (input.display !== "priceLine") errors.push("Price alerts must use priceLine display.");
    if (!input.lhs || !input.rhs) {
      errors.push("Price alerts require two operands.");
    }
    const hasConstant = isConstantOperand(input.lhs) || isConstantOperand(input.rhs);
    if (!hasConstant) errors.push("Price alerts require a constant threshold.");
  }
  if (input.alertType === "plot") {
    if (input.display !== "marker") errors.push("Plot alerts must use marker display.");
    if (!input.timeframe) errors.push("Plot alerts require a timeframe.");
    const hasStudy = isStudyPlotOperand(input.lhs) || isStudyPlotOperand(input.rhs);
    if (!hasStudy) errors.push("Plot alerts require a study plot operand.");
  }
  return errors;
}
