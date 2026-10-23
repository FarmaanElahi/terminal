import type {
  AlertCreateInput,
  AlertDefinition,
  AlertDefinitionPatch,
  AlertEvent,
  AlertHistoryQuery,
  AlertQuery,
  AlertState,
  AlertDataSource,
  StudyPlotResolver,
} from "@terminal/alerts-core";

/**
 * Durable server contracts. The client must never import this package. A real
 * deployment supplies the store through its database/queue; the reference
 * in-memory implementation is explicitly not production durability.
 */

export interface AlertJob {
  alertId: string;
  dueAt: number;
  attempts: number;
  leaseOwner?: string;
  leaseUntil?: number;
}

export interface AlertClaim extends AlertJob {
  leaseOwner: string;
  leaseUntil: number;
}

export interface AlertEvaluationCommit {
  claim: AlertClaim;
  /** New evaluator state, including the last observed bar/value. */
  state: AlertState;
  /** Event to append; its deterministic id is the idempotency key. */
  event?: AlertEvent;
  /** Definition update for lastTriggeredAt/error. */
  definition?: AlertDefinition;
  /** When this job should run again. */
  nextDueAt: number;
  now: number;
}

export interface AlertCommitResult {
  inserted: boolean;
  /** True when the claim was rejected because the lease expired or changed. */
  staleClaim: boolean;
}

/**
 * Storage boundary. Implementations MUST make `commitEvaluation` atomic and
 * MUST treat the event id as a unique key. A retry after an ambiguous database
 * failure must not append the same event twice, and must not advance state twice.
 */
export interface AlertDurableStore {
  listDefinitions(query?: AlertQuery): Promise<AlertDefinition[]>;
  getDefinition(id: string): Promise<AlertDefinition | null>;
  putDefinition(definition: AlertDefinition): Promise<void>;
  deleteDefinition(id: string): Promise<boolean>;
  getState(alertId: string): Promise<AlertState | null>;
  saveState(state: AlertState): Promise<void>;
  markStale(alertId: string, error: string | undefined, stale: boolean): Promise<AlertDefinition | null>;

  /** Atomically claim due jobs, setting leases so only one worker runs a job. */
  claimDue(owner: string, now: number, limit: number, leaseMs: number): Promise<AlertClaim[]>;
  /** Atomic: append event (if new), store state, update definition/job. */
  commitEvaluation(commit: AlertEvaluationCommit): Promise<AlertCommitResult>;
  /** Release a failed job for retry with backoff. */
  failJob(alertId: string, owner: string, error: string, nextDueAt: number): Promise<void>;

  history(query?: AlertHistoryQuery): Promise<AlertEvent[]>;
  /** Append a provider-created event (tests, imports) idempotently. */
  appendEvent(event: AlertEvent): Promise<boolean>;
}

export interface AlertSchedulerPolicy {
  /** Delay before polling this alert again. */
  nextDueAt(definition: AlertDefinition, now: number): number;
  /** Lease duration for a worker claim. */
  leaseMs: number;
  /** Retry backoff after a transient failure. */
  retryAt(now: number, attempts: number): number;
}

export const DEFAULT_SCHEDULER_POLICY: AlertSchedulerPolicy = {
  nextDueAt: (_definition, now) => now + 1_000,
  leaseMs: 15_000,
  retryAt: (now, attempts) => now + Math.min(60_000, 1_000 * 2 ** Math.min(6, attempts)),
};

export interface AlertServerRuntimeOptions {
  store: AlertDurableStore;
  dataSource: AlertDataSource;
  resolveStudyPlot?: StudyPlotResolver;
  policy?: AlertSchedulerPolicy;
  now?: () => number;
  /** Worker identity used for job leases and recovery. */
  workerId: string;
  priceTimeframe?: string;
  maxJobsPerRun?: number;
}

/** Durable server provider interface; async because storage is remote. */
export interface AlertServerProvider {
  list(query?: AlertQuery): Promise<AlertDefinition[]>;
  get(id: string): Promise<AlertDefinition | null>;
  create(input: AlertCreateInput): Promise<AlertDefinition>;
  update(id: string, patch: AlertDefinitionPatch): Promise<AlertDefinition | null>;
  delete(id: string): Promise<boolean>;
  rearm(id: string): Promise<AlertDefinition | null>;
  history(query?: AlertHistoryQuery): Promise<AlertEvent[]>;
}
