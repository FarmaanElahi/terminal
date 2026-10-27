/**
 * Workspace-wide replay clock.
 *
 * Every visible cell keeps only bars that closed by the shared replay time.
 * The finest participating timeframe determines the next step boundary.
 * Replay is transient and never touches the workspace document.
 */

import type { AtlasChart } from "../chart.js";
import type { Bar, Timeframe } from "../core/types.js";
import { parseTimeframe, timeframeStepMs } from "../core/timeframe.js";
import type { ReplayBounds, ReplayStartOptions, WorkspaceReplayController, WorkspaceReplayEvent, WorkspaceReplayState } from "./replay.js";
import type { Unsubscribe } from "./types.js";
import type { AtlasWorkspace } from "./workspace.js";

export interface WorkspaceReplayControllerOptions {
  workspace: AtlasWorkspace;
  onEvent?(event: WorkspaceReplayEvent, state: WorkspaceReplayState): void;
}

const DEFAULT_INTERVAL_MS = 500;

export class WorkspaceReplay implements WorkspaceReplayController {
  private readonly workspace: AtlasWorkspace;
  private readonly onEvent: ((event: WorkspaceReplayEvent, state: WorkspaceReplayState) => void) | undefined;
  private readonly listeners = new Map<WorkspaceReplayEvent, Set<(state: WorkspaceReplayState) => void>>();
  private active = false;
  private playing = false;
  private intervalMs = DEFAULT_INTERVAL_MS;
  private sharedTime: number | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(options: WorkspaceReplayControllerOptions) {
    this.workspace = options.workspace;
    this.onEvent = options.onEvent;
  }

  async start(options: ReplayStartOptions = {}): Promise<void> {
    const chart = this.cellChart(options.cell);
    if (!chart) throw new Error("Replay requires a mounted cell chart.");
    if (this.active) this.reset();
    const bars = chart.getBars();
    if (bars.length === 0) throw new Error("Replay requires loaded bars.");
    const originIndex = indexForCut(bars, options.from, chart.timeframe);
    const originBar = bars[originIndex];
    if (!originBar) throw new Error("Replay origin bar is unavailable.");
    this.sharedTime = startBoundary(originBar, chart.timeframe);
    this.active = true;
    this.playing = false;
    this.intervalMs = DEFAULT_INTERVAL_MS;
    this.syncCells();
    const state = this.state();
    this.emit("replay:start", state);
  }

  step(): void {
    if (!this.active) return;
    const charts = this.participatingCharts();
    const single = charts[0];
    if (charts.length === 1 && single) {
      this.stepSingleCell(single);
      return;
    }
    const next = this.nextCloseTime();
    if (next == null) {
      this.stop();
      return;
    }
    this.sharedTime = next;
    this.syncCells();
    const state = this.state();
    this.emit("replay:step", state);
    if (this.atAnyEnd()) this.stop();
  }

  stepUpdate(): void {
    this.step();
  }

  play(intervalMs?: number): void {
    if (!this.active) {
      void this.start().then(() => this.play(intervalMs));
      return;
    }
    if (intervalMs != null && Number.isFinite(intervalMs)) {
      this.intervalMs = Math.max(50, Math.trunc(intervalMs));
    }
    this.playing = true;
    this.clearTimer();
    this.timer = setInterval(() => {
      if (!this.active) {
        this.clearTimer();
        return;
      }
      this.step();
      if (this.active) this.emit("replay:tick", this.state());
    }, this.intervalMs);
  }

  pause(): void {
    if (!this.active) return;
    this.playing = false;
    this.clearTimer();
    this.emit("replay:pause", this.state());
  }

  stop(): void {
    if (!this.active) return;
    this.reset();
    this.emit("replay:stop", this.state());
  }

  state(): WorkspaceReplayState {
    if (!this.active) {
      return {
        active: false,
        playing: false,
        intervalMs: this.intervalMs,
        cursorTime: null,
        remaining: 0,
        nextTime: null,
      };
    }
    const chart = this.activeChart();
    if (!chart) {
      return {
        active: true,
        playing: this.playing,
        intervalMs: this.intervalMs,
        cursorTime: null,
        remaining: 0,
        nextTime: null,
      };
    }
    const replay = chart.getReplay();
    const bars = chart.getBars();
    const cursor = replay?.cursor ?? -1;
    return {
      active: true,
      playing: this.playing,
      intervalMs: this.intervalMs,
      cursorTime: replay?.time ?? null,
      remaining: Math.max(0, bars.length - cursor - 1),
      nextTime: nextBoundary(bars, cursor, chart.timeframe),
    };
  }

  bounds(): ReplayBounds {
    const chart = this.activeChart();
    const bars = chart?.getBars() ?? [];
    const first = bars[0];
    const last = bars[bars.length - 1];
    return {
      from: first?.t ?? 0,
      to: last?.t ?? 0,
    };
  }

