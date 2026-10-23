import {
  copyAlertDefinition,
  rearmAlertState,
  validateAlertCreateInput,
  type AlertCreateInput,
  type AlertDefinition,
  type AlertDefinitionPatch,
  type AlertEvent,
  type AlertHistoryQuery,
  type AlertQuery,
  type AlertState,
} from "@terminal/alerts-core";
import type { AlertDurableStore, AlertServerProvider } from "./contracts.js";

function makeId(): string {
  const cryptoObject = typeof globalThis.crypto !== "undefined" ? globalThis.crypto : null;
  const suffix = cryptoObject && "randomUUID" in cryptoObject
    ? cryptoObject.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `alert-${suffix}`;
}

function newState(alertId: string): AlertState {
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

function definitionFromInput(input: AlertCreateInput, id: string, createdAt: number): AlertDefinition {
  return {
    id,
    name: input.name.trim(),
    symbol: input.symbol,
    ...(input.timeframe != null ? { timeframe: input.timeframe } : {}),
    alertType: input.alertType,
    display: input.display,
    lhs: { ...input.lhs },
    rhs: { ...input.rhs },
    operator: input.operator,
    trigger: input.trigger,
    enabled: input.enabled ?? true,
    createdAt,
    ...(input.expireAt != null ? { expireAt: input.expireAt } : {}),
  };
}

/** Store-backed provider for the durable server runtime. No polling or timers. */
export class DurableAlertProvider implements AlertServerProvider {
  private readonly store: AlertDurableStore;
  private readonly now: () => number;

  constructor(options: { store: AlertDurableStore; now?: () => number }) {
    this.store = options.store;
    this.now = options.now ?? Date.now;
  }

  async list(query?: AlertQuery): Promise<AlertDefinition[]> {
    return this.store.listDefinitions(query);
  }

  async get(id: string): Promise<AlertDefinition | null> {
    return this.store.getDefinition(id);
  }

  async create(input: AlertCreateInput): Promise<AlertDefinition> {
    const errors = validateAlertCreateInput(input);
    if (errors.length) throw new Error(errors.join(" "));
    const definition = definitionFromInput(input, input.id ?? makeId(), input.createdAt ?? this.now());
    if (await this.store.getDefinition(definition.id)) {
      throw new Error(`Alert ${definition.id} already exists.`);
    }
    await this.store.putDefinition(definition);
    await this.store.saveState(newState(definition.id));
    return copyAlertDefinition(definition);
  }

  async update(id: string, patch: AlertDefinitionPatch): Promise<AlertDefinition | null> {
    const current = await this.store.getDefinition(id);
    if (!current) return null;
    const candidate: AlertDefinition = {
      ...current,
      ...patch,
      lhs: patch.lhs ? { ...patch.lhs } : current.lhs,
      rhs: patch.rhs ? { ...patch.rhs } : current.rhs,
    };
    if (patch.error === undefined && patch.stale === undefined) {
      delete candidate.error;
      delete candidate.stale;
    }
    const input: AlertCreateInput = {
      id: candidate.id,
      name: candidate.name,
      symbol: candidate.symbol,
      ...(candidate.timeframe != null ? { timeframe: candidate.timeframe } : {}),
      alertType: candidate.alertType,
      display: candidate.display,
      lhs: candidate.lhs,
      rhs: candidate.rhs,
      operator: candidate.operator,
      trigger: candidate.trigger,
      enabled: candidate.enabled,
      createdAt: candidate.createdAt,
      ...(candidate.expireAt != null ? { expireAt: candidate.expireAt } : {}),
    };
    const errors = validateAlertCreateInput(input);
    if (errors.length) throw new Error(errors.join(" "));
    await this.store.putDefinition(candidate);
    const state = (await this.store.getState(id)) ?? newState(id);
    await this.store.saveState(rearmAlertState(state));
    return copyAlertDefinition(candidate);
  }

  async delete(id: string): Promise<boolean> {
    return this.store.deleteDefinition(id);
  }

  async rearm(id: string): Promise<AlertDefinition | null> {
    const current = await this.store.getDefinition(id);
    if (!current) return null;
    const candidate: AlertDefinition = { ...current, enabled: true };
    delete candidate.error;
    delete candidate.stale;
    delete candidate.lastTriggeredAt;
    await this.store.putDefinition(candidate);
    await this.store.saveState(rearmAlertState((await this.store.getState(id)) ?? newState(id)));
    return copyAlertDefinition(candidate);
  }

  async history(query?: AlertHistoryQuery): Promise<AlertEvent[]> {
    return [...(await this.store.history(query))];
  }
}
