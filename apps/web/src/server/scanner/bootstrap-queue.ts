/**
 * Concurrency-limited worker queue for historical 500-day candle bootstrap.
 * Streams bars via TvWsDownloader, encodes with candle-packer, commits to SQLite, and updates MatrixStore.
 * Zero non-null assertions (!).
 */

import { encodeBars } from "./candle-packer.js";
import type { MatrixStore } from "./matrix-store.js";
import type { ScannerRepository } from "./scanner-repository.js";
import { TvWsDownloader } from "./tv-ws-downloader.js";

export interface BootstrapStats {
  total: number;
  succeeded: number;
  failed: number;
  durationMs: number;
}

export interface BootstrapProgress {
  isRunning: boolean;
  total: number;
  completed: number;
  failed: number;
  lastSymbol?: string;
  startedAt?: number;
}

export class BootstrapQueue {
  private isRunning = false;
  private total = 0;
  private completed = 0;
  private failed = 0;
  private lastSymbol = "";
  private startedAt = 0;

  constructor(
    private readonly matrix: MatrixStore,
    private readonly repo: ScannerRepository,
    private readonly downloader: TvWsDownloader,
    private readonly concurrency = 20,
  ) {}

  getProgress(): BootstrapProgress {
    return {
      isRunning: this.isRunning,
      total: this.total,
      completed: this.completed,
      failed: this.failed,
      lastSymbol: this.lastSymbol,
      startedAt: this.startedAt,
    };
  }

  async run(symbols: ReadonlyArray<string>): Promise<BootstrapStats> {
    if (this.isRunning) {
      throw new Error("Bootstrap already in progress");
    }

    this.isRunning = true;
    this.total = symbols.length;
    this.completed = 0;
    this.failed = 0;
    this.startedAt = Date.now();

    const startTime = Date.now();
    let currentIndex = 0;

    const worker = async (): Promise<void> => {
      while (currentIndex < symbols.length) {
        const idx = currentIndex++;
        const symbol = symbols[idx];
        if (!symbol) continue;

        this.lastSymbol = symbol;

        try {
          const bars = await this.downloader.fetchBars(symbol, 500);
          if (bars.length > 0) {
            const buffer = encodeBars(bars);
            const stockIndex = this.matrix.setStockBuffer(symbol, buffer);
            this.repo.saveStock(symbol, stockIndex, buffer);
            this.completed++;
          } else {
            this.failed++;
          }
        } catch (err) {
          console.warn(`[bootstrap-queue] failed to seed ${symbol}:`, err);
          this.failed++;
        }
      }
    };

    try {
      const workers: Promise<void>[] = [];
      const workerCount = Math.min(this.concurrency, symbols.length);
      for (let i = 0; i < workerCount; i++) {
        workers.push(worker());
      }
      await Promise.all(workers);
    } finally {
      this.isRunning = false;
    }

    return {
      total: symbols.length,
      succeeded: this.completed,
      failed: this.failed,
      durationMs: Date.now() - startTime,
    };
  }
}
