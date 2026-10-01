/**
 * ScannerScheduler — Manages decoupled filter (5s) and broadcast (2s) interval timers
 * for a screener subscription.
 * Zero non-null assertions (!).
 */

export interface SchedulerOptions {
  readonly filterIntervalMs: number;
  readonly broadcastIntervalMs: number;
}

export class ScannerScheduler {
  private filterTimer: ReturnType<typeof setInterval> | null = null;
  private broadcastTimer: ReturnType<typeof setInterval> | null = null;
  private isRunning = false;

  readonly filterIntervalMs: number;
  readonly broadcastIntervalMs: number;

  constructor(opts?: Partial<SchedulerOptions>) {
    this.filterIntervalMs = opts?.filterIntervalMs ?? 5_000;
    this.broadcastIntervalMs = opts?.broadcastIntervalMs ?? 2_000;
  }

  get armed(): boolean {
    return this.isRunning;
  }

  /**
   * Arms both decoupled timers.
   */
  start(onFilterTick: () => void, onBroadcastTick: () => void): void {
    if (this.isRunning) {
      this.stop();
    }
    this.isRunning = true;

    this.filterTimer = setInterval(() => {
      if (this.isRunning) onFilterTick();
    }, this.filterIntervalMs);

    this.broadcastTimer = setInterval(() => {
      if (this.isRunning) onBroadcastTick();
    }, this.broadcastIntervalMs);
  }

  /**
   * Disarms and cleans up both timers.
   */
  stop(): void {
    this.isRunning = false;
    if (this.filterTimer !== null) {
      clearInterval(this.filterTimer);
      this.filterTimer = null;
    }
    if (this.broadcastTimer !== null) {
      clearInterval(this.broadcastTimer);
      this.broadcastTimer = null;
    }
  }
}
