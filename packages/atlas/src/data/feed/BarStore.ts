import type { Bar } from "../../core/types.js";

/** Cache key for one series. Symbols/timeframes never contain `|`. */
export function seriesKey(provider: string, symbol: string, timeframe: string): string {
  return `${provider}|${symbol}|${timeframe}`;
}

function symbolOf(key: string): string {
  return key.split("|")[1] ?? "";
}

/**
 * In-memory cache of bars, keyed by (provider, symbol, timeframe). Each series
 * holds one time-sorted, de-duplicated array. Scoped to the current symbol by
 * `retainSymbol`; the shared instance survives chart re-creation.
 */
export class BarStore {
  private readonly series = new Map<string, Bar[]>();
  private readonly coveredFrom = new Map<string, number>();
  private currentSymbol: string | undefined;

  get(key: string): Bar[] | undefined {
    return this.series.get(key);
  }

  merge(key: string, bars: readonly Bar[]): Bar[] {
    if (bars.length === 0) return this.series.get(key) ?? [];
    const byTime = new Map<number, Bar>();
    for (const bar of this.series.get(key) ?? []) byTime.set(bar.t, bar);
    for (const bar of bars) byTime.set(bar.t, bar);
    const merged = [...byTime.values()].sort((a, b) => a.t - b.t);
    this.series.set(key, merged);
    return merged;
  }

  markCovered(key: string, from: number): void {
    this.coveredFrom.set(key, Math.min(this.coveredFrom.get(key) ?? Infinity, from));
  }

  coveredFromOf(key: string): number | undefined {
    return this.coveredFrom.get(key);
  }

  retainSymbol(symbol: string): void {
    if (this.currentSymbol === symbol) return;
    this.currentSymbol = symbol;
    for (const key of [...this.series.keys()]) {
      if (symbolOf(key) !== symbol) {
        this.series.delete(key);
        this.coveredFrom.delete(key);
      }
    }
  }

  clear(): void {
    this.series.clear();
    this.coveredFrom.clear();
  }

  get size(): number {
    return this.series.size;
  }
}

/** Shared module-level store; survives chart re-creation. */
export const sharedBarStore = new BarStore();
