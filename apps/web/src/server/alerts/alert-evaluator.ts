/**
 * AlertEvaluator — real-time evaluation passes over a user's active alerts.
 *
 * Decoupled from ScannerDO and ScreenerGateway. Evaluates multi-line formulas
 * and extracted alertconditions directly against typed Float64Array OhlcvViews in <1ms.
 * State persistence and cooldown tracking are managed by AlertTriggerStore.
 * Zero non-null assertions (!).
 */

import {
  evaluateScript,
  isRisingEdge,
  parse,
  preprocess,
  type AlertEvent,
  type EvalResult,
  type Node,
} from "@terminal/shared";
import { istSessionDate } from "./alert-cooldown.js";
import { renderMessage } from "./alert-message.js";
import type { AlertRegistry } from "./alert-registry.js";
import { expireAlerts, handleSessionDateRoll } from "./alert-session-routine.js";
import type { AlertTriggerStore } from "./alert-trigger-store.js";
import type { ChartCandleProvider } from "./chart-candle-provider.js";
import type {
  Alert,
  AlertFiredEvent,
  AlertFrequency,
  AlertLog,
  AlertStore,
  AlertTriggerState,
} from "./types.js";

export interface EvaluatorDeps {
  readonly registry: AlertRegistry;
  readonly store: AlertStore;
  readonly candleProvider: ChartCandleProvider;
  readonly triggerStore: AlertTriggerStore;
  readonly resolveList: (listId: string) => Promise<string[]>;
  readonly now?: () => number;
  readonly newId?: (prefix: string) => string;
}

const MAX_LIST_SYMBOLS = 200;

export interface EvaluationOutcome {
  readonly fired: AlertFiredEvent[];
  /** Alerts whose persisted state changed (status / counters). */
  readonly changed: Alert[];
}

function findFirstTopLevelComma(str: string): number {
  let depth = 0;
  let inString: string | null = null;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (inString !== null) {
      if (ch === inString && str[i - 1] !== "\\") {
        inString = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = ch;
      continue;
    }
    if (ch === "(" || ch === "[" || ch === "{") {
      depth++;
    } else if (ch === ")" || ch === "]" || ch === "}") {
      depth--;
    } else if (ch === "," && depth === 0) {
      return i;
    }
  }
  return -1;
}

function injectGuardsIntoAlertconditions(formula: string, guardsCombined: string): string {
  const target = "alertcondition";
  let result = "";
  let i = 0;

  while (i < formula.length) {
    const idx = formula.indexOf(target, i);
    if (idx === -1) {
      result += formula.slice(i);
      break;
    }

    result += formula.slice(i, idx);
    let pos = idx + target.length;

    while (pos < formula.length && (formula[pos] === " " || formula[pos] === "\t")) {
      pos++;
    }

    if (pos >= formula.length || formula[pos] !== "(") {
      result += formula.slice(idx, pos);
      i = pos;
      continue;
    }

    let openParenIdx = pos;
    let depth = 0;
    let inString: string | null = null;
    let closeParenIdx = -1;

    for (let j = openParenIdx; j < formula.length; j++) {
      const ch = formula[j];
      if (inString !== null) {
        if (ch === inString && formula[j - 1] !== "\\") {
          inString = null;
        }
        continue;
      }
      if (ch === '"' || ch === "'") {
        inString = ch;
        continue;
      }
      if (ch === "(") {
        depth++;
      } else if (ch === ")") {
        depth--;
        if (depth === 0) {
          closeParenIdx = j;
          break;
        }
      }
    }

    if (closeParenIdx === -1) {
      result += formula.slice(idx);
      break;
    }

    const inner = formula.slice(openParenIdx + 1, closeParenIdx);
    const firstComma = findFirstTopLevelComma(inner);

    if (firstComma > 0) {
      const cond = inner.slice(0, firstComma).trim();
      const rest = inner.slice(firstComma);
      result += `alertcondition((${cond}) AND (${guardsCombined})${rest})`;
    } else {
      result += `alertcondition((${inner.trim()}) AND (${guardsCombined}))`;
    }

    i = closeParenIdx + 1;
  }

  return result;
}

export function combinedFormula(
  alert: Pick<Alert, "formula" | "guardConditions" | "guardOperator">,
): string {
  const guards = (alert.guardConditions ?? []).map((g) => g.trim()).filter(Boolean);
  if (guards.length === 0) return alert.formula;
  const op = alert.guardOperator === "any" ? " OR " : " AND ";
  const guardsCombined =
    guards.length === 1 ? (guards[0] ?? "") : guards.map((g) => `(${g})`).join(op);

  // If formula contains alertcondition(...) calls, inject guards into the first argument
  if (alert.formula.includes("alertcondition")) {
    return injectGuardsIntoAlertconditions(alert.formula, guardsCombined);
  }

  // If formula contains assignments (multi-line script), wrap the final return statement
  if (alert.formula.includes("\n") || alert.formula.includes(";")) {
    const lines = alert.formula.split("\n");
    for (let j = lines.length - 1; j >= 0; j--) {
      const line = lines[j]?.trim();
      if (line && !line.startsWith("//") && !line.startsWith("/*") && !line.includes("=")) {
        const hasSemi = line.endsWith(";");
        const bareLine = hasSemi ? line.slice(0, -1).trim() : line;
        lines[j] = `(${bareLine}) AND (${guardsCombined})${hasSemi ? ";" : ""}`;
        return lines.join("\n");
      }
    }
  }

  return `(${alert.formula}) AND (${guardsCombined})`;
}

