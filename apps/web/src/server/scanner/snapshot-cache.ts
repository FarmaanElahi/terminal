/**
 * 15-second TTL cache for TradingView live snapshot and bar 499 in-place overlay.
 * Zero non-null assertions (!).
 */

import { patchLiveBar } from "./candle-packer.js";
import type { MatrixStore } from "./matrix-store.js";
import { fetchTradingViewSnapshot } from "./tv-snapshot-client.js";

export class SnapshotCache {
  private lastFetchedAt: number | null = null;
  private candleVersion = 1;
  private inflight: Promise<number> | null = null;

  constructor(private readonly ttlMs = 15_000) {}

  get version(): number {
    return this.candleVersion;
  }

  get lastRunAt(): number | null {
    return this.lastFetchedAt;
  }

  get ageSec(): number | null {
    if (this.lastFetchedAt === null) return null;
    return Math.floor((Date.now() - this.lastFetchedAt) / 1000);
  }

  /**
   * Bumps the version manually (e.g. when an EOD roll or manual bootstrap occurs).
   */
  bumpVersion(): number {
    this.candleVersion++;
    return this.candleVersion;
  }

  /**
   * Ensures the live snapshot in MatrixStore is fresh (< ttlMs).
   * Overwrites bar 499 across all existing stocks in RAM if stale.
   * Returns current candleVersion.
   */
  async ensureFresh(matrix: MatrixStore, market = "india"): Promise<number> {
    const now = Date.now();
    if (this.lastFetchedAt !== null && now - this.lastFetchedAt < this.ttlMs) {
      return this.candleVersion;
    }

    if (this.inflight !== null) {
      return this.inflight;
    }

    this.inflight = (async () => {
      try {
        const snapshot = await fetchTradingViewSnapshot(market);
        if (snapshot.size > 0) {
          let patchedCount = 0;
          const buf = matrix.buffer;

          for (const [symbol, bar] of snapshot) {
            const offset = matrix.getByteOffsetForSymbol(symbol);
            if (offset !== undefined) {
              patchLiveBar(buf, offset, bar);
              patchedCount++;
            }
          }

          if (patchedCount > 0) {
            this.candleVersion++;
          }
        }
        this.lastFetchedAt = Date.now();
      } finally {
        this.inflight = null;
      }
      return this.candleVersion;
    })();

    return this.inflight;
  }
}
