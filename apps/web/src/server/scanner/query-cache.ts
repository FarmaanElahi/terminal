/**
 * In-memory LRU Query Cache for screener evaluations.
 * Invalidates automatically when candleVersion changes.
 * Zero non-null assertions (!).
 */

import type { ScanResultRow } from "./types.js";

export interface CachedScanResult {
  readonly total: number;
  readonly filterCount: number;
  readonly rows: readonly ScanResultRow[];
  readonly createdAt: number;
  readonly evalDurationMs?: number;
}

export class QueryCache {
  private readonly cache = new Map<string, CachedScanResult>();

  constructor(private readonly maxEntries = 50) {}

  get size(): number {
    return this.cache.size;
  }

  /**
   * Retrieves cached scan results if the candleVersion matches.
   * Promotes the key to the most recently used position.
   */
  get(candleVersion: number, querySignature: string): CachedScanResult | null {
    const key = `${candleVersion}:${querySignature}`;
    const hit = this.cache.get(key);
    if (!hit) return null;

    // LRU touch: re-insert to update map iteration order
    this.cache.delete(key);
    this.cache.set(key, hit);
    return hit;
  }

  /**
   * Caches evaluated scan results for a specific candleVersion.
   */
  set(
    candleVersion: number,
    querySignature: string,
    result: {
      total: number;
      filterCount?: number;
      rows: readonly ScanResultRow[];
      evalDurationMs?: number;
    },
  ): void {
    const key = `${candleVersion}:${querySignature}`;

    if (this.cache.size >= this.maxEntries) {
      // Evict the least recently used entry (first key in map)
      const firstKey = this.cache.keys().next().value;
      if (firstKey !== undefined) {
        this.cache.delete(firstKey);
      }
    }

    this.cache.set(key, {
      total: result.total,
      filterCount: result.filterCount ?? result.rows.length,
      rows: result.rows,
      createdAt: Date.now(),
      evalDurationMs: result.evalDurationMs,
    });
  }

  clear(): void {
    this.cache.clear();
  }
}
