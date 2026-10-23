import type {
  AlertCreateInput,
  AlertDefinition,
  AlertDefinitionPatch,
  AlertEvent,
  AlertHistoryQuery,
  AlertProviderChange,
  AlertQuery,
  AlertState,
} from "../types.js";
import {
  copyAlertDefinition,
  copyOperand,
  matchesAlertQuery,
  validateAlertCreateInput,
} from "../types.js";
import {
  createAlertState,
  reconcileStudyBinding,
  rearmAlertState,
  type StudyBinding,
} from "../evaluator.js";
import type { AlertChannel, AlertKeyValueStorage } from "./contracts.js";
import { makeId } from "./support.js";

interface DefinitionDocument {
  version: 1;
  definitions: AlertDefinition[];
}

interface EventDocument {
  version: 1;
  events: AlertEvent[];
}

interface StateDocument {
  version: 1;
  states: AlertState[];
}

function parseDocument<T>(raw: string | null, key: string): T[] {
  if (!raw) return [];
  try {
    const value = JSON.parse(raw) as { version?: number; [name: string]: unknown };
    const list = value[key];
    return Array.isArray(list) ? (list as T[]) : [];
  } catch {
    return [];
  }
}

function triggerAffecting(patch: AlertDefinitionPatch): boolean {
  return (
    patch.lhs !== undefined ||
    patch.rhs !== undefined ||
    patch.operator !== undefined ||
    patch.trigger !== undefined ||
    patch.alertType !== undefined ||
    patch.display !== undefined ||
    patch.symbol !== undefined ||
    patch.timeframe !== undefined
  );
}

/**
 * localStorage-backed host store. Definitions are the source of truth; state is
 * internal evaluator bookkeeping and history is capped. Followers merge remote
 * messages into the same store so every chart and widget sees one alert list.
 */
export class LocalAlertStore {
  readonly namespace: string;
  private readonly storage: AlertKeyValueStorage | null;
  private readonly channel: AlertChannel | null;
  private readonly now: () => number;
  private readonly maxHistory: number;
  private readonly sender: string;
  private definitions: AlertDefinition[] = [];
  private events: AlertEvent[] = [];
  private readonly states = new Map<string, AlertState>();
  private readonly knownEventIds = new Set<string>();
  private readonly changeListeners = new Set<(change: AlertProviderChange) => void>();
  private readonly eventListeners = new Set<(event: AlertEvent) => void>();

  constructor(options: {
    storage: AlertKeyValueStorage | null;
    channel: AlertChannel | null;
    namespace: string;
    sender: string;
    now: () => number;
    maxHistory: number;
  }) {
    this.storage = options.storage;
    this.channel = options.channel;
    this.namespace = options.namespace;
    this.sender = options.sender;
    this.now = options.now;
    this.maxHistory = Math.max(1, options.maxHistory);
    this.reload();
  }

  private key(suffix: string): string {
    return `${this.namespace}:${suffix}`;
  }

  private read<T>(suffix: string, documentKey: string): T[] {
    try {
      return parseDocument<T>(this.storage?.getItem(this.key(suffix)) ?? null, documentKey);
    } catch {
      return [];
    }
  }

