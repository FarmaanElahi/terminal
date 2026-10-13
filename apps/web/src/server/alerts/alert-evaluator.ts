/**
 * AlertEvaluator — real-time evaluation passes over a user's active alerts.
 *
 * Supports both full passes (for list alerts / on-demand sweeps) and focused single-symbol
 * evaluations driven by live tick streaming from ScannerDO.
 * Holds no I/O of its own beyond the injected ports, so it is unit-testable.
 */

import { isRisingEdge } from "@terminal/shared";
import type { FormulaEvalItem, FormulaEvalResult } from "../gateway/types.js";
import { isCooldownExpired, istSessionDate } from "./alert-cooldown.js";
import { renderMessage } from "./alert-message.js";
import type { AlertRegistry } from "./alert-registry.js";
import { expireAlerts, handleSessionDateRoll } from "./alert-session-routine.js";
import type { Alert, AlertFiredEvent, AlertLog, AlertStore } from "./types.js";

export interface FormulaGateway {
  evaluateFormulas(items: FormulaEvalItem[]): Promise<FormulaEvalResult[]>;
}

export interface EvaluatorDeps {
  registry: AlertRegistry;
  store: AlertStore;
  gateway: FormulaGateway;
  resolveList: (listId: string) => Promise<string[]>;
  now?: () => number;
  newId?: (prefix: string) => string;
}

const MAX_LIST_SYMBOLS = 200;

export interface EvaluationOutcome {
  fired: AlertFiredEvent[];
  /** Alerts whose persisted state changed (status / counters). */
  changed: Alert[];
}

export function combinedFormula(alert: Pick<Alert, "formula" | "guardConditions" | "guardOperator">): string {
  const guards = (alert.guardConditions ?? []).map((g) => g.trim()).filter(Boolean);
  if (guards.length === 0) return alert.formula;
  const op = alert.guardOperator === "any" ? " OR " : " AND ";
  const guardsCombined = guards.length === 1 ? guards[0] : guards.map((g) => `(${g})`).join(op);
  return `(${alert.formula}) AND (${guardsCombined})`;
}

export function isTruthy(v: number | boolean | null): boolean {
  if (v === null) return false;
  if (typeof v === "boolean") return v;
  return !Number.isNaN(v) && v !== 0;
}

export class AlertEvaluator {
  private readonly now: () => number;
  private readonly newId: (prefix: string) => string;

  constructor(private readonly deps: EvaluatorDeps) {
    this.now = deps.now ?? Date.now;
    this.newId =
      deps.newId ??
      ((p) => `${p}_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`);
  }

  /**
   * Focused evaluation for a specific symbol triggered by an incoming market tick.
   * Runs in sub-second SLA with zero wasted cycles on other symbols.
   */
  async evaluateSymbol(symbol: string, tickLtp?: number): Promise<EvaluationOutcome> {
    const { registry, store } = this.deps;
    const candidates = registry.getCandidatesForSymbol(symbol);
    if (candidates.length === 0) {
      return { fired: [], changed: [] };
    }

    const nowMs = this.now();
    const nowIso = new Date(nowMs).toISOString();
    const session = istSessionDate(nowMs);
    const changed: Alert[] = [];

    handleSessionDateRoll(registry, session);
    changed.push(...expireAlerts(registry, store, nowMs, nowIso));

    const items: FormulaEvalItem[] = [];
    const keyed = new Map<string, { alert: Alert; symbol: string }>();

    for (const alert of candidates) {
      if (alert.status !== "active") continue;
      const id = `${alert.id}|${symbol}`;
      keyed.set(id, { alert, symbol });
      items.push({
        id,
        symbol,
        formula: combinedFormula(alert),
        timeframe: alert.timeframe,
      });
    }

    if (items.length === 0) return { fired: [], changed };

    const results = await this.deps.gateway.evaluateFormulas(items);
    return this.processResults(results, keyed, nowMs, nowIso, session, changed, tickLtp);
  }

