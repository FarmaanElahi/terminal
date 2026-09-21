/**
 * Concurrency-limited worker queue for historical 500-day candle bootstrap.
 * Multi-pass retries with per-symbol backoff matching client sync pattern.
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

export type BootstrapPhase = "idle" | "seeding" | "retrying" | "done";

export interface BootstrapProgress {
  isRunning: boolean;
  phase: BootstrapPhase;
  total: number;
  completed: number;
  failed: number;
  lastSymbol?: string;
  startedAt?: number;
  retryAttempt?: number;
  maxRetries?: number;
}

const MAX_RETRY_PASSES = 2;
const RETRY_DELAY_MS = 1_000;

export class BootstrapQueue {
  private isRunning = false;
  private phase: BootstrapPhase = "idle";
  private total = 0;
  private completed = 0;
  private failed = 0;
  private lastSymbol = "";
  private startedAt = 0;
  private retryAttempt = 0;

  constructor(
    private readonly matrix: MatrixStore,
    private readonly repo: ScannerRepository,
    private readonly downloader: TvWsDownloader,
    private readonly concurrency = 30,
  ) {}

  getProgress(): BootstrapProgress {
    return {
      isRunning: this.isRunning,
      phase: this.phase,
      total: this.total,
      completed: this.completed,
      failed: this.failed,
      lastSymbol: this.lastSymbol,
      startedAt: this.startedAt,
      retryAttempt: this.retryAttempt,
      maxRetries: MAX_RETRY_PASSES,
    };
  }

  async run(symbols: ReadonlyArray<string>): Promise<BootstrapStats> {
    if (this.isRunning) {
      throw new Error("Bootstrap already in progress");
    }

    this.isRunning = true;
    this.phase = "seeding";
    this.total = symbols.length;
    this.completed = 0;
    this.failed = 0;
    this.retryAttempt = 0;
    this.startedAt = Date.now();

    try {
      let pending = await this.executePass(symbols);

      for (let attempt = 1; attempt <= MAX_RETRY_PASSES && pending.length > 0; attempt++) {
        this.phase = "retrying";
        this.retryAttempt = attempt;
        await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
        pending = await this.executePass(pending);
      }

      this.failed = pending.length;
      this.phase = "done";
    } finally {
      this.isRunning = false;
    }

    return {
      total: symbols.length,
      succeeded: this.completed,
      failed: this.failed,
      durationMs: Date.now() - this.startedAt,
    };
  }

  private async executePass(symbols: ReadonlyArray<string>): Promise<string[]> {
    let currentIndex = 0;
    const failedSymbols: string[] = [];

    const worker = async (): Promise<void> => {
      while (currentIndex < symbols.length) {
        const idx = currentIndex++;
        const symbol = symbols[idx];
        if (!symbol) continue;

        this.lastSymbol = symbol;
        const ok = await this.fetchAndStoreWithRetry(symbol);
        if (ok) {
          this.completed++;
        } else {
          failedSymbols.push(symbol);
        }
      }
    };

    const workerCount = Math.min(this.concurrency, symbols.length);
    const workers: Promise<void>[] = [];
    for (let i = 0; i < workerCount; i++) {
      workers.push(worker());
    }
    await Promise.all(workers);
    return failedSymbols;
  }

  private async fetchAndStoreWithRetry(symbol: string): Promise<boolean> {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        if (attempt > 0) {
          await new Promise((r) => setTimeout(r, 300));
        }
        const bars = await this.downloader.fetchBars(symbol, 500);
        if (bars.length > 0) {
          const buffer = encodeBars(bars);
          const stockIndex = this.matrix.setStockBuffer(symbol, buffer);
          this.repo.saveStock(symbol, stockIndex, buffer);
          return true;
        }
      } catch (err) {
        if (attempt === 1) {
          console.warn(`[bootstrap-queue] failed to seed ${symbol}:`, err);
        }
      }
    }
    return false;
  }
}
