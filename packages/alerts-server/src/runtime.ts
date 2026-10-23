import {
  evaluateAlertSample,
  type AlertBar,
  type AlertDefinition,
  type AlertEvent,
  type AlertState,
} from "@terminal/alerts-core";
import type {
  AlertClaim,
  AlertDurableStore,
  AlertEvaluationCommit,
  AlertServerRuntimeOptions,
  AlertSchedulerPolicy,
} from "./contracts.js";
import { DEFAULT_SCHEDULER_POLICY } from "./contracts.js";

function timeframeFor(definition: AlertDefinition, priceTimeframe: string): string {
  return definition.timeframe ?? priceTimeframe;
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

function lowerBound(bars: readonly AlertBar[], time: number): number {
  let low = 0;
  let high = bars.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((bars[mid]?.t ?? Number.POSITIVE_INFINITY) < time) low = mid + 1;
    else high = mid;
  }
  return low;
}

/**
 * Durable server evaluator scaffold. Work is claimed with a lease, so a worker
 * crash leaves the job reclaimable after `leaseMs`. Event ids are the
 * idempotency key passed to the store's atomic commit.
 *
 * This class does not provide storage itself. A production store must implement
 * atomic commit/lease semantics; the reference store in `./reference` is only a
 * test double and makes no durability claim.
 */
export class DurableAlertRuntime {
  private readonly store: AlertDurableStore;
  private readonly dataSource: AlertServerRuntimeOptions["dataSource"];
  private readonly resolver: AlertServerRuntimeOptions["resolveStudyPlot"];
  private readonly policy: AlertSchedulerPolicy;
  private readonly now: () => number;
  private readonly workerId: string;
  private readonly priceTimeframe: string;
  private readonly maxJobsPerRun: number;
  private running = false;

  constructor(options: AlertServerRuntimeOptions) {
    this.store = options.store;
    this.dataSource = options.dataSource;
    this.resolver = options.resolveStudyPlot;
    this.policy = options.policy ?? DEFAULT_SCHEDULER_POLICY;
    this.now = options.now ?? Date.now;
    this.workerId = options.workerId;
    this.priceTimeframe = options.priceTimeframe ?? "1m";
    this.maxJobsPerRun = options.maxJobsPerRun ?? 25;
  }

  /** Process one batch of due jobs. Safe to call from a cron/alarm handler. */
  async runDue(): Promise<AlertEvent[]> {
    if (this.running) return [];
    this.running = true;
    const fired: AlertEvent[] = [];
    try {
      const now = this.now();
      const claims = await this.store.claimDue(
        this.workerId,
        now,
        this.maxJobsPerRun,
        this.policy.leaseMs,
      );
      for (const claim of claims) {
        const events = await this.runClaim(claim);
        fired.push(...events);
      }
    } finally {
      this.running = false;
    }
    return fired;
  }