  on<K extends WorkspaceReplayEvent>(
    event: K,
    listener: (state: WorkspaceReplayState) => void,
  ): Unsubscribe {
    let listeners = this.listeners.get(event);
    if (!listeners) {
      listeners = new Set();
      this.listeners.set(event, listeners);
    }
    listeners.add(listener);
    return () => {
      const current = this.listeners.get(event);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) this.listeners.delete(event);
    };
  }

  /** Keep newly visible or reloaded cells at the shared replay time. */
  syncCells(): void {
    if (!this.active || this.sharedTime == null) return;
    for (const chart of this.participatingCharts()) {
      this.seekChart(chart, this.sharedTime);
    }
  }

  syncActiveCell(): void {
    this.syncCells();
  }

  destroy(): void {
    this.clearTimer();
    this.reset();
    this.listeners.clear();
  }

  private reset(): void {
    this.clearTimer();
    for (const chart of this.participatingCharts()) chart.stopReplay();
    this.active = false;
    this.playing = false;
    this.sharedTime = null;
  }

  private stepSingleCell(chart: AtlasChart): void {
    const snapshot = chart.stepReplay(1);
    if (!snapshot) {
      this.stop();
      return;
    }
    const bar = chart.getBars()[snapshot.cursor];
    if (bar) this.sharedTime = startBoundary(bar, chart.timeframe);
    const state = this.state();
    this.emit("replay:step", state);
    if (snapshot.atEnd) this.stop();
  }

  private nextCloseTime(): number | null {
    const current = this.sharedTime;
    if (current == null) return null;
    let next: number | null = null;
    for (const chart of this.participatingCharts()) {
      const replay = chart.getReplay();
      if (!replay) continue;
      const boundary = nextBoundary(chart.getBars(), replay.cursor, chart.timeframe);
      if (boundary == null) continue;
      if (boundary > current && (next == null || boundary < next)) next = boundary;
    }
    return next;
  }

  private seekChart(chart: AtlasChart, time: number): void {
    const bars = chart.getBars();
    if (bars.length === 0) return;
    const index = indexForCut(bars, time, chart.timeframe);
    const replay = chart.getReplay();
    if (replay) chart.seekReplay(index);
    else chart.startReplay(index);
  }

  private atAnyEnd(): boolean {
    for (const chart of this.participatingCharts()) {
      const replay = chart.getReplay();
      if (replay?.atEnd) return true;
    }
    return false;
  }

  private participatingCharts(): AtlasChart[] {
    const charts: AtlasChart[] = [];
    for (const cell of this.workspace.cells()) {
      if (cell.chart) charts.push(cell.chart);
    }
    return charts;
  }

  private activeChart(): AtlasChart | null {
    try {
      return this.workspace.activeCell.chart;
    } catch {
      return null;
    }
  }

  private cellChart(cellId: string | undefined): AtlasChart | null {
    if (!cellId) return this.activeChart();
    return this.workspace.getCell(cellId)?.chart ?? null;
  }

  private clearTimer(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  private emit(event: WorkspaceReplayEvent, state: WorkspaceReplayState): void {
    this.onEvent?.(event, state);
    const listeners = this.listeners.get(event);
    if (!listeners) return;
    for (const listener of [...listeners]) {
      try {
        listener(state);
      } catch {
        // Replay listeners are isolated from clock progression.
      }
    }
  }
}

function indexForCut(bars: readonly Bar[], time: number | undefined, timeframe: Timeframe): number {
  if (time == null) return 0;
  const indexTimeframe = isIndexTimeframe(timeframe);
  const step = timeframeStepMs(timeframe) ?? 0;
  let index = 0;
  for (let cursor = 0; cursor < bars.length; cursor += 1) {
    const bar = bars[cursor];
    if (!bar) continue;
    const boundary = indexTimeframe ? bar.t : bar.t + step;
    if (boundary <= time) index = cursor;
    else break;
  }
  return index;
}

function isIndexTimeframe(timeframe: Timeframe): boolean {
  const parsed = typeof timeframe === "string" ? parseTimeframe(timeframe) : timeframe;
  return typeof parsed === "object" && parsed !== null &&
    (parsed.type === "tick" || parsed.type === "volume" || parsed.type === "range");
}

function startBoundary(bar: Bar, timeframe: Timeframe): number {
  return isIndexTimeframe(timeframe) ? bar.t : bar.t + (timeframeStepMs(timeframe) ?? 0);
}

function nextBoundary(bars: readonly Bar[], cursor: number, timeframe: Timeframe): number | null {
  const next = bars[cursor + 1];
  if (!next) return null;
  return isIndexTimeframe(timeframe) ? next.t : next.t + (timeframeStepMs(timeframe) ?? 0);
}