  private write(suffix: string, value: unknown): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(this.key(suffix), JSON.stringify(value));
    } catch {
      // Quota/unavailable storage: keep serving the in-memory snapshot.
    }
  }

  private emitChange(
    reason: AlertProviderChange["reason"],
    definition?: AlertDefinition,
    id?: string,
  ): void {
    const change: AlertProviderChange = {
      reason,
      definitions: this.list(),
      ...(definition ? { definition } : {}),
      ...(id ? { id } : {}),
    };
    for (const listener of this.changeListeners) listener(change);
  }

  private emitEvent(event: AlertEvent): void {
    for (const listener of this.eventListeners) listener(event);
  }

  private persistDefinitions(): void {
    this.write("definitions", { version: 1, definitions: this.definitions } satisfies DefinitionDocument);
  }

  private persistEvents(): void {
    this.write("events", { version: 1, events: this.events } satisfies EventDocument);
  }

  persistStates(): void {
    this.write("states", { version: 1, states: [...this.states.values()] } satisfies StateDocument);
  }

  private announceDefinitions(): void {
    this.channel?.postMessage({ type: "definitions", sender: this.sender });
  }

  subscribe(listener: (change: AlertProviderChange) => void): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  subscribeEvents(listener: (event: AlertEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  list(query?: AlertQuery): AlertDefinition[] {
    return this.definitions
      .filter((definition) => matchesAlertQuery(definition, query))
      .map(copyAlertDefinition);
  }

  get(id: string): AlertDefinition | null {
    const found = this.definitions.find((definition) => definition.id === id);
    return found ? copyAlertDefinition(found) : null;
  }

  history(query?: AlertHistoryQuery): AlertEvent[] {
    let events = this.events;
    if (query?.alertId != null) events = events.filter((event) => event.alertId === query.alertId);
    if (query?.symbol != null) events = events.filter((event) => event.symbol === query.symbol);
    if (query?.timeframe != null) events = events.filter((event) => event.timeframe === query.timeframe);
    if (query?.since != null) events = events.filter((event) => event.triggeredAt >= query.since!);
    if (query?.limit != null && query.limit >= 0) events = events.slice(-query.limit);
    return events.map((event) => ({ ...event }));
  }

  create(input: AlertCreateInput): AlertDefinition {
    const errors = validateAlertCreateInput(input);
    if (errors.length) throw new Error(errors.join(" "));
    this.reloadDefinitions();
    const id = input.id ?? makeId("alert");
    if (this.definitions.some((definition) => definition.id === id)) {
      throw new Error(`Alert ${id} already exists.`);
    }
    const definition: AlertDefinition = {
      id,
      name: input.name.trim(),
      symbol: input.symbol,
      ...(input.timeframe != null ? { timeframe: input.timeframe } : {}),
      alertType: input.alertType,
      display: input.display,
      lhs: copyOperand(input.lhs),
      rhs: copyOperand(input.rhs),
      operator: input.operator,
      trigger: input.trigger,
      enabled: input.enabled ?? true,
      createdAt: input.createdAt ?? this.now(),
      ...(input.expireAt != null ? { expireAt: input.expireAt } : {}),
    };
    this.definitions = [...this.definitions, definition];
    this.states.set(id, {
      alertId: id,
      status: definition.enabled ? "armed" : "disabled",
      lastEvaluatedAt: null,
      lastBarTime: null,
      lastLhs: null,
      lastRhs: null,
      lastTriggeredAt: null,
      lastTriggerBarTime: null,
      lastMinuteAt: null,
      triggerCount: 0,
    });
    this.persistDefinitions();
    this.persistStates();
    this.announceDefinitions();
    this.emitChange("create", definition);
    return copyAlertDefinition(definition);
  }

  update(id: string, patch: AlertDefinitionPatch): AlertDefinition | null {
    this.reloadDefinitions();
    const index = this.definitions.findIndex((definition) => definition.id === id);
    if (index < 0) return null;
    const current = this.definitions[index]!;
    const candidate: AlertDefinition = {
      ...current,
      ...patch,
      lhs: patch.lhs ? copyOperand(patch.lhs) : copyOperand(current.lhs),
      rhs: patch.rhs ? copyOperand(patch.rhs) : copyOperand(current.rhs),
    };
    if (patch.timeframe === undefined && current.timeframe != null) candidate.timeframe = current.timeframe;
    if (patch.timeframe === undefined && current.timeframe == null) delete candidate.timeframe;
    if (candidate.timeframe === undefined) delete candidate.timeframe;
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
    this.definitions = this.definitions.map((definition) => (definition.id === id ? candidate : definition));
    if (
      triggerAffecting(patch) ||
      (!current.enabled && candidate.enabled) ||
      (current.stale === true && candidate.stale !== true)
    ) {
      this.states.set(id, rearmAlertState(this.states.get(id) ?? rearmAlertStateFor(id)));
      delete candidate.lastTriggeredAt;
    }
    if (!candidate.enabled) {
      const state = this.states.get(id);
      if (state) this.states.set(id, { ...state, status: "disabled" });
    }
    this.persistDefinitions();
    this.persistStates();
    this.announceDefinitions();
    this.emitChange("update", candidate, id);
    return copyAlertDefinition(candidate);
  }

  delete(id: string): boolean {
    this.reloadDefinitions();
    if (!this.definitions.some((definition) => definition.id === id)) return false;
    this.definitions = this.definitions.filter((definition) => definition.id !== id);
    this.states.delete(id);
    this.persistDefinitions();
    this.persistStates();
    this.announceDefinitions();
    this.emitChange("delete", undefined, id);
    return true;
  }

  rearm(id: string): AlertDefinition | null {
    this.reloadDefinitions();
    const current = this.definitions.find((definition) => definition.id === id);
    if (!current) return null;
    const candidate: AlertDefinition = {
      ...current,
      enabled: true,
    };
    delete candidate.error;
    delete candidate.stale;
    delete candidate.lastTriggeredAt;
    this.definitions = this.definitions.map((definition) => (definition.id === id ? candidate : definition));
    this.states.set(id, rearmAlertState(this.states.get(id) ?? rearmAlertStateFor(id)));
    this.persistDefinitions();
    this.persistStates();
    this.announceDefinitions();
    this.emitChange("update", candidate, id);
    return copyAlertDefinition(candidate);
  }

  getState(id: string): AlertState | null {
    const state = this.states.get(id);
    return state ? { ...state } : null;
  }

  setState(state: AlertState): void {
    this.states.set(state.alertId, { ...state });
    this.persistStates();
  }

  /** Persist and publish newly triggered events, deduplicated by deterministic id. */
  ingestEvents(events: readonly AlertEvent[], remote = false): AlertEvent[] {
    const inserted: AlertEvent[] = [];
    for (const event of events) {
      if (this.knownEventIds.has(event.id)) continue;
      this.knownEventIds.add(event.id);
      inserted.push(event);
    }
    if (!inserted.length) return [];
    this.events = [...this.events, ...inserted].sort((left, right) => left.triggeredAt - right.triggeredAt);
    if (this.events.length > this.maxHistory) {
      this.events = this.events.slice(-this.maxHistory);
    }
    if (!remote) {
      this.persistEvents();
      this.channel?.postMessage({ type: "event", sender: this.sender, events: inserted });
    }
    for (const event of inserted) {
      this.markTriggered(event);
      this.emitEvent(event);
    }
    this.emitChange("runtime");
    return inserted;
  }

  /** Apply a live trigger to the definition without resetting evaluator state. */
  private markTriggered(event: AlertEvent): void {
    this.definitions = this.definitions.map((definition) =>
      definition.id === event.alertId
        ? { ...definition, lastTriggeredAt: event.triggeredAt }
        : definition,
    );
    this.persistDefinitions();
  }

  markStale(id: string, error: string | undefined, stale: boolean, disable = true): AlertDefinition | null {
    const current = this.definitions.find((definition) => definition.id === id);
    if (!current) return null;
    if (current.stale === stale && current.error === error && (!disable || !current.enabled)) return null;
    const candidate: AlertDefinition = { ...current };
    if (stale) candidate.stale = true;
    else delete candidate.stale;
    if (error) candidate.error = error;
    else delete candidate.error;
    if (disable && stale) candidate.enabled = false;
    this.definitions = this.definitions.map((definition) => (definition.id === id ? candidate : definition));
    this.persistDefinitions();
    this.announceDefinitions();
    this.emitChange("update", candidate, id);
    return copyAlertDefinition(candidate);
  }

  reconcileStudies(bindings: readonly StudyBinding[]): AlertDefinition[] {
    this.reloadDefinitions();
    const changed: AlertDefinition[] = [];
    for (const definition of this.definitions) {
      const result = reconcileStudyBinding(definition, bindings);
      if (!result) continue;
      if (result.stale && (!definition.stale || definition.error !== result.error || definition.enabled)) {
        const updated = this.markStale(definition.id, result.error, true, true);
        if (updated) changed.push(updated);
      } else if (!result.stale && definition.stale) {
        const updated = this.markStale(definition.id, undefined, false, false);
        if (updated) changed.push(updated);
      }
    }
    return changed;
  }

  /** Merge changes written by another tab. */
  reload(): void {
    const nextDefinitions = this.read<AlertDefinition>("definitions", "definitions");
    const definitionsChanged = JSON.stringify(nextDefinitions) !== JSON.stringify(this.definitions);
    if (definitionsChanged) this.definitions = nextDefinitions;
    this.loadEvents(this.read<AlertEvent>("events", "events"));
    const states = this.read<AlertState>("states", "states");
    this.states.clear();
    for (const state of states) this.states.set(state.alertId, state);
    if (definitionsChanged) this.emitChange("reload");
  }

  private reloadDefinitions(): void {
    const next = this.read<AlertDefinition>("definitions", "definitions");
    if (JSON.stringify(next) !== JSON.stringify(this.definitions)) this.definitions = next;
  }

  private loadEvents(nextEvents: AlertEvent[]): void {
    this.events = nextEvents
      .filter((event) => event && typeof event.id === "string")
      .sort((left, right) => left.triggeredAt - right.triggeredAt)
      .slice(-this.maxHistory);
    const fresh = this.events.filter((event) => !this.knownEventIds.has(event.id));
    for (const event of this.events) this.knownEventIds.add(event.id);
    for (const event of fresh) this.emitEvent(event);
  }

  handleWireMessage(message: unknown): void {
    if (!message || typeof message !== "object") return;
    const wire = message as { type?: unknown; sender?: unknown; events?: unknown };
    if (wire.sender === this.sender) return;
    if (wire.type === "event" && Array.isArray(wire.events)) {
      this.ingestEvents(wire.events as AlertEvent[], true);
      this.reload();
      return;
    }
    if (wire.type === "definitions" || wire.type === "sync") {
      this.reload();
    }
  }

  destroy(): void {
    this.changeListeners.clear();
    this.eventListeners.clear();
  }
}

function rearmAlertStateFor(id: string): AlertState {
  return createAlertState(id);
}
