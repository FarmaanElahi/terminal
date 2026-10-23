import type { AlertBar, AlertDataSource, StudyPlotResolver } from "./contracts.js";
import type { AlertDefinition, AlertEvent, AlertState } from "../types.js";
import { evaluateAlertSample, type AlertSample } from "../evaluator.js";
import type { LocalAlertStore } from "./store.js";
import { normalizeBars, unavailableStudyPlotResolver } from "./support.js";

interface ResolvedPlot {
  values: (number | null)[];
}

function timeframeFor(alert: AlertDefinition, priceTimeframe: string): string {
  return alert.timeframe ?? priceTimeframe;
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

/**
 * Background evaluator for the local provider. It owns no chart state: it loads
 * every symbol/timeframe that has an alert and evaluates against its own feed.
 */
export class LocalAlertRuntime {
  private readonly store: LocalAlertStore;
  private readonly dataSource: AlertDataSource;
  private readonly resolver: StudyPlotResolver;
  private readonly now: () => number;
  private readonly priceTimeframe: string;
  private readonly pollMs: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private evaluating: Promise<AlertEvent[]> | null = null;

  constructor(options: {
    store: LocalAlertStore;
    dataSource: AlertDataSource;
    resolveStudyPlot?: StudyPlotResolver;
    now?: () => number;
    priceTimeframe?: string;
    pollMs?: number;
  }) {
    this.store = options.store;
    this.dataSource = options.dataSource;
    this.resolver = options.resolveStudyPlot ?? unavailableStudyPlotResolver;
    this.now = options.now ?? Date.now;
    this.priceTimeframe = options.priceTimeframe ?? "1m";
    this.pollMs = Math.max(250, options.pollMs ?? 2_000);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.evaluateNow();
    this.timer = setInterval(() => {
      void this.evaluateNow();
    }, this.pollMs);
  }

  stop(): void {
    this.running = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  isRunning(): boolean {
    return this.running;
  }

  /** Evaluate immediately. Safe to call from tests and host data-source nudges. */
  evaluateNow(): Promise<AlertEvent[]> {
    if (this.evaluating) return this.evaluating;
    const run = this.evaluateOnce().finally(() => {
      if (this.evaluating === run) this.evaluating = null;
    });
    this.evaluating = run;
    return run;
  }

  private async evaluateOnce(): Promise<AlertEvent[]> {
    const alerts = this.store
      .list()
      .filter((alert) => alert.enabled && !alert.stale)
      .filter((alert) => alert.expireAt == null || alert.expireAt > this.now());
    if (!alerts.length) return [];

    const groups = new Map<string, AlertDefinition[]>();
    for (const alert of alerts) {
      const timeframe = timeframeFor(alert, this.priceTimeframe);
      const key = `${alert.symbol}|${timeframe}`;
      const bucket = groups.get(key) ?? [];
      bucket.push(alert);
      groups.set(key, bucket);
    }

    const barsByGroup = new Map<string, AlertBar[]>();
    await Promise.all(
      [...groups.entries()].map(async ([key, groupAlerts]) => {
        const alert = groupAlerts[0]!;
        const timeframe = timeframeFor(alert, this.priceTimeframe);
        try {
          const bars = normalizeBars(await this.dataSource.load(alert.symbol, timeframe));
          barsByGroup.set(key, bars);
        } catch (error) {
          for (const item of groupAlerts) {
            this.store.markStale(
              item.id,
              `Market data unavailable for ${item.symbol} ${timeframe}: ${error instanceof Error ? error.message : String(error)}`,
              false,
              false,
            );
          }
        }
      }),
    );

    const events: AlertEvent[] = [];
    for (const [key, groupAlerts] of groups) {
      const bars = barsByGroup.get(key);
      if (!bars?.length) continue;
      for (const alert of groupAlerts) {
        events.push(...(await this.evaluateAlert(alert, bars)));
      }
    }
    return events.length ? this.store.ingestEvents(events) : [];
  }

  private async evaluateAlert(alert: AlertDefinition, bars: readonly AlertBar[]): Promise<AlertEvent[]> {
    const timeframe = timeframeFor(alert, this.priceTimeframe);
    const plotOperands = [alert.lhs, alert.rhs].filter(
      (operand): operand is Extract<AlertDefinition["lhs"], { kind: "studyPlot" }> =>
        operand.kind === "studyPlot",
    );
    const plots = new Map<string, ResolvedPlot>();
    for (const operand of plotOperands) {
      const cacheKey = `${operand.studyType}|${operand.plotId}|${operand.inputsHash}`;
      if (plots.has(cacheKey)) continue;
      let resolution;
      try {
        resolution = await this.resolver.resolve({
          symbol: alert.symbol,
          timeframe,
          bars,
          studyType: operand.studyType,
          studyName: operand.studyName,
          plotId: operand.plotId,
          inputs: operand.inputs,
          inputsHash: operand.inputsHash,
        });
      } catch (error) {
        this.store.markStale(
          alert.id,
          `Study evaluation failed: ${error instanceof Error ? error.message : String(error)}`,
          false,
          false,
        );
        return [];
      }
      if ("error" in resolution) {
        this.store.markStale(alert.id, resolution.error.message, resolution.error.code === "stale-inputs", true);
        return [];
      }
      if (resolution.inputsHash !== operand.inputsHash) {
        this.store.markStale(
          alert.id,
          `${operand.studyName} inputs changed. Re-arm the alert after reviewing the indicator settings.`,
          true,
          true,
        );
        return [];
      }
      plots.set(cacheKey, { values: resolution.values });
    }

    // A successful data/study load clears transient runtime errors. Stale
    // configuration errors stay until the host explicitly re-arms the alert.
    const current = this.store.get(alert.id);
    if (current?.error && !current.stale) {
      this.store.markStale(alert.id, undefined, false, false);
    }
    const fresh = this.store.get(alert.id) ?? alert;

    let state = this.store.getState(alert.id);
    if (state == null || state.lastBarTime == null) {
      const primeIndex = primeIndexFor(fresh, bars);
      if (primeIndex < 0) return [];
      const sample = this.sampleAt(fresh, bars, primeIndex, plots);
      if (!sample) return [];
      state = evaluateAlertSample(fresh, state ?? newState(fresh.id), {
        ...sample,
        closed: sample.closed || fresh.trigger !== "oncePerBarClose",
      }, { now: this.now() }).state;
      this.store.setState(state);
      if (bars.length - 1 <= primeIndex) return [];
    }

    const start = Math.max(0, lowerBound(bars, state.lastBarTime ?? bars[bars.length - 1]!.t));
    const fired: AlertEvent[] = [];
    let currentState = state;
    for (let index = start; index < bars.length; index += 1) {
      const bar = bars[index];
      if (!bar) continue;
      const sample = this.sampleAt(fresh, bars, index, plots);
      if (!sample) continue;
      sample.closed = bar.closed ?? index < bars.length - 1;
      const result = evaluateAlertSample(fresh, currentState, sample, { now: this.now() });
      currentState = result.state;
      if (result.event) fired.push(result.event);
      if (currentState.status === "triggered") break;
    }
    this.store.setState(currentState);
    return fired;
  }

  private sampleAt(
    alert: AlertDefinition,
    bars: readonly AlertBar[],
    index: number,
    plots: ReadonlyMap<string, ResolvedPlot>,
  ): AlertSample | null {
    const bar = bars[index];
    if (!bar) return null;
    const lhs = this.resolveIndex(alert.lhs, bars, index, plots);
    const rhs = this.resolveIndex(alert.rhs, bars, index, plots);
    if (lhs == null || rhs == null) return null;
    return {
      symbol: alert.symbol,
      ...(alert.timeframe != null ? { timeframe: alert.timeframe } : {}),
      time: bar.t,
      closed: bar.closed ?? index < bars.length - 1,
      lhs,
      rhs,
      price: bar.c,
    };
  }

  private resolveIndex(
    operand: AlertDefinition["lhs"],
    bars: readonly AlertBar[],
    index: number,
    plots: ReadonlyMap<string, ResolvedPlot>,
  ): number | null {
    if (operand.kind === "constant") return operand.value;
    if (operand.kind === "price") return bars[index]?.c ?? null;
    const cacheKey = `${operand.studyType}|${operand.plotId}|${operand.inputsHash}`;
    const plot = plots.get(cacheKey);
    return plot?.values[index] ?? null;
  }
}

function primeIndexFor(alert: AlertDefinition, bars: readonly AlertBar[]): number {
  if (!bars.length) return -1;
  if (alert.trigger !== "oncePerBarClose") return bars.length - 1;
  for (let index = bars.length - 1; index >= 0; index -= 1) {
    if (bars[index]?.closed || index < bars.length - 1) return index;
  }
  return -1;
}
