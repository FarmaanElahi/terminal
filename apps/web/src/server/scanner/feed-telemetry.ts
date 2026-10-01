/**
 * FeedTelemetryTracker — Aggregates tick velocity, windowed activity, and symbol coverage
 * for live market feeds.
 * Zero non-null assertions (!).
 */

import type { FeedTelemetryStatus } from "./types.js";

export class FeedTelemetryTracker {
  private totalTicks = 0;
  private windowTicks = 0;
  private readonly symbolsToday = new Set<string>();
  private readonly symbolsWindow = new Set<string>();
  private lastLogTs = Date.now();

  recordTick(symbol: string): void {
    this.totalTicks++;
    this.windowTicks++;
    this.symbolsToday.add(symbol);
    this.symbolsWindow.add(symbol);
  }

  getStatus(
    totalSubscribed: number,
    allSubscribedSymbols?: Iterable<string>,
  ): FeedTelemetryStatus {
    const now = Date.now();
    const elapsedSec = Math.max(1, Math.round((now - this.lastLogTs) / 1000));
    const tps = Math.round(this.windowTicks / elapsedSec);

    const silentSample: string[] = [];
    if (allSubscribedSymbols && totalSubscribed > 0) {
      for (const sym of allSubscribedSymbols) {
        if (!this.symbolsToday.has(sym)) {
          silentSample.push(sym);
          if (silentSample.length >= 10) break;
        }
      }
    }

    return {
      totalTicks: this.totalTicks,
      windowTicks: this.windowTicks,
      ticksPerSec: tps,
      activeSymbols1m: this.symbolsWindow.size,
      activeSymbolsToday: this.symbolsToday.size,
      totalSubscribed,
      silentSymbolsCount: Math.max(0, totalSubscribed - this.symbolsToday.size),
      silentSample,
    };
  }

  logTelemetryIfDue(now = Date.now(), totalSubscribed = 0): void {
    if (now - this.lastLogTs < 60_000) return;

    const elapsedSec = Math.max(1, Math.round((now - this.lastLogTs) / 1000));
    const tps = Math.round(this.windowTicks / elapsedSec);
    const windowCount = this.symbolsWindow.size;
    const todayCount = this.symbolsToday.size;
    const silentCount = Math.max(0, totalSubscribed - todayCount);

    console.log(
      `[ScannerDO:Telemetry] Ticks: ${this.windowTicks} (${tps}/s) | ` +
        `Active (1m): ${windowCount}/${totalSubscribed} (${totalSubscribed > 0 ? Math.round((windowCount / totalSubscribed) * 100) : 0}%) | ` +
        `Active (Today): ${todayCount}/${totalSubscribed} (${totalSubscribed > 0 ? Math.round((todayCount / totalSubscribed) * 100) : 0}%) | ` +
        `Silent Today: ${silentCount}`,
    );

    this.windowTicks = 0;
    this.symbolsWindow.clear();
    this.lastLogTs = now;
  }

  resetDaily(): void {
    this.symbolsToday.clear();
    this.symbolsWindow.clear();
    this.totalTicks = 0;
    this.windowTicks = 0;
    this.lastLogTs = Date.now();
  }
}
