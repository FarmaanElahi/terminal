import type {
  AlertCreateInput,
  AlertDefinition,
  AlertDefinitionPatch,
  AlertEvent,
  AlertHistoryQuery,
  AlertQuery,
  AlertState,
} from "@terminal/alerts-core";
import {
  copyAlertDefinition,
  matchesAlertQuery,
  rearmAlertState,
  validateAlertCreateInput,
} from "@terminal/alerts-core";
import type {
  AlertClaim,
  AlertCommitResult,
  AlertDurableStore,
  AlertEvaluationCommit,
  AlertJob,
} from "./contracts.js";

function cloneDefinition(definition: AlertDefinition): AlertDefinition {
  return copyAlertDefinition(definition);
}

/**
 * REFERENCE TEST STORE — NOT PRODUCTION DURABILITY.
 *
 * It demonstrates the lease/idempotency contract in one process. A production
 * adapter must implement the same methods with database transactions or a
 * durable object. Never present this class as durable storage.
 */
export class InMemoryReferenceAlertStore implements AlertDurableStore {
  private readonly definitions = new Map<string, AlertDefinition>();
  private readonly states = new Map<string, AlertState>();
  private readonly jobs = new Map<string, AlertJob>();
  private events: AlertEvent[] = [];
  private readonly eventIds = new Set<string>();

  async listDefinitions(query?: AlertQuery): Promise<AlertDefinition[]> {
    return [...this.definitions.values()]
      .filter((definition) => matchesAlertQuery(definition, query))
      .map(cloneDefinition);
  }

  async getDefinition(id: string): Promise<AlertDefinition | null> {
    const definition = this.definitions.get(id);
    return definition ? cloneDefinition(definition) : null;
  }

  async putDefinition(definition: AlertDefinition): Promise<void> {
    this.definitions.set(definition.id, cloneDefinition(definition));
    if (!this.jobs.has(definition.id)) {
      this.jobs.set(definition.id, { alertId: definition.id, dueAt: 0, attempts: 0 });
    }
  }

  async deleteDefinition(id: string): Promise<boolean> {
    const existed = this.definitions.delete(id);
    this.jobs.delete(id);
    this.states.delete(id);
    return existed;
  }

  async getState(alertId: string): Promise<AlertState | null> {
    const state = this.states.get(alertId);
    return state ? { ...state } : null;
  }

  async saveState(state: AlertState): Promise<void> {
    this.states.set(state.alertId, { ...state });
  }

  async markStale(alertId: string, error: string | undefined, stale: boolean): Promise<AlertDefinition | null> {
    const current = this.definitions.get(alertId);
    if (!current) return null;
    const next: AlertDefinition = { ...current };
    if (stale) next.stale = true;
    else delete next.stale;
    if (error) next.error = error;
    else delete next.error;
    if (stale) next.enabled = false;
    this.definitions.set(alertId, next);
    return cloneDefinition(next);
  }

  async claimDue(
    owner: string,
    now: number,
    limit: number,
    leaseMs: number,
  ): Promise<AlertClaim[]> {
    const due = [...this.jobs.values()]
      .filter((job) => job.dueAt <= now)
      .filter((job) => job.leaseUntil == null || job.leaseUntil <= now)
      .sort((left, right) => left.dueAt - right.dueAt)
      .slice(0, Math.max(0, limit));
    const claims: AlertClaim[] = [];
    for (const job of due) {
      const claim: AlertClaim = {
        ...job,
        attempts: job.attempts + 1,
        leaseOwner: owner,
        leaseUntil: now + leaseMs,
      };
      this.jobs.set(job.alertId, {
        alertId: job.alertId,
        dueAt: job.dueAt,
        attempts: claim.attempts,
        leaseOwner: owner,
        leaseUntil: claim.leaseUntil,
      });
      claims.push(claim);
    }
    return claims;
  }

  async commitEvaluation(commit: AlertEvaluationCommit): Promise<AlertCommitResult> {
    const job = this.jobs.get(commit.claim.alertId);
    if (!job || job.leaseOwner !== commit.claim.leaseOwner) {
      return { inserted: false, staleClaim: true };
    }
    let inserted = false;
    if (commit.event && !this.eventIds.has(commit.event.id)) {
      this.eventIds.add(commit.event.id);
      this.events.push({ ...commit.event });
      this.events.sort((left, right) => left.triggeredAt - right.triggeredAt);
      inserted = true;
    }
    this.states.set(commit.state.alertId, { ...commit.state });
    if (commit.definition) {
      this.definitions.set(commit.definition.id, cloneDefinition(commit.definition));
    }
    this.jobs.set(commit.claim.alertId, {
      alertId: commit.claim.alertId,
      dueAt: commit.nextDueAt,
      attempts: 0,
    });
    return { inserted, staleClaim: false };
  }

  async failJob(alertId: string, owner: string, _error: string, nextDueAt: number): Promise<void> {
    const job = this.jobs.get(alertId);
    if (!job) return;
    if (job.leaseOwner != null && job.leaseOwner !== owner) return;
    this.jobs.set(alertId, {
      alertId,
      dueAt: nextDueAt,
      attempts: job.attempts,
    });
  }

  async history(query?: AlertHistoryQuery): Promise<AlertEvent[]> {
    let events = this.events;
    if (query?.alertId != null) events = events.filter((event) => event.alertId === query.alertId);
    if (query?.symbol != null) events = events.filter((event) => event.symbol === query.symbol);
    if (query?.timeframe != null) events = events.filter((event) => event.timeframe === query.timeframe);
    if (query?.since != null) events = events.filter((event) => event.triggeredAt >= query.since!);
    if (query?.limit != null && query.limit >= 0) events = events.slice(-query.limit);
    return events.map((event) => ({ ...event }));
  }

  async appendEvent(event: AlertEvent): Promise<boolean> {
    if (this.eventIds.has(event.id)) return false;
    this.eventIds.add(event.id);
    this.events.push({ ...event });
    this.events.sort((left, right) => left.triggeredAt - right.triggeredAt);
    return true;
  }
}

export function createReferenceDurableStore(): InMemoryReferenceAlertStore {
  return new InMemoryReferenceAlertStore();
}
