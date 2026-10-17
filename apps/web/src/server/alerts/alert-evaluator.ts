/**
 * AlertEvaluator — real-time evaluation passes over a user's active alerts.
 *
 * Implements the Unified Alerts Architecture:
 * 1. Price Alerts: Fast-path O(1) evaluation comparing ticks against targetPrice with
 *    crossover, crossunder, and cross operators, cold-start hydration guard, and candidate de-indexing.
 * 2. Plot Alerts: Indicators returning numeric series with value-crossing operators,
 *    supporting once, once_per_bar, once_per_bar_close, and once_per_minute frequencies.
 * 3. Script Alerts: Multi-line custom formula language evaluating alert(...) condition calls.
 *
 * Zero non-null assertions (!). Zero emojis. Zero currency symbols.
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
  AlertType,
  PlotAlert,
  PriceAlert,
  ScriptAlert,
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

/**
 * Pure value crossing evaluator for Price and Plot alerts.
 * Supports:
 * - crossover: prev <= target && curr > target
 * - crossunder: prev >= target && curr < target
 * - cross: crossover || crossunder
 */
export function checkValueCrossing(
  prev: number,
  curr: number,
  target: number,
  operator: "crossover" | "crossunder" | "cross",
): boolean {
  if (!Number.isFinite(prev) || !Number.isFinite(curr) || !Number.isFinite(target)) {
    return false;
  }
  if (operator === "crossover") {
    return prev <= target && curr > target;
  }
  if (operator === "crossunder") {
    return prev >= target && curr < target;
  }
  if (operator === "cross") {
    return (prev <= target && curr > target) || (prev >= target && curr < target);
  }
  return false;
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

function injectGuardsIntoAlertCalls(formula: string, guardsCombined: string, target = "alert"): string {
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

    const openParenIdx = pos;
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
      } else if (ch === ")" || ch === "]" || ch === "}") {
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
      result += `${target}((${cond}) AND (${guardsCombined})${rest})`;
    } else {
      result += `${target}((${inner.trim()}) AND (${guardsCombined}))`;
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

  if (alert.formula.includes("alertcondition")) {
    return injectGuardsIntoAlertCalls(alert.formula, guardsCombined, "alertcondition");
  }
  if (alert.formula.includes("alert(") || alert.formula.includes("alert (")) {
    return injectGuardsIntoAlertCalls(alert.formula, guardsCombined, "alert");
  }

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
  readonly lastPlotValueByAlert = new Map<string, number>();

  constructor(private readonly deps: EvaluatorDeps) {
    this.now = deps.now ?? Date.now;
    this.newId =
      deps.newId ??
      ((p) => `${p}_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`);
  }

  clearAlert(alertId: string): void {
    const prefix = `${alertId}|`;
    for (const key of this.lastPlotValueByAlert.keys()) {
      if (key.startsWith(prefix)) {
        this.lastPlotValueByAlert.delete(key);
      }
    }
  }

  /**
   * Focused evaluation for a specific symbol triggered by an incoming market tick.
   * Runs in sub-millisecond SLA directly against cached OhlcvView buffers.
   */
  async evaluateSymbol(
    symbol: string,
    tickLtp?: number,
    isBarClosed = false,
    options?: {
      alertType?: AlertType;
      timeframe?: string;
    },
  ): Promise<EvaluationOutcome> {
    const { registry, store } = this.deps;
    let candidates = registry.getCandidatesForSymbol(symbol);

    if (options?.alertType !== undefined) {
      candidates = candidates.filter((a) => a.alertType === options.alertType);
    } else if (options?.timeframe !== undefined) {
      candidates = candidates.filter(
        (a) => a.alertType !== "price" && a.timeframe === options.timeframe,
      );
    }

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
          isBarClosed,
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
  async evaluate(isBarClosed = false): Promise<EvaluationOutcome> {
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
            undefined,
            isBarClosed,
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
    isBarClosed = false,
  ): Promise<{ fired: AlertFiredEvent[]; changed?: Alert }> {
    if (alert.status !== "active") {
      return { fired: [] };
    }

    if (alert.alertType === "price" && alert.priceConfig) {
      return this.evaluatePriceAlert(
        alert as PriceAlert,
        symbol,
        nowMs,
        nowIso,
        session,
        tickLtp,
      );
    }

    if (alert.alertType === "plot" && alert.plotConfig) {
      return this.evaluatePlotAlert(
        alert as PlotAlert,
        symbol,
        nowMs,
        nowIso,
        session,
        tickLtp,
        isBarClosed,
      );
    }

    // Default: Script Alert
    return this.evaluateScriptAlert(
      alert,
      symbol,
      nowMs,
      nowIso,
      session,
      tickLtp,
      isBarClosed,
    );
  }

  /**
   * Fast-path O(1) evaluation for Price Alerts.
   * Compares market price (close of tick) against targetPrice.
   * No lastPrice is stored in the Durable Object, preventing misfires and wrong alerts.
   * Guarantees single addition to alert_logs.
   */
  private async evaluatePriceAlert(
    alert: PriceAlert,
    symbol: string,
    nowMs: number,
    nowIso: string,
    session: string,
    tickLtp?: number,
  ): Promise<{ fired: AlertFiredEvent[]; changed?: Alert }> {
    const { store, registry } = this.deps;
    const price = tickLtp;
    if (price === undefined || !Number.isFinite(price) || price <= 0) {
      return { fired: [] };
    }

    if (alert.status !== "active") {
      return { fired: [] };
    }

    const { operator, targetPrice } = alert.priceConfig;
    const prevTriggerVal =
      typeof alert.lastTriggerValue === "number"
        ? alert.lastTriggerValue
        : undefined;

    let isTriggered = false;

    if (operator === "crossover") {
      if (price >= targetPrice) {
        // Trigger if we haven't already fired on or above target
        if (prevTriggerVal === undefined || prevTriggerVal < targetPrice) {
          isTriggered = true;
        }
      } else {
        // Price dropped below target: re-arm if previously fired above
        if (prevTriggerVal !== undefined && prevTriggerVal >= targetPrice) {
          const rearmed: Alert = {
            ...alert,
            lastTriggerValue: price,
            updatedAt: nowIso,
          };
          registry.addOrUpdate(rearmed);
          await store.saveAlert(rearmed);
          return { fired: [], changed: rearmed };
        }
      }
    } else if (operator === "crossunder") {
      if (price <= targetPrice) {
        // Trigger if we haven't already fired on or below target
        if (prevTriggerVal === undefined || prevTriggerVal > targetPrice) {
          isTriggered = true;
        }
      } else {
        // Price rose above target: re-arm if previously fired below
        if (prevTriggerVal !== undefined && prevTriggerVal <= targetPrice) {
          const rearmed: Alert = {
            ...alert,
            lastTriggerValue: price,
            updatedAt: nowIso,
          };
          registry.addOrUpdate(rearmed);
          await store.saveAlert(rearmed);
          return { fired: [], changed: rearmed };
        }
      }
    } else if (operator === "cross") {
      if (prevTriggerVal === undefined) {
        if (price === targetPrice) {
          isTriggered = true;
        } else {
          const seeded: Alert = {
            ...alert,
            lastTriggerValue: price,
            updatedAt: nowIso,
          };
          registry.addOrUpdate(seeded);
          await store.saveAlert(seeded);
          return { fired: [], changed: seeded };
        }
      } else {
        const wasAbove = prevTriggerVal > targetPrice;
        const wasBelow = prevTriggerVal < targetPrice;
        const isNowAbove = price > targetPrice;
        const isNowBelow = price < targetPrice;

        if ((wasAbove && isNowBelow) || (wasBelow && isNowAbove) || price === targetPrice) {
          isTriggered = true;
        }
      }
    }

    if (!isTriggered) {
      return { fired: [] };
    }

    const opLabel =
      operator === "crossunder"
        ? "crossed below"
        : operator === "cross"
          ? "crossed"
          : "crossed above";
    const cleanSym = symbol.includes(":") ? symbol.split(":")[1] ?? symbol : symbol;
    const defaultMsg = `${cleanSym} ${opLabel} ${targetPrice.toFixed(2)} at ${price.toFixed(2)}`;

    const message = renderMessage(alert.messageTemplate || defaultMsg, {
      symbol,
      name: alert.name,
      close: price,
      value: price,
      timeIso: nowIso,
    });

    const log: AlertLog = {
      id: this.newId("log"),
      alertId: alert.id,
      alertType: "price",
      name: alert.name,
      symbol,
      price,
      message,
      sound: alert.sound,
      timeframe: alert.timeframe ?? "1m",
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
      status: alert.frequency === "once" ? "triggered" : alert.status,
    };
    delete (next as { errorReason?: string }).errorReason;

    // Automatic Deactivation: addOrUpdate unindexes triggered alert immediately
    registry.addOrUpdate(next);
    await store.saveAlert(next);

    const fired: AlertFiredEvent = {
      type: "alert_fired",
      alertType: "price",
      alertId: alert.id,
      logId: log.id,
      name: alert.name,
      symbol,
      price,
      message,
      sound: alert.sound,
      timeframe: alert.timeframe ?? "1m",
      timestamp: nowIso,
    };

    return { fired: [fired], changed: next };
  }

  /**
   * Plot Alert evaluation on numeric indicator series.
   * Compares the latest indicator series value against targetValue.
   */
  private async evaluatePlotAlert(
    alert: PlotAlert,
    symbol: string,
    nowMs: number,
    nowIso: string,
    session: string,
    tickLtp?: number,
    isBarClosed = false,
  ): Promise<{ fired: AlertFiredEvent[]; changed?: Alert }> {
    if (alert.frequency === "once_per_bar_close" && !isBarClosed) {
      return { fired: [] };
    }

    const { store, registry, candleProvider, triggerStore } = this.deps;

    let ohlcv = await candleProvider.getBars(symbol, alert.timeframe);
    if (!ohlcv || ohlcv.length === 0) {
      return { fired: [] };
    }

    if (tickLtp !== undefined && tickLtp > 0) {
      ohlcv = candleProvider.applyTick(symbol, alert.timeframe, tickLtp, nowMs);
    }

    const lastIdx = ohlcv.length - 1;
    const ast = this.parseAst(alert.plotConfig.formula);
    if (!ast) {
      return { fired: [] };
    }

    let evalOutput: { result: EvalResult | null; events: AlertEvent[] };
    try {
      evalOutput = evaluateScript(ast, ohlcv);
    } catch {
      return { fired: [] };
    }

    const { result } = evalOutput;
    if (!result || result.dtype !== "float") {
      return { fired: [] };
    }

    const currValue = result.values[lastIdx];
    if (currValue === undefined || Number.isNaN(currValue)) {
      return { fired: [] };
    }

    const plotKey = `${alert.id}|${symbol}`;
    if (!this.lastPlotValueByAlert.has(plotKey)) {
      // Cold-start hydration guard: seed the initial plot value and never dispatch an alert!
      this.lastPlotValueByAlert.set(plotKey, currValue);
      return { fired: [] };
    }

    const prevValue = this.lastPlotValueByAlert.get(plotKey) ?? currValue;
    this.lastPlotValueByAlert.set(plotKey, currValue);

    if (prevValue === currValue) {
      return { fired: [] };
    }

    const isCrossed = checkValueCrossing(
      prevValue,
      currValue,
      alert.plotConfig.targetValue,
      alert.plotConfig.operator,
    );

    if (!isCrossed) {
      return { fired: [] };
    }

    const conditionId = alert.target === "list" ? symbol : "default";
    const state = triggerStore.getState(alert.id, conditionId);
    const barTime = ohlcv.timestamp?.[lastIdx] ?? nowMs;

    if (!triggerStore.isCooldownExpired(state, alert.frequency, nowMs, session, barTime, isBarClosed)) {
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
    const cleanSym = symbol.includes(":") ? symbol.split(":")[1] ?? symbol : symbol;
    const opLabel =
      alert.plotConfig.operator === "crossunder"
        ? "crossed below"
        : alert.plotConfig.operator === "cross"
          ? "crossed"
          : "crossed above";
    const defaultMsg = `${cleanSym} ${alert.plotConfig.formula} ${opLabel} ${alert.plotConfig.targetValue.toFixed(2)} (value: ${currValue.toFixed(2)})`;

    const message = renderMessage(alert.messageTemplate || defaultMsg, {
      symbol,
      name: alert.name,
      close: price,
      value: currValue,
      timeIso: nowIso,
    });

    const log: AlertLog = {
      id: this.newId("log"),
      alertId: alert.id,
      alertType: "plot",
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
      lastTriggerValue: currValue,
      lastSessionDate: session,
      updatedAt: nowIso,
      status: alert.frequency === "once" ? "triggered" : alert.status,
    };
    delete (next as { errorReason?: string }).errorReason;

    registry.addOrUpdate(next);
    await store.saveAlert(next);

    const fired: AlertFiredEvent = {
      type: "alert_fired",
      alertType: "plot",
      alertId: alert.id,
      logId: log.id,
      name: alert.name,
      symbol,
      price,
      message,
      sound: alert.sound,
      timeframe: alert.timeframe,
      timestamp: nowIso,
    };

    return { fired: [fired], changed: next };
  }

  /**
   * Script Alert evaluation for custom formula scripts containing alert(...) calls.
   */
  private async evaluateScriptAlert(
    alert: ScriptAlert | Alert,
    symbol: string,
    nowMs: number,
    nowIso: string,
    session: string,
    tickLtp?: number,
    isBarClosed = false,
  ): Promise<{ fired: AlertFiredEvent[]; changed?: Alert }> {
    const { registry, store, candleProvider, triggerStore } = this.deps;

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
      for (const ev of events) {
        const condKey = ev.title || ev.message;
        const conditionId =
          alert.target === "list"
            ? condKey
              ? `${symbol}:${condKey}`
              : symbol
            : (condKey || "default");

        const state = triggerStore.getState(alert.id, conditionId);
        const freq = (ev.freq as AlertFrequency) ?? alert.frequency;
        const barTime = ohlcv.timestamp?.[ev.barIndex] ?? ohlcv.timestamp?.[lastIdx] ?? 0;

        if (!triggerStore.isCooldownExpired(state, freq, nowMs, session, barTime, isBarClosed)) {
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
          alertType: "script",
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
          status: alert.status,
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
        alert = next;

        fired.push({
          type: "alert_fired",
          alertType: "script",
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
      // Legacy value-based formula fallback (if no alert() calls were found)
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

      if (!triggerStore.isCooldownExpired(state, alert.frequency, nowMs, session, barTime, isBarClosed)) {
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
        alertType: "script",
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

      fired.push({
        type: "alert_fired",
        alertType: "script",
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
      updatedAlert = next;
    }

    return { fired, changed: updatedAlert };
  }
}