  /**
   * Full evaluation pass across all active alerts (for list alerts or on-demand sweeps).
   */
  async evaluate(): Promise<EvaluationOutcome> {
    const { registry, store } = this.deps;
    const nowMs = this.now();
    const nowIso = new Date(nowMs).toISOString();
    const session = istSessionDate(nowMs);
    const changed: Alert[] = [];

    handleSessionDateRoll(registry, session);
    changed.push(...expireAlerts(registry, store, nowMs, nowIso));

    const active = registry.active();
    if (active.length === 0) return { fired: [], changed };

    // 1. Expand targets into (alert, symbol) work items.
    const items: FormulaEvalItem[] = [];
    const keyed = new Map<string, { alert: Alert; symbol: string }>();
    for (const alert of active) {
      const symbols =
        alert.target === "symbol" && alert.symbol
          ? [alert.symbol]
          : alert.listId
            ? (await this.deps.resolveList(alert.listId)).slice(0, MAX_LIST_SYMBOLS)
            : [];
      for (const symbol of symbols) {
        const id = `${alert.id}|${symbol}`;
        keyed.set(id, { alert, symbol });
        items.push({
          id,
          symbol,
          formula: combinedFormula(alert),
          timeframe: alert.timeframe,
        });
      }
    }
    if (items.length === 0) return { fired: [], changed };

    // 2. Batch evaluate through the gateway.
    const results = await this.deps.gateway.evaluateFormulas(items);

    return this.processResults(results, keyed, nowMs, nowIso, session, changed);
  }

  private async processResults(
    results: FormulaEvalResult[],
    keyed: Map<string, { alert: Alert; symbol: string }>,
    nowMs: number,
    nowIso: string,
    session: string,
    changed: Alert[],
    overrideLtp?: number
  ): Promise<EvaluationOutcome> {
    const { registry, store } = this.deps;
    const fired: AlertFiredEvent[] = [];

    for (const r of results) {
      const entry = keyed.get(r.id);
      if (!entry) continue;

      const alert = registry.get(entry.alert.id);
      if (!alert || alert.status !== "active") continue;

      // If symbol is inactive or has evaluation error, skip without artificial delist counters
      if (r.error !== undefined) {
        continue;
      }

      const truthy = isTruthy(r.result);
      const prev = registry.getTruth(r.id);
      registry.setTruth(r.id, truthy);
      if (!isRisingEdge(prev, truthy)) continue;

      const fireState = registry.getFire(r.id);
      const cooldownState =
        alert.target === "symbol"
          ? alert
          : {
              frequency: alert.frequency,
              triggerCount: alert.triggerCount,
              lastTriggeredAt: fireState?.iso,
              lastSessionDate: fireState?.sessionDate,
            };
      if (!isCooldownExpired(cooldownState, nowMs, session)) continue;

      // Fire
      const price = overrideLtp !== undefined && overrideLtp > 0 ? overrideLtp : (r.ltp ?? 0);
      const value = typeof r.result === "number" ? r.result : null;
      const message = renderMessage(alert.messageTemplate, {
        symbol: entry.symbol,
        name: alert.name,
        close: price,
        value,
        timeIso: nowIso,
      });

      const log: AlertLog = {
        id: this.newId("log"),
        alertId: alert.id,
        name: alert.name,
        symbol: entry.symbol,
        price,
        message,
        sound: alert.sound,
        timeframe: alert.timeframe,
        timestamp: nowIso,
      };
      await store.appendLog(log, alert.userId);

      const next: Alert = {
        ...alert,
        triggerCount: alert.triggerCount + 1,
        lastTriggeredAt: nowIso,
        lastTriggerValue: value ?? price,
        lastSessionDate: session,
        updatedAt: nowIso,
        status: alert.frequency === "once" ? "triggered" : alert.status,
      };
      delete (next as { errorReason?: string }).errorReason;
      registry.addOrUpdate(next);
      registry.setFire(r.id, { atMs: nowMs, iso: nowIso, sessionDate: session });
      await store.saveAlert(next);
      changed.push(next);

      fired.push({
        type: "alert_fired",
        alertId: alert.id,
        logId: log.id,
        name: alert.name,
        symbol: entry.symbol,
        price,
        message,
        sound: alert.sound,
        timeframe: alert.timeframe,
        timestamp: nowIso,
      });
    }

    return { fired, changed };
  }
}
