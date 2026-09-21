/**
 * 15-second TTL cache for TradingView live snapshot and bar 499 in-place overlay.
 * Zero non-null assertions (!).
 */

import { patchLiveBar } from "./candle-packer.js";
import type { MatrixStore } from "./matrix-store.js";
import { fetchTradingViewSnapshot } from "./tv-snapshot-client.js";

export class SnapshotCache {
  private lastFetchedAt: number | null = null;
  private lastWatermarkTs: number | null = null;
  private candleVersion = 1;
  private inflight: Promise<number> | null = null;

  constructor(private readonly ttlMs = 15_000) {}

  get version(): number {
    return this.candleVersion;
  }

  get lastRunAt(): number | null {
    return this.lastFetchedAt;
  }

  get watermarkTs(): number | null {
    return this.lastWatermarkTs;
  }

  get ageSec(): number | null {
    if (this.lastFetchedAt === null) return null;
    return Math.floor((Date.now() - this.lastFetchedAt) / 1000);
  }

  /**
   * Resets the watermark to force a clean full baseline snapshot on the next refresh cycle.
   */
  resetWatermark(): void {
    this.lastWatermarkTs = null;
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
   * Overwrites bar 499 for updated stocks in RAM if stale.
   * If watermark is null (cold start), performs a full baseline snapshot across all symbols.
   * On subsequent calls, fetches delta symbols strictly updated after lastWatermarkTs.
   * Returns current candleVersion.
   */
  async ensureFresh(
    matrix: MatrixStore,
    market = "india",
    exchanges: string[] = market === "india" ? ["NSE"] : [],
  ): Promise<number> {
    const now = Date.now();
    if (this.lastFetchedAt !== null && now - this.lastFetchedAt < this.ttlMs) {
      return this.candleVersion;
    }

    if (this.inflight !== null) {
      return this.inflight;
    }

    this.inflight = (async () => {
      try {
        const { bars, maxUpdateTs } = await fetchTradingViewSnapshot(
          market,
          exchanges,
          this.lastWatermarkTs ?? undefined,
        );

        if (bars.size > 0) {
          let patchedCount = 0;
          const buf = matrix.buffer;

          for (const [symbol, bar] of bars) {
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

        if (maxUpdateTs !== null) {
          if (this.lastWatermarkTs === null || maxUpdateTs > this.lastWatermarkTs) {
            this.lastWatermarkTs = maxUpdateTs;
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