export function isTruthy(v: number | boolean | null | undefined): boolean {
  if (v === null || v === undefined) return false;
  if (typeof v === "boolean") return v;
  return !Number.isNaN(v) && v !== 0;
}

export class AlertEvaluator {
  private readonly now: () => number;
  private readonly newId: (prefix: string) => string;
  private readonly astCache = new Map<string, Node>();

  constructor(private readonly deps: EvaluatorDeps) {
    this.now = deps.now ?? Date.now;
    this.newId =
      deps.newId ??
      ((p) => `${p}_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`);
  }

  /**
   * Focused evaluation for a specific symbol triggered by an incoming market tick.
   * Runs in sub-millisecond SLA directly against cached OhlcvView buffers.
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

    if (handleSessionDateRoll(registry, session)) {
      void this.deps.triggerStore.pruneStale(7 * 86_400_000);
    }
    changed.push(...expireAlerts(registry, store, nowMs, nowIso));

    const fired: AlertFiredEvent[] = [];

    for (const alert of candidates) {
      if (alert.status !== "active") continue;
      try {
        const outcome = await this.evaluateSingleAlert(
          alert,
          symbol,
          nowMs,
          nowIso,
          session,
          tickLtp,
        );
        if (outcome.fired.length > 0) {
          fired.push(...outcome.fired);
        }
        if (outcome.changed) {
          changed.push(outcome.changed);
        }
      } catch (err) {
        console.error(`[AlertEvaluator] Error evaluating alert ${alert.id} for ${symbol}:`, err);
      }
    }

    return { fired, changed };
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

    if (handleSessionDateRoll(registry, session)) {
      void this.deps.triggerStore.pruneStale(7 * 86_400_000);
    }
    changed.push(...expireAlerts(registry, store, nowMs, nowIso));

    const active = registry.active();
    if (active.length === 0) return { fired: [], changed };

    const fired: AlertFiredEvent[] = [];

    for (const alert of active) {
      const symbols =
        alert.target === "symbol" && alert.symbol
          ? [alert.symbol]
          : alert.listId
            ? (await this.deps.resolveList(alert.listId)).slice(0, MAX_LIST_SYMBOLS)
            : [];

      for (const symbol of symbols) {
        try {
          const outcome = await this.evaluateSingleAlert(
            alert,
            symbol,
            nowMs,
            nowIso,
            session,
          );
          if (outcome.fired.length > 0) {
            fired.push(...outcome.fired);
          }
          if (outcome.changed) {
            changed.push(outcome.changed);
          }
        } catch (err) {
          console.error(`[AlertEvaluator] Error evaluating alert ${alert.id} for ${symbol}:`, err);
        }
      }
    }

    return { fired, changed };
  }

  private parseAst(formula: string): Node | null {
    const cached = this.astCache.get(formula);
    if (cached) return cached;
    try {
      const { body, params } = preprocess(formula);
      const parsed = parse(body, { params });
      this.astCache.set(formula, parsed);
      return parsed;
    } catch {
      return null;
    }
  }

  private async evaluateSingleAlert(
    alert: Alert,
    symbol: string,
    nowMs: number,
    nowIso: string,
    session: string,
    tickLtp?: number,
  ): Promise<{ fired: AlertFiredEvent[]; changed?: Alert }> {
    const { registry, store, candleProvider, triggerStore } = this.deps;

    // Ensure historical bars are loaded into buffer before applying live tick
    let ohlcv = await candleProvider.getBars(symbol, alert.timeframe);
    if (!ohlcv || ohlcv.length === 0) {
      return { fired: [] };
    }

    if (tickLtp !== undefined && tickLtp > 0) {
      ohlcv = candleProvider.applyTick(symbol, alert.timeframe, tickLtp, nowMs);
    }

    const lastIdx = ohlcv.length - 1;
    const formula = combinedFormula(alert);
    const ast = this.parseAst(formula);
    if (!ast) {
      return { fired: [] };
    }

    let evalOutput: { result: EvalResult | null; events: AlertEvent[] };
    try {
      evalOutput = evaluateScript(ast, ohlcv);
    } catch {
      return { fired: [] };
    }

    const { result, events } = evalOutput;
    const fired: AlertFiredEvent[] = [];
    let updatedAlert: Alert | undefined;

    if (events.length > 0) {
      // Script-based alertcondition evaluation on the latest bar
      for (const ev of events) {
        const conditionId =
          alert.target === "list"
            ? ev.title
              ? `${symbol}:${ev.title}`
              : symbol
            : (ev.title ?? ev.message ?? "default");

        const state = triggerStore.getState(alert.id, conditionId);
        const freq = (ev.freq as AlertFrequency) ?? alert.frequency;
        const barTime = ohlcv.timestamp?.[ev.barIndex] ?? ohlcv.timestamp?.[lastIdx] ?? 0;

        if (!triggerStore.isCooldownExpired(state, freq, nowMs, session, barTime)) {
          continue;
        }

        const nextState: AlertTriggerState = {
          alertId: alert.id,
          conditionId,
          startedAtMs: state?.startedAtMs ?? nowMs,
          lastFiredMs: nowMs,
          lastBarTime: barTime,
          lastBarIndex: ev.barIndex,
          lastSessionDate: session,
          fireCount: (state?.fireCount ?? 0) + 1,
          isTriggered: true,
          updatedAtMs: nowMs,
        };
        await triggerStore.saveState(nextState);

        const price =
          tickLtp !== undefined && tickLtp > 0 ? tickLtp : (ohlcv.close[lastIdx] ?? 0);
        const rawTemplate = ev.message || alert.messageTemplate;
        const message = renderMessage(rawTemplate, {
          symbol,
          name: alert.name,
          close: price,
          value: null,
          timeIso: nowIso,
        });

        const log: AlertLog = {
          id: this.newId("log"),
          alertId: alert.id,
          name: alert.name,
          symbol,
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
          lastTriggerValue: price,
          lastSessionDate: session,
          updatedAt: nowIso,
          status: freq === "once" ? "triggered" : alert.status,
        };
        delete (next as { errorReason?: string }).errorReason;
        registry.addOrUpdate(next);
        registry.setFire(`${alert.id}|${symbol}`, {
          atMs: nowMs,
          iso: nowIso,
          sessionDate: session,
        });
        await store.saveAlert(next);
        updatedAlert = next;

        fired.push({
          type: "alert_fired",
          alertId: alert.id,
          logId: log.id,
          name: alert.name,
          symbol,
          price,
          message,
          sound: alert.sound,
          timeframe: alert.timeframe,
          timestamp: nowIso,
        });
      }
    } else if (result !== null) {
      // Value-based formula evaluation on the latest bar with change detection
      let rawVal: number | boolean | undefined;
      if (result.dtype === "bool") {
        rawVal = result.values[lastIdx] === 1;
      } else {
        rawVal = result.values[lastIdx];
      }

      const truthy = isTruthy(rawVal);
      const edgeKey = `${alert.id}|${symbol}`;
      const prev = registry.getTruth(edgeKey);
      registry.setTruth(edgeKey, truthy);

      if (!isRisingEdge(prev, truthy)) {
        return { fired: [] };
      }

      const conditionId = alert.target === "list" ? symbol : "default";
      const state = triggerStore.getState(alert.id, conditionId);

      const barTime = ohlcv.timestamp?.[lastIdx] ?? 0;

      if (!triggerStore.isCooldownExpired(state, alert.frequency, nowMs, session, barTime)) {
        return { fired: [] };
      }

      const nextState: AlertTriggerState = {
        alertId: alert.id,
        conditionId,
        startedAtMs: state?.startedAtMs ?? nowMs,
        lastFiredMs: nowMs,
        lastBarTime: barTime,
        lastBarIndex: lastIdx,
        lastSessionDate: session,
        fireCount: (state?.fireCount ?? 0) + 1,
        isTriggered: true,
        updatedAtMs: nowMs,
      };
      await triggerStore.saveState(nextState);

      const price =
        tickLtp !== undefined && tickLtp > 0 ? tickLtp : (ohlcv.close[lastIdx] ?? 0);
      const value = typeof rawVal === "number" && !Number.isNaN(rawVal) ? rawVal : null;
      const message = renderMessage(alert.messageTemplate, {
        symbol,
        name: alert.name,
        close: price,
        value,
        timeIso: nowIso,
      });

      const log: AlertLog = {
        id: this.newId("log"),
        alertId: alert.id,
        name: alert.name,
        symbol,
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
      registry.setFire(edgeKey, {
        atMs: nowMs,
        iso: nowIso,
        sessionDate: session,
      });
      await store.saveAlert(next);
      updatedAlert = next;

      fired.push({
        type: "alert_fired",
        alertId: alert.id,
        logId: log.id,
        name: alert.name,
        symbol,
        price,
        message,
        sound: alert.sound,
        timeframe: alert.timeframe,
        timestamp: nowIso,
      });
    }

    return { fired, changed: updatedAlert };
  }
}
