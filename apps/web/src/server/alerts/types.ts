/**
 * Domain + wire types for the user-scoped alert subsystem.
 * Server-authoritative; the web client mirrors these in lib/alert-types.ts.
 */

export type AlertStatus = "active" | "paused" | "triggered" | "expired";
export type AlertType = "price" | "plot" | "script";

export type PriceAlertFrequency = "once" | "every_time";
export type PlotAlertFrequency =
  | "once"
  | "once_per_bar"
  | "once_per_bar_close"
  | "once_per_minute";
export type ScriptAlertFrequency = "every_time";

export type AlertFrequency =
  | PriceAlertFrequency
  | PlotAlertFrequency
  | ScriptAlertFrequency
  | "once_per_hour"
  | "once_per_day"
  | "end_of_day";

export type AlertSound = "none" | "glass" | "bell" | "chord" | "pulse";
export type AlertTimeframe =
  | "1m"
  | "5m"
  | "15m"
  | "30m"
  | "1h"
  | "4h"
  | "1D"
  | "1W"
  | "1M";
export type AlertTarget = "symbol" | "list";

export interface AlertPriceConfig {
  operator: "crossover" | "crossunder" | "cross";
  targetPrice: number;
}

export interface AlertPlotConfig {
  formula: string; // strictly numeric indicator expression
  operator: "crossover" | "crossunder" | "cross";
  targetValue: number;
}

export interface AlertTriggerState {
  alertId: string;
  conditionId: string;
  startedAtMs: number;
  lastFiredMs: number;
  lastBarTime?: number;
  lastBarIndex?: number;
  lastSessionDate: string;
  fireCount: number;
  isTriggered: boolean;
  updatedAtMs: number;
}

export const ALERT_SOUNDS: readonly AlertSound[] = ["none", "glass", "bell", "chord", "pulse"];
export const ALERT_FREQUENCIES: readonly AlertFrequency[] = [
  "once",
  "every_time",
  "once_per_minute",
  "once_per_hour",
  "once_per_bar",
  "once_per_bar_close",
  "once_per_day",
  "end_of_day",
];
export const ALERT_TIMEFRAMES: readonly AlertTimeframe[] = [
  "1m",
  "5m",
  "15m",
  "30m",
  "1h",
  "4h",
  "1D",
  "1W",
  "1M",
];

export interface BaseAlert {
  readonly id: string;
  readonly userId: string;
  name: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
  status: AlertStatus;
  expiresAt?: string;
  lastTriggeredAt?: string;
  triggerCount: number;
  lastTriggerValue?: number | null;
  lastSessionDate?: string;
  errorReason?: string;
  sound: AlertSound;
  notifyInApp?: boolean;
  notifyPush?: boolean;
  messageTemplate?: string;
}

export interface PriceAlert extends BaseAlert {
  alertType: "price";
  target: "symbol";
  symbol: string;
  priceConfig: AlertPriceConfig;
  plotConfig?: undefined;
  frequency: PriceAlertFrequency;
  timeframe: AlertTimeframe;
  formula: string;
  guardConditions?: string[];
  guardOperator?: "all" | "any";
  listId?: undefined;
}

export interface PlotAlert extends BaseAlert {
  alertType: "plot";
  target: AlertTarget;
  symbol?: string;
  listId?: string;
  timeframe: AlertTimeframe;
  plotConfig: AlertPlotConfig;
  priceConfig?: undefined;
  frequency: PlotAlertFrequency;
  formula: string;
  guardConditions?: string[];
  guardOperator?: "all" | "any";
}

export interface ScriptAlert extends BaseAlert {
  alertType: "script";
  target: AlertTarget;
  symbol?: string;
  listId?: string;
  timeframe: AlertTimeframe;
  formula: string;
  frequency: ScriptAlertFrequency | AlertFrequency;
  priceConfig?: AlertPriceConfig;
  plotConfig?: AlertPlotConfig;
  guardConditions?: string[];
  guardOperator?: "all" | "any";
}

export type Alert = PriceAlert | PlotAlert | ScriptAlert;

/** Client-supplied fields when creating an alert. */
export interface AlertInput {
  name?: string;
  description?: string;
  expiresAt?: string;
  alertType?: AlertType;
  priceConfig?: AlertPriceConfig;
  plotConfig?: AlertPlotConfig;
  target?: AlertTarget;
  symbol?: string;
  listId?: string;
  timeframe?: AlertTimeframe;
  formula?: string;
  guardConditions?: string[];
  guardOperator?: "all" | "any";
  frequency?: AlertFrequency;
  sound?: AlertSound;
  notifyInApp?: boolean;
  notifyPush?: boolean;
  messageTemplate?: string;
}

export type AlertPatch = Partial<AlertInput> & { status?: AlertStatus };

export interface AlertLog {
  readonly id: string;
  readonly alertId: string;
  readonly alertType?: AlertType;
  readonly name: string;
  readonly symbol: string;
  readonly price: number;
  readonly message: string;
  readonly sound: AlertSound;
  readonly timeframe: string;
  readonly timestamp: string;
}

// ─── Wire protocol (/api/alerts/ws) ──────────────────────────────────────────

export interface AlertFiredEvent {
  type: "alert_fired";
  alertType?: AlertType;
  alertId: string;
  logId: string;
  name: string;
  symbol: string;
  price: number;
  message: string;
  sound: AlertSound;
  timeframe: string;
  timestamp: string;
  /** True for manual "Test Fire". */
  test?: boolean;
}

export type AlertClientMessage =
  | { type: "ping" }
  | { type: "get_state"; rid?: string }
  | { type: "create_alert"; rid?: string; alert: AlertInput }
  | { type: "update_alert"; rid?: string; id: string; patch: AlertPatch }
  | { type: "delete_alert"; rid?: string; id: string }
  | { type: "toggle_alert"; rid?: string; id: string; status: "active" | "paused" }
  | { type: "test_fire"; rid?: string; id: string }
  | { type: "get_logs"; rid?: string }
  | { type: "clear_logs"; rid?: string }
  | {
      type: "preview_formula";
      rid?: string;
      symbol: string;
      formula: string;
      timeframe?: AlertTimeframe;
    };

export type AlertServerMessage =
  | { type: "pong"; ts: number }
  | { type: "init"; alerts: Alert[]; logs: AlertLog[] }
  | { type: "alerts_updated"; alerts: Alert[] }
  | { type: "logs_updated"; logs: AlertLog[] }
  | AlertFiredEvent
  | { type: "ack"; rid?: string; ok: boolean; error?: string; data?: unknown };

/** Persistence port so the evaluator / DO are testable with database or in-memory mocks. */
export interface AlertStore {
  loadAlerts(userId?: string): Promise<Alert[]> | Alert[];
  saveAlert(alert: Alert): Promise<void> | void;
  deleteAlert(id: string, userId?: string): Promise<void> | void;
  appendLog(log: AlertLog, userId?: string): Promise<void> | void;
  getRecentLogs(userId?: string, limit?: number): Promise<AlertLog[]> | AlertLog[];
  clearLogs(userId?: string): Promise<void> | void;
}