  private async runClaim(claim: AlertClaim): Promise<AlertEvent[]> {
    const now = this.now();
    const definition = await this.store.getDefinition(claim.alertId);
    if (!definition) {
      await this.store.failJob(claim.alertId, this.workerId, "alert-not-found", now + 60_000);
      return [];
    }
    if (!definition.enabled || definition.stale || definition.error) {
      await this.store.failJob(claim.alertId, this.workerId, "alert-inactive", this.policy.nextDueAt(definition, now));
      return [];
    }
    if (definition.expireAt != null && definition.expireAt <= now) {
      await this.store.failJob(claim.alertId, this.workerId, "alert-expired", this.policy.nextDueAt(definition, now));
      return [];
    }

    const timeframe = timeframeFor(definition, this.priceTimeframe);
    let bars: AlertBar[];
    try {
      bars = [...(await this.dataSource.load(definition.symbol, timeframe))];
    } catch (error) {
      await this.store.failJob(
        claim.alertId,
        this.workerId,
        error instanceof Error ? error.message : String(error),
        this.policy.retryAt(now, claim.attempts),
      );
      return [];
    }
    if (!bars.length) {
      await this.store.failJob(claim.alertId, this.workerId, "no-bars", this.policy.retryAt(now, claim.attempts));
      return [];
    }
    bars.sort((left, right) => left.t - right.t);

    const plots = new Map<string, (number | null)[]>();
    for (const operand of [definition.lhs, definition.rhs]) {
      if (operand.kind !== "studyPlot") continue;
      const key = `${operand.studyType}|${operand.plotId}|${operand.inputsHash}`;
      if (plots.has(key)) continue;
      if (!this.resolver) {
        const stale = await this.store.markStale(
          definition.id,
          "No native study resolver is configured for plot alerts.",
          false,
        );
        if (stale) {
          await this.store.failJob(definition.id, this.workerId, "resolver-missing", this.policy.nextDueAt(stale, now));
        }
        return [];
      }
      const resolution = await this.resolver.resolve({
        symbol: definition.symbol,
        timeframe,
        bars,
        studyType: operand.studyType,
        studyName: operand.studyName,
        plotId: operand.plotId,
        inputs: operand.inputs,
        inputsHash: operand.inputsHash,
      });
      if ("error" in resolution) {
        const stale = await this.store.markStale(
          definition.id,
          resolution.error.message,
          resolution.error.code === "stale-inputs",
        );
        await this.store.failJob(definition.id, this.workerId, resolution.error.code, this.policy.nextDueAt(
          stale ?? definition,
          now,
        ));
        return [];
      }
      if (resolution.inputsHash !== operand.inputsHash) {
        const stale = await this.store.markStale(
          definition.id,
          `${operand.studyName} inputs changed. Re-arm the alert after reviewing the indicator settings.`,
          true,
        );
        await this.store.failJob(
          definition.id,
          this.workerId,
          "stale-inputs",
          this.policy.nextDueAt(stale ?? definition, now),
        );
        return [];
      }
      plots.set(key, resolution.values);
    }

    let state = (await this.store.getState(definition.id)) ?? newState(definition.id);
    let start = 0;
    if (state.lastBarTime == null) {
      const primeIndex = definition.trigger === "oncePerBarClose"
        ? Math.max(0, bars.length - 2)
        : bars.length - 1;
      const bar = bars[primeIndex];
      if (!bar) return [];
      const lhs = resolveOperand(definition.lhs, bar, bars, primeIndex, plots);
      const rhs = resolveOperand(definition.rhs, bar, bars, primeIndex, plots);
      if (lhs == null || rhs == null) return [];
      state = evaluateAlertSample(definition, state, {
        symbol: definition.symbol,
        ...(definition.timeframe != null ? { timeframe: definition.timeframe } : {}),
        time: bar.t,
        closed: true,
        lhs,
        rhs,
        price: bar.c,
      }, { now }).state;
      await this.store.commitEvaluation({
        claim,
        state,
        nextDueAt: this.policy.nextDueAt(definition, now),
        now,
      });
      return [];
    }
    start = Math.max(0, lowerBound(bars, state.lastBarTime));
    const fired: AlertEvent[] = [];
    let lastEvent: AlertEvent | undefined;
    for (let index = start; index < bars.length; index += 1) {
      const bar = bars[index];
      if (!bar) continue;
      const lhs = resolveOperand(definition.lhs, bar, bars, index, plots);
      const rhs = resolveOperand(definition.rhs, bar, bars, index, plots);
      if (lhs == null || rhs == null) continue;
      const sample = {
        symbol: definition.symbol,
        ...(definition.timeframe != null ? { timeframe: definition.timeframe } : {}),
        time: bar.t,
        closed: bar.closed ?? index < bars.length - 1,
        lhs,
        rhs,
        price: bar.c,
      };
      const result = evaluateAlertSample(definition, state, sample, { now });
      state = result.state;
      if (result.event) {
        fired.push(result.event);
        lastEvent = result.event;
        // Commit one crossing per claim so delivery retries cannot lose later
        // crossings. The next run resumes at this bar with post-crossing state.
        break;
      }
      if (state.status === "triggered") break;
    }

    const nextDueAt = this.policy.nextDueAt(definition, now);
    const commit: AlertEvaluationCommit = {
      claim,
      state,
      ...(lastEvent ? { event: lastEvent } : {}),
      ...(lastEvent
        ? { definition: { ...definition, lastTriggeredAt: lastEvent.triggeredAt } }
        : {}),
      nextDueAt,
      now,
    };
    const result = await this.store.commitEvaluation(commit);
    if (result.staleClaim) {
      // Another worker reclaimed the job. Do not treat this as success; the
      // store's atomic commit already left the job state unchanged.
      return [];
    }
    return result.inserted ? fired : [];
  }
}

function resolveOperand(
  operand: AlertDefinition["lhs"],
  bar: AlertBar,
  bars: readonly AlertBar[],
  index: number,
  plots: ReadonlyMap<string, (number | null)[]>,
): number | null {
  if (operand.kind === "constant") return operand.value;
  if (operand.kind === "price") return bars[index]?.c ?? bar.c;
  const key = `${operand.studyType}|${operand.plotId}|${operand.inputsHash}`;
  return plots.get(key)?.[index] ?? null;
}
